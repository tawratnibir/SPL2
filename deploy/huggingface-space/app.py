from __future__ import annotations

import spaces

import hashlib
import json
from pathlib import Path

import gradio as gr
import joblib
import numpy as np
import torch
import torch.nn.functional as F
from transformers import AutoModel, AutoTokenizer


APP_DIR = Path(__file__).resolve().parent
ARTIFACT_DIR = APP_DIR / "artifacts"
BUNDLE_PATH = ARTIFACT_DIR / "gemsp_bundle.joblib"
METADATA_PATH = ARTIFACT_DIR / "metadata.json"
MANIFEST_PATH = ARTIFACT_DIR / "manifest.json"

EXPECTED_MODEL = "Qwen/Qwen3-Embedding-4B"
EXPECTED_DIM = 2560
EXPECTED_BACKEND = "qwen_local"


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _load_and_validate_metadata():
    required_files = (BUNDLE_PATH, METADATA_PATH, MANIFEST_PATH)
    missing = [str(path.relative_to(APP_DIR)) for path in required_files if not path.is_file()]
    if missing:
        raise RuntimeError(
            "The trained Kaggle artifacts have not been staged. Missing: " + ", ".join(missing)
        )

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    for filename in (BUNDLE_PATH.name, METADATA_PATH.name):
        expected_hash = manifest.get("sha256", {}).get(filename)
        actual_hash = _sha256(ARTIFACT_DIR / filename)
        if not expected_hash or actual_hash != expected_hash:
            raise RuntimeError(f"Artifact checksum mismatch: {filename}")

    metadata = json.loads(METADATA_PATH.read_text(encoding="utf-8"))
    embedding = metadata.get("embedding", {})
    checks = {
        "backend": EXPECTED_BACKEND,
        "model": EXPECTED_MODEL,
        "dim": EXPECTED_DIM,
        "max_tokens": 512,
        "normalized": True,
    }
    mismatches = {
        key: {"expected": expected, "actual": embedding.get(key)}
        for key, expected in checks.items()
        if embedding.get(key) != expected
    }
    if mismatches:
        raise RuntimeError(
            "Refusing to serve incompatible or older embedding metadata: "
            + json.dumps(mismatches, sort_keys=True)
        )

    record_count = sum(int(value) for value in metadata.get("records", {}).values())
    if record_count != 23_131:
        raise RuntimeError(f"Expected the full 23,131-row Kaggle run; metadata reports {record_count:,} rows.")
    return metadata


def _load_and_validate_bundle():
    # Deliberately load native sklearn/XGBoost objects inside the allocated GPU
    # worker. Importing them before ZeroGPU forks can abort the worker process.
    bundle = joblib.load(BUNDLE_PATH)  # This repository contains our trusted artifact only.
    required_keys = {
        "scaler",
        "pca",
        "forest",
        "booster",
        "alpha",
        "embedding",
        "target_mode",
        "label_stats",
        "boosting_backend",
    }
    missing_keys = required_keys - bundle.keys()
    if missing_keys:
        raise RuntimeError(f"Incomplete GemSP bundle: {sorted(missing_keys)}")

    embedding = bundle["embedding"]
    checks = {
        "backend": EXPECTED_BACKEND,
        "model": EXPECTED_MODEL,
        "dim": EXPECTED_DIM,
        "max_tokens": 512,
        "normalized": True,
    }
    mismatches = {
        key: {"expected": expected, "actual": embedding.get(key)}
        for key, expected in checks.items()
        if embedding.get(key) != expected
    }
    if mismatches:
        raise RuntimeError(
            "Refusing to serve an incompatible or older embedding bundle: "
            + json.dumps(mismatches, sort_keys=True)
        )

    return bundle


METADATA = _load_and_validate_metadata()
EMBEDDING_CONFIG = METADATA["embedding"]
_WORKER_BUNDLE = None

# ZeroGPU emulates CUDA during application startup. Loading at module scope lets
# it optimize model placement before a real GPU is attached to the decorated call.
TOKENIZER = AutoTokenizer.from_pretrained(
    EMBEDDING_CONFIG["model"],
    padding_side="left",
)
ENCODER = AutoModel.from_pretrained(
    EMBEDDING_CONFIG["model"],
    dtype=torch.float16,
)
ENCODER.eval()
ENCODER.to("cuda")


def _format_text(title: str, description: str) -> str:
    story = f"Title: {title.strip()}\nDescription: {description.strip()}"
    return f"Instruct: {EMBEDDING_CONFIG['task']}\nQuery: {story}"


def _last_token_pool(last_hidden_state: torch.Tensor, attention_mask: torch.Tensor) -> torch.Tensor:
    """Match Qwen3-Embedding's SentenceTransformers pooling implementation."""
    if bool((attention_mask[:, -1].sum() == attention_mask.shape[0]).item()):
        return last_hidden_state[:, -1]
    sequence_lengths = attention_mask.sum(dim=1) - 1
    row_indices = torch.arange(last_hidden_state.shape[0], device=last_hidden_state.device)
    return last_hidden_state[row_indices, sequence_lengths]


def _worker_bundle():
    global _WORKER_BUNDLE
    if _WORKER_BUNDLE is None:
        _WORKER_BUNDLE = _load_and_validate_bundle()
    return _WORKER_BUNDLE


def _to_raw(bundle, value: float, project: str | None) -> float:
    if bundle["target_mode"] == "raw":
        return float(value)
    project = (project or "").strip()
    stats = bundle["label_stats"].get(project)
    if stats is None:
        known = ", ".join(sorted(bundle["label_stats"])[:12])
        raise gr.Error(f"Provide a known project ID. Examples: {known}")
    return float(value) * float(stats["std"]) + float(stats["mean"])


@spaces.GPU(duration=30)
def predict_story_points(title: str, description: str, project: str):
    title = (title or "").strip()
    description = (description or "").strip()
    if not title:
        raise gr.Error("Enter a story title.")

    batch = TOKENIZER(
        [_format_text(title, description)],
        padding=True,
        truncation=True,
        max_length=int(EMBEDDING_CONFIG["max_tokens"]),
        return_tensors="pt",
    )
    batch = {name: value.to("cuda") for name, value in batch.items()}
    with torch.inference_mode():
        output = ENCODER(**batch)
        pooled = _last_token_pool(output.last_hidden_state, batch["attention_mask"])
        vector = F.normalize(pooled, p=2, dim=1).float().cpu().numpy().astype(np.float32)
    expected_shape = (1, int(EMBEDDING_CONFIG["dim"]))
    if vector.shape != expected_shape or not np.isfinite(vector).all():
        raise RuntimeError(f"Invalid embedding matrix {vector.shape}; expected {expected_shape}.")

    bundle = _worker_bundle()
    features = bundle["pca"].transform(bundle["scaler"].transform(vector))
    rf_model_value = float(bundle["forest"].predict(features)[0])
    boost_model_value = float(bundle["booster"].predict(features)[0])
    alpha = float(bundle["alpha"])
    ensemble_model_value = alpha * rf_model_value + (1.0 - alpha) * boost_model_value

    rf_value = _to_raw(bundle, rf_model_value, project)
    boost_value = _to_raw(bundle, boost_model_value, project)
    ensemble_value = _to_raw(bundle, ensemble_model_value, project)
    details = {
        "ensemble_story_points": round(ensemble_value, 3),
        "random_forest": round(rf_value, 3),
        bundle["boosting_backend"]: round(boost_value, 3),
        "rf_weight": alpha,
        "boost_weight": 1.0 - alpha,
        "embedding_model": EMBEDDING_CONFIG["model"],
        "embedding_dimensions": int(EMBEDDING_CONFIG["dim"]),
        "target_mode": bundle["target_mode"],
    }
    return round(ensemble_value, 3), details


test_metrics = METADATA.get("test_metrics", {})
ensemble_metrics = test_metrics.get("Ensemble", {})
metric_text = " · ".join(
    f"{name}: {float(value):.3f}"
    for name, value in ensemble_metrics.items()
    if name in {"MAE", "RMSE", "MdAE", "R2"}
)

with gr.Blocks(title="GemSP Story Point Estimator") as demo:
    gr.Markdown(
        "# GemSP Story Point Estimator\n"
        "Estimate Story Points from a JIRA title and description using frozen "
        "Qwen3-Embedding-4B features and the trained RF/XGBoost ensemble."
    )
    if metric_text:
        gr.Markdown(f"Held-out test metrics — {metric_text}")
    with gr.Row():
        with gr.Column(scale=2):
            title_input = gr.Textbox(label="Story title", placeholder="Add two-factor authentication")
            description_input = gr.Textbox(
                label="Description",
                lines=7,
                placeholder="As a user, I want ... so that ...",
            )
            project_input = gr.Textbox(
                label="Project ID (only required for per-project normalized bundles)",
                placeholder="MESOS",
            )
            predict_button = gr.Button("Estimate Story Points", variant="primary")
        with gr.Column(scale=1):
            prediction_output = gr.Number(label="Estimated Story Points", precision=3)
            details_output = gr.JSON(label="Prediction details")

    predict_button.click(
        fn=predict_story_points,
        inputs=[title_input, description_input, project_input],
        outputs=[prediction_output, details_output],
        api_name="predict",
    )
    gr.Examples(
        examples=[
            [
                "Add two-factor authentication",
                "As a user, I want to secure my account with an authenticator app so that unauthorized users cannot access my projects.",
                "",
            ],
            [
                "Export sprint report as CSV",
                "Add a CSV export containing issue status, assignee, estimates, and completion dates for the selected sprint.",
                "",
            ],
        ],
        inputs=[title_input, description_input, project_input],
    )

demo.queue(default_concurrency_limit=1).launch()

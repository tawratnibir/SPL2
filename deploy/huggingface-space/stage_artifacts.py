from __future__ import annotations

import argparse
import hashlib
import json
import shutil
from pathlib import Path


EXPECTED_MODEL = "Qwen/Qwen3-Embedding-4B"
EXPECTED_DIM = 2560
EXPECTED_ROWS = 23_131


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate and stage the completed Kaggle GemSP artifacts.")
    parser.add_argument("source", type=Path, help="Directory containing gemsp_bundle.joblib and metadata.json")
    args = parser.parse_args()

    source = args.source.resolve()
    bundle = source / "gemsp_bundle.joblib"
    metadata_file = source / "metadata.json"
    for path in (bundle, metadata_file):
        if not path.is_file():
            raise SystemExit(f"Missing artifact: {path}")

    metadata = json.loads(metadata_file.read_text(encoding="utf-8"))
    embedding = metadata.get("embedding", {})
    expected = {
        "backend": "qwen_local",
        "model": EXPECTED_MODEL,
        "dim": EXPECTED_DIM,
        "max_tokens": 512,
        "normalized": True,
    }
    mismatches = {
        key: {"expected": value, "actual": embedding.get(key)}
        for key, value in expected.items()
        if embedding.get(key) != value
    }
    rows = sum(int(value) for value in metadata.get("records", {}).values())
    if rows != EXPECTED_ROWS:
        mismatches["records"] = {"expected": EXPECTED_ROWS, "actual": rows}
    if mismatches:
        raise SystemExit("Refusing incompatible artifacts:\n" + json.dumps(mismatches, indent=2))

    target = Path(__file__).resolve().parent / "artifacts"
    target.mkdir(parents=True, exist_ok=True)
    staged = []
    for source_file in (bundle, metadata_file):
        destination = target / source_file.name
        shutil.copy2(source_file, destination)
        staged.append(destination)

    manifest = {
        "source": "Kaggle notebook output: tawratnibir/gemsp-qwen-gpu",
        "embedding": embedding,
        "records": metadata["records"],
        "sha256": {path.name: sha256(path) for path in staged},
    }
    (target / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Staged validated {EXPECTED_ROWS:,}-row Qwen-4B artifacts in {target}")


if __name__ == "__main__":
    main()

import { useEffect, useState, type FormEvent } from "react";
import {
  estimateStoryPoints,
  FALLBACK_PROJECTS,
  fetchKnownProjects,
} from "./api/estimate";
import type { EstimateResult } from "./types";
import "./App.css";

export function App() {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [project, setProject] = useState("");
  const [knownProjects, setKnownProjects] = useState<string[]>([
    ...FALLBACK_PROJECTS,
  ]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EstimateResult | null>(null);

  useEffect(() => {
    let active = true;
    fetchKnownProjects().then((projects) => {
      if (active && projects.length > 0) setKnownProjects(projects);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const response = await estimateStoryPoints({
        title,
        description,
        project,
      });
      setResult(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setLoading(false);
    }
  }

  const details = result?.data.details;
  const zScoreText =
    details?.z_score !== null && details?.z_score !== undefined
      ? ` (z = ${details.z_score >= 0 ? "+" : ""}${details.z_score.toFixed(2)})`
      : "";
  const scaleText = details?.scale_source
    ? `${details.scale_source}${zScoreText}`
    : details?.target_mode ?? "—";
  const pcaText = details?.pca_components
    ? ` · PCA ${details.pca_components}`
    : "";

  return (
    <main className="page">
      <header className="header">
        <span className="eyebrow">TaskCraft · GemSP</span>
        <h1>Story Point Estimator</h1>
        <p>Estimate JIRA story points via Qwen3-Embedding-4B + GemSP.</p>
      </header>

      <form className="card form" onSubmit={handleSubmit}>
        <label className="field">
          <span>Title</span>
          <input
            type="text"
            required
            maxLength={500}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Add two-factor authentication"
          />
        </label>

        <label className="field">
          <span>Description</span>
          <textarea
            rows={5}
            maxLength={5000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="As a user, I want to secure my account with an authenticator app..."
          />
        </label>

        <label className="field">
          <span>Project calibration scale</span>
          <select
            value={project}
            onChange={(e) => setProject(e.target.value)}
          >
            <option value="">Default prior (no project)</option>
            {knownProjects.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </label>

        <button
          className="submit"
          type="submit"
          disabled={loading || !title.trim()}
        >
          {loading
            ? "Estimating (ZeroGPU may take a few seconds)..."
            : "Estimate Story Points"}
        </button>
      </form>

      {error && (
        <section className="card error" role="alert">
          <strong>Error:</strong> {error}
        </section>
      )}

      {result && details && (
        <section className="card result">
          <div className="result-head">
            <div>
              <span className="eyebrow">Estimated Effort</span>
              <div className="score">{result.data.story_points.toFixed(2)}</div>
            </div>
            {result.processTimeMs && (
              <span className="meta-pill">
                X-Process-Time: {result.processTimeMs} ms
              </span>
            )}
          </div>

          <div className="basis-grid">
            <div className="basis-item">
              <span>
                Random Forest ({Math.round(details.rf_weight * 100)}%)
              </span>
              <strong>{details.random_forest.toFixed(3)}</strong>
            </div>
            <div className="basis-item">
              <span>XGBoost ({Math.round(details.boost_weight * 100)}%)</span>
              <strong>
                {details.xgboost !== null ? details.xgboost.toFixed(3) : "—"}
              </strong>
            </div>
            <div className="basis-item">
              <span>Embedding</span>
              <strong>
                {details.embedding_model} ({details.embedding_dimensions}d
                {pcaText})
              </strong>
            </div>
            <div className="basis-item">
              <span>Calibration ({details.target_mode})</span>
              <strong>{scaleText}</strong>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}

export default App;

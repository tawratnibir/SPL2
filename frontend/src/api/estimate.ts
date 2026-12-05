import type {
  EstimateRequest,
  EstimateResponse,
  EstimateResult,
} from "../types";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

export async function estimateStoryPoints(
  payload: EstimateRequest,
): Promise<EstimateResult> {
  const response = await fetch(`${API_BASE_URL}/api/estimate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const err = (await response.json()) as { detail?: unknown };
      if (typeof err.detail === "string") {
        message = err.detail;
      } else if (Array.isArray(err.detail) && err.detail.length > 0) {
        const first = err.detail[0] as { msg?: string };
        if (first.msg) message = first.msg;
      }
    } catch {
      // Keep status-based fallback message.
    }
    throw new Error(message);
  }

  const data = (await response.json()) as EstimateResponse;
  const processTimeMs = response.headers.get("X-Process-Time-Ms");
  return { data, processTimeMs };
}

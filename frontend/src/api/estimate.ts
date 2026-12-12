import type {
  EstimateRequest,
  EstimateResponse,
  EstimateResult,
  ProjectsResponse,
} from "../types";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

export const FALLBACK_PROJECTS: readonly string[] = [
  "APSTUD",
  "BAM",
  "CLOV",
  "DM",
  "DURACLOUD",
  "GHS",
  "JSW",
  "MDL",
  "MESOS",
  "MULE",
  "STUDIO",
  "TDQ",
  "TESB",
  "TIMOB",
  "TISTUD",
  "USERGRID",
  "XD",
];

async function parseErrorMessage(response: Response): Promise<string> {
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
  return message;
}

export async function fetchKnownProjects(): Promise<string[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/projects`);
    if (!response.ok) return [];
    const data = (await response.json()) as ProjectsResponse;
    return Array.isArray(data.projects) ? data.projects : [];
  } catch {
    return [];
  }
}

export async function estimateStoryPoints(
  payload: EstimateRequest,
): Promise<EstimateResult> {
  const response = await fetch(`${API_BASE_URL}/api/estimate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data = (await response.json()) as EstimateResponse;
  const processTimeMs = response.headers.get("X-Process-Time-Ms");
  return { data, processTimeMs };
}

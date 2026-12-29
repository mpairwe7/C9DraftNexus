import type { DraftSeriesState } from "@c9/draft-engine";
import { resolveApiBase } from "./config.ts";
import {
  buildSnapshotBrief,
  computeSnapshotRecommendations,
  computeSnapshotSimulation,
  getSnapshotLolScouting,
  getSnapshotValorantScouting,
} from "./demoSnapshot.ts";
import type {
  DataSourceMode,
  ExportBriefResponse,
  LolScoutingResponse,
  RecommendResponse,
  SimulateResponse,
  ValorantScoutingResponse,
} from "./types.ts";

export interface ApiEnvelope<T> {
  data: T;
  source: DataSourceMode;
  latencyMs: number;
}

const API_BASE = resolveApiBase(import.meta.env.VITE_API_BASE_URL);
const REQUEST_TIMEOUT_MS = 1800;

const OUTAGE_COOLDOWN_MS = 30_000;

class HttpClientError extends Error {
  status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

class NotJsonError extends Error {}
class MalformedResponseError extends Error {}

let liveApiRetryAt = 0;

export function retryLiveApi(): void {
  liveApiRetryAt = 0;
}

/**
 * How long to skip the live API after a failure, so an unreachable backend does not delay every
 * draft step. A missing route means the API is not deployed, which only a retry or reload changes.
 */
function cooldownAfter(err: unknown): number {
  if (err instanceof NotJsonError) return Infinity;
  if (err instanceof MalformedResponseError) return 0;
  if (err instanceof HttpClientError) {
    if (err.status === 404 || err.status === 405) return Infinity;
    return err.status === 500 ? 0 : OUTAGE_COOLDOWN_MS;
  }
  return OUTAGE_COOLDOWN_MS;
}

function isRejectedRequest(err: unknown): boolean {
  return err instanceof HttpClientError && err.status < 500 && err.status !== 404 && err.status !== 405;
}

interface LiveRequest<T> {
  url: string;
  body?: unknown;
  /** Object or array fields the UI dereferences; a response without them is not usable. */
  requiredFields: ReadonlyArray<keyof T & string>;
  signal?: AbortSignal;
}

async function fetchLive<T>(req: LiveRequest<T>): Promise<ApiEnvelope<T>> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  req.signal?.addEventListener("abort", abort);
  const timer = window.setTimeout(abort, REQUEST_TIMEOUT_MS);
  const t0 = performance.now();
  try {
    const response = await fetch(`${API_BASE}${req.url}`, {
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      ...(req.body === undefined ? {} : { method: "POST", body: JSON.stringify(req.body) }),
    });
    if (!response.ok) {
      throw new HttpClientError(response.status);
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      throw new NotJsonError(`Expected JSON response, got '${contentType || "unknown"}'`);
    }
    const data: unknown = await response.json().catch((err: unknown) => {
      if (err instanceof SyntaxError) throw new MalformedResponseError(`Response from ${req.url} is not valid JSON`);
      throw err;
    });
    const fields = data !== null && typeof data === "object" ? (data as Record<string, unknown>) : {};
    const missing = req.requiredFields.find((f) => fields[f] === null || typeof fields[f] !== "object");
    if (missing !== undefined) {
      throw new MalformedResponseError(`Response from ${req.url} has no usable '${missing}'`);
    }
    const headerMs = Number.parseFloat(response.headers.get("X-Process-Time-Ms") ?? "");
    const latencyMs = Number.isFinite(headerMs) ? headerMs : Math.round((performance.now() - t0) * 100) / 100;
    return { data: data as T, source: "live", latencyMs };
  } finally {
    window.clearTimeout(timer);
    req.signal?.removeEventListener("abort", abort);
  }
}

async function liveOrSnapshot<T>(
  req: LiveRequest<T>,
  snapshot: () => T & { computeMs?: number },
): Promise<ApiEnvelope<T>> {
  if (Date.now() >= liveApiRetryAt) {
    try {
      return await fetchLive(req);
    } catch (err) {
      if (req.signal?.aborted || isRejectedRequest(err)) throw err;
      const cooldownMs = cooldownAfter(err);
      if (cooldownMs > 0) liveApiRetryAt = Date.now() + cooldownMs;
      console.warn(`Live API unavailable for ${req.url}; using the snapshot:`, err);
    }
  }
  const data = snapshot();
  return { data, source: "snapshot", latencyMs: data.computeMs ?? 1 };
}

export function fetchRecommendations(
  state: DraftSeriesState,
  targetTeamId: string,
  patchWindow: string,
  topK = 6,
  signal?: AbortSignal,
): Promise<ApiEnvelope<RecommendResponse>> {
  return liveOrSnapshot<RecommendResponse>(
    {
      url: "/api/draft/recommend",
      body: { state, targetTeamId, patchWindow, topK },
      requiredFields: ["recommendations", "winProb"],
      signal,
    },
    () => computeSnapshotRecommendations(state, targetTeamId, patchWindow, topK),
  );
}

export function fetchLolScouting(
  teamId: string,
  opponentId: string,
  side: "BLUE" | "RED" | "ALL",
  gameNumber: number | null,
  patchWindow: string,
  signal?: AbortSignal,
): Promise<ApiEnvelope<LolScoutingResponse>> {
  const params = new URLSearchParams({
    team_id: teamId,
    opponent_id: opponentId,
    side,
    patch_window: patchWindow,
  });
  if (gameNumber !== null) {
    params.set("game_number", String(gameNumber));
  }
  return liveOrSnapshot<LolScoutingResponse>(
    {
      url: `/api/scouting/lol?${params.toString()}`,
      requiredFields: ["champions", "playerComfort", "recentSeries"],
      signal,
    },
    () => getSnapshotLolScouting(teamId, opponentId, side, gameNumber, patchWindow),
  );
}

export function fetchValorantScouting(
  teamId: string,
  opponentId: string,
  mapName: string,
  signal?: AbortSignal,
): Promise<ApiEnvelope<ValorantScoutingResponse>> {
  const params = new URLSearchParams({
    team_id: teamId,
    opponent_id: opponentId,
    map_name: mapName,
  });
  return liveOrSnapshot<ValorantScoutingResponse>(
    {
      url: `/api/scouting/valorant?${params.toString()}`,
      requiredFields: ["mapStats", "operatorTendencies", "utilityEfficiency", "agentComps"],
      signal,
    },
    () => getSnapshotValorantScouting(teamId, opponentId, mapName),
  );
}

export function fetchSimulation(
  state: DraftSeriesState,
  patchWindow: string,
  iterations = 400,
  seed = 42,
  signal?: AbortSignal,
): Promise<ApiEnvelope<SimulateResponse>> {
  return liveOrSnapshot<SimulateResponse>(
    {
      url: "/api/draft/simulate",
      body: { state, patchWindow, iterations, seed },
      requiredFields: ["scoreDistribution", "roleStress"],
      signal,
    },
    () => computeSnapshotSimulation(state, iterations, seed),
  );
}

export function exportCoachBrief(
  state: DraftSeriesState,
  targetTeamId: string,
  patchWindow: string,
  title: "LOL" | "VALORANT",
  valorantMap: string,
  valorantOpponentId: string,
): Promise<ApiEnvelope<ExportBriefResponse>> {
  return liveOrSnapshot<ExportBriefResponse>(
    {
      url: "/api/export/brief",
      body: { state, targetTeamId, patchWindow, title, valorantMap, valorantOpponentId },
      requiredFields: ["payload"],
    },
    () => buildSnapshotBrief(state, targetTeamId, patchWindow, title, valorantMap, valorantOpponentId),
  );
}

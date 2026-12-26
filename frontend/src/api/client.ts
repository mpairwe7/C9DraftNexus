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

class HttpClientError extends Error {
  status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

function shouldFallbackToSnapshot(err: unknown): boolean {
  if (err instanceof HttpClientError) {
    return err.status === 404 || err.status === 405 || err.status >= 500;
  }
  return true;
}

async function fetchJsonWithTimeout<T>(url: string, init?: RequestInit): Promise<{ data: T; latencyMs: number }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const t0 = performance.now();
  try {
    const response = await fetch(`${API_BASE}${url}`, {
      ...init,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...init?.headers,
      },
    });
    if (!response.ok) {
      throw new HttpClientError(response.status);
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      throw new Error(`Expected JSON response, got '${contentType || "unknown"}'`);
    }
    const data = (await response.json()) as T;
    const headerMs = Number.parseFloat(response.headers.get("X-Process-Time-Ms") ?? "");
    const latencyMs = Number.isFinite(headerMs) ? headerMs : Math.round((performance.now() - t0) * 100) / 100;
    return { data, latencyMs };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchRecommendations(
  state: DraftSeriesState,
  targetTeamId: string,
  patchWindow: string,
  topK = 6,
): Promise<ApiEnvelope<RecommendResponse>> {
  try {
    const res = await fetchJsonWithTimeout<RecommendResponse>("/api/draft/recommend", {
      method: "POST",
      body: JSON.stringify({ state, targetTeamId, patchWindow, topK }),
    });
    return { data: res.data, source: "live", latencyMs: res.latencyMs };
  } catch (err) {
    if (!shouldFallbackToSnapshot(err)) throw err;
    const data = computeSnapshotRecommendations(state, targetTeamId, patchWindow, topK);
    return { data, source: "snapshot", latencyMs: data.computeMs };
  }
}

export async function fetchLolScouting(
  teamId: string,
  opponentId: string,
  side: "BLUE" | "RED" | "ALL",
  gameNumber: number | null,
  patchWindow: string,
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
  try {
    const res = await fetchJsonWithTimeout<LolScoutingResponse>(`/api/scouting/lol?${params.toString()}`);
    return { data: res.data, source: "live", latencyMs: res.latencyMs };
  } catch (err) {
    if (!shouldFallbackToSnapshot(err)) throw err;
    const data = getSnapshotLolScouting(teamId, opponentId, side, gameNumber, patchWindow);
    return { data, source: "snapshot", latencyMs: 1 };
  }
}

export async function fetchValorantScouting(
  teamId: string,
  opponentId: string,
  mapName: string,
): Promise<ApiEnvelope<ValorantScoutingResponse>> {
  const params = new URLSearchParams({
    team_id: teamId,
    opponent_id: opponentId,
    map_name: mapName,
  });
  try {
    const res = await fetchJsonWithTimeout<ValorantScoutingResponse>(`/api/scouting/valorant?${params.toString()}`);
    return { data: res.data, source: "live", latencyMs: res.latencyMs };
  } catch (err) {
    if (!shouldFallbackToSnapshot(err)) throw err;
    const data = getSnapshotValorantScouting(teamId, opponentId, mapName);
    return { data, source: "snapshot", latencyMs: 1 };
  }
}

export async function fetchSimulation(
  state: DraftSeriesState,
  patchWindow: string,
  iterations = 400,
  seed = 42,
): Promise<ApiEnvelope<SimulateResponse>> {
  try {
    const res = await fetchJsonWithTimeout<SimulateResponse>("/api/draft/simulate", {
      method: "POST",
      body: JSON.stringify({ state, patchWindow, iterations, seed }),
    });
    return { data: res.data, source: "live", latencyMs: res.latencyMs };
  } catch (err) {
    if (!shouldFallbackToSnapshot(err)) throw err;
    const data = computeSnapshotSimulation(state, iterations, seed);
    return { data, source: "snapshot", latencyMs: data.computeMs };
  }
}

export async function exportCoachBrief(
  state: DraftSeriesState,
  targetTeamId: string,
  patchWindow: string,
  title: "LOL" | "VALORANT",
  valorantMap: string,
  valorantOpponentId: string,
): Promise<ApiEnvelope<ExportBriefResponse>> {
  try {
    const res = await fetchJsonWithTimeout<ExportBriefResponse>("/api/export/brief", {
      method: "POST",
      body: JSON.stringify({ state, targetTeamId, patchWindow, title, valorantMap, valorantOpponentId }),
    });
    return { data: res.data, source: "live", latencyMs: res.latencyMs };
  } catch (err) {
    if (!shouldFallbackToSnapshot(err)) throw err;
    const data = buildSnapshotBrief(state, targetTeamId, patchWindow, title, valorantMap, valorantOpponentId);
    return { data, source: "snapshot", latencyMs: 1 };
  }
}

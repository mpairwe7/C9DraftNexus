import {
  assertSeriesInvariants,
  getCurrentGame,
  type DraftActionRecord,
  type DraftGameState,
  type DraftSeriesState,
  type FearlessLockoutEntry,
} from "@c9/draft-engine";
import { resolveApiBase } from "./config.ts";
import type {
  DraftSessionDetail,
  DraftSessionListResult,
  DraftSessionSummary,
  SaveDraftSessionInput,
  SessionFallbackReason,
  SessionStorageMode,
} from "./types.ts";

const API_BASE = resolveApiBase(import.meta.env.VITE_API_BASE_URL);
const REQUEST_TIMEOUT_MS = 9000;
const LOCAL_STORAGE_KEY = "c9-dn-saved-sessions";
const WORKSPACE_STORAGE_KEY = "c9-dn-workspace-id";
const WORKSPACE_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_LOCAL_SESSIONS = 25;
const ALLOWED_LOL_OPPONENTS = new Set(["TL", "FLY", "T1", "GENG"]);
const ALLOWED_PATCH_WINDOWS = new Set(["14.22-14.24", "14.24", "14.23", "14.22"]);

let memoryWorkspaceId: string | null = null;

class SessionHttpError extends Error {
  status: number;
  code: string | null;
  constructor(status: number, message: string, code: string | null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

class NonJsonResponseError extends Error {
  constructor() {
    super("Non-JSON response from sessions endpoint");
  }
}

class NetworkSessionError extends Error {
  constructor(message: string) {
    super(message);
  }
}

function generateId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // randomUUID needs a secure context, so it is missing when the app is opened over a LAN address.
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte, i) => {
    const versioned = i === 6 ? (byte & 0x0f) | 0x40 : i === 8 ? (byte & 0x3f) | 0x80 : byte;
    return versioned.toString(16).padStart(2, "0");
  }).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

export function getWorkspaceId(): string {
  try {
    const existing = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (existing && WORKSPACE_RE.test(existing) && existing !== "public-demo") {
      memoryWorkspaceId = existing;
      return existing;
    }
    const created = generateId();
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, created);
    memoryWorkspaceId = created;
    return created;
  } catch {
    if (!memoryWorkspaceId) {
      memoryWorkspaceId = generateId();
    }
    return memoryWorkspaceId;
  }
}

function shouldFallbackToLocal(err: unknown): boolean {
  if (err instanceof NonJsonResponseError || err instanceof NetworkSessionError) {
    return true;
  }
  if (err instanceof SessionHttpError) {
    return err.status === 405 || err.status === 503;
  }
  return false;
}

function fallbackReasonFor(err: unknown): SessionFallbackReason {
  if (err instanceof SessionHttpError && err.code === "database_unconfigured") {
    return "unconfigured";
  }
  return "unreachable";
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isActionRecord(value: unknown): value is DraftActionRecord {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.stepIndex === "number" &&
    Number.isInteger(value.stepIndex) &&
    (value.side === "BLUE" || value.side === "RED") &&
    typeof value.teamId === "string" &&
    (value.action === "BAN" || value.action === "PICK") &&
    typeof value.championId === "string"
  );
}

function isGameState(value: unknown): value is DraftGameState {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.gameNumber === "number" &&
    Number.isInteger(value.gameNumber) &&
    typeof value.blueTeamId === "string" &&
    typeof value.redTeamId === "string" &&
    (value.firstPickSide === undefined || value.firstPickSide === "BLUE" || value.firstPickSide === "RED") &&
    Array.isArray(value.actions) &&
    value.actions.every(isActionRecord) &&
    Array.isArray(value.blueBans) &&
    Array.isArray(value.redBans) &&
    Array.isArray(value.bluePicks) &&
    Array.isArray(value.redPicks) &&
    (value.winnerTeamId === null || typeof value.winnerTeamId === "string") &&
    typeof value.completed === "boolean"
  );
}

function isLockoutEntry(value: unknown): value is FearlessLockoutEntry {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.championId === "string" &&
    typeof value.gameNumber === "number" &&
    Number.isInteger(value.gameNumber) &&
    typeof value.pickedByTeamId === "string" &&
    (value.side === "BLUE" || value.side === "RED")
  );
}

export function isDraftSeriesStateShape(value: unknown): value is DraftSeriesState {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.seriesId === "string" &&
    value.format === "BO5" &&
    typeof value.teamAId === "string" &&
    typeof value.teamBId === "string" &&
    typeof value.teamAWins === "number" &&
    Number.isInteger(value.teamAWins) &&
    typeof value.teamBWins === "number" &&
    Number.isInteger(value.teamBWins) &&
    Array.isArray(value.games) &&
    value.games.length >= 1 &&
    value.games.length <= 5 &&
    value.games.every(isGameState) &&
    typeof value.currentGameIndex === "number" &&
    Number.isInteger(value.currentGameIndex) &&
    Array.isArray(value.fearlessLockouts) &&
    value.fearlessLockouts.every(isLockoutEntry) &&
    Array.isArray(value.championPool) &&
    value.championPool.every((c) => typeof c === "string") &&
    typeof value.completed === "boolean" &&
    (value.winnerTeamId === null || typeof value.winnerTeamId === "string")
  );
}

function isValidLocalSession(value: unknown): value is DraftSessionDetail {
  if (!isPlainObject(value)) return false;
  if (
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.opponentId !== "string" ||
    typeof value.patchWindow !== "string" ||
    typeof value.coachNotes !== "string" ||
    typeof value.gameNumber !== "number" ||
    typeof value.teamAWins !== "number" ||
    typeof value.teamBWins !== "number" ||
    typeof value.fearlessLockoutCount !== "number" ||
    typeof value.seriesCompleted !== "boolean" ||
    typeof value.createdAt !== "string" ||
    typeof value.updatedAt !== "string" ||
    !isDraftSeriesStateShape(value.state)
  ) {
    return false;
  }
  if (assertSeriesInvariants(value.state).length > 0) {
    return false;
  }
  const game = getCurrentGame(value.state);
  return (
    value.opponentId === value.state.teamBId &&
    value.gameNumber === game.gameNumber &&
    value.teamAWins === value.state.teamAWins &&
    value.teamBWins === value.state.teamBWins &&
    value.fearlessLockoutCount === value.state.fearlessLockouts.length &&
    value.seriesCompleted === value.state.completed
  );
}

function readLocalSessions(): DraftSessionDetail[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidLocalSession);
  } catch (err) {
    console.warn("Unable to read local draft sessions:", err);
    return [];
  }
}

function writeLocalSessions(items: DraftSessionDetail[]): void {
  window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
}

function toSummary(detail: DraftSessionDetail): DraftSessionSummary {
  return {
    id: detail.id,
    title: detail.title,
    opponentId: detail.opponentId,
    patchWindow: detail.patchWindow,
    coachNotes: detail.coachNotes,
    gameNumber: detail.gameNumber,
    teamAWins: detail.teamAWins,
    teamBWins: detail.teamBWins,
    fearlessLockoutCount: detail.fearlessLockoutCount,
    seriesCompleted: detail.seriesCompleted,
    readOnly: detail.readOnly,
    source: "local_browser",
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}

async function toHttpError(response: Response): Promise<SessionHttpError> {
  const fail = (message: string, code: string | null = null) =>
    new SessionHttpError(response.status, message, code);
  try {
    const data: unknown = await response.json();
    if (isPlainObject(data)) {
      const detail = data.detail;
      if (typeof detail === "string") return fail(detail);
      if (isPlainObject(detail) && typeof detail.message === "string") {
        return fail(detail.message, typeof detail.code === "string" ? detail.code : null);
      }
      if (Array.isArray(detail)) {
        const messages = detail
          .map((item) => (isPlainObject(item) && typeof item.msg === "string" ? item.msg : null))
          .filter((msg): msg is string => msg !== null);
        if (messages.length > 0) return fail(messages.join("; "));
      }
    }
  } catch (err) {
    console.warn("Failed to parse session API error body:", err);
  }
  return fail(`HTTP ${response.status}`);
}

async function requestJson<T>(
  path: string,
  init?: Omit<RequestInit, "headers"> & { idempotencyKey?: string },
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const headers: Record<string, string> = {
    "X-Workspace-Id": getWorkspaceId(),
  };
  if (init?.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (init?.idempotencyKey !== undefined) {
    headers["Idempotency-Key"] = init.idempotencyKey;
  }
  try {
    let response: Response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        ...init,
        signal: controller.signal,
        headers,
      });
    } catch (err) {
      throw new NetworkSessionError(
        err instanceof Error ? err.message : "Sessions API unreachable.",
      );
    }
    if (!response.ok) {
      throw await toHttpError(response);
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      throw new NonJsonResponseError();
    }
    try {
      return (await response.json()) as T;
    } catch (err) {
      throw new NetworkSessionError(err instanceof Error ? err.message : "Sessions API reply was cut off.");
    }
  } finally {
    window.clearTimeout(timer);
  }
}

/** A save can commit after the client gave up and kept its own copy under the same id. */
function dropLocalCopiesOf(remote: readonly DraftSessionSummary[]): DraftSessionDetail[] {
  const local = readLocalSessions();
  const remoteIds = new Set(remote.map((s) => s.id));
  const unsynced = local.filter((s) => !remoteIds.has(s.id));
  if (unsynced.length < local.length) {
    try {
      writeLocalSessions(unsynced);
    } catch (err) {
      console.warn("Unable to update saved drafts in browser storage:", err);
    }
  }
  return unsynced;
}

export async function listDraftSessions(): Promise<DraftSessionListResult> {
  try {
    const data = await requestJson<{ sessions: DraftSessionSummary[]; storage: "neon_postgres" }>(
      "/api/sessions",
    );
    const remoteSummaries = data.sessions.map((session) => ({
      ...session,
      source: "neon_postgres" as const,
    }));
    const merged = [...dropLocalCopiesOf(remoteSummaries).map(toSummary), ...remoteSummaries];
    merged.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { sessions: merged, storage: data.storage };
  } catch (err) {
    if (!shouldFallbackToLocal(err)) throw err;
    return {
      sessions: readLocalSessions().map(toSummary),
      storage: "local_browser",
      fallbackReason: fallbackReasonFor(err),
    };
  }
}

export async function getDraftSession(
  id: string,
  source?: "neon_postgres" | "local_browser",
): Promise<{ session: DraftSessionDetail; storage: SessionStorageMode }> {
  if (source === "local_browser") {
    const hit = readLocalSessions().find((item) => item.id === id);
    if (!hit) {
      throw new Error("Saved draft session was not found.");
    }
    return { session: { ...hit, source: "local_browser" }, storage: "local_browser" };
  }
  try {
    const session = await requestJson<DraftSessionDetail>(`/api/sessions/${encodeURIComponent(id)}`);
    return { session: { ...session, source: "neon_postgres" }, storage: "neon_postgres" };
  } catch (err) {
    if (!shouldFallbackToLocal(err)) throw err;
    const hit = readLocalSessions().find((item) => item.id === id);
    if (!hit) {
      throw new Error("Saved draft session was not found.");
    }
    return { session: { ...hit, source: "local_browser" }, storage: "local_browser" };
  }
}

/** Keys of saves the server has not confirmed, by workspace and body. Saving the same draft again reuses its key. */
const unconfirmedSaves = new Map<string, string>();

export async function saveDraftSession(
  input: SaveDraftSessionInput,
): Promise<{
  session: DraftSessionDetail;
  storage: SessionStorageMode;
  fallbackReason?: SessionFallbackReason;
}> {
  const body = JSON.stringify(input);
  const request = `${getWorkspaceId()} ${body}`;
  const id = unconfirmedSaves.get(request) ?? generateId();
  unconfirmedSaves.set(request, id);
  try {
    const session = await requestJson<DraftSessionDetail>("/api/sessions", {
      method: "POST",
      idempotencyKey: id,
      body,
    });
    unconfirmedSaves.delete(request);
    return { session, storage: "neon_postgres" };
  } catch (err) {
    if (err instanceof SessionHttpError && err.status < 500) unconfirmedSaves.delete(request);
    if (!shouldFallbackToLocal(err)) throw err;
    const title = input.title.trim();
    const patchWindow = input.patchWindow.trim();
    const coachNotes = input.coachNotes.trim();
    if (!title || title.length > 120) {
      throw new Error("Title must be 1 to 120 characters.");
    }
    if (!patchWindow || patchWindow.length > 32) {
      throw new Error("Patch window must be 1 to 32 characters.");
    }
    if (!ALLOWED_PATCH_WINDOWS.has(patchWindow)) {
      throw new Error(`Unsupported patch window "${patchWindow}".`);
    }
    if (coachNotes.length > 2000) {
      throw new Error("Coach notes must be 2000 characters or fewer.");
    }
    if (!isDraftSeriesStateShape(input.state)) {
      throw new Error("Invalid Fearless draft state payload.");
    }
    if (input.state.teamAId !== "CLOUD9") {
      throw new Error(`Unsupported teamAId "${input.state.teamAId}".`);
    }
    if (!ALLOWED_LOL_OPPONENTS.has(input.state.teamBId)) {
      throw new Error(`Unsupported opponent "${input.state.teamBId}".`);
    }
    const violations = assertSeriesInvariants(input.state);
    if (violations.length > 0) {
      throw new Error(`Invalid Fearless draft state: ${violations[0]}`);
    }
    const game = getCurrentGame(input.state);
    const now = new Date().toISOString();
    const existing = readLocalSessions().filter((item) => item.id !== id);
    if (existing.length >= MAX_LOCAL_SESSIONS) {
      throw new Error(
        `Local browser draft limit reached (${MAX_LOCAL_SESSIONS} max). Delete an older local draft before saving.`,
      );
    }
    const detail: DraftSessionDetail = {
      id,
      title,
      opponentId: input.state.teamBId,
      patchWindow,
      coachNotes,
      gameNumber: game.gameNumber,
      teamAWins: input.state.teamAWins,
      teamBWins: input.state.teamBWins,
      fearlessLockoutCount: input.state.fearlessLockouts.length,
      seriesCompleted: input.state.completed,
      readOnly: false,
      source: "local_browser",
      createdAt: now,
      updatedAt: now,
      state: input.state,
    };
    const next = [detail, ...existing];
    try {
      writeLocalSessions(next);
    } catch (storageErr) {
      throw new Error(
        storageErr instanceof Error && storageErr.name === "QuotaExceededError"
          ? "Browser storage quota exceeded. Delete older saved drafts and retry."
          : "Unable to persist saved draft in browser storage.",
      );
    }
    return {
      session: detail,
      storage: "local_browser",
      fallbackReason: fallbackReasonFor(err),
    };
  }
}

export async function deleteDraftSession(
  id: string,
  source?: "neon_postgres" | "local_browser",
): Promise<{
  deleted: boolean;
  storage: SessionStorageMode;
  fallbackReason?: SessionFallbackReason;
}> {
  if (source === "local_browser") {
    const existing = readLocalSessions();
    const filtered = existing.filter((item) => item.id !== id);
    try {
      writeLocalSessions(filtered);
    } catch {
      throw new Error("Unable to update saved drafts in browser storage.");
    }
    return {
      deleted: filtered.length < existing.length,
      storage: "local_browser",
    };
  }
  try {
    const res = await requestJson<{ deleted: boolean; id: string }>(
      `/api/sessions/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    return { deleted: res.deleted, storage: "neon_postgres" };
  } catch (err) {
    if (!shouldFallbackToLocal(err)) throw err;
    const existing = readLocalSessions();
    const filtered = existing.filter((item) => item.id !== id);
    try {
      writeLocalSessions(filtered);
    } catch {
      throw new Error("Unable to update saved drafts in browser storage.");
    }
    return {
      deleted: filtered.length < existing.length,
      storage: "local_browser",
      fallbackReason: fallbackReasonFor(err),
    };
  }
}

import {
  assertSeriesInvariants,
  getCurrentGame,
  type DraftActionRecord,
  type DraftGameState,
  type DraftSeriesState,
  type FearlessLockoutEntry,
  type Side,
} from "@c9/draft-engine";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { SCHEMA_INDEX_SQL, SCHEMA_TABLE_SQL } from "./schema.ts";

export type SqlRow = Record<string, unknown>;
export interface SqlQuery {
  text: string;
  values: unknown[];
}
export type SqlBatchRunner = (queries: readonly SqlQuery[]) => Promise<SqlRow[][]>;

export interface DraftSessionSummary {
  id: string;
  title: string;
  opponentId: string;
  patchWindow: string;
  coachNotes: string;
  gameNumber: number;
  teamAWins: number;
  teamBWins: number;
  fearlessLockoutCount: number;
  seriesCompleted: boolean;
  readOnly: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DraftSessionDetail extends DraftSessionSummary {
  state: DraftSeriesState;
}

export const PUBLIC_DEMO_WORKSPACE = "public-demo";
export const MAX_SESSIONS_PER_WORKSPACE = 50;
export const MAX_BODY_BYTES = 131_072;

const ALLOWED_LOL_OPPONENTS = new Set(["TL", "FLY", "T1", "GENG"]);
const ALLOWED_PATCH_WINDOWS = new Set(["14.22-14.24", "14.24", "14.23", "14.22"]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const WORKSPACE_RE = /^[A-Za-z0-9_-]{8,64}$/;
const DIGITS_RE = /^\d+$/;
const STATEMENT_TIMEOUT_QUERY: SqlQuery = {
  text: "SET LOCAL statement_timeout = 5000",
  values: [],
};

const BODY_KEYS = new Set(["title", "coachNotes", "patchWindow", "state"]);
const SERIES_KEYS = new Set([
  "seriesId",
  "format",
  "teamAId",
  "teamBId",
  "teamAWins",
  "teamBWins",
  "games",
  "currentGameIndex",
  "fearlessLockouts",
  "championPool",
  "completed",
  "winnerTeamId",
]);
const GAME_KEYS = new Set([
  "gameNumber",
  "blueTeamId",
  "redTeamId",
  "firstPickSide",
  "actions",
  "blueBans",
  "redBans",
  "bluePicks",
  "redPicks",
  "winnerTeamId",
  "completed",
]);
const ACTION_KEYS = new Set(["stepIndex", "side", "teamId", "action", "championId"]);
const LOCKOUT_KEYS = new Set(["championId", "gameNumber", "pickedByTeamId", "side"]);

function logDbError(context: string, err: unknown): void {
  const name = err instanceof Error ? err.name : "UnknownError";
  const pgCode =
    err && typeof err === "object" && "code" in err && typeof err.code === "string"
      ? err.code
      : "none";
  console.error(`${context} failed (${name}, code=${pgCode})`);
}

/** SQLSTATE classes for connection loss, exhausted resources, operator intervention and system errors. */
const UNAVAILABLE_SQLSTATE_RE = /^(08|53|57|58)/;

function isDatabaseUnavailable(err: unknown): boolean {
  if (!(err instanceof Error) || err.name !== "NeonDbError") return false;
  const code = "code" in err ? err.code : undefined;
  // The Neon driver sets no SQLSTATE when the request never reached Postgres.
  return typeof code !== "string" || UNAVAILABLE_SQLSTATE_RE.test(code);
}

function databaseError(c: Context, context: string, err: unknown, message: string) {
  logDbError(context, err);
  return isDatabaseUnavailable(err)
    ? c.json({ detail: { message: "Database temporarily unavailable." } }, 503)
    : c.json({ detail: { message } }, 500);
}

function databaseUnconfigured(c: Context) {
  return c.json(
    { detail: { code: "database_unconfigured", message: "Neon PostgreSQL is not configured." } },
    503,
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOnlyKeys(obj: Record<string, unknown>, allowed: Set<string>): boolean {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) return false;
  }
  return true;
}

function isBoundedString(value: unknown, min: number, max: number): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\u0000") &&
    value.length >= min &&
    value.length <= max
  );
}

function isBoundedInt(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isStringArray(value: unknown, min: number, max: number, itemMax: number): value is string[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) return false;
  return value.every((item) => isBoundedString(item, 1, itemMax));
}

function isOptionalSide(value: unknown): value is Side | undefined {
  return value === undefined || value === "BLUE" || value === "RED";
}

function isActionRecord(value: unknown): value is DraftActionRecord {
  if (!isPlainObject(value) || !hasOnlyKeys(value, ACTION_KEYS)) return false;
  return (
    isBoundedInt(value.stepIndex, 0, 19) &&
    (value.side === "BLUE" || value.side === "RED") &&
    isBoundedString(value.teamId, 1, 32) &&
    (value.action === "BAN" || value.action === "PICK") &&
    isBoundedString(value.championId, 1, 64)
  );
}

function isGameState(value: unknown): value is DraftGameState {
  if (!isPlainObject(value) || !hasOnlyKeys(value, GAME_KEYS)) return false;
  if (
    !isBoundedInt(value.gameNumber, 1, 5) ||
    !isBoundedString(value.blueTeamId, 1, 32) ||
    !isBoundedString(value.redTeamId, 1, 32) ||
    !isOptionalSide(value.firstPickSide) ||
    !Array.isArray(value.actions) ||
    value.actions.length > 20 ||
    !value.actions.every(isActionRecord) ||
    !isStringArray(value.blueBans, 0, 5, 64) ||
    !isStringArray(value.redBans, 0, 5, 64) ||
    !isStringArray(value.bluePicks, 0, 5, 64) ||
    !isStringArray(value.redPicks, 0, 5, 64) ||
    typeof value.completed !== "boolean"
  ) {
    return false;
  }
  return value.winnerTeamId === null || isBoundedString(value.winnerTeamId, 1, 32);
}

function isLockoutEntry(value: unknown): value is FearlessLockoutEntry {
  if (!isPlainObject(value) || !hasOnlyKeys(value, LOCKOUT_KEYS)) return false;
  return (
    isBoundedString(value.championId, 1, 64) &&
    isBoundedInt(value.gameNumber, 1, 5) &&
    isBoundedString(value.pickedByTeamId, 1, 32) &&
    (value.side === "BLUE" || value.side === "RED")
  );
}

function isSeriesState(value: unknown): value is DraftSeriesState {
  if (!isPlainObject(value) || !hasOnlyKeys(value, SERIES_KEYS)) return false;
  if (
    !isBoundedString(value.seriesId, 1, 120) ||
    value.format !== "BO5" ||
    !isBoundedString(value.teamAId, 1, 32) ||
    !isBoundedString(value.teamBId, 1, 32) ||
    value.teamAId === value.teamBId ||
    !isBoundedInt(value.teamAWins, 0, 3) ||
    !isBoundedInt(value.teamBWins, 0, 3) ||
    !Array.isArray(value.games) ||
    value.games.length < 1 ||
    value.games.length > 5 ||
    !value.games.every(isGameState) ||
    !isBoundedInt(value.currentGameIndex, 0, 4) ||
    !Array.isArray(value.fearlessLockouts) ||
    value.fearlessLockouts.length > 50 ||
    !value.fearlessLockouts.every(isLockoutEntry) ||
    !isStringArray(value.championPool, 1, 300, 64) ||
    typeof value.completed !== "boolean"
  ) {
    return false;
  }
  return value.winnerTeamId === null || isBoundedString(value.winnerTeamId, 1, 32);
}

class SessionIntegrityError extends Error {}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function toInt(value: unknown): number {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  throw new SessionIntegrityError("Expected integer database column.");
}

function toSummary(row: SqlRow): DraftSessionSummary {
  return {
    id: String(row.id).toLowerCase(),
    title: String(row.title),
    opponentId: String(row.opponent_id),
    patchWindow: String(row.patch_window),
    coachNotes: String(row.coach_notes),
    gameNumber: toInt(row.game_number),
    teamAWins: toInt(row.team_a_wins),
    teamBWins: toInt(row.team_b_wins),
    fearlessLockoutCount: toInt(row.fearless_lockout_count),
    seriesCompleted: Boolean(row.series_completed),
    readOnly: String(row.workspace_id) === PUBLIC_DEMO_WORKSPACE,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function toDetail(row: SqlRow): DraftSessionDetail {
  const summary = toSummary(row);
  let parsed: unknown;
  try {
    parsed = typeof row.state_json === "string" ? JSON.parse(row.state_json) : row.state_json;
  } catch {
    throw new SessionIntegrityError("Stored state_json is not valid JSON.");
  }
  if (!isSeriesState(parsed)) {
    throw new SessionIntegrityError("Stored state_json failed schema validation.");
  }
  const violations = assertSeriesInvariants(parsed);
  if (violations.length > 0) {
    throw new SessionIntegrityError("Stored draft session failed Fearless validation.");
  }
  const game = getCurrentGame(parsed);
  if (
    summary.opponentId !== parsed.teamBId ||
    summary.gameNumber !== game.gameNumber ||
    summary.teamAWins !== parsed.teamAWins ||
    summary.teamBWins !== parsed.teamBWins ||
    summary.fearlessLockoutCount !== parsed.fearlessLockouts.length ||
    summary.seriesCompleted !== parsed.completed
  ) {
    throw new SessionIntegrityError("Stored summary columns disagree with state_json.");
  }
  return {
    ...summary,
    state: parsed,
  };
}

async function runSchema(runBatch: SqlBatchRunner): Promise<void> {
  const [, existing] = await runBatch([
    STATEMENT_TIMEOUT_QUERY,
    { text: "SELECT to_regclass('public.draft_sessions') AS tbl", values: [] },
  ]);
  if (existing?.[0]?.tbl) {
    return;
  }
  await runBatch([
    STATEMENT_TIMEOUT_QUERY,
    { text: "SELECT pg_advisory_xact_lock(729001)", values: [] },
    { text: SCHEMA_TABLE_SQL, values: [] },
    { text: SCHEMA_INDEX_SQL, values: [] },
  ]);
}

function resolveReadWorkspace(raw: string | undefined): string | null {
  if (raw === undefined || raw.trim().length === 0) {
    return PUBLIC_DEMO_WORKSPACE;
  }
  const cleaned = raw.trim();
  return WORKSPACE_RE.test(cleaned) ? cleaned : null;
}

function resolveWriteWorkspace(raw: string | undefined): string | null {
  const cleaned = raw?.trim() ?? "";
  if (!WORKSPACE_RE.test(cleaned) || cleaned === PUBLIC_DEMO_WORKSPACE) {
    return null;
  }
  return cleaned;
}

export function createSessionsApp(getRunner: () => SqlBatchRunner | null) {
  const app = new Hono().basePath("/api/sessions");
  app.use(
    "*",
    cors({
      origin: "*",
      allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "X-Workspace-Id", "Idempotency-Key"],
    }),
  );
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    await next();
  });

  let schemaPromise: Promise<void> | null = null;

  async function ensureSchema(runBatch: SqlBatchRunner): Promise<void> {
    if (!schemaPromise) {
      schemaPromise = runSchema(runBatch).catch((err) => {
        schemaPromise = null;
        throw err;
      });
    }
    await schemaPromise;
  }

  app.get("/health", (c) => {
    const runBatch = getRunner();
    return c.json({
      status: "ok",
      databaseConfigured: runBatch !== null,
      provider: runBatch !== null ? "neon_postgres" : "none",
    });
  });

  app.get("/", async (c) => {
    const runBatch = getRunner();
    if (!runBatch) {
      return databaseUnconfigured(c);
    }
    const workspaceId = resolveReadWorkspace(c.req.header("X-Workspace-Id"));
    if (!workspaceId) {
      return c.json({ detail: { message: "Invalid X-Workspace-Id header." } }, 400);
    }
    const rawLimit = c.req.query("limit");
    let limit = 25;
    if (rawLimit !== undefined) {
      if (!DIGITS_RE.test(rawLimit)) {
        return c.json(
          { detail: { message: "limit must be an integer between 1 and 50." } },
          400,
        );
      }
      const significant = rawLimit.replace(/^0+/, "");
      if (!significant || significant.length > 2) {
        return c.json(
          { detail: { message: "limit must be an integer between 1 and 50." } },
          400,
        );
      }
      limit = Number.parseInt(significant, 10);
      if (limit < 1 || limit > 50) {
        return c.json(
          { detail: { message: "limit must be an integer between 1 and 50." } },
          400,
        );
      }
    }
    try {
      await ensureSchema(runBatch);
      const [, rows = []] = await runBatch([
        STATEMENT_TIMEOUT_QUERY,
        {
          text: `
            SELECT id, workspace_id, title, opponent_id, patch_window, coach_notes,
                   game_number, team_a_wins, team_b_wins, fearless_lockout_count,
                   series_completed, created_at, updated_at
            FROM draft_sessions
            WHERE workspace_id IN ($1, $2)
            ORDER BY updated_at DESC, id DESC
            LIMIT $3
          `,
          values: [workspaceId, PUBLIC_DEMO_WORKSPACE, limit],
        },
      ]);
      return c.json({
        sessions: rows.map(toSummary),
        storage: "neon_postgres",
      });
    } catch (err) {
      return databaseError(c, "GET /api/sessions", err, "Database query failed.");
    }
  });

  app.get("/:id", async (c) => {
    const runBatch = getRunner();
    if (!runBatch) {
      return databaseUnconfigured(c);
    }
    const workspaceId = resolveReadWorkspace(c.req.header("X-Workspace-Id"));
    if (!workspaceId) {
      return c.json({ detail: { message: "Invalid X-Workspace-Id header." } }, 400);
    }
    const id = c.req.param("id");
    if (!UUID_RE.test(id)) {
      return c.json({ detail: { message: "Invalid session UUID." } }, 400);
    }
    try {
      await ensureSchema(runBatch);
      const [, rows = []] = await runBatch([
        STATEMENT_TIMEOUT_QUERY,
        {
          text: `
            SELECT id, workspace_id, title, opponent_id, patch_window, coach_notes,
                   game_number, team_a_wins, team_b_wins, fearless_lockout_count,
                   series_completed, state_json, created_at, updated_at
            FROM draft_sessions
            WHERE id = $1::uuid
              AND workspace_id IN ($2, $3)
          `,
          values: [id, workspaceId, PUBLIC_DEMO_WORKSPACE],
        },
      ]);
      const row = rows[0];
      if (!row) {
        return c.json({ detail: { message: "Draft session not found." } }, 404);
      }
      return c.json(toDetail(row));
    } catch (err) {
      if (err instanceof SessionIntegrityError) {
        logDbError("GET /api/sessions/:id integrity", err);
        return c.json(
          { detail: { message: "Stored draft session failed integrity validation." } },
          500,
        );
      }
      return databaseError(c, "GET /api/sessions/:id", err, "Database query failed.");
    }
  });

  const limitBody = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json({ detail: { message: "Request body exceeds 128 KB limit." } }, 413),
  });

  app.post("/", limitBody, async (c) => {
    const runBatch = getRunner();
    if (!runBatch) {
      return databaseUnconfigured(c);
    }
    const workspaceId = resolveWriteWorkspace(c.req.header("X-Workspace-Id"));
    if (!workspaceId) {
      return c.json(
        { detail: { message: "Valid X-Workspace-Id header is required." } },
        400,
      );
    }

    const id = c.req.header("Idempotency-Key") ?? crypto.randomUUID();
    if (!UUID_RE.test(id)) {
      return c.json({ detail: { message: "Idempotency-Key must be a lowercase UUID." } }, 400);
    }

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await c.req.json();
      if (!isPlainObject(parsed)) {
        return c.json({ detail: { message: "Request body must be a JSON object." } }, 400);
      }
      if (!hasOnlyKeys(parsed, BODY_KEYS)) {
        return c.json({ detail: { message: "Request body contains unknown fields." } }, 400);
      }
      body = parsed;
    } catch {
      return c.json({ detail: { message: "Invalid JSON payload." } }, 400);
    }

    if (typeof body.title !== "string" || body.title.includes("\u0000")) {
      return c.json({ detail: { message: "Title must be a valid string." } }, 400);
    }
    const title = body.title.trim();
    if (!title || title.length > 120) {
      return c.json({ detail: { message: "Title must be 1 to 120 characters." } }, 400);
    }

    let coachNotes = "";
    if (body.coachNotes !== undefined) {
      if (typeof body.coachNotes !== "string" || body.coachNotes.includes("\u0000")) {
        return c.json({ detail: { message: "Coach notes must be a valid string." } }, 400);
      }
      coachNotes = body.coachNotes.trim();
      if (coachNotes.length > 2000) {
        return c.json({ detail: { message: "Coach notes must be 2000 characters or fewer." } }, 400);
      }
    }

    let patchWindow = "14.22-14.24";
    if (body.patchWindow !== undefined) {
      if (typeof body.patchWindow !== "string" || body.patchWindow.includes("\u0000")) {
        return c.json({ detail: { message: "Patch window must be a valid string." } }, 400);
      }
      patchWindow = body.patchWindow.trim();
      if (!patchWindow || patchWindow.length > 32) {
        return c.json({ detail: { message: "Patch window must be 1 to 32 characters." } }, 400);
      }
    }

    if (!isSeriesState(body.state)) {
      return c.json({ detail: { message: "Invalid Fearless draft state payload." } }, 400);
    }
    if (body.state.teamAId !== "CLOUD9") {
      return c.json(
        { detail: { message: `Unsupported teamAId '${body.state.teamAId}'.` } },
        400,
      );
    }
    if (!ALLOWED_LOL_OPPONENTS.has(body.state.teamBId)) {
      return c.json(
        { detail: { message: `Unsupported opponent '${body.state.teamBId}'.` } },
        400,
      );
    }
    if (!ALLOWED_PATCH_WINDOWS.has(patchWindow)) {
      return c.json(
        { detail: { message: `Unsupported patchWindow '${patchWindow}'.` } },
        400,
      );
    }

    let violations: readonly string[];
    try {
      violations = assertSeriesInvariants(body.state);
    } catch {
      return c.json({ detail: { message: "Invalid Fearless draft state payload." } }, 400);
    }
    if (violations.length > 0) {
      return c.json(
        { detail: { message: "Invalid Fearless draft state", violations } },
        400,
      );
    }

    const game = getCurrentGame(body.state);
    const stateJson = JSON.stringify(body.state);
    try {
      await ensureSchema(runBatch);
      const [, , , savedRows = []] = await runBatch([
        STATEMENT_TIMEOUT_QUERY,
        { text: "SELECT pg_advisory_xact_lock(hashtext($1))", values: [workspaceId] },
        {
          text: `
            INSERT INTO draft_sessions (
              id, workspace_id, title, opponent_id, patch_window, coach_notes,
              game_number, team_a_wins, team_b_wins, fearless_lockout_count,
              series_completed, state_json
            )
            SELECT
              $1::uuid,
              $2,
              $3,
              $4,
              $5,
              $6,
              $7,
              $8,
              $9,
              $10,
              $11,
              $12::jsonb
            WHERE (
              SELECT COUNT(*) FROM draft_sessions WHERE workspace_id = $2
            ) < $13
            ON CONFLICT (id) DO NOTHING
          `,
          values: [
            id,
            workspaceId,
            title,
            body.state.teamBId,
            patchWindow,
            coachNotes,
            game.gameNumber,
            body.state.teamAWins,
            body.state.teamBWins,
            body.state.fearlessLockouts.length,
            body.state.completed,
            stateJson,
            MAX_SESSIONS_PER_WORKSPACE,
          ],
        },
        {
          text: `
            SELECT id, workspace_id, title, opponent_id, patch_window, coach_notes,
                   game_number, team_a_wins, team_b_wins, fearless_lockout_count,
                   series_completed, state_json, created_at, updated_at,
                   (workspace_id = $2 AND title = $3 AND patch_window = $4
                     AND coach_notes = $5 AND state_json = $6::jsonb) AS same_request
            FROM draft_sessions
            WHERE id = $1::uuid
          `,
          values: [id, workspaceId, title, patchWindow, coachNotes, stateJson],
        },
      ]);
      const row = savedRows[0];
      if (!row) {
        return c.json(
          { detail: { message: "Workspace session limit reached (50 max)." } },
          429,
        );
      }
      if (!row.same_request) {
        return c.json(
          { detail: { message: "Idempotency-Key was already used for a different draft." } },
          422,
        );
      }
      return c.json(toDetail(row), 201);
    } catch (err) {
      return databaseError(c, "POST /api/sessions", err, "Database write failed.");
    }
  });

  app.delete("/:id", async (c) => {
    const runBatch = getRunner();
    if (!runBatch) {
      return databaseUnconfigured(c);
    }
    const workspaceId = resolveWriteWorkspace(c.req.header("X-Workspace-Id"));
    if (!workspaceId) {
      return c.json(
        { detail: { message: "Valid X-Workspace-Id header is required." } },
        400,
      );
    }
    const id = c.req.param("id");
    if (!UUID_RE.test(id)) {
      return c.json({ detail: { message: "Invalid session UUID." } }, 400);
    }
    try {
      await ensureSchema(runBatch);
      const [, found = [], deletedRows = []] = await runBatch([
        STATEMENT_TIMEOUT_QUERY,
        {
          text: "SELECT workspace_id FROM draft_sessions WHERE id = $1::uuid",
          values: [id],
        },
        {
          text: `
            DELETE FROM draft_sessions
            WHERE id = $1::uuid AND workspace_id = $2
            RETURNING id
          `,
          values: [id, workspaceId],
        },
      ]);
      const ownerRow = found[0];
      if (!ownerRow) {
        return c.json({ detail: { message: "Draft session not found." } }, 404);
      }
      const owner = String(ownerRow.workspace_id);
      if (owner === PUBLIC_DEMO_WORKSPACE) {
        return c.json({ detail: { message: "Demo showcase session is read-only." } }, 403);
      }
      if (owner !== workspaceId || deletedRows.length === 0) {
        return c.json({ detail: { message: "Draft session not found." } }, 404);
      }
      return c.json({ deleted: true, id });
    } catch (err) {
      return databaseError(c, "DELETE /api/sessions/:id", err, "Database delete failed.");
    }
  });

  return app;
}

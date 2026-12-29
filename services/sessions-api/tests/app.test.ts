import { applyDraftAction, createSeries, setFirstPickSide, type DraftSeriesState } from "@c9/draft-engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PUBLIC_DEMO_WORKSPACE,
  createSessionsApp,
  type SqlBatchRunner,
  type SqlRow,
} from "../src/app.ts";

const WS_A = "workspace-alpha-01";
const WS_B = "workspace-bravo-02";
const DEMO_ID = "00000000-0000-4000-8000-00000000c901";

function makeSampleState(): DraftSeriesState {
  const pool = Array.from({ length: 60 }, (_, i) => `Champ${i + 1}`);
  const created = createSeries({
    seriesId: "test-c9-tl",
    teamAId: "CLOUD9",
    teamBId: "TL",
    blueTeamId: "CLOUD9",
    championPool: pool,
  });
  if (!created.ok) throw new Error(created.error.message);
  const next = applyDraftAction(created.value, "Champ1");
  if (!next.ok) throw new Error(next.error.message);
  return next.value;
}

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
}, 60_000);
afterAll(() => db.close());

async function makePostgresRunner(seed: DraftSeriesState) {
  await db.exec("DROP TABLE IF EXISTS draft_sessions");
  const executed: string[] = [];
  const runBatch: SqlBatchRunner = (queries) =>
    db.transaction(async (tx) => {
      const results: SqlRow[][] = [];
      for (const q of queries) {
        executed.push(q.text);
        results.push((await tx.query<SqlRow>(q.text, q.values)).rows);
      }
      return results;
    });
  const count = (prefix: string) => executed.filter((text) => text.trim().startsWith(prefix)).length;

  await createSessionsApp(() => runBatch).request("/api/sessions");
  await db.query(
    `INSERT INTO draft_sessions (id, workspace_id, title, opponent_id, patch_window, game_number,
       team_a_wins, team_b_wins, fearless_lockout_count, series_completed, state_json)
     VALUES ($1, $2, 'Showcase', $3, '14.22-14.24', 1, 0, 0, 0, false, $4)`,
    [DEMO_ID, PUBLIC_DEMO_WORKSPACE, seed.teamBId, JSON.stringify(seed)],
  );
  executed.length = 0;
  return { runBatch, count };
}

async function fillWorkspace(workspaceId: string, rows: number): Promise<void> {
  await db.query(
    `INSERT INTO draft_sessions (id, workspace_id, title, opponent_id, patch_window, game_number,
       team_a_wins, team_b_wins, fearless_lockout_count, series_completed, state_json)
     SELECT gen_random_uuid(), $1, 'Filler', 'TL', '14.24', 1, 0, 0, 0, false, '{}'
     FROM generate_series(1, $2)`,
    [workspaceId, rows],
  );
}

function saveRequest(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Workspace-Id": WS_A, ...headers },
    body: JSON.stringify(body),
  };
}

describe("@c9/sessions-api", () => {
  it("handles health, transactional timeouts/locks, workspace-scoped CRUD, strict validation, integrity checks, and quotas", async () => {
    const state = makeSampleState();
    const { runBatch, count } = await makePostgresRunner(state);
    const app = createSessionsApp(() => runBatch);

    const health = await app.request("/api/sessions/health");
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({
      status: "ok",
      databaseConfigured: true,
      provider: "neon_postgres",
    });

    expect((await app.request("/api/sessions?limit=0")).status).toBe(400);
    expect((await app.request("/api/sessions?limit=51")).status).toBe(400);
    expect((await app.request("/api/sessions?limit=10abc")).status).toBe(400);
    expect((await app.request(`/api/sessions?limit=${"9".repeat(5000)}`)).status).toBe(400);
    expect((await app.request("/api/sessions", { headers: { "X-Workspace-Id": "bad" } })).status).toBe(400);

    expect(
      (
        await app.request("/api/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: "No WS", state }),
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await app.request("/api/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Workspace-Id": PUBLIC_DEMO_WORKSPACE },
          body: JSON.stringify({ title: "Demo WS", state }),
        })
      ).status,
    ).toBe(400);

    const createRes = await app.request("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Workspace-Id": WS_A },
      body: JSON.stringify({
        title: "  C9 vs TL Prep  ",
        coachNotes: "Target blue side ban 1",
        patchWindow: "14.22-14.24",
        state,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      id: string;
      title: string;
      opponentId: string;
      gameNumber: number;
      readOnly: boolean;
    };
    expect(created.title).toBe("C9 vs TL Prep");
    expect(created.opponentId).toBe("TL");
    expect(created.gameNumber).toBe(1);
    expect(created.readOnly).toBe(false);
    expect(count("CREATE")).toBe(0);
    expect(count("SELECT pg_advisory_xact_lock(hashtext")).toBe(1);
    expect(count("SET LOCAL statement_timeout")).toBeGreaterThanOrEqual(2);

    const listA = (await (
      await app.request("/api/sessions", { headers: { "X-Workspace-Id": WS_A } })
    ).json()) as { sessions: Array<{ id: string; readOnly: boolean }>; storage: string };
    expect(listA.storage).toBe("neon_postgres");
    expect(listA.sessions).toHaveLength(2);
    expect(listA.sessions.some((s) => s.id === DEMO_ID && s.readOnly)).toBe(true);

    const listB = (await (
      await app.request("/api/sessions", { headers: { "X-Workspace-Id": WS_B } })
    ).json()) as { sessions: Array<{ id: string }> };
    expect(listB.sessions.map((s) => s.id)).toEqual([DEMO_ID]);

    expect((await app.request(`/api/sessions/${created.id}`, { headers: { "X-Workspace-Id": WS_A } })).status).toBe(200);
    expect((await app.request(`/api/sessions/${created.id.toUpperCase()}`, { headers: { "X-Workspace-Id": WS_A } })).status).toBe(400);
    expect((await app.request(`/api/sessions/${created.id}`, { headers: { "X-Workspace-Id": WS_B } })).status).toBe(404);
    expect((await app.request(`/api/sessions/${created.id}`, { method: "DELETE", headers: { "X-Workspace-Id": WS_B } })).status).toBe(404);
    expect((await app.request(`/api/sessions/${DEMO_ID}`, { method: "DELETE", headers: { "X-Workspace-Id": WS_A } })).status).toBe(403);

    const deleteCopyRes = await app.request(`/api/sessions/${DEMO_ID}`, { method: "DELETE" });
    expect(deleteCopyRes.status).toBe(400);
    expect(((await deleteCopyRes.json()) as { detail: { message: string } }).detail.message).toBe(
      "Valid X-Workspace-Id header is required.",
    );

    expect((await app.request("/api/sessions/not-a-uuid")).status).toBe(400);
    expect((await app.request("/api/sessions/00000000-0000-4000-8000-000000000099")).status).toBe(404);

    const extraIncompleteGame: DraftSeriesState = {
      ...state,
      currentGameIndex: 1,
      games: [
        ...state.games,
        {
          gameNumber: 2,
          blueTeamId: "TL",
          redTeamId: "CLOUD9",
          actions: [],
          blueBans: [],
          redBans: [],
          bluePicks: [],
          redPicks: [],
          winnerTeamId: null,
          completed: false,
        },
      ],
    };

    const badPayloads: unknown[] = [
      ["not", "an", "object"],
      { title: "   ", patchWindow: "14.24", state },
      { title: "Bad patch", patchWindow: "   ", state },
      { title: "Bad notes", coachNotes: 42, patchWindow: "14.24", state },
      { title: "Nul\u0000byte", patchWindow: "14.24", state },
      { title: "Extra key", extra: true, patchWindow: "14.24", state },
      { title: "Null game", patchWindow: "14.24", state: { ...state, games: [null] } },
      { title: "Extra incomplete game", patchWindow: "14.24", state: extraIncompleteGame },
      { title: "Bad patch", patchWindow: "99.99", state },
      { title: "Bad opp", patchWindow: "14.24", state: { ...state, teamBId: "FNC" } },
      { title: "Bad teamA", patchWindow: "14.24", state: { ...state, teamAId: "G2" } },
      {
        title: "Illegal dup",
        patchWindow: "14.24",
        state: {
          ...state,
          games: state.games.map((g, idx) => {
            const firstAction = g.actions[0];
            return idx === 0 && firstAction ? { ...g, actions: [...g.actions, firstAction] } : g;
          }),
        },
      },
    ];
    for (const payload of badPayloads) {
      const res = await app.request("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Workspace-Id": WS_A },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(400);
    }

    const oversized = await app.request("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Workspace-Id": WS_A },
      body: JSON.stringify({ title: "Big", coachNotes: "x".repeat(140_000), state }),
    });
    expect(oversized.status).toBe(413);

    await db.query("UPDATE draft_sessions SET opponent_id = 'GEN' WHERE id = $1", [DEMO_ID]);
    expect((await app.request(`/api/sessions/${DEMO_ID}`)).status).toBe(500);
    await db.query("UPDATE draft_sessions SET opponent_id = 'TL' WHERE id = $1", [DEMO_ID]);

    await fillWorkspace(WS_A, 48);
    const lastSlot = saveRequest({ title: "Slot 50", patchWindow: "14.24", state });
    expect((await app.request("/api/sessions", lastSlot)).status).toBe(201);
    const overQuota = await app.request("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Workspace-Id": WS_A },
      body: JSON.stringify({ title: "Overflow", patchWindow: "14.24", state }),
    });
    expect(overQuota.status).toBe(429);

    expect(
      (
        await app.request(`/api/sessions/${created.id.toUpperCase()}`, {
          method: "DELETE",
          headers: { "X-Workspace-Id": WS_A },
        })
      ).status,
    ).toBe(400);

    const delRes = await app.request(`/api/sessions/${created.id}`, {
      method: "DELETE",
      headers: { "X-Workspace-Id": WS_A },
    });
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: true, id: created.id });

    const delAgain = await app.request(`/api/sessions/${created.id}`, {
      method: "DELETE",
      headers: { "X-Workspace-Id": WS_A },
    });
    expect(delAgain.status).toBe(404);
  });

  it("stores a draft where Red picks first and rejects a pick order that contradicts the actions", async () => {
    const seed = makeSampleState();
    const { runBatch } = await makePostgresRunner(seed);
    const app = createSessionsApp(() => runBatch);
    const created = createSeries({
      seriesId: "red-first",
      teamAId: "CLOUD9",
      teamBId: "TL",
      championPool: seed.championPool,
    });
    if (!created.ok) throw new Error(created.error.message);
    const redFirst = setFirstPickSide(created.value, "RED");
    if (!redFirst.ok) throw new Error(redFirst.error.message);
    const banned = applyDraftAction(redFirst.value, "Champ1");
    if (!banned.ok) throw new Error(banned.error.message);
    const state = banned.value;

    const res = await app.request("/api/sessions", saveRequest({ title: "Red first", state }));
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const loaded = await app.request(`/api/sessions/${id}`, { headers: { "X-Workspace-Id": WS_A } });
    expect(((await loaded.json()) as { state: DraftSeriesState }).state).toEqual(state);

    for (const firstPickSide of ["BLUE", "GREEN", null]) {
      const games = [{ ...state.games[0], firstPickSide }];
      const bad = await app.request("/api/sessions", saveRequest({ title: "Bad", state: { ...state, games } }));
      expect(bad.status, String(firstPickSide)).toBe(400);
    }
  });

  it("saves once when a client retries with the same Idempotency-Key", async () => {
    const state = makeSampleState();
    const { runBatch } = await makePostgresRunner(state);
    const app = createSessionsApp(() => runBatch);
    const key = "7b0c5a52-1f7e-4c55-9d0e-5a4a4c1f0b11";
    const draft = { title: "Retry me", coachNotes: "n", patchWindow: "14.24", state };
    const save = (body: unknown, headers: Record<string, string> = {}) =>
      app.request("/api/sessions", saveRequest(body, { "Idempotency-Key": key, ...headers }));
    const rows = async () =>
      (await db.query("SELECT id FROM draft_sessions WHERE workspace_id <> 'public-demo'")).rows;

    const [first, second] = [await save(draft), await save(draft)];
    expect([first.status, second.status]).toEqual([201, 201]);
    const saved = (await first.json()) as { id: string };
    expect(saved.id).toBe(key);
    expect(await second.json()).toEqual(saved);
    expect(await rows()).toEqual([{ id: key }]);

    expect((await save({ ...draft, title: "Something else" })).status).toBe(422);
    const stranger = await save(draft, { "X-Workspace-Id": WS_B });
    expect(stranger.status).toBe(422);
    expect(await stranger.text()).not.toContain("Retry me");
    expect((await save(draft, { "Idempotency-Key": "not-a-uuid" })).status).toBe(400);
    expect(await rows()).toHaveLength(1);

    await fillWorkspace(WS_A, 49);
    expect((await save(draft)).status).toBe(201);
  });

  it("reports an unreachable database as 503 so clients can fall back, and a query bug as 500", async () => {
    const failWith = (fields: { name: string; code?: string }) =>
      createSessionsApp(() => () => Promise.reject(Object.assign(new Error("boom"), fields)));
    const statusFor = async (fields: { name: string; code?: string }) => {
      const app = failWith(fields);
      const save = saveRequest({ title: "X", state: makeSampleState() });
      const id = `/api/sessions/${DEMO_ID}`;
      const responses = await Promise.all([
        app.request("/api/sessions"),
        app.request(id),
        app.request("/api/sessions", save),
        app.request(id, { method: "DELETE", headers: { "X-Workspace-Id": WS_A } }),
      ]);
      return [...new Set(responses.map((r) => r.status))];
    };
    expect(await statusFor({ name: "NeonDbError" })).toEqual([503]);
    expect(await statusFor({ name: "NeonDbError", code: "57014" })).toEqual([503]);
    expect(await statusFor({ name: "NeonDbError", code: "53300" })).toEqual([503]);
    expect(await statusFor({ name: "NeonDbError", code: "42P01" })).toEqual([500]);
    expect(await statusFor({ name: "TypeError" })).toEqual([500]);
  });

  it("forbids caching of workspace-scoped responses", async () => {
    const app = createSessionsApp(() => null);
    for (const path of ["/api/sessions", "/api/sessions/health", `/api/sessions/${DEMO_ID}`]) {
      expect((await app.request(path)).headers.get("Cache-Control")).toBe("private, no-store");
    }
  });

  it("returns 503 when DATABASE_URL is unconfigured", async () => {
    const app = createSessionsApp(() => null);
    const health = await app.request("/api/sessions/health");
    expect(await health.json()).toEqual({
      status: "ok",
      databaseConfigured: false,
      provider: "none",
    });
    const list = await app.request("/api/sessions");
    expect(list.status).toBe(503);
    expect(await list.json()).toMatchObject({ detail: { code: "database_unconfigured" } });
    expect((await app.request(`/api/sessions/${DEMO_ID}`)).status).toBe(503);
    expect(
      (
        await app.request("/api/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Workspace-Id": WS_A },
          body: JSON.stringify({ title: "X", state: makeSampleState() }),
        })
      ).status,
    ).toBe(503);
    expect(
      (
        await app.request(`/api/sessions/${DEMO_ID}`, {
          method: "DELETE",
          headers: { "X-Workspace-Id": WS_A },
        })
      ).status,
    ).toBe(503);
  });
});

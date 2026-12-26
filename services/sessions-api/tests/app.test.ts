import { applyDraftAction, createSeries, type DraftSeriesState } from "@c9/draft-engine";
import { describe, expect, it } from "vitest";
import {
  PUBLIC_DEMO_WORKSPACE,
  createSessionsApp,
  type SqlBatchRunner,
  type SqlQuery,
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

function makeFakeRunner(seed?: DraftSeriesState): {
  runBatch: SqlBatchRunner;
  store: Map<string, SqlRow>;
  getDdlCount: () => number;
  getTimeoutCount: () => number;
  getLockCount: () => number;
} {
  const store = new Map<string, SqlRow>();
  if (seed) {
    const now = new Date().toISOString();
    store.set(DEMO_ID, {
      id: DEMO_ID,
      workspace_id: PUBLIC_DEMO_WORKSPACE,
      title: "Cloud9 vs TL · Game 1 Demo",
      opponent_id: seed.teamBId,
      patch_window: "14.22-14.24",
      coach_notes: "Showcase",
      game_number: 1,
      team_a_wins: 0,
      team_b_wins: 0,
      fearless_lockout_count: 0,
      series_completed: false,
      state_json: JSON.stringify(seed),
      created_at: now,
      updated_at: now,
    });
  }

  let schemaChecked = false;
  let ddlCount = 0;
  let timeoutCount = 0;
  let lockCount = 0;

  function runOne(q: SqlQuery): SqlRow[] {
    const text = q.text.replace(/\s+/g, " ").trim().toUpperCase();
    const values = q.values;
    if (text === "SET LOCAL STATEMENT_TIMEOUT = 5000") {
      timeoutCount += 1;
      return [];
    }
    if (text.startsWith("SELECT PG_ADVISORY_XACT_LOCK")) {
      lockCount += 1;
      return [];
    }
    if (text.startsWith("SELECT TO_REGCLASS")) {
      if (!schemaChecked) {
        schemaChecked = true;
        return [{ tbl: null }];
      }
      return [{ tbl: "draft_sessions" }];
    }
    if (text.startsWith("CREATE TABLE") || text.startsWith("CREATE INDEX")) {
      ddlCount += 1;
      return [];
    }
    if (text.startsWith("INSERT INTO DRAFT_SESSIONS")) {
      const ws = String(values[1]);
      const cap = Number(values[12]);
      const existingCount = [...store.values()].filter((r) => String(r.workspace_id) === ws).length;
      if (existingCount >= cap) {
        return [];
      }
      const now = new Date().toISOString();
      const row: SqlRow = {
        id: values[0],
        workspace_id: ws,
        title: values[2],
        opponent_id: values[3],
        patch_window: values[4],
        coach_notes: values[5],
        game_number: values[6],
        team_a_wins: values[7],
        team_b_wins: values[8],
        fearless_lockout_count: values[9],
        series_completed: values[10],
        state_json: values[11],
        created_at: now,
        updated_at: now,
      };
      store.set(String(row.id), row);
      return [row];
    }
    if (text.startsWith("SELECT WORKSPACE_ID FROM DRAFT_SESSIONS WHERE ID =")) {
      const hit = store.get(String(values[0]));
      return hit ? [{ workspace_id: hit.workspace_id }] : [];
    }
    if (text.startsWith("SELECT") && text.includes("WHERE ID =") && text.includes("WORKSPACE_ID IN")) {
      const hit = store.get(String(values[0]));
      if (!hit) return [];
      const owner = String(hit.workspace_id);
      if (owner === String(values[1]) || owner === String(values[2])) {
        return [hit];
      }
      return [];
    }
    if (text.startsWith("SELECT") && text.includes("WORKSPACE_ID IN")) {
      const ws = String(values[0]);
      const demo = String(values[1]);
      const limit = Number(values[2] ?? 25);
      return [...store.values()]
        .filter((r) => String(r.workspace_id) === ws || String(r.workspace_id) === demo)
        .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
        .slice(0, limit);
    }
    if (text.startsWith("DELETE FROM DRAFT_SESSIONS")) {
      const id = String(values[0]);
      const ws = String(values[1]);
      const hit = store.get(id);
      if (!hit || String(hit.workspace_id) !== ws) return [];
      store.delete(id);
      return [{ id }];
    }
    throw new Error(`Unexpected SQL statement in fake runner: ${text}`);
  }

  const runBatch: SqlBatchRunner = async (queries) => queries.map(runOne);

  return {
    runBatch,
    store,
    getDdlCount: () => ddlCount,
    getTimeoutCount: () => timeoutCount,
    getLockCount: () => lockCount,
  };
}

describe("@c9/sessions-api", () => {
  it("handles health, transactional timeouts/locks, workspace-scoped CRUD, strict validation, integrity checks, and quotas", async () => {
    const state = makeSampleState();
    const { runBatch, store, getDdlCount, getTimeoutCount, getLockCount } = makeFakeRunner(state);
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
    expect(getDdlCount()).toBe(2);
    expect(getLockCount()).toBeGreaterThanOrEqual(2);
    expect(getTimeoutCount()).toBeGreaterThanOrEqual(3);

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

    const corruptRow = store.get(DEMO_ID);
    if (corruptRow) {
      store.set(DEMO_ID, { ...corruptRow, opponent_id: "GEN" });
    }
    expect((await app.request(`/api/sessions/${DEMO_ID}`)).status).toBe(500);
    if (corruptRow) {
      store.set(DEMO_ID, corruptRow);
    }

    for (let i = 0; i < 49; i += 1) {
      const res = await app.request("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Workspace-Id": WS_A },
        body: JSON.stringify({ title: `Batch ${i}`, patchWindow: "14.24", state }),
      });
      expect(res.status).toBe(201);
    }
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

  it("returns 503 when DATABASE_URL is unconfigured", async () => {
    const app = createSessionsApp(() => null);
    const health = await app.request("/api/sessions/health");
    expect(await health.json()).toEqual({
      status: "ok",
      databaseConfigured: false,
      provider: "none",
    });
    expect((await app.request("/api/sessions")).status).toBe(503);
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

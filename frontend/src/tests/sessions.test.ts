import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";
import { getWorkspaceId, listDraftSessions, saveDraftSession } from "../api/sessions.ts";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const input = {
  title: "Scrim",
  coachNotes: "",
  patchWindow: "14.24",
  state: DEMO_SNAPSHOT.instantDemoState,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("saved draft API client", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("shows one draft when a save reached the server but its response was lost", async () => {
    let committedId = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          committedId = new Headers(init.headers).get("Idempotency-Key") ?? "";
          throw new TypeError("connection reset");
        }
        const { state: _state, ...summary } = saved.session;
        return json({ storage: "neon_postgres", sessions: [{ ...summary, id: committedId }] });
      }),
    );
    const saved = await saveDraftSession(input);
    expect(saved.storage).toBe("local_browser");
    expect(committedId).toMatch(UUID_V4);

    const listed = await listDraftSessions();
    expect(listed.sessions).toHaveLength(1);
    expect(listed.sessions[0]).toMatchObject({ id: committedId, source: "neon_postgres" });

    vi.stubGlobal("fetch", vi.fn(async () => json({ storage: "neon_postgres", sessions: [] })));
    expect((await listDraftSessions()).sessions).toEqual([]);
  });

  it.each([
    ["no reply", () => Promise.reject(new TypeError("connection reset"))],
    ["a database outage", () => json({}, 503)],
    ["a reply cut off mid-body", () => new Response('{"id":"', { status: 201, headers: { "content-type": "application/json" } })],
    ["a gateway timeout", () => json({}, 504)],
    ["a server error", () => json({}, 500)],
  ])("stores one draft when the first save commits but answers with %s and the coach saves again", async (_name, firstReply) => {
    const rows = new Map<string, unknown>();
    let replies = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          const id = new Headers(init.headers).get("Idempotency-Key") ?? "";
          rows.set(id, { id, title: "Scrim", updatedAt: "2026-12-01" });
          return (replies += 1) === 1 ? firstReply() : json(rows.get(id), 201);
        }
        return json({ storage: "neon_postgres", sessions: [...rows.values()] });
      }),
    );
    const other = { ...input, title: "Another draft" };
    await saveDraftSession(input).catch(() => null);
    await saveDraftSession(other);
    await saveDraftSession(input);
    expect(rows.size).toBe(2);
    expect((await listDraftSessions()).sessions).toHaveLength(2);

    await saveDraftSession(input);
    expect(rows.size).toBe(3);
  });

  it("uses a new key when the browser's workspace changes before the save is repeated", async () => {
    const sent: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
        return json({}, 504);
      }),
    );
    await saveDraftSession(input).catch(() => null);
    await saveDraftSession(input).catch(() => null);
    window.localStorage.clear();
    await saveDraftSession(input).catch(() => null);
    expect(sent[1]).toBe(sent[0]);
    expect(sent[2]).not.toBe(sent[0]);
  });

  it("keeps one browser copy when the same draft is saved twice without a server", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    await saveDraftSession(input);
    await saveDraftSession(input);
    await saveDraftSession({ ...input, coachNotes: "Changed" });
    expect((await listDraftSessions()).sessions).toHaveLength(2);
  });

  it.each([
    ["database_unconfigured", "unconfigured"],
    [undefined, "unreachable"],
  ])("explains a 503 with code %s as %s", async (code, reason) => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ detail: { message: "down", code } }, 503)));
    expect(await listDraftSessions()).toMatchObject({ storage: "local_browser", fallbackReason: reason });
  });

  it("creates an unguessable workspace key where crypto.randomUUID is unavailable", () => {
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
    expect(getWorkspaceId()).toMatch(UUID_V4);
  });
});

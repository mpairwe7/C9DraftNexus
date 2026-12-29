import { applyDraftAction, createSeries, type DraftResult } from "@c9/draft-engine";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchRecommendations, fetchSimulation, retryLiveApi } from "../api/client.ts";
import { isApiBaseAllowedByCsp, resolveApiBase } from "../api/config.ts";
import { computeSnapshotRecommendations, DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";

describe("live API availability", () => {
  const demo = DEMO_SNAPSHOT.instantDemoState;
  const recommend = (signal?: AbortSignal) =>
    fetchRecommendations(demo, "CLOUD9", "14.22-14.24", 6, signal);
  const stubFetch = (impl: () => Promise<Response>) => {
    const mock = vi.fn(impl);
    vi.stubGlobal("fetch", mock);
    return mock;
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  beforeEach(() => {
    vi.useFakeTimers();
    retryLiveApi();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    ["404", () => json({}, 404)],
    ["an HTML page", () => new Response("<html></html>", { headers: { "content-type": "text/html" } })],
  ])("stops calling an API that is not deployed (%s) until the user retries", async (_name, respond) => {
    const fetchMock = stubFetch(async () => respond());
    expect((await recommend()).source).toBe("snapshot");
    vi.advanceTimersByTime(3_600_000);
    expect((await recommend()).source).toBe("snapshot");
    expect((await fetchSimulation(demo, "14.22-14.24")).source).toBe("snapshot");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    retryLiveApi();
    await recommend();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("probes again 30 seconds after an outage and returns to live data", async () => {
    let down = true;
    const live = computeSnapshotRecommendations(demo, "CLOUD9", "14.22-14.24", 6);
    const fetchMock = stubFetch(async () => {
      if (down) throw new TypeError("network down");
      return json(live);
    });
    await recommend();
    await recommend();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    down = false;
    vi.advanceTimersByTime(30_000);
    expect((await recommend()).source).toBe("live");
  });

  it("keeps other endpoints live when one of them returns 500", async () => {
    const fetchMock = stubFetch(async () => json({}, 500));
    expect((await recommend()).source).toBe("snapshot");
    await fetchSimulation(demo, "14.22-14.24");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("uses the snapshot when a live response is missing fields the UI reads", async () => {
    stubFetch(async () => json({ recommendations: null }));
    const res = await recommend();
    expect(res.source).toBe("snapshot");
    expect(res.data.recommendations.length).toBeGreaterThan(0);
  });

  it("treats a superseded request as cancelled, not as an outage", async () => {
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const superseded = new AbortController();
    const pending = recommend(superseded.signal);
    superseded.abort();
    await expect(pending).rejects.toThrow("aborted");

    void recommend(new AbortController().signal);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("API client static fallback handling", () => {
  beforeEach(retryLiveApi);
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([404, 405, 500])("falls back to snapshot mode on a %i response", async (status) => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response("not found", { status })));
    vi.stubGlobal("fetch", fetchMock);
    const res = await fetchRecommendations(DEMO_SNAPSHOT.instantDemoState, "CLOUD9", "14.22-14.24");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(res.source).toBe("snapshot");
    expect(res.data.recommendations.length).toBeGreaterThan(0);
  });

  it.each(["{", "{}"])("keeps using the live API after one unusable JSON reply: %s", async (body) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(body, { headers: { "content-type": "application/json" } })),
    );
    vi.stubGlobal("fetch", fetchMock);
    for (const calls of [1, 2]) {
      const res = await fetchRecommendations(DEMO_SNAPSHOT.instantDemoState, "CLOUD9", "14.22-14.24");
      expect(res.source).toBe("snapshot");
      expect(fetchMock).toHaveBeenCalledTimes(calls);
    }
  });

  it("falls back to snapshot mode when a 200 response returns HTML instead of JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response("<!doctype html><html></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
        ),
      ),
    );
    const res = await fetchRecommendations(
      DEMO_SNAPSHOT.instantDemoState,
      "CLOUD9",
      "14.22-14.24",
    );
    expect(res.source).toBe("snapshot");
  });

  it("propagates 400 and 422 validation errors without masking as snapshot mode", async () => {
    for (const status of [400, 422]) {
      vi.stubGlobal(
        "fetch",
        vi.fn(() =>
          Promise.resolve(
            new Response(JSON.stringify({ detail: "invalid" }), {
              status,
              headers: { "content-type": "application/json" },
            }),
          ),
        ),
      );
      await expect(
        fetchRecommendations(DEMO_SNAPSHOT.instantDemoState, "CLOUD9", "14.22-14.24"),
      ).rejects.toThrow(`HTTP ${status}`);
    }
  });

  it("swaps priors and cites acting team on opponent BAN and PICK turns in snapshot mode", () => {
    const pool = DEMO_SNAPSHOT.championCatalog.map((c) => c.championId);
    const created = createSeries({
      seriesId: "snap-opp-parity",
      teamAId: "CLOUD9",
      teamBId: "TL",
      blueTeamId: "CLOUD9",
      championPool: pool,
    });
    if (!created.ok) throw new Error(created.error.message);
    let state = created.value;
    const step0: DraftResult<typeof state> = applyDraftAction(state, "KSante");
    if (!step0.ok) throw new Error(step0.error.message);
    state = step0.value;

    const banRecs = computeSnapshotRecommendations(state, "CLOUD9", "14.22-14.24", 10);
    expect(banRecs.nextTeamId).toBe("TL");
    expect(banRecs.nextSide).toBe("RED");
    expect(banRecs.nextAction).toBe("BAN");
    const bluePriors = DEMO_SNAPSHOT.championPriorsByOpponentSide.TL?.BLUE;
    if (!bluePriors) throw new Error("Missing TL BLUE priors");
    for (const item of banRecs.recommendations) {
      const p = bluePriors[item.championId];
      expect(p).toBeDefined();
      const expectedPropensity = Math.round(Math.min(1, (p?.teamPicks ?? 0) / Math.max(3, 204 * 0.16)) * 1000) / 1000;
      expect(item.evidence.teamId).toBe("TL");
      expect(item.evidence.opponentId).toBe("CLOUD9");
      expect(item.evidence.side).toBe("BLUE");
      expect(item.evidence.picks).toBe(p?.teamPicks);
      expect(item.evidence.wins).toBe(p?.teamWins);
      expect(item.evidence.bans).toBe(p?.teamBans ?? 0);
      expect(item.sampleSize).toBe(p?.teamPicks);
      expect(item.propensity).toBe(expectedPropensity);
      expect(item.synergyBonus).toBe(0);
      expect(item.rationale).toContain("Denies CLOUD9 BLUE priority");
      expect(item.rationale).toContain(`global n=${p?.globalPicks}`);
      expect(item.evidence.note).toContain("Opponent threat slice CLOUD9 | BLUE");
    }

    for (const cid of ["Rumble", "Vi", "Sejuani", "Orianna", "Ahri", "Sion"]) {
      const nxt: DraftResult<typeof state> = applyDraftAction(state, cid);
      if (!nxt.ok) throw new Error(nxt.error.message);
      state = nxt.value;
    }

    const pickRecs = computeSnapshotRecommendations(state, "CLOUD9", "14.22-14.24", 10);
    expect(pickRecs.nextTeamId).toBe("TL");
    expect(pickRecs.nextSide).toBe("RED");
    expect(pickRecs.nextAction).toBe("PICK");
    const redPriors = DEMO_SNAPSHOT.championPriorsByOpponentSide.TL?.RED;
    if (!redPriors) throw new Error("Missing TL RED priors");
    for (const item of pickRecs.recommendations) {
      const p = redPriors[item.championId];
      const cGames = DEMO_SNAPSHOT.opponentComfortGames.TL?.[item.championId] ?? 0;
      const cWr = DEMO_SNAPSHOT.opponentComfortWinRates.TL?.[item.championId] ?? 0.5;
      const expectedComfort = Math.round(Math.min(1, (cGames / 6) * 0.65 + cWr * 0.35) * 1000) / 1000;
      expect(p).toBeDefined();
      expect(item.evidence.teamId).toBe("TL");
      expect(item.evidence.opponentId).toBe("CLOUD9");
      expect(item.evidence.side).toBe("RED");
      expect(item.evidence.picks).toBe(p?.oppPicks);
      expect(item.evidence.wins).toBe(p?.oppWins);
      expect(item.evidence.bans).toBe(p?.oppBans);
      expect(item.sampleSize).toBe(p?.oppPicks);
      expect(item.comfortHit).toBe(expectedComfort);
      expect(item.rationale).toContain("fit for TL;");
      expect(item.evidence.note).toContain("Team pick slice TL vs CLOUD9 | RED");
    }

    const buildToBan2 = (blueTop: string, redJng: string) => {
      const base = createSeries({
        seriesId: "snap-ban2-cnt",
        teamAId: "CLOUD9",
        teamBId: "TL",
        blueTeamId: "CLOUD9",
        championPool: pool,
      });
      if (!base.ok) throw new Error(base.error.message);
      let s = base.value;
      for (const cid of [
        "KSante", "Rumble", "Vi", "Sejuani", "Orianna", "Ahri",
        blueTop, redJng, "Rell", "Jhin", "Lulu", "Azir", "Hwei",
      ]) {
        const nxt: DraftResult<typeof s> = applyDraftAction(s, cid);
        if (!nxt.ok) throw new Error(nxt.error.message);
        s = nxt.value;
      }
      return s;
    };
    const poppyRed = computeSnapshotRecommendations(buildToBan2("Sion", "JarvanIV"), "CLOUD9", "14.22-14.24", 60)
      .recommendations.find((r) => r.championId === "Poppy");
    const poppyBlue = computeSnapshotRecommendations(buildToBan2("Camille", "Skarner"), "CLOUD9", "14.22-14.24", 60)
      .recommendations.find((r) => r.championId === "Poppy");
    expect(poppyRed?.counterBonus).toBe(0);
    expect(poppyRed?.synergyBonus).toBe(0);
    expect(poppyBlue?.counterBonus).toBe(0.016);
    expect(poppyBlue?.synergyBonus).toBe(0);
  });
});

describe("API base normalization and CSP connect-src matcher", () => {
  it("normalizes safe relative/http(s) bases and rejects unsafe forms", () => {
    expect(resolveApiBase(undefined)).toBe("");
    expect(resolveApiBase("   ")).toBe("");
    expect(resolveApiBase("/")).toBe("");
    expect(resolveApiBase("/proxy/api/")).toBe("/proxy/api");
    expect(resolveApiBase("https://api.example.com/")).toBe("https://api.example.com");
    expect(resolveApiBase("https://api.example.com/v1///")).toBe("https://api.example.com/v1");
    expect(resolveApiBase("http://localhost:8000/")).toBe("http://localhost:8000");

    expect(() => resolveApiBase("//evil.example.com")).toThrow(/protocol-relative/i);
    expect(() => resolveApiBase("/\\evil.example.com")).toThrow(/backslash/i);
    expect(() => resolveApiBase("javascript:alert(1)")).toThrow(/http:/i);
    expect(() => resolveApiBase("https://user:pass@api.example.com")).toThrow(/credentials/i);
    expect(() => resolveApiBase("https://api.example.com?x=1")).toThrow(/query/i);
    expect(() => resolveApiBase("/api#hash")).toThrow(/hash/i);
    expect(() => resolveApiBase("not a url")).toThrow(/Invalid VITE_API_BASE_URL/i);
  });

  it("matches connect-src directives accurately with default-src fallback and CSP3 edge cases", () => {
    const selfCsp = "default-src 'self'; connect-src 'self'";
    expect(isApiBaseAllowedByCsp("", selfCsp)).toBe(true);
    expect(isApiBaseAllowedByCsp("/api", selfCsp)).toBe(true);
    expect(isApiBaseAllowedByCsp("https://api.example.com", selfCsp)).toBe(false);

    expect(isApiBaseAllowedByCsp("https://api.example.com", "connect-src 'self' https://api.example.com")).toBe(true);
    expect(isApiBaseAllowedByCsp("https://api.example.com/v1", "connect-src https://api.example.com/v1")).toBe(false);
    expect(isApiBaseAllowedByCsp("https://api.example.com/v1", "connect-src https://api.example.com/v1/")).toBe(true);
    expect(isApiBaseAllowedByCsp("https://api.example.com", "connect-src https://api.example.com/api/sessions/")).toBe(false);
    expect(isApiBaseAllowedByCsp("https://api.example.com", "connect-src https://api.example.com/api/")).toBe(true);
    expect(isApiBaseAllowedByCsp("https://api.example.com", "connect-src 'self' https://api.example.com, connect-src 'self'")).toBe(false);
    expect(isApiBaseAllowedByCsp("https://api.example.com", "connect-src https://api.example.com, default-src 'self' https://api.example.com")).toBe(true);
    expect(isApiBaseAllowedByCsp("https://[::1]:8443", "connect-src https://[::1]:8443")).toBe(false);
    expect(isApiBaseAllowedByCsp("https://api.example.com", "connect-src https://*")).toBe(true);
    expect(isApiBaseAllowedByCsp("https://api.example.com:8443", "connect-src https://*")).toBe(false);
    expect(isApiBaseAllowedByCsp("https://api.example.com:8443", "connect-src https://*:*")).toBe(true);
    expect(isApiBaseAllowedByCsp("https://api.example.com:8443", "connect-src https://*:8443")).toBe(true);
    expect(isApiBaseAllowedByCsp("http://api.example.com", "connect-src https://*")).toBe(false);
    expect(isApiBaseAllowedByCsp("https://api.example.com:8443", "connect-src https://api.example.com")).toBe(false);
    expect(isApiBaseAllowedByCsp("https://api.other.com", "connect-src https://api.example.com")).toBe(false);
    expect(isApiBaseAllowedByCsp("https://sub.api.example.com", "connect-src https://*.example.com")).toBe(true);
    expect(isApiBaseAllowedByCsp("https://example.com", "connect-src https://*.example.com")).toBe(false);
    expect(isApiBaseAllowedByCsp("https://api.example.com", "connect-src https:")).toBe(true);
    expect(isApiBaseAllowedByCsp("https://api.example.com", "connect-src http:")).toBe(true);
    expect(isApiBaseAllowedByCsp("https://api.example.com", "connect-src http://api.example.com")).toBe(true);
    expect(isApiBaseAllowedByCsp("http://api.example.com", "connect-src https:")).toBe(false);
    expect(isApiBaseAllowedByCsp("http://api.example.com", "connect-src https://api.example.com")).toBe(false);
    expect(isApiBaseAllowedByCsp("", "connect-src 'none'")).toBe(false);
    expect(isApiBaseAllowedByCsp("https://api.example.com", "default-src 'self' https://api.example.com")).toBe(true);
    expect(isApiBaseAllowedByCsp("https://api.example.com", "default-src 'self'")).toBe(false);
  });
});

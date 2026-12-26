import { applyDraftAction, createSeries, type DraftResult } from "@c9/draft-engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchRecommendations } from "../api/client.ts";
import { isApiBaseAllowedByCsp, resolveApiBase } from "../api/config.ts";
import { computeSnapshotRecommendations, DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";

describe("API client static fallback handling", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("falls back to snapshot mode on 404, 405, and 500 responses", async () => {
    for (const status of [404, 405, 500]) {
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve(new Response("not found", { status }))),
      );
      const res = await fetchRecommendations(
        DEMO_SNAPSHOT.instantDemoState,
        "CLOUD9",
        "14.22-14.24",
      );
      expect(res.source).toBe("snapshot");
      expect(res.data.recommendations.length).toBeGreaterThan(0);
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

import { describe, expect, it } from "vitest";
import vectors from "../../../shared/fixtures/fearless-bo5-vectors.json" with { type: "json" };
import {
  applyDraftAction,
  assertSeriesInvariants,
  createSeries,
  getAvailableChampions,
  getFearlessLockedSet,
  recordGameResultAndAdvance,
} from "../src/index.ts";

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe("Fearless Bo5 invariant fuzzing", () => {
  it("holds every invariant across 100 seeded random full Bo5 series", () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const rng = makeRng(seed * 7919);
      const created = createSeries({
        seriesId: `fuzz-${seed}`,
        teamAId: "CLOUD9",
        teamBId: "TL",
        blueTeamId: rng() < 0.5 ? "CLOUD9" : "TL",
        championPool: vectors.championPool,
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      let state = created.value;
      while (!state.completed) {
        const lockedBefore = getFearlessLockedSet(state);
        for (let step = 0; step < 20; step += 1) {
          if (lockedBefore.size > 0 && step === 0) {
            const lockedSample = [...lockedBefore][0];
            if (lockedSample) {
              const rejected = applyDraftAction(state, lockedSample);
              expect(rejected.ok).toBe(false);
              if (!rejected.ok) expect(rejected.error.code).toBe("CHAMPION_FEARLESS_LOCKED");
            }
          }

          const avail = getAvailableChampions(state);
          expect(avail.length).toBeGreaterThan(0);
          const pickIdx = Math.floor(rng() * avail.length);
          const chosen = avail[pickIdx];
          if (!chosen) throw new Error("empty choice");
          const applied = applyDraftAction(state, chosen);
          expect(applied.ok).toBe(true);
          if (!applied.ok) return;
          state = applied.value;
          expect(assertSeriesInvariants(state)).toEqual([]);
        }

        const winner = rng() < 0.5 ? "CLOUD9" : "TL";
        const nextBlue = rng() < 0.5 ? "CLOUD9" : "TL";
        const advanced = recordGameResultAndAdvance(state, winner, nextBlue);
        expect(advanced.ok).toBe(true);
        if (!advanced.ok) return;
        state = advanced.value;
        expect(assertSeriesInvariants(state)).toEqual([]);
      }

      expect(Math.max(state.teamAWins, state.teamBWins)).toBe(3);
      expect(state.games.length).toBeGreaterThanOrEqual(3);
      expect(state.games.length).toBeLessThanOrEqual(5);
    }
  });

  it("detects manually corrupted state invariants", () => {
    const created = createSeries({
      seriesId: "corrupt-1",
      teamAId: "CLOUD9",
      teamBId: "TL",
      championPool: vectors.championPool,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const corrupted = {
      ...created.value,
      teamAWins: 2,
      completed: true,
    };
    const violations = assertSeriesInvariants(corrupted);
    expect(violations.length).toBeGreaterThanOrEqual(2);
  });

  it("catches diverged pick/ban summaries, non-sequential gameNumber, incomplete winner, and bad lockout metadata", () => {
    const created = createSeries({
      seriesId: "corrupt-2",
      teamAId: "CLOUD9",
      teamBId: "TL",
      championPool: vectors.championPool,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    let state = created.value;
    const baseGame = state.games[0];
    if (!baseGame) return;

    const diverged = {
      ...state,
      games: [
        {
          ...baseGame,
          gameNumber: 3,
          bluePicks: ["Azir"],
          winnerTeamId: "CLOUD9",
        },
      ],
    };
    const v1 = assertSeriesInvariants(diverged);
    expect(v1.some((msg) => msg.includes("non-sequential gameNumber"))).toBe(true);
    expect(v1.some((msg) => msg.includes("diverge from actions"))).toBe(true);
    expect(v1.some((msg) => msg.includes("winnerTeamId=null"))).toBe(true);

    for (let i = 0; i < 20; i += 1) {
      const champ = vectors.championPool[i];
      if (!champ) throw new Error("missing champ");
      const nxt = applyDraftAction(state, champ);
      expect(nxt.ok).toBe(true);
      if (!nxt.ok) return;
      state = nxt.value;
    }
    const adv = recordGameResultAndAdvance(state, "CLOUD9");
    expect(adv.ok).toBe(true);
    if (!adv.ok) return;
    const firstLock = adv.value.fearlessLockouts[0];
    if (!firstLock) return;
    const badMeta = {
      ...adv.value,
      fearlessLockouts: [
        { ...firstLock, pickedByTeamId: "TL" },
        ...adv.value.fearlessLockouts.slice(1),
      ],
    };
    expect(assertSeriesInvariants(badMeta).some((msg) => msg.includes("metadata mismatch"))).toBe(true);
  });
});

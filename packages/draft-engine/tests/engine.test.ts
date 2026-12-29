import { describe, expect, it } from "vitest";
import vectors from "../../../shared/fixtures/fearless-bo5-vectors.json" with { type: "json" };
import {
  DRAFT_SCHEDULE,
  applyDraftAction,
  assertSeriesInvariants,
  createSeries,
  getAvailableChampions,
  getCurrentGame,
  getFearlessLockedSet,
  getNextStep,
  recordGameResultAndAdvance,
  replaySeriesActions,
  setFirstPickSide,
  swapCurrentGameSides,
  undoLastAction,
} from "../src/index.ts";

describe("Fearless Bo5 draft schedule", () => {
  it("matches canonical 20-step schedule exactly", () => {
    expect(DRAFT_SCHEDULE).toHaveLength(20);
    expect(DRAFT_SCHEDULE).toEqual(vectors.expectedSchedule);
  });
});

describe("Shared parity fixture vectors", () => {
  for (const scenario of vectors.scenarios) {
    it(`passes vector scenario: ${scenario.name}`, () => {
      const created = createSeries({
        seriesId: scenario.seriesId,
        teamAId: scenario.teamAId,
        teamBId: scenario.teamBId,
        blueTeamId: scenario.blueTeamId,
        championPool: vectors.championPool,
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      let state = created.value;
      type RawStep = {
        op: string;
        championId?: string;
        winnerTeamId?: string;
        nextBlueTeamId?: string;
        side?: "BLUE" | "RED";
        expectSide?: string;
        expectOk: boolean;
        expectError?: string;
        expectLockedInGame?: number;
      };
      for (const rawStep of scenario.steps) {
        const step = rawStep as RawStep;
        const snapshot = structuredClone(state);
        let res;
        if (step.op === "action") {
          res = applyDraftAction(state, step.championId ?? "");
        } else if (step.op === "undo") {
          res = undoLastAction(state);
        } else if (step.op === "swap_sides") {
          res = swapCurrentGameSides(state);
        } else if (step.op === "first_pick") {
          res = setFirstPickSide(state, step.side ?? "BLUE");
        } else {
          res = recordGameResultAndAdvance(state, step.winnerTeamId ?? "", step.nextBlueTeamId);
        }

        expect(state).toEqual(snapshot);
        expect(res.ok).toBe(step.expectOk);

        if (step.expectOk) {
          if (!res.ok) return;
          state = res.value;
          expect(assertSeriesInvariants(state)).toEqual([]);
          if (step.expectSide) {
            expect(getCurrentGame(state).actions.at(-1)?.side).toBe(step.expectSide);
          }
        } else {
          if (res.ok) return;
          if (step.expectError) {
            expect(res.error.code).toBe(step.expectError);
          }
          if (step.expectLockedInGame !== undefined) {
            expect(res.error.lockedInGame).toBe(step.expectLockedInGame);
          }
        }
      }

      const game = getCurrentGame(state);
      expect(state.teamAWins).toBe(scenario.expectFinal.teamAWins);
      expect(state.teamBWins).toBe(scenario.expectFinal.teamBWins);
      expect(game.gameNumber).toBe(scenario.expectFinal.currentGameNumber);
      expect(game.blueTeamId).toBe(scenario.expectFinal.blueTeamId);
      expect(game.redTeamId).toBe(scenario.expectFinal.redTeamId);
      expect(state.fearlessLockouts).toHaveLength(scenario.expectFinal.fearlessLockoutCount);
      expect(state.completed).toBe(scenario.expectFinal.completed);
      expect(state.winnerTeamId).toBe(scenario.expectFinal.winnerTeamId);
      expect(getAvailableChampions(state)).toHaveLength(scenario.expectFinal.availableCount);
      expect(assertSeriesInvariants(state)).toEqual([]);
    });
  }
});

describe("Draft engine edge cases and helpers", () => {
  it("rejects identical team IDs and invalid initial blue team", () => {
    const dup = createSeries({
      seriesId: "bad-1",
      teamAId: "CLOUD9",
      teamBId: "CLOUD9",
      championPool: vectors.championPool,
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe("INVALID_SIDE_ASSIGNMENT");

    const badBlue = createSeries({
      seriesId: "bad-2",
      teamAId: "CLOUD9",
      teamBId: "TL",
      blueTeamId: "GENG",
      championPool: vectors.championPool,
    });
    expect(badBlue.ok).toBe(false);
    if (!badBlue.ok) expect(badBlue.error.code).toBe("INVALID_SIDE_ASSIGNMENT");
  });

  it("tracks nextStep teamId across side swaps and returns null when complete", () => {
    const created = createSeries({
      seriesId: "next-1",
      teamAId: "CLOUD9",
      teamBId: "TL",
      blueTeamId: "CLOUD9",
      championPool: vectors.championPool,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(getNextStep(created.value)?.teamId).toBe("CLOUD9");
    const swapped = swapCurrentGameSides(created.value);
    expect(swapped.ok).toBe(true);
    if (!swapped.ok) return;
    expect(getNextStep(swapped.value)?.teamId).toBe("TL");

    let state = swapped.value;
    for (let i = 0; i < 20; i += 1) {
      const champ = vectors.championPool[i];
      if (!champ) throw new Error("missing champ");
      const next = applyDraftAction(state, champ);
      expect(next.ok).toBe(true);
      if (!next.ok) return;
      state = next.value;
    }
    expect(getNextStep(state)).toBeNull();
    expect(getAvailableChampions(state)).toEqual([]);
  });

  it("replays events deterministically and preserves immutability", () => {
    const replayed = replaySeriesActions(
      {
        seriesId: "replay-1",
        teamAId: "CLOUD9",
        teamBId: "TL",
        blueTeamId: "CLOUD9",
        championPool: vectors.championPool,
      },
      [
        { op: "swap_sides" },
        { op: "action", championId: "Azir" },
        { op: "action", championId: "Vi" },
        { op: "undo" },
      ],
    );
    expect(replayed.ok).toBe(true);
    if (!replayed.ok) return;
    expect(getCurrentGame(replayed.value).blueTeamId).toBe("TL");
    expect(getCurrentGame(replayed.value).blueBans).toEqual(["Azir"]);
    expect(getCurrentGame(replayed.value).redBans).toEqual([]);
    expect(getFearlessLockedSet(replayed.value).size).toBe(0);
  });
});

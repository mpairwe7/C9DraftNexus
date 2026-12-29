import {
  applyDraftAction,
  assertSeriesInvariants,
  createSeries,
  getAvailableChampions,
  getCurrentGame,
  recordGameResultAndAdvance,
  setFirstPickSide,
  swapCurrentGameSides,
  undoLastAction,
} from "@c9/draft-engine";
import { describe, expect, it } from "vitest";
import vectors from "../../../shared/fixtures/fearless-bo5-vectors.json" with { type: "json" };

describe("Frontend @c9/draft-engine parity", () => {
  for (const scenario of vectors.scenarios) {
    it(`matches vector ${scenario.name}`, () => {
      const init = createSeries({
        seriesId: scenario.seriesId,
        teamAId: scenario.teamAId,
        teamBId: scenario.teamBId,
        blueTeamId: scenario.blueTeamId,
        championPool: vectors.championPool,
      });
      expect(init.ok).toBe(true);
      if (!init.ok) return;
      let state = init.value;
      for (const raw of scenario.steps) {
        const step = raw as {
          op: string;
          championId?: string;
          winnerTeamId?: string;
          nextBlueTeamId?: string;
          side?: "BLUE" | "RED";
          expectOk: boolean;
          expectError?: string;
        };
        const out =
          step.op === "action"
            ? applyDraftAction(state, step.championId ?? "")
            : step.op === "undo"
              ? undoLastAction(state)
              : step.op === "swap_sides"
                ? swapCurrentGameSides(state)
                : step.op === "first_pick"
                  ? setFirstPickSide(state, step.side ?? "BLUE")
                  : recordGameResultAndAdvance(state, step.winnerTeamId ?? "", step.nextBlueTeamId);
        expect(out.ok).toBe(step.expectOk);
        if (out.ok) {
          state = out.value;
        } else if (step.expectError) {
          expect(out.error.code).toBe(step.expectError);
        }
      }
      expect(assertSeriesInvariants(state)).toEqual([]);
      expect(getCurrentGame(state).gameNumber).toBe(scenario.expectFinal.currentGameNumber);
      expect(getAvailableChampions(state)).toHaveLength(scenario.expectFinal.availableCount);
    });
  }
});

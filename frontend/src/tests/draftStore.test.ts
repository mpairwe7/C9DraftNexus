import { getCurrentGame } from "@c9/draft-engine";
import { beforeEach, describe, expect, it } from "vitest";
import { useDraftStore } from "../store/draftStore.ts";

describe("draftStore", () => {
  beforeEach(() => {
    useDraftStore.getState().resetSeries("TL");
  });

  it("loads Instant Demo with 20 Fearless lockouts in Game 3", () => {
    useDraftStore.getState().loadInstantDemo();
    const state = useDraftStore.getState();
    expect(state.series.fearlessLockouts).toHaveLength(20);
    expect(getCurrentGame(state.series).gameNumber).toBe(3);
    expect(state.demoBanner).toContain("Instant Demo loaded");
  });

  it("sets typed error when clicking a Fearless-locked champion", () => {
    useDraftStore.getState().loadInstantDemo();
    const beforeLen = getCurrentGame(useDraftStore.getState().series).actions.length;
    useDraftStore.getState().applyAction("Azir");
    const after = useDraftStore.getState();
    expect(getCurrentGame(after.series).actions).toHaveLength(beforeLen);
    expect(after.lastError?.code).toBe("CHAMPION_FEARLESS_LOCKED");
    expect(after.lastError?.lockedInGame).toBe(1);
  });

  it("supports swapSides before draft starts and undo after applying actions", () => {
    useDraftStore.getState().swapSides();
    expect(getCurrentGame(useDraftStore.getState().series).blueTeamId).toBe("TL");
    useDraftStore.getState().applyAction("Azir");
    expect(getCurrentGame(useDraftStore.getState().series).actions).toHaveLength(1);
    useDraftStore.getState().swapSides();
    expect(useDraftStore.getState().lastError?.code).toBe("CANNOT_SWAP_IN_PROGRESS");
    useDraftStore.getState().undo();
    expect(getCurrentGame(useDraftStore.getState().series).actions).toHaveLength(0);
    expect(useDraftStore.getState().lastError).toBeNull();
  });
});

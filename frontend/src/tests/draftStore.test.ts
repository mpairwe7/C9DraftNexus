import { createSeries, getCurrentGame, getNextStep } from "@c9/draft-engine";
import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";
import type { DraftSessionDetail } from "../api/types.ts";
import { useDraftStore } from "../store/draftStore.ts";

function makeSession(overrides: Partial<DraftSessionDetail> = {}): DraftSessionDetail {
  const pool = DEMO_SNAPSHOT.championCatalog.map((c) => c.championId);
  const teamBId = overrides.state?.teamBId ?? overrides.opponentId ?? "FLY";
  const created = createSeries({
    seriesId: `saved-${teamBId.toLowerCase()}`,
    teamAId: overrides.state?.teamAId ?? "CLOUD9",
    teamBId,
    blueTeamId: overrides.state?.teamAId ?? "CLOUD9",
    championPool: pool,
  });
  if (!created.ok) throw new Error(created.error.message);
  const now = new Date().toISOString();
  return {
    id: "00000000-0000-4000-8000-000000000123",
    title: "Saved Bo5",
    opponentId: teamBId,
    patchWindow: "14.24",
    coachNotes: "",
    gameNumber: 1,
    teamAWins: 0,
    teamBWins: 0,
    fearlessLockoutCount: 0,
    seriesCompleted: false,
    createdAt: now,
    updatedAt: now,
    state: created.value,
    ...overrides,
  };
}

describe("draftStore", () => {
  beforeEach(() => {
    useDraftStore.getState().resetSeries("TL");
    useDraftStore.getState().setPatchWindow("14.22-14.24");
    useDraftStore.getState().setValorantOpponent("SEN");
    useDraftStore.getState().setValorantMap("Ascent");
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

  it("lets Red pick first until the draft starts, and offers that choice back after a reset", () => {
    const store = useDraftStore.getState;
    store().setFirstPick("RED");
    expect(getNextStep(store().series)).toMatchObject({ side: "RED", action: "BAN", teamId: "TL" });
    expect(store().lastAnnouncement).toBe("TL (Red) picks first.");
    store().resetSeries();
    store().restoreRecoverySnapshot();
    store().applyAction("Azir");
    store().setFirstPick("BLUE");
    expect(store().lastError?.code).toBe("CANNOT_SWAP_IN_PROGRESS");
    expect(getCurrentGame(store().series).redBans).toEqual(["Azir"]);
  });

  it("rejects unsupported opponents, teamAId, mismatched opponentId, and empty patchWindow in loadSavedSession without mutating state", () => {
    useDraftStore.getState().loadInstantDemo();
    const before = useDraftStore.getState();
    const baseState = before.series;

    const badTeamB = makeSession({
      opponentId: "FNC",
      state: { ...baseState, seriesId: "bad-b", teamBId: "FNC" },
    });
    expect(useDraftStore.getState().loadSavedSession(badTeamB)).toContain('unsupported opponent "FNC"');

    const badTeamA = makeSession({
      opponentId: "TL",
      state: { ...baseState, seriesId: "bad-a", teamAId: "G2", teamBId: "TL" },
    });
    expect(useDraftStore.getState().loadSavedSession(badTeamA)).toContain('unsupported teamAId "G2"');

    const mismatchedOpp = makeSession({
      opponentId: "FLY",
      state: { ...baseState, teamBId: "TL" },
    });
    expect(useDraftStore.getState().loadSavedSession(mismatchedOpp)).toContain("opponent mismatch");

    const emptyPatch = makeSession({ patchWindow: "   " });
    expect(useDraftStore.getState().loadSavedSession(emptyPatch)).toContain("patch window is empty");

    const after = useDraftStore.getState();
    expect(after.series).toBe(before.series);
    expect(after.opponentId).toBe(before.opponentId);
    expect(after.patchWindow).toBe(before.patchWindow);
  });

  it("restores already-persisted sessions with legacy/unknown patchWindow using 14.22-14.24 fallback notice", () => {
    useDraftStore.getState().loadInstantDemo();
    const legacy = makeSession({ title: "Legacy Patch Draft", opponentId: "FLY", patchWindow: "14.25" });
    expect(useDraftStore.getState().loadSavedSession(legacy)).toBeNull();
    const after = useDraftStore.getState();
    expect(after.opponentId).toBe("FLY");
    expect(after.patchWindow).toBe("14.22-14.24");
    expect(after.demoBanner).toContain('patch "14.25" unavailable in catalog; using 14.22-14.24');
    expect(after.lastAnnouncement).toContain('patch "14.25" unavailable in catalog; using 14.22-14.24');
  });

  it("accepts allowlisted saved sessions and resets viewedGameIndex", () => {
    useDraftStore.getState().loadInstantDemo();
    useDraftStore.getState().setViewedGameIndex(0);
    expect(useDraftStore.getState().viewedGameIndex).toBe(0);

    const valid = makeSession({ opponentId: "FLY", patchWindow: "14.24" });
    expect(useDraftStore.getState().loadSavedSession(valid)).toBeNull();
    const after = useDraftStore.getState();
    expect(after.opponentId).toBe("FLY");
    expect(after.patchWindow).toBe("14.24");
    expect(after.viewedGameIndex).toBeNull();
    expect(after.series.seriesId).toBe("saved-fly");
  });

  it("ignores non-allowlisted values in store setters", () => {
    useDraftStore.getState().setOpponent("INVALID");
    useDraftStore.getState().resetSeries("INVALID");
    useDraftStore.getState().setPatchWindow("99.99");
    useDraftStore.getState().setValorantOpponent("INVALID");
    useDraftStore.getState().setValorantMap("Split");

    const state = useDraftStore.getState();
    expect(state.opponentId).toBe("TL");
    expect(state.patchWindow).toBe("14.22-14.24");
    expect(state.valorantOpponentId).toBe("SEN");
    expect(state.valorantMap).toBe("Ascent");
  });
});

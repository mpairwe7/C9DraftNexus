import { describe, expect, it } from "vitest";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";
import {
  applyVetoMap,
  createVetoState,
  formatVetoBriefMarkdown,
  recommendNextVeto,
  undoVetoStep,
} from "../api/valorantVeto.ts";

describe("valorantVeto", () => {
  const maps = DEMO_SNAPSHOT.valorantMaps;
  const mapStats =
    DEMO_SNAPSHOT.valorantScoutingByOpponentMap.SEN?.Ascent?.mapStats ?? [];

  it("runs a full 7-map Bo3 veto, auto-assigns decider, rejects illegal actions, and unwinds decider on undo", () => {
    let state = createVetoState("SEN", maps);
    expect(state.steps).toHaveLength(0);
    expect(state.completed).toBe(false);

    expect(applyVetoMap(state, "NonExistentMap").ok).toBe(false);

    const picked: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const rec = recommendNextVeto(state, mapStats);
      expect(rec).not.toBeNull();
      if (!rec) return;
      expect(picked).not.toContain(rec.mapName);
      const next = applyVetoMap(state, rec.mapName);
      expect(next.ok).toBe(true);
      if (!next.ok) return;
      state = next.value;
      picked.push(rec.mapName);
      if (i === 0) {
        const dup = applyVetoMap(state, rec.mapName);
        expect(dup.ok).toBe(false);
      }
    }

    expect(state.completed).toBe(true);
    expect(state.steps).toHaveLength(7);
    expect(state.steps[6]?.action).toBe("DECIDER");
    expect(state.steps[6]?.autoAssigned).toBe(true);
    expect(recommendNextVeto(state, mapStats)).toBeNull();
    const firstMap = maps[0];
    expect(firstMap).toBeDefined();
    if (!firstMap) return;
    expect(applyVetoMap(state, firstMap).ok).toBe(false);

    const md = formatVetoBriefMarkdown(state, mapStats);
    expect(md).toContain("## Bo3 Map Veto Sequence (Cloud9 vs SEN)");
    expect(md).toContain("DECIDER");
    expect(md).toContain("picks side");

    const undone = undoVetoStep(state);
    expect(undone.completed).toBe(false);
    expect(undone.steps).toHaveLength(5);

    const undoneAgain = undoVetoStep(undone);
    expect(undoneAgain.steps).toHaveLength(4);
  });

  it("selects highest opponent WR for Cloud9 BAN and lowest for Cloud9 PICK with side call", () => {
    const start = createVetoState("SEN", maps);
    const sorted = [...mapStats].sort((a, b) => b.winRate - a.winRate);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    expect(best).toBeDefined();
    expect(worst).toBeDefined();
    if (!best || !worst) return;

    const banRec = recommendNextVeto(start, mapStats);
    expect(banRec?.action).toBe("BAN");
    expect(banRec?.mapName).toBe(best.mapName);
    expect(banRec?.mapsPlayed).toBe(best.mapsPlayed);
    if (!banRec) return;

    const afterBan1 = applyVetoMap(start, banRec.mapName);
    expect(afterBan1.ok).toBe(true);
    if (!afterBan1.ok) return;
    const oppBan = recommendNextVeto(afterBan1.value, mapStats);
    expect(oppBan?.mapName).toBe(worst.mapName);
    if (!oppBan) return;
    const afterBan2 = applyVetoMap(afterBan1.value, oppBan.mapName);
    expect(afterBan2.ok).toBe(true);
    if (!afterBan2.ok) return;

    const c9Pick = recommendNextVeto(afterBan2.value, mapStats);
    expect(c9Pick?.action).toBe("PICK");
    expect(c9Pick?.teamId).toBe("CLOUD9");
    expect(c9Pick?.recommendedSide === "ATTACK" || c9Pick?.recommendedSide === "DEFENSE").toBe(
      true,
    );
    expect(c9Pick?.rationale).toContain("selects side");
  });

  it("rejects map pools that do not contain exactly 7 unique maps", () => {
    expect(() => createVetoState("SEN", maps.slice(0, 6))).toThrow(/7 unique maps/);
  });
});

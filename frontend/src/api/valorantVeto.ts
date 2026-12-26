import type { ValorantMapStatRow } from "./types.ts";

export type VetoAction = "BAN" | "PICK" | "DECIDER";

export interface VetoSlotSpec {
  index: number;
  action: VetoAction;
  teamRole: "CLOUD9" | "OPP" | "AUTO";
  slot: number;
}

export interface VetoStepRecord {
  index: number;
  action: VetoAction;
  teamId: string;
  mapName: string;
  autoAssigned: boolean;
}

export interface ValorantVetoState {
  opponentId: string;
  maps: readonly string[];
  steps: readonly VetoStepRecord[];
  completed: boolean;
}

export interface VetoRecommendation {
  mapName: string;
  action: "BAN" | "PICK";
  teamId: string;
  opponentWinRate: number | null;
  mapsPlayed: number;
  recommendedSide: "ATTACK" | "DEFENSE" | null;
  rationale: string;
}

export type VetoResult =
  | { ok: true; value: ValorantVetoState }
  | { ok: false; error: string };

export const VCT_BO3_SCHEDULE: readonly VetoSlotSpec[] = Object.freeze([
  { index: 0, action: "BAN", teamRole: "CLOUD9", slot: 1 },
  { index: 1, action: "BAN", teamRole: "OPP", slot: 1 },
  { index: 2, action: "PICK", teamRole: "CLOUD9", slot: 1 },
  { index: 3, action: "PICK", teamRole: "OPP", slot: 1 },
  { index: 4, action: "BAN", teamRole: "CLOUD9", slot: 2 },
  { index: 5, action: "BAN", teamRole: "OPP", slot: 2 },
  { index: 6, action: "DECIDER", teamRole: "AUTO", slot: 1 },
]);

export function createVetoState(
  opponentId: string,
  maps: readonly string[],
): ValorantVetoState {
  const uniqueMaps = [...new Set(maps)];
  if (uniqueMaps.length !== 7) {
    throw new Error(`VCT Bo3 veto requires exactly 7 unique maps, got ${uniqueMaps.length}.`);
  }
  return {
    opponentId,
    maps: uniqueMaps,
    steps: [],
    completed: false,
  };
}

export function getNextVetoSlot(state: ValorantVetoState): VetoSlotSpec | null {
  if (state.completed) return null;
  return VCT_BO3_SCHEDULE[state.steps.length] ?? null;
}

export function getVetoTeamId(state: ValorantVetoState, spec: VetoSlotSpec): string {
  if (spec.teamRole === "CLOUD9") return "CLOUD9";
  if (spec.teamRole === "OPP") return state.opponentId;
  return "DECIDER";
}

export function getRemainingVetoMaps(state: ValorantVetoState): string[] {
  const used = new Set(state.steps.map((s) => s.mapName));
  return state.maps.filter((m) => !used.has(m));
}

export function applyVetoMap(state: ValorantVetoState, mapName: string): VetoResult {
  if (state.completed) {
    return { ok: false, error: "Bo3 map veto is already complete." };
  }
  const slot = getNextVetoSlot(state);
  if (!slot || slot.action === "DECIDER") {
    return { ok: false, error: "No actionable veto step remains." };
  }
  if (!state.maps.includes(mapName)) {
    return { ok: false, error: `Unknown map '${mapName}'.` };
  }
  if (state.steps.some((s) => s.mapName === mapName)) {
    return { ok: false, error: `${mapName} has already been used in this veto.` };
  }

  const nextSteps: VetoStepRecord[] = [
    ...state.steps,
    {
      index: slot.index,
      action: slot.action,
      teamId: getVetoTeamId(state, slot),
      mapName,
      autoAssigned: false,
    },
  ];

  let completed = false;
  if (nextSteps.length === 6) {
    const used = new Set(nextSteps.map((s) => s.mapName));
    const decider = state.maps.find((m) => !used.has(m));
    if (decider) {
      nextSteps.push({
        index: 6,
        action: "DECIDER",
        teamId: "DECIDER",
        mapName: decider,
        autoAssigned: true,
      });
    }
    completed = true;
  }

  return {
    ok: true,
    value: {
      opponentId: state.opponentId,
      maps: state.maps,
      steps: nextSteps,
      completed,
    },
  };
}

export function undoVetoStep(state: ValorantVetoState): ValorantVetoState {
  if (state.steps.length === 0) return state;
  const last = state.steps[state.steps.length - 1];
  const dropCount = last?.autoAssigned && state.steps.length >= 2 ? 2 : 1;
  return {
    opponentId: state.opponentId,
    maps: state.maps,
    steps: state.steps.slice(0, state.steps.length - dropCount),
    completed: false,
  };
}

function chooseStartSide(stat: ValorantMapStatRow): "ATTACK" | "DEFENSE" {
  return stat.attackWinRate <= stat.defenseWinRate ? "DEFENSE" : "ATTACK";
}

export function recommendNextVeto(
  state: ValorantVetoState,
  mapStats: readonly ValorantMapStatRow[],
): VetoRecommendation | null {
  const slot = getNextVetoSlot(state);
  if (!slot || slot.action === "DECIDER") return null;
  const remaining = getRemainingVetoMaps(state);
  if (remaining.length === 0) return null;

  const statByMap = new Map(mapStats.map((m) => [m.mapName, m]));
  const wantHighOppWr =
    (slot.teamRole === "CLOUD9" && slot.action === "BAN") ||
    (slot.teamRole === "OPP" && slot.action === "PICK");

  const ranked = [...remaining].sort((a, b) => {
    const wrA = statByMap.get(a)?.winRate ?? 0.5;
    const wrB = statByMap.get(b)?.winRate ?? 0.5;
    if (wrA !== wrB) {
      return wantHighOppWr ? wrB - wrA : wrA - wrB;
    }
    return a.localeCompare(b);
  });

  const bestMap = ranked[0];
  if (!bestMap) return null;
  const stat = statByMap.get(bestMap);
  const teamId = getVetoTeamId(state, slot);
  const wrPct = stat ? `${(stat.winRate * 100).toFixed(1)}%` : "50.0%";
  const n = stat?.mapsPlayed ?? 0;
  const recommendedSide = slot.action === "PICK" && stat ? chooseStartSide(stat) : null;

  let rationale: string;
  if (slot.action === "BAN" && slot.teamRole === "CLOUD9") {
    rationale = `Removes ${state.opponentId}'s highest-WR remaining map (${wrPct}, n=${n}).`;
  } else if (slot.action === "PICK" && slot.teamRole === "CLOUD9") {
    rationale = recommendedSide
      ? `Targets ${state.opponentId}'s lowest-WR remaining map (${wrPct}, n=${n}); ${state.opponentId} selects side (preferred C9 start: ${recommendedSide}).`
      : `Targets ${state.opponentId}'s lowest-WR remaining map (${wrPct}, n=${n}).`;
  } else if (slot.action === "PICK") {
    rationale = recommendedSide
      ? `Likely ${state.opponentId} pick (${wrPct}, n=${n}); CLOUD9 selects ${recommendedSide} start.`
      : `Likely ${state.opponentId} pick (${wrPct}, n=${n}).`;
  } else {
    rationale = `Likely ${state.opponentId} ban (weakest WR ${wrPct}, n=${n}).`;
  }

  return {
    mapName: bestMap,
    action: slot.action,
    teamId,
    opponentWinRate: stat?.winRate ?? null,
    mapsPlayed: n,
    recommendedSide,
    rationale,
  };
}

export function formatVetoBriefMarkdown(
  state: ValorantVetoState,
  mapStats: readonly ValorantMapStatRow[],
): string {
  if (state.steps.length === 0) return "";
  const statByMap = new Map(mapStats.map((m) => [m.mapName, m]));
  const lines = [`## Bo3 Map Veto Sequence (Cloud9 vs ${state.opponentId})`];
  for (const step of state.steps) {
    const stat = statByMap.get(step.mapName);
    const meta = stat ? ` — opp WR \`${(stat.winRate * 100).toFixed(1)}%\`, n=${stat.mapsPlayed}` : "";
    let sideHint = "";
    if (stat) {
      const preferred = chooseStartSide(stat);
      if (step.action === "PICK" && step.teamId === "CLOUD9") {
        sideHint = ` · ${state.opponentId} picks side (preferred C9: \`${preferred}\`)`;
      } else if (step.action === "PICK") {
        sideHint = ` · CLOUD9 picks \`${preferred}\` start`;
      } else if (step.action === "DECIDER") {
        sideHint = ` · CLOUD9 picks \`${preferred}\` start`;
      }
    }
    lines.push(`${step.index + 1}. **${step.action}** (${step.teamId}): **${step.mapName}**${meta}${sideHint}`);
  }
  return lines.join("\n");
}

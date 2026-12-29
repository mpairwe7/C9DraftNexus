import {
  getAvailableChampions,
  getCurrentGame,
  getFirstPickSide,
  getNextStep,
  type DraftSeriesState,
} from "@c9/draft-engine";
import rawSnapshot from "./demoSnapshot.json" with { type: "json" };
import type {
  ChampionMeta,
  ChampionPrior,
  ConfidenceTier,
  DemoSnapshotPayload,
  ExportBriefResponse,
  LolScoutingResponse,
  RecommendationItem,
  RecommendResponse,
  Role,
  SimulateResponse,
  ValorantScoutingResponse,
  WinProbEstimate,
} from "./types.ts";

export const DEMO_SNAPSHOT = rawSnapshot as unknown as DemoSnapshotPayload;

const ROLES: Role[] = ["TOP", "JNG", "MID", "BOT", "SUP"];
const CHAMP_META = new Map<string, ChampionMeta>(
  DEMO_SNAPSHOT.championCatalog.map((c) => [c.championId, c]),
);

const SYNERGY_PAIRS: Record<string, string[]> = {
  engage: ["teamfight", "dive", "follow-up", "pick"],
  poke: ["siege", "disengage", "safe", "prio"],
  protect: ["hypercarry", "peel", "scaling", "enchanter"],
  pick: ["global", "mobility", "burst", "early"],
};

const COUNTER_EDGES: Record<string, string[]> = {
  "anti-dash": ["dive", "mobility", "assassin"],
  "anti-dive": ["dive", "engage", "bruiser"],
  "anti-ap": ["ap", "control", "burst"],
  "anti-poke": ["poke", "siege"],
  lane: ["scaling", "hypercarry"],
};

const EMPTY_PRIOR: ChampionPrior = {
  globalPicks: 0,
  globalWins: 0,
  globalBans: 0,
  teamPicks: 0,
  teamWins: 0,
  teamBans: 0,
  oppPicks: 0,
  oppWins: 0,
  oppBans: 0,
  bluePicks: 0,
  blueWins: 0,
  redPicks: 0,
  redWins: 0,
  comfortGames: 0,
  comfortWinRate: 0.5,
};

function shrunk(wins: number, games: number, priorP = 0.5, priorN = 6): number {
  return (wins + priorP * priorN) / (games + priorN);
}

function tier(n: number): ConfidenceTier {
  if (n >= 15) return "high";
  if (n >= 6) return "medium";
  return "low";
}

function tagDelta(
  candidateId: string,
  allyPicks: readonly string[],
  enemyPicks: readonly string[],
): { syn: number; cnt: number } {
  const cTags = new Set(CHAMP_META.get(candidateId)?.tags ?? []);
  const allyTags = new Set<string>();
  for (const a of allyPicks) {
    for (const t of CHAMP_META.get(a)?.tags ?? []) allyTags.add(t);
  }
  const enemyTags = new Set<string>();
  for (const e of enemyPicks) {
    for (const t of CHAMP_META.get(e)?.tags ?? []) enemyTags.add(t);
  }

  let synHits = 0;
  for (const [src, targets] of Object.entries(SYNERGY_PAIRS)) {
    const cHasTarget = targets.some((t) => cTags.has(t));
    const allyHasTarget = targets.some((t) => allyTags.has(t));
    if ((cTags.has(src) && allyHasTarget) || (allyTags.has(src) && cHasTarget)) {
      synHits += 1;
    }
  }
  let cntHits = 0;
  for (const [src, targets] of Object.entries(COUNTER_EDGES)) {
    if (cTags.has(src) && targets.some((t) => enemyTags.has(t))) {
      cntHits += 1;
    }
  }
  return {
    syn: Math.round(Math.min(0.06, synHits * 0.014) * 10000) / 10000,
    cnt: Math.round(Math.min(0.06, cntHits * 0.016) * 10000) / 10000,
  };
}

function lookupPriors(opponentId: string, side: "ALL" | "BLUE" | "RED"): Record<string, ChampionPrior> {
  return (
    DEMO_SNAPSHOT.championPriorsByOpponentSide?.[opponentId]?.[side] ??
    DEMO_SNAPSHOT.championPriorsByOpponentSide?.TL?.[side] ??
    DEMO_SNAPSHOT.championPriors
  );
}

export function estimateBlueWinProbFromPicks(
  bluePicks: readonly string[],
  redPicks: readonly string[],
  opponentId: string,
  gameNumber: number,
): number {
  const priors = lookupPriors(opponentId, "ALL");
  const blueVals = bluePicks.map((id) => {
    const p = priors[id];
    return p ? shrunk(p.globalWins, p.globalPicks) : 0.5;
  });
  const redVals = redPicks.map((id) => {
    const p = priors[id];
    return p ? shrunk(p.globalWins, p.globalPicks) : 0.5;
  });
  const bAvg = blueVals.length ? blueVals.reduce((a, b) => a + b, 0) / blueVals.length : 0.5;
  const rAvg = redVals.length ? redVals.reduce((a, b) => a + b, 0) / redVals.length : 0.5;
  const { intercept, wrDiffCoef, gameNumberCoef } = DEMO_SNAPSHOT.winModel;
  const logit = intercept + wrDiffCoef * (bAvg - rAvg) + gameNumberCoef * ((gameNumber - 1) / 4);
  const rawBlue = 1 / (1 + Math.exp(-logit));
  return Math.round(Math.max(0.05, Math.min(0.95, rawBlue)) * 10000) / 10000;
}

function snapshotWinProb(state: DraftSeriesState, opponentId: string): WinProbEstimate {
  const game = getCurrentGame(state);
  const blueWinProb = estimateBlueWinProbFromPicks(
    game.bluePicks,
    game.redPicks,
    opponentId,
    game.gameNumber,
  );
  return {
    blueWinProb,
    redWinProb: Math.round((1 - blueWinProb) * 10000) / 10000,
    deltaFromNeutral: Math.round((blueWinProb - 0.5) * 10000) / 10000,
    sampleSize: DEMO_SNAPSHOT.initialRecommendations.winProb.sampleSize,
    modelSource: "sklearn_logreg",
    cvBrierScore: DEMO_SNAPSHOT.winModel.cvBrierScore,
    baselineBrierScore: DEMO_SNAPSHOT.winModel.baselineBrierScore,
  };
}

/** True when cross-validation shows the model does no better than always guessing the base rate. */
export function winModelLacksSkill(winProb: WinProbEstimate): boolean {
  const { cvBrierScore: cv, baselineBrierScore: baseline } = winProb;
  return typeof cv === "number" && typeof baseline === "number" && cv >= baseline;
}

export function getSnapshotLolScouting(
  teamId: string,
  opponentId: string,
  side: "BLUE" | "RED" | "ALL",
  gameNumber: number | null,
  patchWindow: string,
): LolScoutingResponse {
  const sideMap =
    DEMO_SNAPSHOT.lolScoutingByOpponentSide?.[opponentId] ??
    DEMO_SNAPSHOT.lolScoutingByOpponentSide?.TL;
  const base = sideMap?.[side] ?? DEMO_SNAPSHOT.lolScoutingByOpponent[opponentId];
  if (!base) {
    return {
      teamId,
      opponentId,
      side,
      gameNumber,
      patchWindow,
      totalSeriesGames: 0,
      opponentSideWinRate: 0.5,
      champions: [],
      playerComfort: [],
      recentSeries: [],
      evidenceNote: `Snapshot unavailable for ${opponentId}.`,
    };
  }
  const gameTag = gameNumber ? `G${gameNumber}` : "All Games";
  const isFilteredPatch = patchWindow !== "14.22-14.24";
  const patchLabel = isFilteredPatch
    ? `14.22-14.24 aggregate (patch ${patchWindow} needs live API)`
    : "14.22-14.24";
  return {
    ...base,
    teamId,
    side,
    gameNumber,
    patchWindow: "14.22-14.24",
    evidenceNote: `Snapshot slice: ${opponentId} | ${side} | ${gameTag} | ${patchLabel} (n=${base.totalSeriesGames} games).`,
  };
}

export function getSnapshotValorantScouting(
  teamId: string,
  opponentId: string,
  mapName: string,
): ValorantScoutingResponse {
  const oppMaps =
    DEMO_SNAPSHOT.valorantScoutingByOpponentMap[opponentId] ??
    DEMO_SNAPSHOT.valorantScoutingByOpponentMap.SEN;
  const hit = oppMaps?.[mapName] ?? oppMaps?.Ascent;
  if (!hit) {
    return {
      teamId,
      opponentId,
      mapName,
      totalMaps: 0,
      totalRounds: 0,
      mapStats: [],
      operatorTendencies: [],
      utilityEfficiency: [],
      agentComps: [],
      evidenceNote: `Snapshot unavailable for ${opponentId} on ${mapName}.`,
    };
  }
  return { ...hit, teamId };
}

export function computeSnapshotRecommendations(
  state: DraftSeriesState,
  targetTeamId: string,
  patchWindow: string,
  topK = 6,
): RecommendResponse {
  const started = performance.now();
  const game = getCurrentGame(state);
  const next = getNextStep(state);
  const available = getAvailableChampions(state);
  const seriesOpponentId = state.teamAId === "CLOUD9" ? state.teamBId : state.teamAId;
  const actingTeamId = next?.teamId ?? targetTeamId;
  const actingOpponentId = actingTeamId === state.teamAId ? state.teamBId : state.teamAId;
  const activeSide = next?.side ?? "BLUE";
  const oppSide = activeSide === "BLUE" ? "RED" : "BLUE";
  const evidenceSide = next?.action === "BAN" ? oppSide : activeSide;
  const priors = lookupPriors(seriesOpponentId, evidenceSide);
  const winProb = snapshotWinProb(state, seriesOpponentId);

  if (!next || available.length === 0) {
    return {
      nextStepIndex: null,
      nextSide: null,
      nextAction: null,
      nextTeamId: null,
      winProb,
      recommendations: [],
      availableCount: available.length,
      fearlessLockedCount: state.fearlessLockouts.length,
      filterSummary: `${activeSide} · G${game.gameNumber} · ${patchWindow}`,
      computeMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }

  const allyPicks = next.side === "BLUE" ? game.bluePicks : game.redPicks;
  const enemyPicks = next.side === "BLUE" ? game.redPicks : game.bluePicks;
  const filledRoles = new Set<Role>(allyPicks.map((id) => CHAMP_META.get(id)?.role ?? "MID"));
  const totalGames = Math.max(1, DEMO_SNAPSHOT.initialRecommendations.winProb.sampleSize);

  const isFilteredPatch = patchWindow !== "14.22-14.24";
  const patchSuffix = isFilteredPatch ? ` (14.22-14.24 agg; ${patchWindow} needs live API)` : "";
  const filterSummary = `${next.side} · G${game.gameNumber} · 14.22-14.24${isFilteredPatch ? "*" : ""}`;

  const items: RecommendationItem[] = available.map((cid) => {
    const meta = CHAMP_META.get(cid);
    const role: Role = meta?.role ?? "MID";
    const prior = priors[cid] ?? EMPTY_PRIOR;
    const isCloud9Turn = actingTeamId === "CLOUD9";
    const actingPicks = isCloud9Turn ? prior.teamPicks : prior.oppPicks;
    const actingWins = isCloud9Turn ? prior.teamWins : prior.oppWins;
    const actingBans = isCloud9Turn ? (prior.teamBans ?? 0) : prior.oppBans;
    const enemyPriorPicks = isCloud9Turn ? prior.oppPicks : prior.teamPicks;
    const enemyPriorWins = isCloud9Turn ? prior.oppWins : prior.teamWins;
    const enemyPriorBans = isCloud9Turn ? prior.oppBans : (prior.teamBans ?? 0);
    const actingComfortGames = isCloud9Turn
      ? prior.comfortGames
      : (DEMO_SNAPSHOT.opponentComfortGames?.[actingTeamId]?.[cid] ?? 0);
    const actingComfortWinRate = isCloud9Turn
      ? prior.comfortWinRate
      : (DEMO_SNAPSHOT.opponentComfortWinRates[actingTeamId]?.[cid] ?? 0.5);
    const baseWr = shrunk(prior.globalWins, prior.globalPicks);
    const sidePicks = next.side === "BLUE" ? prior.bluePicks : prior.redPicks;
    const sideWins = next.side === "BLUE" ? prior.blueWins : prior.redWins;
    const sideWr = shrunk(sideWins, sidePicks, baseWr);
    const oppWr = shrunk(enemyPriorWins, enemyPriorPicks, baseWr);
    const teamWr = shrunk(actingWins, actingPicks, baseWr);
    const comfortHit = Math.min(1, (actingComfortGames / 6) * 0.65 + actingComfortWinRate * 0.35);
    const propensity = Math.min(1, enemyPriorPicks / Math.max(3, totalGames * 0.16));
    const isBan = next.action === "BAN";

    let synBonus: number;
    let counterBonus: number;
    let winDelta: number;
    let score: number;
    let n: number;
    let winsCited: number;
    let picksCited: number;
    let bansCited: number;
    let rationale: string;
    let note: string;
    if (isBan) {
      synBonus = 0;
      counterBonus = tagDelta(cid, enemyPicks, allyPicks).cnt;
      n = enemyPriorPicks;
      winsCited = enemyPriorWins;
      picksCited = enemyPriorPicks;
      bansCited = enemyPriorBans;
      winDelta = (oppWr - 0.5) * 0.65 + (baseWr - 0.5) * 0.35;
      const oppThreat = propensity * 0.42 + Math.max(0, oppWr - 0.46) * 0.9;
      score = winDelta * 90 + oppThreat * 24 + counterBonus * 35 - (actingComfortGames >= 4 ? 2.2 : 0);
      rationale = `Denies ${actingOpponentId} ${evidenceSide} priority (propensity ${Math.round(propensity * 100)}%, opp WR ${(oppWr * 100).toFixed(1)}%, global n=${prior.globalPicks}).`;
      note = `Opponent threat slice ${actingOpponentId} | ${evidenceSide} | All games | 14.22-14.24${patchSuffix}`;
    } else {
      const delta = tagDelta(cid, allyPicks, enemyPicks);
      synBonus = delta.syn;
      counterBonus = delta.cnt;
      n = actingPicks;
      winsCited = actingWins;
      picksCited = actingPicks;
      bansCited = actingBans;
      const roleFit = filledRoles.has(role) ? -0.14 : 0;
      winDelta = teamWr * 0.55 + sideWr * 0.45 - 0.5 + synBonus + counterBonus + roleFit * 0.15;
      score = winDelta * 100 + comfortHit * 14 + propensity * 3.5 + roleFit * 45;
      rationale = `${role} fit for ${actingTeamId}; comfort ${Math.round(comfortHit * 100)}%, side WR ${(sideWr * 100).toFixed(1)}%, syn +${(synBonus * 100).toFixed(1)}%, cnt +${(counterBonus * 100).toFixed(1)}%.`;
      note = `Team pick slice ${actingTeamId} vs ${actingOpponentId} | ${evidenceSide} | All games | 14.22-14.24${patchSuffix}`;
    }

    return {
      championId: cid,
      displayName: meta?.displayName ?? cid,
      role,
      action: next.action,
      score: Math.round(score * 100) / 100,
      winDelta: Math.round(winDelta * 10000) / 10000,
      comfortHit: Math.round(comfortHit * 1000) / 1000,
      propensity: Math.round(propensity * 1000) / 1000,
      synergyBonus: synBonus,
      counterBonus,
      sampleSize: n,
      confidenceTier: tier(n),
      rationale,
      evidence: {
        source: "GRID-schema Snapshot",
        teamId: actingTeamId,
        opponentId: actingOpponentId,
        side: evidenceSide,
        gameNumber: null,
        patchWindow: "14.22-14.24",
        sampleSize: n,
        wins: winsCited,
        picks: picksCited,
        bans: bansCited,
        note,
      },
    };
  });

  items.sort((a, b) => b.score - a.score);
  return {
    nextStepIndex: next.index,
    nextSide: next.side,
    nextAction: next.action,
    nextTeamId: next.teamId,
    winProb,
    recommendations: items.slice(0, topK),
    availableCount: available.length,
    fearlessLockedCount: state.fearlessLockouts.length,
    filterSummary,
    computeMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

export function computeSnapshotSimulation(state: DraftSeriesState, iterations = 400, seed = 42): SimulateResponse {
  const started = performance.now();
  let s = seed >>> 0;
  const rng = () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  const game = getCurrentGame(state);
  const locked = new Set(state.fearlessLockouts.map((e) => e.championId));
  const priors = lookupPriors(state.teamBId, "ALL");
  const oppComfort = DEMO_SNAPSHOT.opponentComfortGames?.[state.teamBId] ?? {};

  let aComfortRemaining = 0;
  let bComfortRemaining = 0;
  const roleStress = ROLES.map((role) => {
    const inRole = state.championPool.filter((id) => (CHAMP_META.get(id)?.role ?? "MID") === role);
    const rem = inRole.filter((id) => !locked.has(id)).length;
    const teamALocked = state.fearlessLockouts.filter(
      (e) => e.pickedByTeamId === state.teamAId && (CHAMP_META.get(e.championId)?.role ?? "MID") === role,
    ).length;
    const teamBLocked = state.fearlessLockouts.filter(
      (e) => e.pickedByTeamId === state.teamBId && (CHAMP_META.get(e.championId)?.role ?? "MID") === role,
    ).length;
    for (const cid of inRole) {
      if (locked.has(cid)) continue;
      if ((priors[cid]?.comfortGames ?? 0) >= 2) aComfortRemaining += 1;
      if ((oppComfort[cid] ?? 0) >= 2) bComfortRemaining += 1;
    }
    return {
      role,
      teamALocked,
      teamBLocked,
      remainingViable: rem,
      stressPct: Math.round((1 - rem / Math.max(1, inRole.length)) * 1000) / 10,
    };
  });

  const { blueWinProb } = snapshotWinProb(state, state.teamBId);
  const teamAIsBlue = game.blueTeamId === state.teamAId;
  const currentAWinProb = teamAIsBlue ? blueWinProb : 1 - blueWinProb;
  const poolEdge = Math.max(-0.08, Math.min(0.08, (aComfortRemaining - bComfortRemaining) * 0.008));

  const counts: Record<string, number> = { "3-0": 0, "3-1": 0, "3-2": 0, "2-3": 0, "1-3": 0, "0-3": 0 };
  let aWinsTotal = 0;
  let totalGames = 0;
  for (let i = 0; i < iterations; i += 1) {
    let aw = state.teamAWins;
    let bw = state.teamBWins;
    let firstGame = true;
    let blueIsA = teamAIsBlue;
    while (aw < 3 && bw < 3) {
      let pA: number;
      if (firstGame && !game.completed) {
        pA = currentAWinProb;
        firstGame = false;
      } else {
        const sideBump = blueIsA ? 0.03 : -0.03;
        pA = Math.max(0.15, Math.min(0.85, 0.5 + sideBump + poolEdge + (rng() * 0.12 - 0.06)));
      }
      if (rng() < pA) aw += 1;
      else bw += 1;
      blueIsA = !blueIsA;
    }
    const key = `${aw}-${bw}`;
    counts[key] = (counts[key] ?? 0) + 1;
    if (aw === 3) aWinsTotal += 1;
    totalGames += aw + bw;
  }

  const scoreDistribution: Record<string, number> = {};
  for (const [k, v] of Object.entries(counts)) {
    scoreDistribution[k] = Math.round((v / iterations) * 10000) / 10000;
  }
  return {
    teamAId: state.teamAId,
    teamBId: state.teamBId,
    teamASeriesWinProb: Math.round((aWinsTotal / iterations) * 10000) / 10000,
    teamBSeriesWinProb: Math.round((1 - aWinsTotal / iterations) * 10000) / 10000,
    expectedGames: Math.round((totalGames / iterations) * 100) / 100,
    scoreDistribution,
    roleStress,
    iterations,
    seed,
    computeMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

export function buildSnapshotBrief(
  state: DraftSeriesState,
  targetTeamId: string,
  patchWindow: string,
  title: "LOL" | "VALORANT" = "LOL",
  valorantMap = "Ascent",
  valorantOpponentId = "SEN",
): ExportBriefResponse {
  const game = getCurrentGame(state);
  const recs = computeSnapshotRecommendations(state, targetTeamId, patchWindow, 5);
  const sim = computeSnapshotSimulation(state, 300, 42);
  const generatedAt = new Date().toISOString();
  const lines = [
    `# C9 DraftNexus Coach Brief — ${state.teamAId} vs ${state.teamBId}`,
    "",
    `- Generated: \`${generatedAt}\` (Snapshot Mode)`,
    `- Series Score: **${state.teamAId} ${state.teamAWins} – ${state.teamBWins} ${state.teamBId}**`,
    `- Current Game: **Game ${game.gameNumber}** (\`${game.blueTeamId}\` Blue vs \`${game.redTeamId}\` Red, ${getFirstPickSide(game) === "RED" ? "Red" : "Blue"} picks first)`,
    `- Live Win Probability: **${game.blueTeamId} ${(recs.winProb.blueWinProb * 100).toFixed(1)}%** vs **${game.redTeamId} ${(recs.winProb.redWinProb * 100).toFixed(1)}%**`,
    ...(winModelLacksSkill(recs.winProb)
      ? [
          `- Model caution: no measured skill over always guessing the base rate (cross-validated Brier ${recs.winProb.cvBrierScore?.toFixed(3)} vs ${recs.winProb.baselineBrierScore?.toFixed(3)}; lower is better)`,
        ]
      : []),
    `- Projected Bo5 Win Odds: **${state.teamAId} ${(sim.teamASeriesWinProb * 100).toFixed(1)}%** (E[games]=${sim.expectedGames})`,
    "",
    `## Fearless Lockouts (${state.fearlessLockouts.length})`,
    state.fearlessLockouts.length
      ? state.fearlessLockouts.map((e) => `- G${e.gameNumber} ${e.pickedByTeamId}: ${e.championId}`).join("\n")
      : "- None yet.",
    "",
    `## Top Recommendations (${recs.nextSide ?? "N/A"} ${recs.nextAction ?? "COMPLETE"})`,
    ...recs.recommendations.map(
      (r) => `- **${r.displayName}** (${r.role}) — score \`${r.score.toFixed(1)}\`, win delta \`${(r.winDelta * 100).toFixed(1)}%\`, n=\`${r.sampleSize}\` (${r.confidenceTier})`,
    ),
  ];
  if (title === "VALORANT") {
    const vScout = getSnapshotValorantScouting(targetTeamId, valorantOpponentId, valorantMap);
    lines.push(
      "",
      `## VALORANT Scouting Snapshot (${vScout.opponentId} on ${vScout.mapName}, n=${vScout.totalMaps} maps / ${vScout.totalRounds} rounds)`,
    );
    const op = vScout.operatorTendencies[0];
    if (op) {
      lines.push(
        `- Operator: **${op.playerName}** (${op.agent}) — buy rate \`${Math.round(op.buyRate * 100)}%\`, FK/FD \`${op.fkFdRatio.toFixed(2)}\`, side \`${op.preferredSide}\``,
      );
    }
    for (const u of vScout.utilityEfficiency) {
      lines.push(`- ${u.metric}: \`${u.teamValue}${u.unit}\` (baseline \`${u.leagueBaseline}${u.unit}\`, n=${u.roundsSampled} rounds)`);
    }
  }
  return {
    generatedAt,
    filename: `c9-draftnexus-${state.teamAId.toLowerCase()}-vs-${state.teamBId.toLowerCase()}-g${game.gameNumber}.md`,
    markdown: lines.join("\n") + "\n",
    payload: {
      seriesId: state.seriesId,
      generatedAt,
      mode: "snapshot",
      winProb: recs.winProb,
      recommendations: recs.recommendations,
      simulation: sim,
      fearlessLockouts: state.fearlessLockouts,
    },
  };
}

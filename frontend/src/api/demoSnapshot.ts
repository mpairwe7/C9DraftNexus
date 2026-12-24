import {
  getAvailableChampions,
  getCurrentGame,
  getNextStep,
  type DraftSeriesState,
} from "@c9/draft-engine";
import rawSnapshot from "./demoSnapshot.json" with { type: "json" };
import type {
  ChampionMeta,
  ConfidenceTier,
  DemoSnapshotPayload,
  ExportBriefResponse,
  LolScoutingResponse,
  RecommendationItem,
  RecommendResponse,
  Role,
  SimulateResponse,
  ValorantScoutingResponse,
} from "./types.ts";

export const DEMO_SNAPSHOT = rawSnapshot as unknown as DemoSnapshotPayload;

const ROLES: Role[] = ["TOP", "JNG", "MID", "BOT", "SUP"];
const CHAMP_META = new Map<string, ChampionMeta>(
  DEMO_SNAPSHOT.championCatalog.map((c) => [c.championId, c]),
);

function shrunk(wins: number, games: number, priorP = 0.5, priorN = 6): number {
  return (wins + priorP * priorN) / (games + priorN);
}

function tier(n: number): ConfidenceTier {
  if (n >= 15) return "high";
  if (n >= 6) return "medium";
  return "low";
}

export function getSnapshotLolScouting(
  teamId: string,
  opponentId: string,
  side: "BLUE" | "RED" | "ALL",
  gameNumber: number | null,
  patchWindow: string,
): LolScoutingResponse {
  const base =
    DEMO_SNAPSHOT.lolScoutingByOpponent[opponentId] ??
    DEMO_SNAPSHOT.lolScoutingByOpponent.TL;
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
  return {
    ...base,
    teamId,
    side,
    gameNumber,
    patchWindow,
    evidenceNote: `Static demo snapshot for ${opponentId} | ${side} | ${gameTag} | ${patchWindow} (base n=${base.totalSeriesGames} games).`,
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
  const opponentId = targetTeamId === state.teamAId ? state.teamBId : state.teamAId;
  const activeSide = next?.side ?? "BLUE";

  const blueVals = game.bluePicks.map((id) => {
    const p = DEMO_SNAPSHOT.championPriors[id];
    return p ? shrunk(p.globalWins, p.globalPicks) : 0.5;
  });
  const redVals = game.redPicks.map((id) => {
    const p = DEMO_SNAPSHOT.championPriors[id];
    return p ? shrunk(p.globalWins, p.globalPicks) : 0.5;
  });
  const bAvg = blueVals.length ? blueVals.reduce((a, b) => a + b, 0) / blueVals.length : 0.5;
  const rAvg = redVals.length ? redVals.reduce((a, b) => a + b, 0) / redVals.length : 0.5;
  const logit = 0.14 + (bAvg - rAvg) * 5.2;
  const rawBlue = 1 / (1 + Math.exp(-logit));
  const blueWinProb = Math.round(Math.max(0.05, Math.min(0.95, rawBlue)) * 10000) / 10000;

  if (!next || available.length === 0) {
    return {
      nextStepIndex: null,
      nextSide: null,
      nextAction: null,
      nextTeamId: null,
      winProb: {
        blueWinProb,
        redWinProb: Math.round((1 - blueWinProb) * 10000) / 10000,
        deltaFromNeutral: Math.round((blueWinProb - 0.5) * 10000) / 10000,
        sampleSize: DEMO_SNAPSHOT.initialRecommendations.winProb.sampleSize,
        modelSource: "snapshot_empirical_bayes",
      },
      recommendations: [],
      availableCount: available.length,
      fearlessLockedCount: state.fearlessLockouts.length,
      filterSummary: `${activeSide} · G${game.gameNumber} · ${patchWindow}`,
      computeMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }

  const allyPicks = next.side === "BLUE" ? game.bluePicks : game.redPicks;
  const filledRoles = new Set<Role>(
    allyPicks.map((id) => CHAMP_META.get(id)?.role ?? "MID"),
  );

  const items: RecommendationItem[] = available.map((cid) => {
    const meta = CHAMP_META.get(cid);
    const role: Role = meta?.role ?? "MID";
    const prior = DEMO_SNAPSHOT.championPriors[cid] ?? {
      globalPicks: 0,
      globalWins: 0,
      globalBans: 0,
      teamPicks: 0,
      teamWins: 0,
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
    const baseWr = shrunk(prior.globalWins, prior.globalPicks);
    const sidePicks = next.side === "BLUE" ? prior.bluePicks : prior.redPicks;
    const sideWins = next.side === "BLUE" ? prior.blueWins : prior.redWins;
    const sideWr = shrunk(sideWins, sidePicks, baseWr);
    const oppWr = shrunk(prior.oppWins, prior.oppPicks, baseWr);
    const teamWr = shrunk(prior.teamWins, prior.teamPicks, baseWr);
    const comfortHit = Math.min(1, (prior.comfortGames / 6) * 0.65 + prior.comfortWinRate * 0.35);
    const totalGames = Math.max(1, DEMO_SNAPSHOT.initialRecommendations.winProb.sampleSize);
    const propensity = Math.min(1, prior.oppPicks / Math.max(3, totalGames * 0.16));
    const oppSide = next.side === "BLUE" ? "RED" : "BLUE";
    const evidenceSide = next.action === "BAN" ? oppSide : next.side;
    const n = next.action === "BAN" ? prior.oppPicks : prior.teamPicks;

    let winDelta: number;
    let score: number;
    let rationale: string;
    if (next.action === "BAN") {
      winDelta = (oppWr - 0.5) * 0.65 + (baseWr - 0.5) * 0.35;
      const oppThreat = propensity * 0.42 + Math.max(0, oppWr - 0.46) * 0.9;
      score = winDelta * 90 + oppThreat * 24 - (prior.comfortGames >= 4 ? 2.2 : 0);
      rationale = `Snapshot ban priority vs ${opponentId} (propensity ${Math.round(propensity * 100)}%, opp WR ${(oppWr * 100).toFixed(1)}%, n=${n}).`;
    } else {
      const roleFit = filledRoles.has(role) ? -0.14 : 0;
      winDelta = teamWr * 0.55 + sideWr * 0.45 - 0.5 + roleFit * 0.15;
      score = winDelta * 100 + comfortHit * 14 + propensity * 3.5 + roleFit * 45;
      rationale = `Snapshot ${role} fit for ${next.teamId} (comfort ${Math.round(comfortHit * 100)}%, side WR ${(sideWr * 100).toFixed(1)}%).`;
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
      synergyBonus: 0,
      counterBonus: 0,
      sampleSize: n,
      confidenceTier: tier(n),
      rationale,
      evidence: {
        source: "GRID-schema Snapshot",
        teamId: next.teamId,
        opponentId,
        side: evidenceSide,
        gameNumber: null,
        patchWindow,
        sampleSize: n,
        wins: next.action === "BAN" ? prior.oppWins : prior.teamWins,
        picks: next.action === "BAN" ? prior.oppPicks : prior.teamPicks,
        bans: next.action === "BAN" ? prior.oppBans : 0,
        note: `Offline snapshot mode | ${evidenceSide} | All games | ${patchWindow}`,
      },
    };
  });

  items.sort((a, b) => b.score - a.score);
  return {
    nextStepIndex: next.index,
    nextSide: next.side,
    nextAction: next.action,
    nextTeamId: next.teamId,
    winProb: {
      blueWinProb,
      redWinProb: Math.round((1 - blueWinProb) * 10000) / 10000,
      deltaFromNeutral: Math.round((blueWinProb - 0.5) * 10000) / 10000,
      sampleSize: DEMO_SNAPSHOT.initialRecommendations.winProb.sampleSize,
      modelSource: "snapshot_empirical_bayes",
    },
    recommendations: items.slice(0, topK),
    availableCount: available.length,
    fearlessLockedCount: state.fearlessLockouts.length,
    filterSummary: `${next.side} · G${game.gameNumber} · ${patchWindow}`,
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
  const locked = new Set(state.fearlessLockouts.map((e) => e.championId));
  const roleStress = ROLES.map((role) => {
    const inRole = state.championPool.filter((id) => (CHAMP_META.get(id)?.role ?? "MID") === role);
    const rem = inRole.filter((id) => !locked.has(id)).length;
    const teamALocked = state.fearlessLockouts.filter(
      (e) => e.pickedByTeamId === state.teamAId && (CHAMP_META.get(e.championId)?.role ?? "MID") === role,
    ).length;
    const teamBLocked = state.fearlessLockouts.filter(
      (e) => e.pickedByTeamId === state.teamBId && (CHAMP_META.get(e.championId)?.role ?? "MID") === role,
    ).length;
    return {
      role,
      teamALocked,
      teamBLocked,
      remainingViable: rem,
      stressPct: Math.round((1 - rem / Math.max(1, inRole.length)) * 1000) / 10,
    };
  });

  const counts: Record<string, number> = { "3-0": 0, "3-1": 0, "3-2": 0, "2-3": 0, "1-3": 0, "0-3": 0 };
  let aWinsTotal = 0;
  let totalGames = 0;
  for (let i = 0; i < iterations; i += 1) {
    let aw = state.teamAWins;
    let bw = state.teamBWins;
    while (aw < 3 && bw < 3) {
      if (rng() < 0.52) aw += 1;
      else bw += 1;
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
    `- Current Game: **Game ${game.gameNumber}** (\`${game.blueTeamId}\` Blue vs \`${game.redTeamId}\` Red)`,
    `- Live Win Probability: **${game.blueTeamId} ${(recs.winProb.blueWinProb * 100).toFixed(1)}%** vs **${game.redTeamId} ${(recs.winProb.redWinProb * 100).toFixed(1)}%**`,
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

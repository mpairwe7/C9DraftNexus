import { DRAFT_SCHEDULE, getFirstPickSide, getStepSpec } from "./schedule.ts";
import type { DraftSeriesState } from "./types.ts";

export function assertSeriesInvariants(state: DraftSeriesState): readonly string[] {
  const violations: string[] = [];
  const pool = new Set(state.championPool);

  if (state.teamAId.trim().length === 0 || state.teamBId.trim().length === 0) {
    violations.push("Series team IDs must be non-empty.");
  }
  if (state.teamAId === state.teamBId) {
    violations.push("Series teamAId and teamBId must be distinct.");
  }
  if (state.games.length === 0 || state.games.length > 5) {
    violations.push(`Expected 1..5 games in Bo5, got ${state.games.length}.`);
  }
  if (
    !Number.isInteger(state.currentGameIndex) ||
    state.currentGameIndex < 0 ||
    state.currentGameIndex >= state.games.length
  ) {
    violations.push(`Invalid currentGameIndex ${state.currentGameIndex}.`);
  }

  const priorPicked = new Set<string>();
  let countedAWins = 0;
  let countedBWins = 0;
  let completedGameCount = 0;

  for (let gIdx = 0; gIdx < state.games.length; gIdx += 1) {
    const game = state.games[gIdx];
    if (!game) {
      violations.push(`Game index ${gIdx} is missing.`);
      continue;
    }
    if (game.gameNumber !== gIdx + 1) {
      violations.push(`Game index ${gIdx} has non-sequential gameNumber ${game.gameNumber}.`);
    }
    if (game.blueTeamId === game.redTeamId) {
      violations.push(`Game ${game.gameNumber} assigns same team to both sides.`);
    }
    const teamsValid =
      (game.blueTeamId === state.teamAId && game.redTeamId === state.teamBId) ||
      (game.blueTeamId === state.teamBId && game.redTeamId === state.teamAId);
    if (!teamsValid) {
      violations.push(`Game ${game.gameNumber} sides do not match series teams.`);
    }

    const seenInGame = new Set<string>();
    const gamePicked: string[] = [];

    for (let i = 0; i < game.actions.length; i += 1) {
      const action = game.actions[i];
      const spec = getStepSpec(i, getFirstPickSide(game));
      if (!action || !spec) {
        violations.push(`Game ${game.gameNumber} exceeded 20 actions at index ${i}.`);
        continue;
      }
      if (action.stepIndex !== spec.index || action.side !== spec.side || action.action !== spec.action) {
        violations.push(`Game ${game.gameNumber} step ${i} violates canonical draft schedule.`);
      }
      const expectedTeam = spec.side === "BLUE" ? game.blueTeamId : game.redTeamId;
      if (action.teamId !== expectedTeam) {
        violations.push(`Game ${game.gameNumber} step ${i} teamId mismatch.`);
      }
      if (!pool.has(action.championId)) {
        violations.push(`Game ${game.gameNumber} references unknown champion '${action.championId}'.`);
      }
      if (seenInGame.has(action.championId)) {
        violations.push(`Game ${game.gameNumber} duplicates champion '${action.championId}'.`);
      }
      if (priorPicked.has(action.championId)) {
        violations.push(`Game ${game.gameNumber} violates Fearless lockout for '${action.championId}'.`);
      }
      seenInGame.add(action.championId);
      if (action.action === "PICK") {
        gamePicked.push(action.championId);
      }
    }

    const expectedBlueBans = game.actions
      .filter((a) => a.side === "BLUE" && a.action === "BAN")
      .map((a) => a.championId);
    const expectedRedBans = game.actions
      .filter((a) => a.side === "RED" && a.action === "BAN")
      .map((a) => a.championId);
    const expectedBluePicks = game.actions
      .filter((a) => a.side === "BLUE" && a.action === "PICK")
      .map((a) => a.championId);
    const expectedRedPicks = game.actions
      .filter((a) => a.side === "RED" && a.action === "PICK")
      .map((a) => a.championId);
    const listsMatch =
      JSON.stringify(game.blueBans) === JSON.stringify(expectedBlueBans) &&
      JSON.stringify(game.redBans) === JSON.stringify(expectedRedBans) &&
      JSON.stringify(game.bluePicks) === JSON.stringify(expectedBluePicks) &&
      JSON.stringify(game.redPicks) === JSON.stringify(expectedRedPicks);
    if (!listsMatch) {
      violations.push(`Game ${game.gameNumber} pick/ban summary arrays diverge from actions.`);
    }

    if (game.completed) {
      completedGameCount += 1;
      if (game.actions.length !== DRAFT_SCHEDULE.length) {
        violations.push(`Completed Game ${game.gameNumber} has ${game.actions.length} actions instead of 20.`);
      }
      if (game.winnerTeamId === state.teamAId) {
        countedAWins += 1;
      } else if (game.winnerTeamId === state.teamBId) {
        countedBWins += 1;
      } else {
        violations.push(`Completed Game ${game.gameNumber} has invalid winner '${String(game.winnerTeamId)}'.`);
      }
      for (const champ of gamePicked) {
        priorPicked.add(champ);
      }
    } else if (game.winnerTeamId !== null) {
      violations.push(`Incomplete Game ${game.gameNumber} must have winnerTeamId=null.`);
    }
    if (game.completed && gIdx !== completedGameCount - 1) {
      violations.push(`Completed Game ${game.gameNumber} cannot appear after an incomplete game.`);
    }
  }

  const expectedComplete = Math.max(state.teamAWins, state.teamBWins) === 3;
  const expectedGameCount = expectedComplete ? completedGameCount : completedGameCount + 1;
  if (state.games.length !== expectedGameCount) {
    violations.push(`Expected ${expectedGameCount} games for ${completedGameCount} completed games, got ${state.games.length}.`);
  }
  const expectedIndex = expectedComplete ? completedGameCount - 1 : completedGameCount;
  if (state.currentGameIndex !== expectedIndex) {
    violations.push(`Expected currentGameIndex ${expectedIndex}, got ${state.currentGameIndex}.`);
  }

  if (state.teamAWins !== countedAWins || state.teamBWins !== countedBWins) {
    violations.push(
      `Series score (${state.teamAWins}-${state.teamBWins}) disagrees with game winners (${countedAWins}-${countedBWins}).`,
    );
  }

  const expectedLockouts = completedGameCount * 10;
  if (state.fearlessLockouts.length !== expectedLockouts) {
    violations.push(
      `Expected ${expectedLockouts} Fearless lockouts for ${completedGameCount} completed games, got ${state.fearlessLockouts.length}.`,
    );
  }
  const expectedLockoutsMeta = new Map<string, { gameNumber: number; pickedByTeamId: string; side: string }>();
  for (const game of state.games) {
    if (!game.completed) continue;
    for (const action of game.actions) {
      if (action.action === "PICK") {
        expectedLockoutsMeta.set(action.championId, {
          gameNumber: game.gameNumber,
          pickedByTeamId: action.teamId,
          side: action.side,
        });
      }
    }
  }
  const lockedSet = new Set(state.fearlessLockouts.map((entry) => entry.championId));
  if (lockedSet.size !== state.fearlessLockouts.length) {
    violations.push("Duplicate champion found inside fearlessLockouts.");
  }
  if (lockedSet.size !== priorPicked.size) {
    violations.push("fearlessLockouts count does not match completed game picks.");
  } else {
    for (const entry of state.fearlessLockouts) {
      const meta = expectedLockoutsMeta.get(entry.championId);
      if (
        !meta ||
        meta.gameNumber !== entry.gameNumber ||
        meta.pickedByTeamId !== entry.pickedByTeamId ||
        meta.side !== entry.side
      ) {
        violations.push(`Fearless lockout metadata mismatch for '${entry.championId}'.`);
      }
    }
  }

  if (state.completed !== expectedComplete) {
    violations.push(`Series completed=${String(state.completed)} disagrees with score ${state.teamAWins}-${state.teamBWins}.`);
  }
  if (state.completed) {
    const expectedWinner = state.teamAWins === 3 ? state.teamAId : state.teamBId;
    if (state.winnerTeamId !== expectedWinner) {
      violations.push(`Series winner mismatch: got ${String(state.winnerTeamId)}, expected ${expectedWinner}.`);
    }
  } else if (state.winnerTeamId !== null) {
    violations.push("Incomplete series must have winnerTeamId=null.");
  }

  return Object.freeze(violations);
}

import { DRAFT_SCHEDULE } from "./schedule.ts";
import type { DraftSeriesState } from "./types.ts";

export function assertSeriesInvariants(state: DraftSeriesState): readonly string[] {
  const violations: string[] = [];
  const pool = new Set(state.championPool);

  if (state.games.length === 0 || state.games.length > 5) {
    violations.push(`Expected 1..5 games in Bo5, got ${state.games.length}.`);
  }
  if (state.currentGameIndex < 0 || state.currentGameIndex >= state.games.length) {
    violations.push(`Invalid currentGameIndex ${state.currentGameIndex}.`);
  }

  const priorPicked = new Set<string>();
  let countedAWins = 0;
  let countedBWins = 0;
  let completedGameCount = 0;

  for (const game of state.games) {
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
      const spec = DRAFT_SCHEDULE[i];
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
    }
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
  const lockedSet = new Set(state.fearlessLockouts.map((entry) => entry.championId));
  if (lockedSet.size !== state.fearlessLockouts.length) {
    violations.push("Duplicate champion found inside fearlessLockouts.");
  }
  if (lockedSet.size !== priorPicked.size) {
    violations.push("fearlessLockouts count does not match completed game picks.");
  } else {
    for (const champ of priorPicked) {
      if (!lockedSet.has(champ)) {
        violations.push(`Picked champion '${champ}' missing from fearlessLockouts.`);
      }
    }
  }

  const expectedComplete = Math.max(state.teamAWins, state.teamBWins) === 3;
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

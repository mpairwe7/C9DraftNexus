import { DRAFT_SCHEDULE, getFirstPickSide, getStepSpec } from "./schedule.ts";
import type {
  CreateSeriesParams,
  DraftActionRecord,
  DraftError,
  DraftGameState,
  DraftResult,
  DraftSeriesState,
  DraftStepSpec,
  FearlessLockoutEntry,
  ReplayEvent,
  Side,
} from "./types.ts";

function err<T>(error: DraftError): DraftResult<T> {
  return { ok: false, error };
}

function ok<T>(value: T): DraftResult<T> {
  return { ok: true, value };
}

function makeEmptyGame(gameNumber: number, blueTeamId: string, redTeamId: string): DraftGameState {
  return Object.freeze({
    gameNumber,
    blueTeamId,
    redTeamId,
    actions: Object.freeze([]),
    blueBans: Object.freeze([]),
    redBans: Object.freeze([]),
    bluePicks: Object.freeze([]),
    redPicks: Object.freeze([]),
    winnerTeamId: null,
    completed: false,
  });
}

function resolveSides(
  teamAId: string,
  teamBId: string,
  blueTeamId?: string,
): DraftResult<Readonly<{ blueTeamId: string; redTeamId: string }>> {
  const chosenBlue = blueTeamId ?? teamAId;
  if (chosenBlue === teamAId) {
    return ok({ blueTeamId: teamAId, redTeamId: teamBId });
  }
  if (chosenBlue === teamBId) {
    return ok({ blueTeamId: teamBId, redTeamId: teamAId });
  }
  return err({
    code: "INVALID_SIDE_ASSIGNMENT",
    message: `Blue side team '${chosenBlue}' is not part of series (${teamAId} vs ${teamBId}).`,
  });
}

export function createSeries(params: CreateSeriesParams): DraftResult<DraftSeriesState> {
  if (!params.teamAId || !params.teamBId || params.teamAId === params.teamBId) {
    return err({
      code: "INVALID_SIDE_ASSIGNMENT",
      message: "Series requires two distinct non-empty team identifiers.",
    });
  }
  const sides = resolveSides(params.teamAId, params.teamBId, params.blueTeamId);
  if (!sides.ok) {
    return sides;
  }

  const dedupedPool = Object.freeze([...new Set(params.championPool)]);
  const game1 = makeEmptyGame(1, sides.value.blueTeamId, sides.value.redTeamId);

  return ok(
    Object.freeze({
      seriesId: params.seriesId,
      format: "BO5" as const,
      teamAId: params.teamAId,
      teamBId: params.teamBId,
      teamAWins: 0,
      teamBWins: 0,
      games: Object.freeze([game1]),
      currentGameIndex: 0,
      fearlessLockouts: Object.freeze([]),
      championPool: dedupedPool,
      completed: false,
      winnerTeamId: null,
    }),
  );
}

export function getCurrentGame(state: DraftSeriesState): DraftGameState {
  const game = state.games[state.currentGameIndex];
  if (!game) {
    throw new Error(`Invalid currentGameIndex ${state.currentGameIndex} for series ${state.seriesId}.`);
  }
  return game;
}

export function getNextStep(state: DraftSeriesState): (DraftStepSpec & { teamId: string }) | null {
  if (state.completed) {
    return null;
  }
  const game = getCurrentGame(state);
  if (game.completed) {
    return null;
  }
  const spec = getStepSpec(game.actions.length, getFirstPickSide(game));
  if (!spec) {
    return null;
  }
  const teamId = spec.side === "BLUE" ? game.blueTeamId : game.redTeamId;
  return { ...spec, teamId };
}

export function getFearlessLockedSet(state: DraftSeriesState): ReadonlySet<string> {
  return new Set(state.fearlessLockouts.map((entry) => entry.championId));
}

export function getAvailableChampions(state: DraftSeriesState): readonly string[] {
  if (state.completed) {
    return Object.freeze([]);
  }
  const game = getCurrentGame(state);
  if (game.completed || game.actions.length >= DRAFT_SCHEDULE.length) {
    return Object.freeze([]);
  }
  const blocked = getFearlessLockedSet(state);
  const used = new Set<string>();
  for (const entry of blocked) {
    used.add(entry);
  }
  for (const action of game.actions) {
    used.add(action.championId);
  }
  return Object.freeze(state.championPool.filter((champ) => !used.has(champ)));
}

export function applyDraftAction(
  state: DraftSeriesState,
  championId: string,
): DraftResult<DraftSeriesState> {
  if (state.completed) {
    return err({
      code: "SERIES_ALREADY_COMPLETE",
      message: "Cannot apply draft actions after the Bo5 series has completed.",
      championId,
    });
  }
  const game = getCurrentGame(state);
  if (game.completed || game.actions.length >= DRAFT_SCHEDULE.length) {
    return err({
      code: "GAME_ALREADY_COMPLETE",
      message: `Game ${game.gameNumber} draft already has all ${DRAFT_SCHEDULE.length} actions.`,
      championId,
    });
  }
  if (!state.championPool.includes(championId)) {
    return err({
      code: "UNKNOWN_CHAMPION",
      message: `Champion '${championId}' is not in the configured champion pool.`,
      championId,
    });
  }

  const lockout = state.fearlessLockouts.find((entry) => entry.championId === championId);
  if (lockout) {
    return err({
      code: "CHAMPION_FEARLESS_LOCKED",
      message: `Champion '${championId}' is Fearless-locked (picked in Game ${lockout.gameNumber}).`,
      championId,
      lockedInGame: lockout.gameNumber,
    });
  }

  if (game.blueBans.includes(championId) || game.redBans.includes(championId)) {
    return err({
      code: "CHAMPION_ALREADY_BANNED",
      message: `Champion '${championId}' has already been banned in Game ${game.gameNumber}.`,
      championId,
    });
  }

  if (game.bluePicks.includes(championId) || game.redPicks.includes(championId)) {
    return err({
      code: "CHAMPION_ALREADY_PICKED",
      message: `Champion '${championId}' has already been picked in Game ${game.gameNumber}.`,
      championId,
    });
  }

  const spec = getStepSpec(game.actions.length, getFirstPickSide(game));
  if (!spec) {
    return err({
      code: "GAME_ALREADY_COMPLETE",
      message: `Game ${game.gameNumber} draft has no remaining steps.`,
      championId,
    });
  }

  const teamId = spec.side === "BLUE" ? game.blueTeamId : game.redTeamId;
  const record: DraftActionRecord = Object.freeze({
    stepIndex: spec.index,
    side: spec.side,
    teamId,
    action: spec.action,
    championId,
  });

  const nextGame: DraftGameState = Object.freeze({
    ...game,
    actions: Object.freeze([...game.actions, record]),
    blueBans:
      spec.side === "BLUE" && spec.action === "BAN"
        ? Object.freeze([...game.blueBans, championId])
        : game.blueBans,
    redBans:
      spec.side === "RED" && spec.action === "BAN"
        ? Object.freeze([...game.redBans, championId])
        : game.redBans,
    bluePicks:
      spec.side === "BLUE" && spec.action === "PICK"
        ? Object.freeze([...game.bluePicks, championId])
        : game.bluePicks,
    redPicks:
      spec.side === "RED" && spec.action === "PICK"
        ? Object.freeze([...game.redPicks, championId])
        : game.redPicks,
  });

  const nextGames = state.games.map((item, idx) => (idx === state.currentGameIndex ? nextGame : item));
  return ok(
    Object.freeze({
      ...state,
      games: Object.freeze(nextGames),
    }),
  );
}

export function undoLastAction(state: DraftSeriesState): DraftResult<DraftSeriesState> {
  if (state.completed) {
    return err({
      code: "SERIES_ALREADY_COMPLETE",
      message: "Cannot undo actions after the Bo5 series has completed.",
    });
  }
  const game = getCurrentGame(state);
  if (game.completed) {
    return err({
      code: "GAME_ALREADY_COMPLETE",
      message: `Cannot undo actions after Game ${game.gameNumber} has completed.`,
    });
  }
  const last = game.actions[game.actions.length - 1];
  if (!last) {
    return err({
      code: "CANNOT_UNDO_EMPTY",
      message: `Game ${game.gameNumber} has no draft actions to undo.`,
    });
  }

  const nextGame: DraftGameState = Object.freeze({
    ...game,
    actions: Object.freeze(game.actions.slice(0, -1)),
    blueBans:
      last.side === "BLUE" && last.action === "BAN"
        ? Object.freeze(game.blueBans.slice(0, -1))
        : game.blueBans,
    redBans:
      last.side === "RED" && last.action === "BAN"
        ? Object.freeze(game.redBans.slice(0, -1))
        : game.redBans,
    bluePicks:
      last.side === "BLUE" && last.action === "PICK"
        ? Object.freeze(game.bluePicks.slice(0, -1))
        : game.bluePicks,
    redPicks:
      last.side === "RED" && last.action === "PICK"
        ? Object.freeze(game.redPicks.slice(0, -1))
        : game.redPicks,
  });

  const nextGames = state.games.map((item, idx) => (idx === state.currentGameIndex ? nextGame : item));
  return ok(
    Object.freeze({
      ...state,
      games: Object.freeze(nextGames),
    }),
  );
}

export function swapCurrentGameSides(state: DraftSeriesState): DraftResult<DraftSeriesState> {
  if (state.completed) {
    return err({
      code: "SERIES_ALREADY_COMPLETE",
      message: "Cannot swap sides after the Bo5 series has completed.",
    });
  }
  const game = getCurrentGame(state);
  if (game.completed) {
    return err({
      code: "GAME_ALREADY_COMPLETE",
      message: `Cannot swap sides after Game ${game.gameNumber} has completed.`,
    });
  }
  if (game.actions.length > 0) {
    return err({
      code: "CANNOT_SWAP_IN_PROGRESS",
      message: `Cannot swap sides once Game ${game.gameNumber} draft has started.`,
    });
  }

  const swapped: DraftGameState = Object.freeze({
    ...game,
    blueTeamId: game.redTeamId,
    redTeamId: game.blueTeamId,
  });
  const nextGames = state.games.map((item, idx) => (idx === state.currentGameIndex ? swapped : item));
  return ok(
    Object.freeze({
      ...state,
      games: Object.freeze(nextGames),
    }),
  );
}

export function setFirstPickSide(state: DraftSeriesState, side: Side): DraftResult<DraftSeriesState> {
  if (state.completed) {
    return err({
      code: "SERIES_ALREADY_COMPLETE",
      message: "Cannot change pick order after the Bo5 series has completed.",
    });
  }
  const game = getCurrentGame(state);
  if (game.completed) {
    return err({
      code: "GAME_ALREADY_COMPLETE",
      message: `Cannot change pick order after Game ${game.gameNumber} has completed.`,
    });
  }
  if (game.actions.length > 0) {
    return err({
      code: "CANNOT_SWAP_IN_PROGRESS",
      message: `Cannot change pick order once Game ${game.gameNumber} draft has started.`,
    });
  }

  const { firstPickSide: _previous, ...rest } = game;
  const nextGame: DraftGameState = Object.freeze(side === "RED" ? { ...rest, firstPickSide: side } : rest);
  const nextGames = state.games.map((item, idx) => (idx === state.currentGameIndex ? nextGame : item));
  return ok(
    Object.freeze({
      ...state,
      games: Object.freeze(nextGames),
    }),
  );
}

export function recordGameResultAndAdvance(
  state: DraftSeriesState,
  winnerTeamId: string,
  nextBlueTeamId?: string,
): DraftResult<DraftSeriesState> {
  if (state.completed) {
    return err({
      code: "SERIES_ALREADY_COMPLETE",
      message: "Cannot record game result after the Bo5 series has completed.",
    });
  }
  const game = getCurrentGame(state);
  if (game.completed) {
    return err({
      code: "GAME_ALREADY_COMPLETE",
      message: `Game ${game.gameNumber} result has already been recorded.`,
    });
  }
  if (game.actions.length < DRAFT_SCHEDULE.length) {
    return err({
      code: "GAME_NOT_COMPLETE",
      message: `Game ${game.gameNumber} requires all ${DRAFT_SCHEDULE.length} draft actions before recording a winner.`,
    });
  }
  if (winnerTeamId !== state.teamAId && winnerTeamId !== state.teamBId) {
    return err({
      code: "INVALID_WINNER",
      message: `Winner '${winnerTeamId}' is not part of series (${state.teamAId} vs ${state.teamBId}).`,
    });
  }

  const newLockouts: FearlessLockoutEntry[] = game.actions
    .filter((action) => action.action === "PICK")
    .map((action) =>
      Object.freeze({
        championId: action.championId,
        gameNumber: game.gameNumber,
        pickedByTeamId: action.teamId,
        side: action.side,
      }),
    );

  const completedGame: DraftGameState = Object.freeze({
    ...game,
    winnerTeamId,
    completed: true,
  });

  const teamAWins = state.teamAWins + (winnerTeamId === state.teamAId ? 1 : 0);
  const teamBWins = state.teamBWins + (winnerTeamId === state.teamBId ? 1 : 0);
  const updatedGames = state.games.map((item, idx) =>
    idx === state.currentGameIndex ? completedGame : item,
  );
  const allLockouts = Object.freeze([...state.fearlessLockouts, ...newLockouts]);

  if (teamAWins >= 3 || teamBWins >= 3) {
    return ok(
      Object.freeze({
        ...state,
        teamAWins,
        teamBWins,
        games: Object.freeze(updatedGames),
        fearlessLockouts: allLockouts,
        completed: true,
        winnerTeamId,
      }),
    );
  }

  const defaultNextBlue = game.redTeamId;
  const sides = resolveSides(state.teamAId, state.teamBId, nextBlueTeamId ?? defaultNextBlue);
  if (!sides.ok) {
    return sides;
  }

  const nextGame = makeEmptyGame(game.gameNumber + 1, sides.value.blueTeamId, sides.value.redTeamId);
  return ok(
    Object.freeze({
      ...state,
      teamAWins,
      teamBWins,
      games: Object.freeze([...updatedGames, nextGame]),
      currentGameIndex: state.currentGameIndex + 1,
      fearlessLockouts: allLockouts,
      completed: false,
      winnerTeamId: null,
    }),
  );
}

export function replaySeriesActions(
  params: CreateSeriesParams,
  events: readonly ReplayEvent[],
): DraftResult<DraftSeriesState> {
  const initial = createSeries(params);
  if (!initial.ok) {
    return initial;
  }
  let current = initial.value;
  for (const event of events) {
    let result: DraftResult<DraftSeriesState>;
    if (event.op === "action") {
      result = applyDraftAction(current, event.championId);
    } else if (event.op === "undo") {
      result = undoLastAction(current);
    } else if (event.op === "swap_sides") {
      result = swapCurrentGameSides(current);
    } else if (event.op === "first_pick") {
      result = setFirstPickSide(current, event.side);
    } else {
      result = recordGameResultAndAdvance(current, event.winnerTeamId, event.nextBlueTeamId);
    }
    if (!result.ok) {
      return result;
    }
    current = result.value;
  }
  return ok(current);
}

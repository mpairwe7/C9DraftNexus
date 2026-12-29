export type Side = "BLUE" | "RED";
export type ActionType = "BAN" | "PICK";
export type DraftPhase = "BAN_1" | "PICK_1" | "BAN_2" | "PICK_2";

export type DraftStepSpec = Readonly<{
  index: number;
  side: Side;
  action: ActionType;
  phase: DraftPhase;
  slot: number;
}>;

export type DraftActionRecord = Readonly<{
  stepIndex: number;
  side: Side;
  teamId: string;
  action: ActionType;
  championId: string;
}>;

export type DraftGameState = Readonly<{
  gameNumber: number;
  blueTeamId: string;
  redTeamId: string;
  /** Omitted when Blue picks first, so drafts stored before 2026 First Selection stay valid. */
  firstPickSide?: Side;
  actions: readonly DraftActionRecord[];
  blueBans: readonly string[];
  redBans: readonly string[];
  bluePicks: readonly string[];
  redPicks: readonly string[];
  winnerTeamId: string | null;
  completed: boolean;
}>;

export type FearlessLockoutEntry = Readonly<{
  championId: string;
  gameNumber: number;
  pickedByTeamId: string;
  side: Side;
}>;

export type DraftSeriesState = Readonly<{
  seriesId: string;
  format: "BO5";
  teamAId: string;
  teamBId: string;
  teamAWins: number;
  teamBWins: number;
  games: readonly DraftGameState[];
  currentGameIndex: number;
  fearlessLockouts: readonly FearlessLockoutEntry[];
  championPool: readonly string[];
  completed: boolean;
  winnerTeamId: string | null;
}>;

export type DraftErrorCode =
  | "UNKNOWN_CHAMPION"
  | "CHAMPION_ALREADY_BANNED"
  | "CHAMPION_ALREADY_PICKED"
  | "CHAMPION_FEARLESS_LOCKED"
  | "GAME_ALREADY_COMPLETE"
  | "GAME_NOT_COMPLETE"
  | "SERIES_ALREADY_COMPLETE"
  | "INVALID_WINNER"
  | "INVALID_SIDE_ASSIGNMENT"
  | "CANNOT_UNDO_EMPTY"
  | "CANNOT_SWAP_IN_PROGRESS";

export type DraftError = Readonly<{
  code: DraftErrorCode;
  message: string;
  championId?: string;
  lockedInGame?: number;
}>;

export type DraftResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: DraftError }>;

export type CreateSeriesParams = Readonly<{
  seriesId: string;
  teamAId: string;
  teamBId: string;
  blueTeamId?: string;
  championPool: readonly string[];
}>;

export type ReplayEvent =
  | Readonly<{ op: "action"; championId: string }>
  | Readonly<{ op: "undo" }>
  | Readonly<{ op: "swap_sides" }>
  | Readonly<{ op: "first_pick"; side: Side }>
  | Readonly<{ op: "complete_game"; winnerTeamId: string; nextBlueTeamId?: string }>;

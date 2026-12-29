import type { ActionType, DraftSeriesState, Side } from "@c9/draft-engine";

export type ConfidenceTier = "high" | "medium" | "low";
export type Role = "TOP" | "JNG" | "MID" | "BOT" | "SUP";
export type TitleMode = "LOL" | "VALORANT";
export type DataSourceMode = "live" | "snapshot";

export interface ChampionMeta {
  championId: string;
  displayName: string;
  role: Role;
  secondaryRole?: Role | null;
  tags: string[];
}

export interface TeamMeta {
  teamId: string;
  name: string;
  shortCode: string;
  region: string;
  titles: TitleMode[];
}

export interface EvidenceRecord {
  source: string;
  teamId: string;
  opponentId?: string | null;
  side: "BLUE" | "RED" | "ALL";
  gameNumber?: number | null;
  patchWindow: string;
  sampleSize: number;
  wins: number;
  picks: number;
  bans: number;
  note: string;
}

export interface RecommendationItem {
  championId: string;
  displayName: string;
  role: Role;
  action: ActionType;
  score: number;
  winDelta: number;
  comfortHit: number;
  propensity: number;
  synergyBonus: number;
  counterBonus: number;
  sampleSize: number;
  confidenceTier: ConfidenceTier;
  rationale: string;
  evidence: EvidenceRecord;
}

export interface WinProbEstimate {
  blueWinProb: number;
  redWinProb: number;
  deltaFromNeutral: number;
  sampleSize: number;
  modelSource: string;
  cvBrierScore?: number | null;
  baselineBrierScore?: number | null;
}

export interface RecommendResponse {
  nextStepIndex: number | null;
  nextSide: Side | null;
  nextAction: ActionType | null;
  nextTeamId: string | null;
  winProb: WinProbEstimate;
  recommendations: RecommendationItem[];
  availableCount: number;
  fearlessLockedCount: number;
  filterSummary: string;
  computeMs: number;
}

export interface LolChampionStatRow {
  championId: string;
  displayName: string;
  role: Role;
  games: number;
  picks: number;
  bans: number;
  wins: number;
  pickRate: number;
  banRate: number;
  winRate: number;
  presenceRate: number;
  blueWinRate: number;
  redWinRate: number;
  confidenceTier: ConfidenceTier;
}

export interface LolPlayerComfortRow {
  playerName: string;
  role: Role;
  championId: string;
  displayName: string;
  games: number;
  wins: number;
  winRate: number;
  kda: number;
  comfortScore: number;
}

export interface LolScoutingResponse {
  teamId: string;
  opponentId: string;
  side: "BLUE" | "RED" | "ALL";
  gameNumber: number | null;
  patchWindow: string;
  totalSeriesGames: number;
  opponentSideWinRate: number;
  champions: LolChampionStatRow[];
  playerComfort: LolPlayerComfortRow[];
  recentSeries: Array<Record<string, string | number>>;
  evidenceNote: string;
}

export interface ValorantMapStatRow {
  mapName: string;
  mapsPlayed: number;
  wins: number;
  winRate: number;
  attackWinRate: number;
  defenseWinRate: number;
  topComp: string[];
  confidenceTier: ConfidenceTier;
}

export interface ValorantZoneHeat {
  zone: string;
  x: number;
  y: number;
  sightlines: number;
  kills: number;
  deaths: number;
  share: number;
}

export interface ValorantOperatorRow {
  playerName: string;
  agent: string;
  mapName: string;
  roundsPlayed: number;
  opBuyRounds: number;
  buyRate: number;
  firstKills: number;
  firstDeaths: number;
  fkFdRatio: number;
  preferredSide: "ATTACK" | "DEFENSE" | "BOTH";
  zones: ValorantZoneHeat[];
}

export interface ValorantUtilityRow {
  metric: string;
  teamValue: number;
  leagueBaseline: number;
  delta: number;
  roundsSampled: number;
  unit: string;
}

export interface ValorantAgentCompRow {
  comp: string[];
  played: number;
  wins: number;
  winRate: number;
}

export interface ValorantScoutingResponse {
  teamId: string;
  opponentId: string;
  mapName: string;
  totalMaps: number;
  totalRounds: number;
  mapStats: ValorantMapStatRow[];
  operatorTendencies: ValorantOperatorRow[];
  utilityEfficiency: ValorantUtilityRow[];
  agentComps: ValorantAgentCompRow[];
  evidenceNote: string;
}

export interface RoleStressScore {
  role: Role;
  teamALocked: number;
  teamBLocked: number;
  remainingViable: number;
  stressPct: number;
}

export interface SimulateResponse {
  teamAId: string;
  teamBId: string;
  teamASeriesWinProb: number;
  teamBSeriesWinProb: number;
  expectedGames: number;
  scoreDistribution: Record<string, number>;
  roleStress: RoleStressScore[];
  iterations: number;
  seed: number;
  computeMs: number;
}

export interface ExportBriefResponse {
  generatedAt: string;
  filename: string;
  markdown: string;
  payload: Record<string, unknown>;
}

export interface ChampionPrior {
  globalPicks: number;
  globalWins: number;
  globalBans: number;
  teamPicks: number;
  teamWins: number;
  teamBans?: number;
  oppPicks: number;
  oppWins: number;
  oppBans: number;
  bluePicks: number;
  blueWins: number;
  redPicks: number;
  redWins: number;
  comfortGames: number;
  comfortWinRate: number;
}

export interface SnapshotWinModel {
  intercept: number;
  wrDiffCoef: number;
  gameNumberCoef: number;
  cvBrierScore: number | null;
  baselineBrierScore: number | null;
}

export interface DemoSnapshotPayload {
  teams: TeamMeta[];
  championCatalog: ChampionMeta[];
  patchWindows: string[];
  valorantMaps: string[];
  instantDemoState: DraftSeriesState;
  initialRecommendations: RecommendResponse;
  initialSimulation: SimulateResponse;
  lolScoutingByOpponent: Record<string, LolScoutingResponse>;
  lolScoutingByOpponentSide: Record<string, Record<"ALL" | "BLUE" | "RED", LolScoutingResponse>>;
  valorantScoutingByOpponentMap: Record<string, Record<string, ValorantScoutingResponse>>;
  championPriors: Record<string, ChampionPrior>;
  championPriorsByOpponentSide: Record<string, Record<"ALL" | "BLUE" | "RED", Record<string, ChampionPrior>>>;
  opponentComfortGames: Record<string, Record<string, number>>;
  opponentComfortWinRates: Record<string, Record<string, number>>;
  winModel: SnapshotWinModel;
  dataSource: "snapshot";
  gridMode: string;
}

export type SessionStorageMode = "neon_postgres" | "local_browser" | "connecting" | "unavailable";
export type SessionFallbackReason = "unconfigured" | "unreachable";

export interface DraftSessionSummary {
  id: string;
  title: string;
  opponentId: string;
  patchWindow: string;
  coachNotes: string;
  gameNumber: number;
  teamAWins: number;
  teamBWins: number;
  fearlessLockoutCount: number;
  seriesCompleted: boolean;
  readOnly?: boolean;
  source?: "neon_postgres" | "local_browser";
  createdAt: string;
  updatedAt: string;
}

export interface DraftSessionDetail extends DraftSessionSummary {
  state: DraftSeriesState;
}

export interface DraftSessionListResult {
  sessions: DraftSessionSummary[];
  storage: SessionStorageMode;
  fallbackReason?: SessionFallbackReason;
}

export interface SaveDraftSessionInput {
  title: string;
  coachNotes: string;
  patchWindow: string;
  state: DraftSeriesState;
}

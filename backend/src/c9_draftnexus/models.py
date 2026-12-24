from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Side = Literal["BLUE", "RED"]
ActionType = Literal["BAN", "PICK"]
DraftPhase = Literal["BAN_1", "PICK_1", "BAN_2", "PICK_2"]
ConfidenceTier = Literal["high", "medium", "low"]
Role = Literal["TOP", "JNG", "MID", "BOT", "SUP"]


class DraftActionRecordModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stepIndex: int = Field(ge=0, le=19)
    side: Side
    teamId: str
    action: ActionType
    championId: str


class DraftGameStateModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    gameNumber: int = Field(ge=1, le=5)
    blueTeamId: str
    redTeamId: str
    actions: list[DraftActionRecordModel]
    blueBans: list[str]
    redBans: list[str]
    bluePicks: list[str]
    redPicks: list[str]
    winnerTeamId: str | None = None
    completed: bool = False


class FearlessLockoutEntryModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    championId: str
    gameNumber: int = Field(ge=1, le=5)
    pickedByTeamId: str
    side: Side


class DraftSeriesStateModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    seriesId: str
    format: Literal["BO5"] = "BO5"
    teamAId: str
    teamBId: str
    teamAWins: int = Field(ge=0, le=3)
    teamBWins: int = Field(ge=0, le=3)
    games: list[DraftGameStateModel]
    currentGameIndex: int = Field(ge=0, le=4)
    fearlessLockouts: list[FearlessLockoutEntryModel]
    championPool: list[str]
    completed: bool = False
    winnerTeamId: str | None = None


class ChampionMetaModel(BaseModel):
    championId: str
    displayName: str
    role: Role
    secondaryRole: Role | None = None
    tags: list[str] = Field(default_factory=list)


class TeamMetaModel(BaseModel):
    teamId: str
    name: str
    shortCode: str
    region: str
    titles: list[Literal["LOL", "VALORANT"]]


class EvidenceRecord(BaseModel):
    source: str
    teamId: str
    opponentId: str | None = None
    side: Literal["BLUE", "RED", "ALL"]
    gameNumber: int | None = None
    patchWindow: str
    sampleSize: int = Field(ge=0)
    wins: int = Field(ge=0)
    picks: int = Field(ge=0)
    bans: int = Field(ge=0)
    note: str


class RecommendationItem(BaseModel):
    championId: str
    displayName: str
    role: Role
    action: ActionType
    score: float
    winDelta: float
    comfortHit: float
    propensity: float
    synergyBonus: float
    counterBonus: float
    sampleSize: int = Field(ge=0)
    confidenceTier: ConfidenceTier
    rationale: str
    evidence: EvidenceRecord


class WinProbEstimate(BaseModel):
    blueWinProb: float = Field(ge=0.0, le=1.0)
    redWinProb: float = Field(ge=0.0, le=1.0)
    deltaFromNeutral: float
    sampleSize: int = Field(ge=0)
    modelSource: str
    cvBrierScore: float | None = None


class RecommendRequest(BaseModel):
    state: DraftSeriesStateModel
    targetTeamId: str
    patchWindow: str = "14.22-14.24"
    topK: int = Field(default=6, ge=1, le=20)


class RecommendResponse(BaseModel):
    nextStepIndex: int | None
    nextSide: Side | None
    nextAction: ActionType | None
    nextTeamId: str | None
    winProb: WinProbEstimate
    recommendations: list[RecommendationItem]
    availableCount: int = Field(ge=0)
    fearlessLockedCount: int = Field(ge=0)
    filterSummary: str
    computeMs: float


class LolChampionStatRow(BaseModel):
    championId: str
    displayName: str
    role: Role
    games: int
    picks: int
    bans: int
    wins: int
    pickRate: float
    banRate: float
    winRate: float
    presenceRate: float
    blueWinRate: float
    redWinRate: float
    confidenceTier: ConfidenceTier


class LolPlayerComfortRow(BaseModel):
    playerName: str
    role: Role
    championId: str
    displayName: str
    games: int
    wins: int
    winRate: float
    kda: float
    comfortScore: float


class LolScoutingResponse(BaseModel):
    teamId: str
    opponentId: str
    side: Literal["BLUE", "RED", "ALL"]
    gameNumber: int | None
    patchWindow: str
    totalSeriesGames: int
    opponentSideWinRate: float
    champions: list[LolChampionStatRow]
    playerComfort: list[LolPlayerComfortRow]
    recentSeries: list[dict[str, str | int | float]]
    evidenceNote: str


class ValorantMapStatRow(BaseModel):
    mapName: str
    mapsPlayed: int
    wins: int
    winRate: float
    attackWinRate: float
    defenseWinRate: float
    topComp: list[str]
    confidenceTier: ConfidenceTier


class ValorantZoneHeat(BaseModel):
    zone: str
    x: float
    y: float
    sightlines: int
    kills: int
    deaths: int
    share: float


class ValorantOperatorRow(BaseModel):
    playerName: str
    agent: str
    mapName: str
    roundsPlayed: int
    opBuyRounds: int
    buyRate: float
    firstKills: int
    firstDeaths: int
    fkFdRatio: float
    preferredSide: Literal["ATTACK", "DEFENSE", "BOTH"]
    zones: list[ValorantZoneHeat]


class ValorantUtilityRow(BaseModel):
    metric: str
    teamValue: float
    leagueBaseline: float
    delta: float
    roundsSampled: int
    unit: str


class ValorantScoutingResponse(BaseModel):
    teamId: str
    opponentId: str
    mapName: str
    totalMaps: int
    totalRounds: int
    mapStats: list[ValorantMapStatRow]
    operatorTendencies: list[ValorantOperatorRow]
    utilityEfficiency: list[ValorantUtilityRow]
    agentComps: list[dict[str, str | int | float | list[str]]]
    evidenceNote: str


class SimulateRequest(BaseModel):
    state: DraftSeriesStateModel
    patchWindow: str = "14.22-14.24"
    iterations: int = Field(default=500, ge=50, le=2000)
    seed: int = 42


class RoleStressScore(BaseModel):
    role: Role
    teamALocked: int
    teamBLocked: int
    remainingViable: int
    stressPct: float


class SimulateResponse(BaseModel):
    teamAId: str
    teamBId: str
    teamASeriesWinProb: float
    teamBSeriesWinProb: float
    expectedGames: float
    scoreDistribution: dict[str, float]
    roleStress: list[RoleStressScore]
    iterations: int
    seed: int
    computeMs: float


class ExportBriefRequest(BaseModel):
    state: DraftSeriesStateModel
    targetTeamId: str
    patchWindow: str = "14.22-14.24"
    title: Literal["LOL", "VALORANT"] = "LOL"
    valorantOpponentId: str | None = None
    valorantMap: str | None = None


class ExportBriefResponse(BaseModel):
    generatedAt: str
    filename: str
    markdown: str
    payload: dict[str, object]


class DemoBootstrapResponse(BaseModel):
    teams: list[TeamMetaModel]
    championCatalog: list[ChampionMetaModel]
    patchWindows: list[str]
    valorantMaps: list[str]
    instantDemoState: DraftSeriesStateModel
    initialRecommendations: RecommendResponse
    lolScouting: LolScoutingResponse
    valorantScouting: ValorantScoutingResponse
    initialSimulation: SimulateResponse
    dataSource: Literal["live_duckdb"] = "live_duckdb"
    gridMode: str

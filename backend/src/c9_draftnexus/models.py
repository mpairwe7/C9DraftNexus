from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Side = Literal["BLUE", "RED"]
ActionType = Literal["BAN", "PICK"]
DraftPhase = Literal["BAN_1", "PICK_1", "BAN_2", "PICK_2"]
ConfidenceTier = Literal["high", "medium", "low"]
Role = Literal["TOP", "JNG", "MID", "BOT", "SUP"]


def _reject_nul_str(value: object, *, field_name: str) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a string.")
    if "\x00" in value:
        raise ValueError(f"{field_name} must not contain null bytes.")
    return value


def _reject_nul_list(values: object, *, field_name: str) -> object:
    if isinstance(values, list):
        for item in values:
            if isinstance(item, str) and "\x00" in item:
                raise ValueError(f"{field_name} must not contain null bytes.")
    return values


class DraftActionRecordModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stepIndex: int = Field(ge=0, le=19)
    side: Side
    teamId: str = Field(min_length=1, max_length=32)
    action: ActionType
    championId: str = Field(min_length=1, max_length=64)

    @field_validator("teamId", "championId", mode="before")
    @classmethod
    def _validate_strings(cls, value: object) -> str:
        return _reject_nul_str(value, field_name="field")


class DraftGameStateModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    gameNumber: int = Field(ge=1, le=5)
    blueTeamId: str = Field(min_length=1, max_length=32)
    redTeamId: str = Field(min_length=1, max_length=32)
    firstPickSide: Side = Field(default="BLUE", exclude_if=lambda side: side == "BLUE")
    actions: list[DraftActionRecordModel] = Field(max_length=20)
    blueBans: list[str] = Field(max_length=5)
    redBans: list[str] = Field(max_length=5)
    bluePicks: list[str] = Field(max_length=5)
    redPicks: list[str] = Field(max_length=5)
    winnerTeamId: str | None = Field(default=None, max_length=32)
    completed: bool = False

    @field_validator("blueTeamId", "redTeamId", mode="before")
    @classmethod
    def _validate_team_ids(cls, value: object) -> str:
        return _reject_nul_str(value, field_name="teamId")

    @field_validator("winnerTeamId", mode="before")
    @classmethod
    def _validate_winner(cls, value: object) -> str | None:
        if value is None:
            return None
        return _reject_nul_str(value, field_name="winnerTeamId")

    @field_validator("blueBans", "redBans", "bluePicks", "redPicks", mode="before")
    @classmethod
    def _validate_lists(cls, value: object) -> object:
        checked = _reject_nul_list(value, field_name="game array")
        if isinstance(checked, list):
            for item in checked:
                if not isinstance(item, str) or not (1 <= len(item) <= 64):
                    raise ValueError("Champion ID entries must be 1 to 64 characters.")
        return checked


class FearlessLockoutEntryModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    championId: str = Field(min_length=1, max_length=64)
    gameNumber: int = Field(ge=1, le=5)
    pickedByTeamId: str = Field(min_length=1, max_length=32)
    side: Side

    @field_validator("championId", "pickedByTeamId", mode="before")
    @classmethod
    def _validate_strings(cls, value: object) -> str:
        return _reject_nul_str(value, field_name="lockout field")


class DraftSeriesStateModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    seriesId: str = Field(min_length=1, max_length=120)
    format: Literal["BO5"] = "BO5"
    teamAId: str = Field(min_length=1, max_length=32)
    teamBId: str = Field(min_length=1, max_length=32)
    teamAWins: int = Field(ge=0, le=3)
    teamBWins: int = Field(ge=0, le=3)
    games: list[DraftGameStateModel] = Field(min_length=1, max_length=5)
    currentGameIndex: int = Field(ge=0, le=4)
    fearlessLockouts: list[FearlessLockoutEntryModel] = Field(max_length=50)
    championPool: list[str] = Field(min_length=1, max_length=300)
    completed: bool = False
    winnerTeamId: str | None = Field(default=None, max_length=32)

    @field_validator("seriesId", "teamAId", "teamBId", mode="before")
    @classmethod
    def _validate_series_strings(cls, value: object) -> str:
        return _reject_nul_str(value, field_name="series field")

    @field_validator("winnerTeamId", mode="before")
    @classmethod
    def _validate_series_winner(cls, value: object) -> str | None:
        if value is None:
            return None
        return _reject_nul_str(value, field_name="winnerTeamId")

    @field_validator("championPool", mode="before")
    @classmethod
    def _validate_pool(cls, value: object) -> object:
        checked = _reject_nul_list(value, field_name="championPool")
        if isinstance(checked, list):
            for item in checked:
                if not isinstance(item, str) or not (1 <= len(item) <= 64):
                    raise ValueError("Champion ID entries must be 1 to 64 characters.")
        return checked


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
    baselineBrierScore: float | None = None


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


class SaveDraftSessionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=120)
    coachNotes: str = Field(default="", max_length=2000)
    patchWindow: str = Field(default="14.22-14.24", min_length=1, max_length=32)
    state: DraftSeriesStateModel

    @field_validator("title", "coachNotes", "patchWindow", mode="before")
    @classmethod
    def _clean_text(cls, value: object) -> str:
        return _reject_nul_str(value, field_name="field").strip()


class DraftSessionSummary(BaseModel):
    id: str
    title: str
    opponentId: str
    patchWindow: str
    coachNotes: str
    gameNumber: int
    teamAWins: int
    teamBWins: int
    fearlessLockoutCount: int
    seriesCompleted: bool
    readOnly: bool = False
    createdAt: str
    updatedAt: str


class DraftSessionDetail(DraftSessionSummary):
    state: DraftSeriesStateModel


class DraftSessionListResponse(BaseModel):
    sessions: list[DraftSessionSummary]
    storage: Literal["neon_postgres"] = "neon_postgres"


class DeleteDraftSessionResponse(BaseModel):
    deleted: bool
    id: str

from __future__ import annotations

import logging
import re
import uuid
from datetime import UTC, datetime
from typing import Literal

import psycopg
from fastapi import APIRouter, HTTPException, Query, Request, status

from c9_draftnexus.analytics.store import AnalyticsStore
from c9_draftnexus.catalog import PATCH_WINDOWS, TEAMS, VALORANT_MAPS
from c9_draftnexus.db.neon import (
    PUBLIC_DEMO_WORKSPACE,
    UUID_RE,
    DraftSessionRepository,
    IdempotencyConflictError,
    SessionIntegrityError,
    WorkspaceQuotaError,
)
from c9_draftnexus.draft_engine import (
    apply_draft_action,
    assert_series_invariants,
    create_series,
    get_current_game,
    record_game_result_and_advance,
    state_from_dict,
    state_to_dict,
)
from c9_draftnexus.etl.grid_client import GridGraphQLClient
from c9_draftnexus.ml.recommender import DraftRecommender
from c9_draftnexus.models import (
    DeleteDraftSessionResponse,
    DemoBootstrapResponse,
    DraftSeriesStateModel,
    DraftSessionDetail,
    DraftSessionListResponse,
    ExportBriefRequest,
    ExportBriefResponse,
    LolScoutingResponse,
    RecommendRequest,
    RecommendResponse,
    SaveDraftSessionRequest,
    SimulateRequest,
    SimulateResponse,
    TeamMetaModel,
    ValorantScoutingResponse,
    WinProbEstimate,
)

router = APIRouter(prefix="/api")
logger = logging.getLogger(__name__)
WORKSPACE_RE = re.compile(r"[A-Za-z0-9_-]{8,64}")
DIGITS_RE = re.compile(r"[0-9]+")
MAX_BODY_BYTES = 131_072
ALLOWED_LOL_OPPONENTS = frozenset(
    str(t["teamId"])
    for t in TEAMS
    if t["teamId"] != "CLOUD9" and isinstance(t["titles"], list) and "LOL" in t["titles"]
)
ALLOWED_PATCH_WINDOWS = frozenset(PATCH_WINDOWS)


def build_instant_demo_state(pool: list[str]) -> DraftSeriesStateModel:
    res = create_series(
        series_id="demo-c9-tl-bo5",
        team_a_id="CLOUD9",
        team_b_id="TL",
        champion_pool=pool,
        blue_team_id="CLOUD9",
    )
    assert res.ok and res.value is not None
    state = res.value

    game1_actions = [
        "Rumble", "Aurora", "Skarner", "Kalista", "Yone", "Ambessa",
        "Azir", "Vi", "Orianna", "KSante", "Sejuani", "Varus",
        "Jax", "Ahri", "Ashe", "Rell",
        "Renekton", "Kaisa", "Rakan", "Alistar",
    ]
    for champ in game1_actions:
        nxt = apply_draft_action(state, champ)
        assert nxt.ok and nxt.value is not None
        state = nxt.value
    adv1 = record_game_result_and_advance(state, winner_team_id="CLOUD9", next_blue_team_id="TL")
    assert adv1.ok and adv1.value is not None
    state = adv1.value

    game2_actions = [
        "Gnar", "Camille", "Maokai", "Viego", "Syndra", "Galio",
        "LeeSin", "XinZhao", "Wukong", "Poppy", "Taliyah", "Hwei",
        "Corki", "Ezreal", "Xayah", "Nautilus",
        "Leona", "Braum", "Renata", "TahmKench",
    ]
    for champ in game2_actions:
        nxt = apply_draft_action(state, champ)
        assert nxt.ok and nxt.value is not None
        state = nxt.value
    adv2 = record_game_result_and_advance(state, winner_team_id="TL", next_blue_team_id="CLOUD9")
    assert adv2.ok and adv2.value is not None
    state = adv2.value

    for champ in ("Sylas", "Lucian"):
        nxt = apply_draft_action(state, champ)
        assert nxt.ok and nxt.value is not None
        state = nxt.value

    return DraftSeriesStateModel.model_validate(state_to_dict(state))


def _get_services(request: Request) -> tuple[AnalyticsStore, DraftRecommender, GridGraphQLClient]:
    return request.app.state.store, request.app.state.recommender, request.app.state.grid_client


def _get_session_repo(request: Request) -> DraftSessionRepository:
    return request.app.state.session_repo


def _require_configured_repo(request: Request) -> DraftSessionRepository:
    repo = _get_session_repo(request)
    if not repo.is_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "database_unconfigured", "message": "Neon PostgreSQL is not configured."},
        )
    return repo


def _resolve_read_workspace(request: Request) -> str:
    raw = request.headers.get("X-Workspace-Id")
    if raw is None or not raw.strip():
        return PUBLIC_DEMO_WORKSPACE
    cleaned = raw.strip()
    if not WORKSPACE_RE.fullmatch(cleaned):
        raise HTTPException(status_code=400, detail={"message": "Invalid X-Workspace-Id header."})
    return cleaned


def _resolve_write_workspace(request: Request) -> str:
    raw = request.headers.get("X-Workspace-Id")
    cleaned = raw.strip() if raw is not None else ""
    if not WORKSPACE_RE.fullmatch(cleaned) or cleaned == PUBLIC_DEMO_WORKSPACE:
        raise HTTPException(
            status_code=400,
            detail={"message": "Valid X-Workspace-Id header is required."},
        )
    return cleaned


def _resolve_session_id(request: Request) -> uuid.UUID:
    key = request.headers.get("Idempotency-Key")
    if key is None:
        return uuid.uuid4()
    if not UUID_RE.fullmatch(key):
        raise HTTPException(
            status_code=400,
            detail={"message": "Idempotency-Key must be a lowercase UUID."},
        )
    return uuid.UUID(key)


def _parse_limit_param(limit: str | None) -> int:
    if limit is None:
        return 25
    if not DIGITS_RE.fullmatch(limit):
        raise HTTPException(
            status_code=400,
            detail={"message": "limit must be an integer between 1 and 50."},
        )
    significant = limit.lstrip("0")
    if not significant or len(significant) > 2:
        raise HTTPException(
            status_code=400,
            detail={"message": "limit must be an integer between 1 and 50."},
        )
    parsed = int(significant)
    if parsed < 1 or parsed > 50:
        raise HTTPException(
            status_code=400,
            detail={"message": "limit must be an integer between 1 and 50."},
        )
    return parsed


def _handle_db_error(exc: Exception) -> HTTPException:
    logger.error("Neon session operation failed: %s", type(exc).__name__)
    if isinstance(exc, (psycopg.OperationalError, OSError)):
        return HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"message": "Database temporarily unavailable."},
        )
    return HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail={"message": "Database operation failed."},
    )


@router.get("/health")
def health(request: Request) -> dict[str, object]:
    store, recommender, grid_client = _get_services(request)
    repo = _get_session_repo(request)
    return {
        "status": "ok",
        "champions": len(store.list_champions()),
        "teams": len(store.list_teams()),
        "gridConfigured": grid_client.is_configured,
        "databaseConfigured": repo.is_configured,
        "databaseProvider": repo.provider,
        "mode": "grid_live" if grid_client.is_configured else "demo_aggregates",
        "modelCvBrierScore": recommender.cv_brier_score,
        "modelBaselineBrierScore": recommender.baseline_brier_score,
    }


@router.get("/sessions/health")
def sessions_health(request: Request) -> dict[str, object]:
    repo = _get_session_repo(request)
    return {
        "status": "ok",
        "databaseConfigured": repo.is_configured,
        "provider": repo.provider,
    }


@router.get("/sessions", response_model=DraftSessionListResponse)
def list_sessions(
    request: Request,
    limit: str | None = Query(default=None),
) -> DraftSessionListResponse:
    repo = _require_configured_repo(request)
    workspace_id = _resolve_read_workspace(request)
    bounded = _parse_limit_param(limit)
    try:
        sessions = repo.list_sessions(workspace_id=workspace_id, limit=bounded)
    except (psycopg.Error, OSError) as exc:
        raise _handle_db_error(exc) from exc
    return DraftSessionListResponse(sessions=sessions)


@router.get("/sessions/{session_id}", response_model=DraftSessionDetail)
def get_session(request: Request, session_id: str) -> DraftSessionDetail:
    repo = _require_configured_repo(request)
    workspace_id = _resolve_read_workspace(request)
    try:
        return repo.get_session(session_id, workspace_id=workspace_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"message": str(exc)}) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail={"message": "Draft session not found."}) from exc
    except SessionIntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"message": "Stored draft session failed integrity validation."},
        ) from exc
    except (psycopg.Error, OSError) as exc:
        raise _handle_db_error(exc) from exc


@router.post(
    "/sessions",
    response_model=DraftSessionDetail,
    status_code=status.HTTP_201_CREATED,
)
def create_session(request: Request, body: SaveDraftSessionRequest) -> DraftSessionDetail:
    repo = _require_configured_repo(request)
    workspace_id = _resolve_write_workspace(request)
    session_id = _resolve_session_id(request)
    engine_state = state_from_dict(body.state.model_dump())
    if engine_state.team_a_id != "CLOUD9":
        raise HTTPException(
            status_code=400,
            detail={"message": f"Unsupported teamAId '{engine_state.team_a_id}'."},
        )
    if engine_state.team_b_id not in ALLOWED_LOL_OPPONENTS:
        raise HTTPException(
            status_code=400,
            detail={"message": f"Unsupported opponent '{engine_state.team_b_id}'."},
        )
    if body.patchWindow not in ALLOWED_PATCH_WINDOWS:
        raise HTTPException(
            status_code=400,
            detail={"message": f"Unsupported patchWindow '{body.patchWindow}'."},
        )
    violations = assert_series_invariants(engine_state)
    if violations:
        raise HTTPException(
            status_code=400,
            detail={"message": "Invalid Fearless draft state", "violations": violations},
        )
    game = get_current_game(engine_state)
    try:
        return repo.create_session(
            session_id=session_id,
            workspace_id=workspace_id,
            title=body.title,
            opponent_id=engine_state.team_b_id,
            patch_window=body.patchWindow,
            coach_notes=body.coachNotes,
            game_number=game.game_number,
            team_a_wins=engine_state.team_a_wins,
            team_b_wins=engine_state.team_b_wins,
            fearless_lockout_count=len(engine_state.fearless_lockouts),
            series_completed=engine_state.completed,
            state=body.state,
        )
    except IdempotencyConflictError as exc:
        raise HTTPException(
            status_code=422,
            detail={"message": "Idempotency-Key was already used for a different draft."},
        ) from exc
    except WorkspaceQuotaError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={"message": str(exc)},
        ) from exc
    except SessionIntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"message": "Stored draft session failed integrity validation."},
        ) from exc
    except (psycopg.Error, OSError) as exc:
        raise _handle_db_error(exc) from exc


@router.delete("/sessions/{session_id}", response_model=DeleteDraftSessionResponse)
def delete_session(request: Request, session_id: str) -> DeleteDraftSessionResponse:
    repo = _require_configured_repo(request)
    workspace_id = _resolve_write_workspace(request)
    try:
        outcome, canonical_id = repo.delete_session(session_id, workspace_id=workspace_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"message": str(exc)}) from exc
    except (psycopg.Error, OSError) as exc:
        raise _handle_db_error(exc) from exc
    if outcome == "forbidden":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"message": "Demo showcase session is read-only."},
        )
    if outcome == "not_found":
        raise HTTPException(status_code=404, detail={"message": "Draft session not found."})
    return DeleteDraftSessionResponse(deleted=True, id=canonical_id)


@router.get("/teams", response_model=list[TeamMetaModel])
def get_teams(request: Request) -> list[TeamMetaModel]:
    store, _, _ = _get_services(request)
    return store.list_teams()


@router.get("/demo/bootstrap", response_model=DemoBootstrapResponse)
def demo_bootstrap(request: Request) -> DemoBootstrapResponse:
    store, recommender, grid_client = _get_services(request)
    demo_model = build_instant_demo_state(store.get_champion_pool())
    engine_state = state_from_dict(demo_model.model_dump())
    recs = recommender.recommend(engine_state, target_team_id="CLOUD9", patch_window="14.22-14.24", top_k=6)
    sim = recommender.simulate_series(engine_state, patch_window="14.22-14.24", iterations=400, seed=42)
    lol_scout = store.get_lol_scouting("CLOUD9", "TL", side="ALL", game_number=None, patch_window="14.22-14.24")
    val_scout = store.get_valorant_scouting("CLOUD9", "SEN", map_name="Ascent")
    return DemoBootstrapResponse(
        teams=store.list_teams(),
        championCatalog=store.list_champions(),
        patchWindows=PATCH_WINDOWS,
        valorantMaps=VALORANT_MAPS,
        instantDemoState=demo_model,
        initialRecommendations=recs,
        lolScouting=lol_scout,
        valorantScouting=val_scout,
        initialSimulation=sim,
        gridMode="grid_live" if grid_client.is_configured else "demo_aggregates",
    )


@router.get("/scouting/lol", response_model=LolScoutingResponse)
def scouting_lol(
    request: Request,
    team_id: str = Query(default="CLOUD9"),
    opponent_id: str = Query(default="TL"),
    side: Literal["BLUE", "RED", "ALL"] = Query(default="ALL"),
    game_number: int | None = Query(default=None, ge=1, le=5),
    patch_window: str = Query(default="14.22-14.24"),
) -> LolScoutingResponse:
    store, _, _ = _get_services(request)
    return store.get_lol_scouting(team_id, opponent_id, side, game_number, patch_window)


@router.get("/scouting/valorant", response_model=ValorantScoutingResponse)
def scouting_valorant(
    request: Request,
    team_id: str = Query(default="CLOUD9"),
    opponent_id: str = Query(default="SEN"),
    map_name: str = Query(default="Ascent"),
) -> ValorantScoutingResponse:
    store, _, _ = _get_services(request)
    return store.get_valorant_scouting(team_id, opponent_id, map_name)


@router.post("/draft/recommend", response_model=RecommendResponse)
def draft_recommend(request: Request, body: RecommendRequest) -> RecommendResponse:
    _, recommender, _ = _get_services(request)
    engine_state = state_from_dict(body.state.model_dump())
    violations = assert_series_invariants(engine_state)
    if violations:
        raise HTTPException(status_code=400, detail={"message": "Invalid Fearless draft state", "violations": violations})
    try:
        return recommender.recommend(engine_state, body.targetTeamId, body.patchWindow, body.topK)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"message": str(exc)}) from exc


@router.post("/draft/simulate", response_model=SimulateResponse)
def draft_simulate(request: Request, body: SimulateRequest) -> SimulateResponse:
    _, recommender, _ = _get_services(request)
    engine_state = state_from_dict(body.state.model_dump())
    violations = assert_series_invariants(engine_state)
    if violations:
        raise HTTPException(status_code=400, detail={"message": "Invalid Fearless draft state", "violations": violations})
    return recommender.simulate_series(engine_state, body.patchWindow, body.iterations, body.seed)


def _model_skill_lines(win_prob: WinProbEstimate) -> list[str]:
    cv, baseline = win_prob.cvBrierScore, win_prob.baselineBrierScore
    if cv is None or baseline is None or cv < baseline:
        return []
    return [
        f"- Model caution: no measured skill over always guessing the base rate "
        f"(cross-validated Brier {cv:.3f} vs {baseline:.3f}; lower is better)"
    ]


@router.post("/export/brief", response_model=ExportBriefResponse)
def export_brief(request: Request, body: ExportBriefRequest) -> ExportBriefResponse:
    store, recommender, _ = _get_services(request)
    engine_state = state_from_dict(body.state.model_dump())
    violations = assert_series_invariants(engine_state)
    if violations:
        raise HTTPException(status_code=400, detail={"message": "Invalid Fearless draft state", "violations": violations})

    recs = recommender.recommend(engine_state, body.targetTeamId, body.patchWindow, top_k=5)
    sim = recommender.simulate_series(engine_state, body.patchWindow, iterations=300, seed=42)
    game = get_current_game(engine_state)
    opponent_id = engine_state.team_b_id if body.targetTeamId == engine_state.team_a_id else engine_state.team_a_id
    ts = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")

    locked_by_game: dict[int, list[str]] = {}
    for entry in engine_state.fearless_lockouts:
        locked_by_game.setdefault(entry.game_number, []).append(entry.champion_id)

    lines = [
        f"# C9 DraftNexus Coach Brief — {engine_state.team_a_id} vs {engine_state.team_b_id}",
        "",
        f"- Generated: `{ts}`",
        f"- Series Score: **{engine_state.team_a_id} {engine_state.team_a_wins} – {engine_state.team_b_wins} {engine_state.team_b_id}**",
        f"- Current Game: **Game {game.game_number}** (`{game.blue_team_id}` Blue vs `{game.red_team_id}` Red, "
        f"{game.first_pick_side.title()} picks first)",
        f"- Filter Window: `{body.patchWindow}`",
        f"- Live Win Probability: **{game.blue_team_id} {recs.winProb.blueWinProb:.1%}** vs **{game.red_team_id} {recs.winProb.redWinProb:.1%}** (n={recs.winProb.sampleSize})",
        *_model_skill_lines(recs.winProb),
        f"- Projected Bo5 Win Odds: **{engine_state.team_a_id} {sim.teamASeriesWinProb:.1%}** (E[games]={sim.expectedGames})",
        "",
        "## Fearless Lockout Vault",
    ]
    if locked_by_game:
        for g_num in sorted(locked_by_game):
            lines.append(f"- Game {g_num}: {', '.join(locked_by_game[g_num])}")
    else:
        lines.append("- None yet (Game 1 in progress).")

    lines.extend(["", f"## Top Recommendations ({recs.nextSide or 'N/A'} {recs.nextAction or 'COMPLETE'})"])
    for item in recs.recommendations:
        lines.append(
            f"- **{item.displayName}** ({item.role}) — score `{item.score:.1f}`, "
            f"win delta `{item.winDelta:+.1%}`, comfort `{item.comfortHit:.0%}`, "
            f"n=`{item.sampleSize}` ({item.confidenceTier}) | {item.evidence.note}"
        )

    if body.title == "VALORANT":
        v_map = body.valorantMap or "Ascent"
        v_opp = (
            body.valorantOpponentId
            if body.valorantOpponentId in ("SEN", "G2", "NRG")
            else (opponent_id if opponent_id in ("SEN", "G2", "NRG") else "SEN")
        )
        v_scout = store.get_valorant_scouting(body.targetTeamId, v_opp, map_name=v_map)
        lines.extend(["", f"## VALORANT Scouting Snapshot ({v_opp} on {v_map}, n={v_scout.totalMaps} maps / {v_scout.totalRounds} rounds)"])
        if v_scout.operatorTendencies:
            op = v_scout.operatorTendencies[0]
            lines.append(
                f"- Operator: **{op.playerName}** ({op.agent}) — buy rate `{op.buyRate:.0%}`, FK/FD `{op.fkFdRatio:.2f}`, side `{op.preferredSide}`"
            )
        for u in v_scout.utilityEfficiency:
            lines.append(f"- {u.metric}: `{u.teamValue}{u.unit}` (baseline `{u.leagueBaseline}{u.unit}`, n={u.roundsSampled} rounds)")

    markdown = "\n".join(lines) + "\n"
    payload = {
        "seriesId": engine_state.series_id,
        "generatedAt": ts,
        "filterWindow": body.patchWindow,
        "winProb": recs.winProb.model_dump(),
        "simulation": sim.model_dump(),
        "recommendations": [r.model_dump() for r in recs.recommendations],
        "fearlessLockouts": [e.model_dump() for e in body.state.fearlessLockouts],
    }
    return ExportBriefResponse(
        generatedAt=ts,
        filename=f"c9-draftnexus-{engine_state.team_a_id.lower()}-vs-{engine_state.team_b_id.lower()}-g{game.game_number}.md",
        markdown=markdown,
        payload=payload,
    )

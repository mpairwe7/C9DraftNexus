from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request

from c9_draftnexus.analytics.store import AnalyticsStore
from c9_draftnexus.catalog import PATCH_WINDOWS, VALORANT_MAPS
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
    DemoBootstrapResponse,
    DraftSeriesStateModel,
    ExportBriefRequest,
    ExportBriefResponse,
    LolScoutingResponse,
    RecommendRequest,
    RecommendResponse,
    SimulateRequest,
    SimulateResponse,
    TeamMetaModel,
    ValorantScoutingResponse,
)

router = APIRouter(prefix="/api")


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


@router.get("/health")
def health(request: Request) -> dict[str, object]:
    store, recommender, grid_client = _get_services(request)
    return {
        "status": "ok",
        "champions": len(store.list_champions()),
        "teams": len(store.list_teams()),
        "gridConfigured": grid_client.is_configured,
        "mode": "grid_live" if grid_client.is_configured else "demo_aggregates",
        "modelCvBrierScore": recommender.cv_brier_score,
    }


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
        f"- Current Game: **Game {game.game_number}** (`{game.blue_team_id}` Blue vs `{game.red_team_id}` Red)",
        f"- Filter Window: `{body.patchWindow}`",
        f"- Live Win Probability: **{game.blue_team_id} {recs.winProb.blueWinProb:.1%}** vs **{game.red_team_id} {recs.winProb.redWinProb:.1%}** (n={recs.winProb.sampleSize})",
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

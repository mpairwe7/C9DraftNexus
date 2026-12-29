from __future__ import annotations

import math
from collections.abc import Iterator
from pathlib import Path

import pytest

from c9_draftnexus.analytics.store import AnalyticsStore
from c9_draftnexus.draft_engine import (
    apply_draft_action,
    create_series,
    get_available_champions,
    get_current_game,
    get_fearless_locked_set,
    record_game_result_and_advance,
)
from c9_draftnexus.etl.sample_generator import generate_demo_archives
from c9_draftnexus.etl.stream_ingest import ingest_jsonl_zst
from c9_draftnexus.ml.recommender import DraftRecommender


@pytest.fixture(scope="module")
def services(
    tmp_path_factory: pytest.TempPathFactory,
) -> Iterator[tuple[AnalyticsStore, DraftRecommender]]:
    tmp_path: Path = tmp_path_factory.mktemp("recommender")
    raw = tmp_path / "raw"
    agg = tmp_path / "agg"
    ingest_jsonl_zst(generate_demo_archives(raw, seed=202612), db_path=agg / "t.duckdb", parquet_dir=agg)
    store = AnalyticsStore(agg)
    rec = DraftRecommender(store)
    try:
        yield store, rec
    finally:
        store.close()


def test_zero_illegal_leakage_across_entire_bo5(
    services: tuple[AnalyticsStore, DraftRecommender],
) -> None:
    store, rec = services
    created = create_series("rec-bo5", "CLOUD9", "TL", store.get_champion_pool(), blue_team_id="CLOUD9")
    assert created.ok and created.value is not None
    state = created.value

    for g_idx in range(3):
        for _step in range(20):
            resp = rec.recommend(state, target_team_id="CLOUD9", patch_window="14.22-14.24", top_k=10)
            assert 0.05 <= resp.winProb.blueWinProb <= 0.95
            assert abs((resp.winProb.blueWinProb + resp.winProb.redWinProb) - 1.0) < 1e-3
            assert len(resp.recommendations) > 0

            game = get_current_game(state)
            illegal = set(get_fearless_locked_set(state))
            illegal.update(a.champion_id for a in game.actions)
            available = set(get_available_champions(state))

            for item in resp.recommendations:
                assert item.championId not in illegal
                assert item.championId in available
                assert math.isfinite(item.score)
                assert math.isfinite(item.winDelta)
                assert item.evidence.patchWindow == "14.22-14.24"
                assert item.sampleSize >= 0

            nxt = apply_draft_action(state, resp.recommendations[0].championId)
            assert nxt.ok and nxt.value is not None
            state = nxt.value

        winner = "CLOUD9" if g_idx % 2 == 0 else "TL"
        adv = record_game_result_and_advance(state, winner_team_id=winner)
        assert adv.ok and adv.value is not None
        state = adv.value


def test_sparse_patch_returns_finite_low_confidence(
    services: tuple[AnalyticsStore, DraftRecommender],
) -> None:
    store, rec = services
    created = create_series("rec-sparse", "CLOUD9", "TL", store.get_champion_pool(), blue_team_id="CLOUD9")
    assert created.ok and created.value is not None
    resp = rec.recommend(created.value, target_team_id="CLOUD9", patch_window="99.99", top_k=6)
    assert len(resp.recommendations) == 6
    for item in resp.recommendations:
        assert item.confidenceTier == "low"
        assert item.sampleSize == 0
        assert math.isfinite(item.score)
        assert math.isfinite(item.winDelta)


def test_simulation_is_deterministic_and_normalized(
    services: tuple[AnalyticsStore, DraftRecommender],
) -> None:
    store, rec = services
    created = create_series("rec-sim", "CLOUD9", "TL", store.get_champion_pool(), blue_team_id="CLOUD9")
    assert created.ok and created.value is not None
    s1 = rec.simulate_series(created.value, iterations=300, seed=77)
    s2 = rec.simulate_series(created.value, iterations=300, seed=77)
    assert s1.teamASeriesWinProb == s2.teamASeriesWinProb
    assert s1.scoreDistribution == s2.scoreDistribution
    assert abs(sum(s1.scoreDistribution.values()) - 1.0) < 1e-2
    assert 3.0 <= s1.expectedGames <= 5.0
    assert len(s1.roleStress) == 5


def test_evidence_side_and_counts_match_and_target_team_validated(
    services: tuple[AnalyticsStore, DraftRecommender],
) -> None:
    store, rec = services
    created = create_series("rec-ev", "CLOUD9", "TL", store.get_champion_pool(), blue_team_id="CLOUD9")
    assert created.ok and created.value is not None
    state = created.value

    ban_resp = rec.recommend(state, target_team_id="CLOUD9", patch_window="14.22-14.24", top_k=6)
    assert ban_resp.nextSide == "BLUE" and ban_resp.nextAction == "BAN"
    for item in ban_resp.recommendations:
        assert item.evidence.side == "RED"
        assert item.sampleSize == item.evidence.sampleSize == item.evidence.picks
        assert item.evidence.gameNumber is None

    for i in range(6):
        nxt = apply_draft_action(state, store.get_champion_pool()[i])
        assert nxt.ok and nxt.value is not None
        state = nxt.value
    pick_resp = rec.recommend(state, target_team_id="CLOUD9", patch_window="14.22-14.24", top_k=6)
    assert pick_resp.nextSide == "BLUE" and pick_resp.nextAction == "PICK"
    for item in pick_resp.recommendations:
        assert item.evidence.side == "BLUE"
        assert item.sampleSize == item.evidence.sampleSize == item.evidence.picks

    with pytest.raises(ValueError, match="targetTeamId"):
        rec.recommend(state, target_team_id="GENG", patch_window="14.22-14.24", top_k=6)


def test_win_model_reports_skill_against_base_rate_guessing(
    services: tuple[AnalyticsStore, DraftRecommender],
) -> None:
    store, rec = services
    assert rec.cv_brier_score is not None
    assert math.isfinite(rec.cv_brier_score)
    assert 0.0 < rec.cv_brier_score < 0.30

    wins = [g["winner_team_id"] == g["blue_team_id"] for g in store.get_training_games()]
    base_rate = sum(wins) / len(wins)
    assert rec.baseline_brier_score == pytest.approx(base_rate * (1 - base_rate), abs=5e-5)

    created = create_series("skill", "CLOUD9", "TL", store.get_champion_pool(), blue_team_id="CLOUD9")
    assert created.value is not None
    win_prob = rec.recommend(created.value, target_team_id="CLOUD9").winProb
    assert win_prob.cvBrierScore == rec.cv_brier_score
    assert win_prob.baselineBrierScore == rec.baseline_brier_score


def test_opponent_turn_queries_acting_team_and_opponent_evidence(
    services: tuple[AnalyticsStore, DraftRecommender],
) -> None:
    store, rec = services
    pool = store.get_champion_pool()
    created = create_series("rec-opp-turn", "CLOUD9", "TL", pool, blue_team_id="CLOUD9")
    assert created.ok and created.value is not None
    state = created.value

    step0 = apply_draft_action(state, "KSante")
    assert step0.ok and step0.value is not None
    state = step0.value

    ban_resp = rec.recommend(state, target_team_id="CLOUD9", patch_window="14.22-14.24", top_k=10)
    assert ban_resp.nextTeamId == "TL" and ban_resp.nextSide == "RED" and ban_resp.nextAction == "BAN"
    _, tl_blue_feats = store.get_champion_features("TL", "CLOUD9", "BLUE", None, "14.22-14.24")
    for item in ban_resp.recommendations:
        agg = tl_blue_feats[item.championId]
        assert item.evidence.teamId == "TL"
        assert item.evidence.opponentId == "CLOUD9"
        assert item.evidence.side == "BLUE"
        assert item.evidence.picks == agg.opp_picks
        assert item.evidence.wins == agg.opp_wins
        assert item.evidence.bans == agg.opp_bans
        assert "Denies CLOUD9 BLUE priority" in item.rationale
        assert "Opponent threat slice CLOUD9 | BLUE" in item.evidence.note

    for cid in ("Rumble", "Vi", "Sejuani", "Orianna", "Ahri", "Sion"):
        nxt = apply_draft_action(state, cid)
        assert nxt.ok and nxt.value is not None
        state = nxt.value

    pick_resp = rec.recommend(state, target_team_id="CLOUD9", patch_window="14.22-14.24", top_k=10)
    assert pick_resp.nextTeamId == "TL" and pick_resp.nextSide == "RED" and pick_resp.nextAction == "PICK"
    _, tl_red_feats = store.get_champion_features("TL", "CLOUD9", "RED", None, "14.22-14.24")
    for item in pick_resp.recommendations:
        agg = tl_red_feats[item.championId]
        expected_comfort = round(
            min(1.0, (agg.team_comfort_games / 6.0) * 0.65 + agg.team_comfort_win_rate * 0.35),
            3,
        )
        assert item.evidence.teamId == "TL"
        assert item.evidence.opponentId == "CLOUD9"
        assert item.evidence.side == "RED"
        assert item.evidence.picks == agg.team_picks
        assert item.evidence.wins == agg.team_wins
        assert item.evidence.bans == agg.team_bans
        assert item.comfortHit == expected_comfort
        assert "fit for TL;" in item.rationale
        assert "Team pick slice TL vs CLOUD9 | RED" in item.evidence.note

    def _build_to_ban2(blue_top: str, red_jng: str):
        base = create_series("rec-ban2-cnt", "CLOUD9", "TL", pool, blue_team_id="CLOUD9")
        assert base.ok and base.value is not None
        s = base.value
        for cid in ("KSante", "Rumble", "Vi", "Sejuani", "Orianna", "Ahri", blue_top, red_jng, "Rell", "Jhin", "Lulu", "Azir", "Hwei"):
            nxt = apply_draft_action(s, cid)
            assert nxt.ok and nxt.value is not None
            s = nxt.value
        return s

    red_dive_resp = rec.recommend(_build_to_ban2("Sion", "JarvanIV"), "CLOUD9", "14.22-14.24", top_k=60)
    blue_dive_resp = rec.recommend(_build_to_ban2("Camille", "Skarner"), "CLOUD9", "14.22-14.24", top_k=60)
    poppy_red = next(r for r in red_dive_resp.recommendations if r.championId == "Poppy")
    poppy_blue = next(r for r in blue_dive_resp.recommendations if r.championId == "Poppy")
    assert poppy_red.counterBonus == 0.0
    assert poppy_blue.counterBonus == 0.016

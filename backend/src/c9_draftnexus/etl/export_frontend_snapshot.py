from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from c9_draftnexus.analytics.store import AnalyticsStore, ChampionAgg
from c9_draftnexus.api.routes import build_instant_demo_state
from c9_draftnexus.catalog import PATCH_WINDOWS, VALORANT_MAPS
from c9_draftnexus.config import settings
from c9_draftnexus.draft_engine import state_from_dict
from c9_draftnexus.ml.recommender import DraftRecommender

SIDES: tuple[Literal["ALL", "BLUE", "RED"], ...] = ("ALL", "BLUE", "RED")
LOL_OPPONENTS = ("TL", "FLY", "T1", "GENG")
VAL_OPPONENTS = ("SEN", "G2", "NRG")


def _serialize_prior(agg: ChampionAgg) -> dict[str, int | float]:
    return {
        "globalPicks": agg.global_picks,
        "globalWins": agg.global_wins,
        "globalBans": agg.global_bans,
        "teamPicks": agg.team_picks,
        "teamWins": agg.team_wins,
        "teamBans": agg.team_bans,
        "oppPicks": agg.opp_picks,
        "oppWins": agg.opp_wins,
        "oppBans": agg.opp_bans,
        "bluePicks": agg.blue_picks,
        "blueWins": agg.blue_wins,
        "redPicks": agg.red_picks,
        "redWins": agg.red_wins,
        "comfortGames": agg.team_comfort_games,
        "comfortWinRate": round(agg.team_comfort_win_rate, 3),
    }


def export_snapshot(aggregates_dir: Path, output_path: Path) -> None:
    store = AnalyticsStore(aggregates_dir)
    try:
        recommender = DraftRecommender(store)
        win_model = recommender.win_model_params
        if win_model is None:
            raise RuntimeError("Cannot export snapshot: win model needs at least 12 two-class games.")
        demo_state = build_instant_demo_state(store.get_champion_pool())
        engine_state = state_from_dict(demo_state.model_dump())

        lol_by_opponent: dict[str, dict[str, object]] = {}
        lol_by_opponent_side: dict[str, dict[str, dict[str, object]]] = {}
        priors_by_opponent_side: dict[str, dict[str, dict[str, dict[str, int | float]]]] = {}

        for opp in LOL_OPPONENTS:
            side_scouting: dict[str, dict[str, object]] = {}
            side_priors: dict[str, dict[str, dict[str, int | float]]] = {}
            for side in SIDES:
                side_scouting[side] = store.get_lol_scouting(
                    "CLOUD9", opp, side=side, game_number=None, patch_window="14.22-14.24"
                ).model_dump()
                _, feats = store.get_champion_features("CLOUD9", opp, side, None, "14.22-14.24")
                side_priors[side] = {cid: _serialize_prior(agg) for cid, agg in feats.items()}
            lol_by_opponent[opp] = side_scouting["ALL"]
            lol_by_opponent_side[opp] = side_scouting
            priors_by_opponent_side[opp] = side_priors

        opp_comfort_counts: dict[str, dict[str, int]] = {}
        opp_comfort_wr: dict[str, dict[str, float]] = {}
        for opp in LOL_OPPONENTS:
            _, opp_all = store.get_champion_features(opp, "CLOUD9", "ALL", None, "14.22-14.24")
            opp_comfort_counts[opp] = {cid: agg.team_comfort_games for cid, agg in opp_all.items()}
            opp_comfort_wr[opp] = {cid: round(agg.team_comfort_win_rate, 3) for cid, agg in opp_all.items()}

        val_by_opponent_map: dict[str, dict[str, object]] = {}
        for opp in VAL_OPPONENTS:
            val_by_opponent_map[opp] = {
                m: store.get_valorant_scouting("CLOUD9", opp, map_name=m).model_dump()
                for m in VALORANT_MAPS
            }

        payload = {
            "teams": [t.model_dump() for t in store.list_teams()],
            "championCatalog": [c.model_dump() for c in store.list_champions()],
            "patchWindows": PATCH_WINDOWS,
            "valorantMaps": VALORANT_MAPS,
            "instantDemoState": demo_state.model_dump(),
            "initialRecommendations": recommender.recommend(
                engine_state, target_team_id="CLOUD9", patch_window="14.22-14.24", top_k=6
            ).model_dump(),
            "initialSimulation": recommender.simulate_series(
                engine_state, patch_window="14.22-14.24", iterations=400, seed=42
            ).model_dump(),
            "lolScoutingByOpponent": lol_by_opponent,
            "lolScoutingByOpponentSide": lol_by_opponent_side,
            "valorantScoutingByOpponentMap": val_by_opponent_map,
            "championPriors": priors_by_opponent_side["TL"]["ALL"],
            "championPriorsByOpponentSide": priors_by_opponent_side,
            "opponentComfortGames": opp_comfort_counts,
            "opponentComfortWinRates": opp_comfort_wr,
            "winModel": {
                # The last digits of the fit depend on the CPU, so round to keep the export reproducible.
                **{name: round(value, 8) for name, value in win_model.items()},
                "cvBrierScore": recommender.cv_brier_score,
                "baselineBrierScore": recommender.baseline_brier_score,
            },
            "dataSource": "snapshot",
            "gridMode": "demo_aggregates",
        }
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    finally:
        store.close()


def main() -> None:
    repo_root = Path(__file__).resolve().parents[4]
    out_path = repo_root / "frontend" / "src" / "api" / "demoSnapshot.json"
    export_snapshot(settings.aggregates_dir, out_path)
    print(f"Exported frontend snapshot to {out_path} ({out_path.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()

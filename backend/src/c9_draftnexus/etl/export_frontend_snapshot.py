"""Export a static JSON snapshot from live DuckDB aggregates for standalone frontend demo mode."""

from __future__ import annotations

import json
from pathlib import Path

from c9_draftnexus.analytics.store import AnalyticsStore
from c9_draftnexus.api.routes import build_instant_demo_state
from c9_draftnexus.catalog import PATCH_WINDOWS, VALORANT_MAPS
from c9_draftnexus.config import settings
from c9_draftnexus.draft_engine import state_from_dict
from c9_draftnexus.ml.recommender import DraftRecommender


def export_snapshot(aggregates_dir: Path, output_path: Path) -> None:
    store = AnalyticsStore(aggregates_dir)
    try:
        recommender = DraftRecommender(store)
        demo_state = build_instant_demo_state(store.get_champion_pool())
        engine_state = state_from_dict(demo_state.model_dump())

        lol_by_opponent: dict[str, dict[str, object]] = {}
        for opp in ("TL", "FLY", "T1", "GENG"):
            lol_by_opponent[opp] = store.get_lol_scouting(
                "CLOUD9", opp, side="ALL", game_number=None, patch_window="14.22-14.24"
            ).model_dump()

        val_by_opponent_map: dict[str, dict[str, object]] = {}
        for opp in ("SEN", "G2", "NRG"):
            val_by_opponent_map[opp] = {
                m: store.get_valorant_scouting("CLOUD9", opp, map_name=m).model_dump()
                for m in VALORANT_MAPS
            }

        _, broad_feats = store.get_champion_features("CLOUD9", "TL", "ALL", None, "14.22-14.24")
        champion_priors = {
            cid: {
                "globalPicks": agg.global_picks,
                "globalWins": agg.global_wins,
                "globalBans": agg.global_bans,
                "teamPicks": agg.team_picks,
                "teamWins": agg.team_wins,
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
            for cid, agg in broad_feats.items()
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
            "valorantScoutingByOpponentMap": val_by_opponent_map,
            "championPriors": champion_priors,
            "dataSource": "snapshot",
            "gridMode": "demo_aggregates",
        }
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    finally:
        store.close()


def main() -> None:
    repo_root = Path(__file__).resolve().parents[4]
    out_path = repo_root / "frontend" / "src" / "api" / "demoSnapshot.json"
    export_snapshot(settings.aggregates_dir, out_path)
    print(f"Exported frontend snapshot to {out_path} ({out_path.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()

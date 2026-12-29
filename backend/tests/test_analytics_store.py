from __future__ import annotations

import math
from collections.abc import Iterator
from pathlib import Path

import pytest

from c9_draftnexus.analytics.store import AnalyticsStore
from c9_draftnexus.etl.sample_generator import generate_demo_archives
from c9_draftnexus.etl.stream_ingest import ingest_jsonl_zst


@pytest.fixture(scope="module")
def analytics_store(tmp_path_factory: pytest.TempPathFactory) -> Iterator[AnalyticsStore]:
    tmp_path: Path = tmp_path_factory.mktemp("analytics_store")
    raw = tmp_path / "raw"
    agg = tmp_path / "agg"
    archives = generate_demo_archives(raw, seed=202612)
    ingest_jsonl_zst(archives, db_path=agg / "test.duckdb", parquet_dir=agg)
    store = AnalyticsStore(agg)
    try:
        yield store
    finally:
        store.close()


def test_lol_scouting_filters_and_sparse_slice(analytics_store: AnalyticsStore) -> None:
    broad = analytics_store.get_lol_scouting(
        "CLOUD9", "TL", side="ALL", game_number=None, patch_window="14.22-14.24"
    )
    assert broad.totalSeriesGames > 0
    assert len(broad.champions) > 0
    assert len(broad.playerComfort) > 0
    assert 0.0 <= broad.opponentSideWinRate <= 1.0

    narrow = analytics_store.get_lol_scouting(
        "CLOUD9", "TL", side="RED", game_number=5, patch_window="14.24"
    )
    assert math.isfinite(narrow.opponentSideWinRate)
    assert narrow.totalSeriesGames <= broad.totalSeriesGames

    empty_patch = analytics_store.get_lol_scouting(
        "CLOUD9", "TL", side="RED", game_number=5, patch_window="99.99"
    )
    assert empty_patch.totalSeriesGames == 0
    assert empty_patch.opponentSideWinRate == 0.5
    assert empty_patch.champions == []


def test_valorant_scouting_operator_and_utility(analytics_store: AnalyticsStore) -> None:
    val = analytics_store.get_valorant_scouting("CLOUD9", "SEN", map_name="Ascent")
    assert val.mapName == "Ascent"
    assert val.totalMaps > 0
    assert val.totalRounds > 0
    assert len(val.mapStats) == 7
    assert len(val.operatorTendencies) == 1
    assert len(val.operatorTendencies[0].zones) == 5
    assert len(val.utilityEfficiency) == 4
    for row in val.utilityEfficiency:
        assert row.roundsSampled == val.totalRounds
        assert math.isfinite(row.delta)


def test_identical_scouting_queries_return_identical_rows(analytics_store: AnalyticsStore) -> None:
    def scout(store: AnalyticsStore) -> list[object]:
        lol = [
            store.get_lol_scouting("CLOUD9", opp, side=side).model_dump()
            for opp in ("TL", "FLY", "T1", "GENG")
            for side in ("ALL", "BLUE", "RED")
        ]
        val = [store.get_valorant_scouting("CLOUD9", opp).model_dump() for opp in ("SEN", "G2", "NRG")]
        return [*lol, *val]

    first = scout(analytics_store)
    for _ in range(4):
        fresh = AnalyticsStore(analytics_store.aggregates_dir)
        try:
            assert scout(fresh) == first
        finally:
            fresh.close()

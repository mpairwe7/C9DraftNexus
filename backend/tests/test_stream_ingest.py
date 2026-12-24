from __future__ import annotations

import json
from pathlib import Path

import duckdb
import zstandard as zstd

from c9_draftnexus.etl.sample_generator import generate_demo_archives
from c9_draftnexus.etl.stream_ingest import ingest_jsonl_zst


def test_stream_ingest_idempotent_and_malformed_safe(tmp_path: Path) -> None:
    raw_dir = tmp_path / "raw"
    agg_dir = tmp_path / "agg"
    db_path = agg_dir / "test.duckdb"
    archives = generate_demo_archives(raw_dir, seed=101)

    bad_archive = raw_dir / "corrupt_lines.jsonl.zst"
    cctx = zstd.ZstdCompressor()
    with bad_archive.open("wb") as fh, cctx.stream_writer(fh) as writer:
        writer.write(b"{not-valid-json\n")
        writer.write(b"[]\n")
        writer.write(json.dumps({"type": "lol_draft_game", "seriesId": "incomplete"}).encode("utf-8") + b"\n")
        writer.write(json.dumps({"type": "unknown_event", "payload": 1}).encode("utf-8") + b"\n")

    stats1 = ingest_jsonl_zst([*archives, bad_archive], db_path=db_path, parquet_dir=agg_dir)
    assert stats1.malformed_lines == 3
    assert stats1.skipped_unknown_type == 1
    assert stats1.lol_games_ingested > 100
    assert stats1.valorant_maps_ingested > 100

    for name in ("lol_games", "lol_champ_events", "lol_player_games", "val_maps"):
        assert (agg_dir / f"{name}.parquet").exists()

    con = duckdb.connect(str(db_path))
    first_counts = {
        tbl: con.execute(f"SELECT COUNT(*) FROM {tbl}").fetchone()[0]
        for tbl in ("raw_lol_games", "raw_lol_champ_events", "raw_lol_player_games", "raw_val_maps")
    }
    first_win_sum = con.execute("SELECT SUM(win) FROM raw_lol_champ_events").fetchone()[0]
    con.close()

    stats2 = ingest_jsonl_zst(archives, db_path=db_path, parquet_dir=agg_dir)
    assert stats2.malformed_lines == 0

    con2 = duckdb.connect(str(db_path))
    second_counts = {
        tbl: con2.execute(f"SELECT COUNT(*) FROM {tbl}").fetchone()[0]
        for tbl in ("raw_lol_games", "raw_lol_champ_events", "raw_lol_player_games", "raw_val_maps")
    }
    second_win_sum = con2.execute("SELECT SUM(win) FROM raw_lol_champ_events").fetchone()[0]
    con2.close()

    assert second_counts == first_counts
    assert second_win_sum == first_win_sum

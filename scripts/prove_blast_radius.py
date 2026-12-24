"""Executable blast-radius proof script verifying C9 DraftNexus core safety invariants."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend" / "src"))

import duckdb  # noqa: E402
import zstandard as zstd  # noqa: E402

from c9_draftnexus.analytics.store import AnalyticsStore  # noqa: E402
from c9_draftnexus.draft_engine import (  # noqa: E402
    apply_draft_action,
    assert_series_invariants,
    create_series,
    get_available_champions,
    get_current_game,
    get_fearless_locked_set,
    record_game_result_and_advance,
)
from c9_draftnexus.etl.sample_generator import generate_demo_archives  # noqa: E402
from c9_draftnexus.etl.stream_ingest import ingest_jsonl_zst  # noqa: E402
from c9_draftnexus.ml.recommender import DraftRecommender  # noqa: E402


def prove_parity() -> str:
    proc = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "check_parity.py")],
        capture_output=True,
        text=True,
        check=True,
    )
    return proc.stdout.strip()


def prove_zero_illegal_recommendations_full_bo5() -> str:
    agg_dir = ROOT / "backend" / "data" / "aggregates"
    store = AnalyticsStore(agg_dir)
    try:
        rec = DraftRecommender(store)
        created = create_series("proof-bo5", "CLOUD9", "TL", store.get_champion_pool(), blue_team_id="CLOUD9")
        assert created.ok and created.value is not None
        state = created.value
        checked_steps = 0
        checked_recs = 0
        winners = ("CLOUD9", "TL", "CLOUD9", "TL", "CLOUD9")
        for game_winner in winners:
            assert not state.completed
            for _ in range(20):
                out = rec.recommend(state, "CLOUD9", "14.22-14.24", top_k=12)
                legal = set(get_available_champions(state))
                locked = get_fearless_locked_set(state)
                game_used = {a.champion_id for a in get_current_game(state).actions}
                assert out.recommendations, f"Empty recs at game {get_current_game(state).game_number}"
                for item in out.recommendations:
                    assert item.championId in legal, f"Illegal rec {item.championId}"
                    assert item.championId not in locked, f"Fearless leak {item.championId}"
                    assert item.championId not in game_used, f"Duplicate leak {item.championId}"
                    checked_recs += 1
                nxt = apply_draft_action(state, out.recommendations[0].championId)
                assert nxt.ok and nxt.value is not None
                state = nxt.value
                assert assert_series_invariants(state) == []
                checked_steps += 1
            adv = record_game_result_and_advance(state, game_winner)
            assert adv.ok and adv.value is not None
            state = adv.value
            assert assert_series_invariants(state) == []
        assert state.completed and state.team_a_wins == 3 and state.team_b_wins == 2
        assert checked_steps == 100, f"Expected 100 Bo5 steps, got {checked_steps}"
        return f"PASS: {checked_steps} draft steps / {checked_recs} recommendations verified, 0 illegal leaks (3-2 Bo5 completed)."
    finally:
        store.close()


def prove_etl_idempotency_and_malformed_safety() -> str:
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        archives = generate_demo_archives(tmp_path / "raw", seed=99)
        bad = tmp_path / "raw" / "bad.jsonl.zst"
        with bad.open("wb") as fh, zstd.ZstdCompressor().stream_writer(fh) as w:
            w.write(b"{broken-json\n")
            w.write(json.dumps({"type": "lol_draft_game"}).encode() + b"\n")
        db_path = tmp_path / "agg" / "proof.duckdb"
        agg_dir = tmp_path / "agg"
        s1 = ingest_jsonl_zst([*archives, bad], db_path=db_path, parquet_dir=agg_dir)
        con = duckdb.connect(str(db_path))
        c1 = con.execute("SELECT COUNT(*), SUM(win) FROM raw_lol_champ_events").fetchone()
        con.close()
        ingest_jsonl_zst(archives, db_path=db_path, parquet_dir=agg_dir)
        con2 = duckdb.connect(str(db_path))
        c2 = con2.execute("SELECT COUNT(*), SUM(win) FROM raw_lol_champ_events").fetchone()
        con2.close()
        assert s1.malformed_lines == 2, f"Expected 2 malformed lines, got {s1.malformed_lines}"
        assert c1 == c2, f"Non-idempotent ingest: {c1} != {c2}"
        return f"PASS: malformed_skipped={s1.malformed_lines}, double_ingest_rows_and_wins={c1}."


def prove_no_raw_data_tracked() -> str:
    proc = subprocess.run(
        ["git", "ls-files", "backend/data/raw"],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        check=True,
    )
    tracked = [line for line in proc.stdout.splitlines() if line and not line.endswith(".gitkeep")]
    assert not tracked, f"Tracked raw GRID files found: {tracked}"
    return "PASS: 0 raw licensed GRID archives tracked by git."


def main() -> None:
    print("1. TS/Python Fearless Parity:", prove_parity())
    print("2. Zero Illegal Recommendations:", prove_zero_illegal_recommendations_full_bo5())
    print("3. Streaming ETL Idempotency:", prove_etl_idempotency_and_malformed_safety())
    print("4. Raw Data Git Guard:", prove_no_raw_data_tracked())
    print("BLAST RADIUS PROOF: ALL 4 INVARIANTS VERIFIED.")


if __name__ == "__main__":
    main()

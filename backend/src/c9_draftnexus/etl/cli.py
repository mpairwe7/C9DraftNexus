"""CLI entrypoint for streaming GRID .jsonl.zst archives into DuckDB/Parquet aggregates."""

from __future__ import annotations

import argparse
from pathlib import Path

from c9_draftnexus.config import settings
from c9_draftnexus.etl.sample_generator import generate_demo_archives
from c9_draftnexus.etl.stream_ingest import ingest_jsonl_zst


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest GRID .jsonl.zst archives into DuckDB + Parquet.")
    parser.add_argument(
        "--generate-demo",
        action="store_true",
        help="Generate deterministic demo .jsonl.zst archives under backend/data/raw/ before ingesting.",
    )
    parser.add_argument(
        "--input",
        nargs="*",
        type=Path,
        default=None,
        help="Explicit .jsonl.zst file paths to stream.",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=202612,
        help="Seed for deterministic demo archive generation.",
    )
    args = parser.parse_args()

    paths: list[Path] = []
    if args.generate_demo:
        paths.extend(generate_demo_archives(settings.raw_dir, seed=args.seed))
    if args.input:
        paths.extend(args.input)
    if not paths:
        paths = sorted(settings.raw_dir.glob("*.jsonl.zst"))
    if not paths:
        raise SystemExit("No .jsonl.zst files found. Pass --generate-demo or --input <paths>.")

    db_path = settings.aggregates_dir / "draftnexus.duckdb"
    stats = ingest_jsonl_zst(paths=paths, db_path=db_path, parquet_dir=settings.aggregates_dir)
    print(
        f"Ingested {stats.files_processed} archive(s) | "
        f"lines={stats.lines_read} | lol_games={stats.lol_games_ingested} | "
        f"val_maps={stats.valorant_maps_ingested} | malformed={stats.malformed_lines} | "
        f"parquet_dir={settings.aggregates_dir}"
    )


if __name__ == "__main__":
    main()

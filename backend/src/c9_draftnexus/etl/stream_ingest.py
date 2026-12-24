from __future__ import annotations

import io
import json
from dataclasses import dataclass
from pathlib import Path

import duckdb
import zstandard as zstd


@dataclass
class IngestStats:
    files_processed: int = 0
    lines_read: int = 0
    lol_games_ingested: int = 0
    valorant_maps_ingested: int = 0
    malformed_lines: int = 0
    skipped_unknown_type: int = 0


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS raw_lol_games (
    series_id VARCHAR,
    game_number INTEGER,
    patch VARCHAR,
    team_a_id VARCHAR,
    team_b_id VARCHAR,
    blue_team_id VARCHAR,
    red_team_id VARCHAR,
    blue_bans_json VARCHAR,
    red_bans_json VARCHAR,
    blue_picks_json VARCHAR,
    red_picks_json VARCHAR,
    winner_team_id VARCHAR,
    match_date VARCHAR,
    PRIMARY KEY (series_id, game_number)
);

CREATE TABLE IF NOT EXISTS raw_lol_player_games (
    series_id VARCHAR,
    game_number INTEGER,
    patch VARCHAR,
    team_id VARCHAR,
    opponent_id VARCHAR,
    side VARCHAR,
    player_name VARCHAR,
    role VARCHAR,
    champion_id VARCHAR,
    win INTEGER,
    kda DOUBLE,
    PRIMARY KEY (series_id, game_number, team_id, role)
);

CREATE TABLE IF NOT EXISTS raw_lol_champ_events (
    series_id VARCHAR,
    game_number INTEGER,
    patch VARCHAR,
    team_id VARCHAR,
    opponent_id VARCHAR,
    side VARCHAR,
    action VARCHAR,
    champion_id VARCHAR,
    win INTEGER,
    PRIMARY KEY (series_id, game_number, team_id, action, champion_id)
);

CREATE TABLE IF NOT EXISTS raw_val_maps (
    series_id VARCHAR,
    game_number INTEGER,
    team_id VARCHAR,
    opponent_id VARCHAR,
    map_name VARCHAR,
    won INTEGER,
    attack_rounds INTEGER,
    attack_wins INTEGER,
    defense_rounds INTEGER,
    defense_wins INTEGER,
    total_rounds INTEGER,
    comp_json VARCHAR,
    op_player VARCHAR,
    op_agent VARCHAR,
    op_buy_rounds INTEGER,
    op_fk INTEGER,
    op_fd INTEGER,
    op_preferred_side VARCHAR,
    op_zones_json VARCHAR,
    flash_assist_pct DOUBLE,
    smoke_denial_pct DOUBLE,
    post_plant_recon_pct DOUBLE,
    trade_efficiency_pct DOUBLE,
    PRIMARY KEY (series_id, map_name, game_number, team_id)
);
"""


def _iter_zst_lines(path: Path) -> io.TextIOWrapper:
    fh = path.open("rb")
    dctx = zstd.ZstdDecompressor()
    reader = dctx.stream_reader(fh)
    return io.TextIOWrapper(reader, encoding="utf-8", errors="replace")


def _bulk_upsert(
    con: duckdb.DuckDBPyConnection,
    table: str,
    rows: list[tuple[object, ...]],
    chunk_size: int = 500,
) -> None:
    if not rows:
        return
    width = len(rows[0])
    row_sql = f"({','.join('?' for _ in range(width))})"
    for start in range(0, len(rows), chunk_size):
        chunk = rows[start : start + chunk_size]
        values_sql = ",".join(row_sql for _ in chunk)
        params = [val for row in chunk for val in row]
        con.execute(f"INSERT OR REPLACE INTO {table} VALUES {values_sql}", params)


def _export_aggregates(con: duckdb.DuckDBPyConnection, parquet_dir: Path) -> None:
    parquet_dir.mkdir(parents=True, exist_ok=True)
    exports = {
        "lol_games": "SELECT * FROM raw_lol_games ORDER BY series_id, game_number",
        "lol_champ_events": "SELECT * FROM raw_lol_champ_events ORDER BY series_id, game_number, team_id, action, champion_id",
        "lol_player_games": "SELECT * FROM raw_lol_player_games ORDER BY series_id, game_number, team_id, role",
        "val_maps": "SELECT * FROM raw_val_maps ORDER BY series_id, map_name, game_number, team_id",
    }
    for name, query in exports.items():
        target = parquet_dir / f"{name}.parquet"
        con.execute(f"COPY ({query}) TO '{target.as_posix()}' (FORMAT PARQUET, COMPRESSION ZSTD)")


def ingest_jsonl_zst(paths: list[Path], db_path: Path, parquet_dir: Path) -> IngestStats:
    """Stream .jsonl.zst archives into DuckDB idempotently and export Parquet aggregates."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    stats = IngestStats()

    con = duckdb.connect(str(db_path))
    try:
        con.execute(SCHEMA_SQL)

        lol_game_rows: list[tuple[object, ...]] = []
        lol_player_rows: list[tuple[object, ...]] = []
        lol_event_rows: list[tuple[object, ...]] = []
        val_rows: list[tuple[object, ...]] = []

        for path in paths:
            stats.files_processed += 1
            with _iter_zst_lines(path) as stream:
                for raw_line in stream:
                    line = raw_line.strip()
                    if not line:
                        continue
                    stats.lines_read += 1
                    try:
                        record = json.loads(line)
                    except json.JSONDecodeError:
                        stats.malformed_lines += 1
                        continue
                    if not isinstance(record, dict):
                        stats.malformed_lines += 1
                        continue

                    rec_type = record.get("type")
                    if rec_type == "lol_draft_game":
                        try:
                            series_id = str(record["seriesId"])
                            game_num = int(record["gameNumber"])
                            patch = str(record["patch"])
                            blue = str(record["blueTeamId"])
                            red = str(record["redTeamId"])
                            winner = str(record["winnerTeamId"])
                            raw_bb, raw_rb = record["blueBans"], record["redBans"]
                            raw_bp, raw_rp = record["bluePicks"], record["redPicks"]
                            raw_players = record["players"]
                            if not all(isinstance(v, list) for v in (raw_bb, raw_rb, raw_bp, raw_rp, raw_players)):
                                raise TypeError("Expected list fields for draft bans/picks/players")
                            blue_bans = [str(c) for c in raw_bb]
                            red_bans = [str(c) for c in raw_rb]
                            blue_picks = [str(c) for c in raw_bp]
                            red_picks = [str(c) for c in raw_rp]
                            parsed_players = []
                            for p in raw_players:
                                if not isinstance(p, dict):
                                    raise TypeError("Player entry must be a dict")
                                t_id = str(p["teamId"])
                                side = "BLUE" if t_id == blue else "RED"
                                opp = red if t_id == blue else blue
                                parsed_players.append(
                                    (
                                        series_id,
                                        game_num,
                                        patch,
                                        t_id,
                                        opp,
                                        side,
                                        str(p["playerName"]),
                                        str(p["role"]),
                                        str(p["championId"]),
                                        int(p["win"]),
                                        float(p["kda"]),
                                    )
                                )
                        except (KeyError, TypeError, ValueError):
                            stats.malformed_lines += 1
                            continue

                        lol_game_rows.append(
                            (
                                series_id,
                                game_num,
                                patch,
                                str(record.get("teamAId", blue)),
                                str(record.get("teamBId", red)),
                                blue,
                                red,
                                json.dumps(blue_bans),
                                json.dumps(red_bans),
                                json.dumps(blue_picks),
                                json.dumps(red_picks),
                                winner,
                                str(record.get("date", "2026-11-01")),
                            )
                        )
                        blue_won = 1 if winner == blue else 0
                        red_won = 1 - blue_won
                        for champ in blue_bans:
                            lol_event_rows.append((series_id, game_num, patch, blue, red, "BLUE", "BAN", champ, blue_won))
                        for champ in red_bans:
                            lol_event_rows.append((series_id, game_num, patch, red, blue, "RED", "BAN", champ, red_won))
                        for champ in blue_picks:
                            lol_event_rows.append((series_id, game_num, patch, blue, red, "BLUE", "PICK", champ, blue_won))
                        for champ in red_picks:
                            lol_event_rows.append((series_id, game_num, patch, red, blue, "RED", "PICK", champ, red_won))
                        lol_player_rows.extend(parsed_players)
                        stats.lol_games_ingested += 1

                    elif rec_type == "valorant_map_summary":
                        try:
                            op = record["operator"]
                            util = record["utility"]
                            val_rows.append(
                                (
                                    str(record["seriesId"]),
                                    int(record["gameNumber"]),
                                    str(record["teamId"]),
                                    str(record["opponentId"]),
                                    str(record["mapName"]),
                                    1 if bool(record["won"]) else 0,
                                    int(record["attackRounds"]),
                                    int(record["attackWins"]),
                                    int(record["defenseRounds"]),
                                    int(record["defenseWins"]),
                                    int(record["totalRounds"]),
                                    json.dumps(list(record["comp"])),
                                    str(op["playerName"]),
                                    str(op["agent"]),
                                    int(op["opBuyRounds"]),
                                    int(op["firstKills"]),
                                    int(op["firstDeaths"]),
                                    str(op["preferredSide"]),
                                    json.dumps(list(op["zones"])),
                                    float(util["flashAssistPct"]),
                                    float(util["smokeDenialPct"]),
                                    float(util["postPlantReconPct"]),
                                    float(util["tradeEfficiencyPct"]),
                                )
                            )
                        except (KeyError, TypeError, ValueError):
                            stats.malformed_lines += 1
                            continue
                        stats.valorant_maps_ingested += 1
                    else:
                        stats.skipped_unknown_type += 1

        con.execute("BEGIN TRANSACTION")
        _bulk_upsert(con, "raw_lol_games", lol_game_rows)
        _bulk_upsert(con, "raw_lol_champ_events", lol_event_rows)
        _bulk_upsert(con, "raw_lol_player_games", lol_player_rows)
        _bulk_upsert(con, "raw_val_maps", val_rows)
        con.execute("COMMIT")
        _export_aggregates(con, parquet_dir)
    finally:
        con.close()

    return stats

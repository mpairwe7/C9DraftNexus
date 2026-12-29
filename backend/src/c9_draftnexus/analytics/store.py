from __future__ import annotations

import json
import threading
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import duckdb

from c9_draftnexus.analytics.valorant import build_valorant_scouting
from c9_draftnexus.catalog import CHAMPION_BY_ID, LOL_CHAMPIONS, TEAMS, Role
from c9_draftnexus.models import (
    ChampionMetaModel,
    ConfidenceTier,
    LolChampionStatRow,
    LolPlayerComfortRow,
    LolScoutingResponse,
    TeamMetaModel,
    ValorantScoutingResponse,
)

SideFilter = Literal["BLUE", "RED", "ALL"]
MAX_FEATURE_CACHE_ENTRIES = 128


def confidence_tier(sample_size: int) -> ConfidenceTier:
    if sample_size >= 15:
        return "high"
    if sample_size >= 6:
        return "medium"
    return "low"


def expand_patch_window(patch_window: str) -> list[str]:
    if patch_window == "14.22-14.24":
        return ["14.22", "14.23", "14.24"]
    return [patch_window]


@dataclass(frozen=True)
class ChampionAgg:
    champion_id: str
    global_picks: int
    global_wins: int
    global_bans: int
    global_games: int
    team_picks: int
    team_wins: int
    team_bans: int
    opp_picks: int
    opp_wins: int
    opp_bans: int
    blue_picks: int
    blue_wins: int
    red_picks: int
    red_wins: int
    team_comfort_games: int
    team_comfort_win_rate: float


def _parse_role(raw: object) -> Role:
    if raw == "TOP":
        return "TOP"
    if raw == "JNG":
        return "JNG"
    if raw == "BOT":
        return "BOT"
    if raw == "SUP":
        return "SUP"
    return "MID"


class AnalyticsStore:
    def __init__(self, aggregates_dir: Path) -> None:
        self.aggregates_dir = aggregates_dir
        self._lock = threading.Lock()
        self._con = duckdb.connect(":memory:")
        self._load_parquet_tables()
        self._valid_teams = {str(t["teamId"]) for t in TEAMS}
        self._feature_cache: OrderedDict[
            tuple[str, str, SideFilter, int | None, str],
            tuple[int, dict[str, ChampionAgg]],
        ] = OrderedDict()

    def _load_parquet_tables(self) -> None:
        for table in ("lol_games", "lol_champ_events", "lol_player_games", "val_maps"):
            path = self.aggregates_dir / f"{table}.parquet"
            if not path.exists():
                raise FileNotFoundError(
                    f"Missing Parquet aggregate '{path}'. Run `python -m c9_draftnexus.etl.cli --generate-demo` first."
                )
            self._con.execute(f"CREATE TABLE {table} AS SELECT * FROM read_parquet('{path.as_posix()}')")

    def close(self) -> None:
        with self._lock:
            self._con.close()

    def clear_cache(self) -> None:
        with self._lock:
            self._feature_cache.clear()

    @property
    def connection(self) -> duckdb.DuckDBPyConnection:
        return self._con

    def list_teams(self) -> list[TeamMetaModel]:
        return [TeamMetaModel.model_validate(t) for t in TEAMS]

    def list_champions(self) -> list[ChampionMetaModel]:
        return [ChampionMetaModel.model_validate(c) for c in LOL_CHAMPIONS]

    def get_champion_pool(self) -> list[str]:
        return [str(c["championId"]) for c in LOL_CHAMPIONS]

    def get_training_games(self) -> list[dict[str, object]]:
        with self._lock:
            rows = self._con.execute(
                """
                SELECT series_id, game_number, patch, blue_team_id, red_team_id,
                       blue_picks_json, red_picks_json, winner_team_id
                FROM lol_games
                ORDER BY series_id, game_number
                """
            ).fetchall()
        return [
            {
                "series_id": str(r[0]),
                "game_number": int(r[1]),
                "patch": str(r[2]),
                "blue_team_id": str(r[3]),
                "red_team_id": str(r[4]),
                "blue_picks": json.loads(str(r[5])),
                "red_picks": json.loads(str(r[6])),
                "winner_team_id": str(r[7]),
            }
            for r in rows
        ]

    def get_champion_features(
        self,
        team_id: str,
        opponent_id: str,
        side: SideFilter,
        game_number: int | None,
        patch_window: str,
    ) -> tuple[int, dict[str, ChampionAgg]]:
        key = (team_id, opponent_id, side, game_number, patch_window)
        with self._lock:
            cached = self._feature_cache.get(key)
            if cached is not None:
                self._feature_cache.move_to_end(key)
                return cached

            patches = expand_patch_window(patch_window)
            patch_placeholders = ",".join("?" for _ in patches)
            game_clause = "AND game_number = ?" if game_number is not None else ""
            params_global: list[object] = [*patches]
            if game_number is not None:
                params_global.append(game_number)

            total_games_row = self._con.execute(
                f"SELECT COUNT(*) FROM lol_games WHERE patch IN ({patch_placeholders}) {game_clause}",
                params_global,
            ).fetchone()
            total_games = int(total_games_row[0]) if total_games_row else 0

            global_rows = self._con.execute(
                f"""
                SELECT
                    champion_id,
                    SUM(CASE WHEN action = 'PICK' THEN 1 ELSE 0 END) AS picks,
                    SUM(CASE WHEN action = 'PICK' THEN win ELSE 0 END) AS wins,
                    SUM(CASE WHEN action = 'BAN' THEN 1 ELSE 0 END) AS bans,
                    SUM(CASE WHEN action = 'PICK' AND side = 'BLUE' THEN 1 ELSE 0 END) AS b_picks,
                    SUM(CASE WHEN action = 'PICK' AND side = 'BLUE' THEN win ELSE 0 END) AS b_wins,
                    SUM(CASE WHEN action = 'PICK' AND side = 'RED' THEN 1 ELSE 0 END) AS r_picks,
                    SUM(CASE WHEN action = 'PICK' AND side = 'RED' THEN win ELSE 0 END) AS r_wins
                FROM lol_champ_events
                WHERE patch IN ({patch_placeholders}) {game_clause}
                GROUP BY champion_id
                """,
                params_global,
            ).fetchall()
            global_map = {str(r[0]): r for r in global_rows}

            side_clause = "AND side = ?" if side in ("BLUE", "RED") else ""
            team_params: list[object] = [*patches, team_id, opponent_id]
            if side in ("BLUE", "RED"):
                team_params.append(side)
            if game_number is not None:
                team_params.append(game_number)

            team_rows = self._con.execute(
                f"""
                SELECT
                    team_id,
                    champion_id,
                    SUM(CASE WHEN action = 'PICK' THEN 1 ELSE 0 END) AS picks,
                    SUM(CASE WHEN action = 'PICK' THEN win ELSE 0 END) AS wins,
                    SUM(CASE WHEN action = 'BAN' THEN 1 ELSE 0 END) AS bans
                FROM lol_champ_events
                WHERE patch IN ({patch_placeholders})
                  AND team_id IN (?, ?)
                  {side_clause}
                  {game_clause}
                GROUP BY team_id, champion_id
                """,
                team_params,
            ).fetchall()

            comfort_rows = self._con.execute(
                f"""
                SELECT champion_id, COUNT(*) AS games, AVG(win) AS wr
                FROM lol_player_games
                WHERE patch IN ({patch_placeholders}) AND team_id = ?
                GROUP BY champion_id
                """,
                [*patches, team_id],
            ).fetchall()

        team_map: dict[str, tuple[int, int, int]] = {}
        opp_map: dict[str, tuple[int, int, int]] = {}
        for r in team_rows:
            t_id, c_id = str(r[0]), str(r[1])
            vals = (int(r[2]), int(r[3]), int(r[4]))
            if t_id == team_id:
                team_map[c_id] = vals
            elif t_id == opponent_id:
                opp_map[c_id] = vals

        comfort_map = {str(r[0]): (int(r[1]), float(r[2])) for r in comfort_rows}

        result: dict[str, ChampionAgg] = {}
        for champ in LOL_CHAMPIONS:
            cid = str(champ["championId"])
            gr = global_map.get(cid)
            tp = team_map.get(cid, (0, 0, 0))
            op = opp_map.get(cid, (0, 0, 0))
            cm = comfort_map.get(cid, (0, 0.5))
            result[cid] = ChampionAgg(
                champion_id=cid,
                global_picks=int(gr[1]) if gr else 0,
                global_wins=int(gr[2]) if gr else 0,
                global_bans=int(gr[3]) if gr else 0,
                global_games=total_games,
                team_picks=tp[0],
                team_wins=tp[1],
                team_bans=tp[2],
                opp_picks=op[0],
                opp_wins=op[1],
                opp_bans=op[2],
                blue_picks=int(gr[4]) if gr else 0,
                blue_wins=int(gr[5]) if gr else 0,
                red_picks=int(gr[6]) if gr else 0,
                red_wins=int(gr[7]) if gr else 0,
                team_comfort_games=cm[0],
                team_comfort_win_rate=cm[1],
            )

        if team_id in self._valid_teams and opponent_id in self._valid_teams:
            with self._lock:
                self._feature_cache[key] = (total_games, result)
                self._feature_cache.move_to_end(key)
                while len(self._feature_cache) > MAX_FEATURE_CACHE_ENTRIES:
                    self._feature_cache.popitem(last=False)
        return total_games, result

    def get_lol_scouting(
        self,
        team_id: str,
        opponent_id: str,
        side: SideFilter = "ALL",
        game_number: int | None = None,
        patch_window: str = "14.22-14.24",
    ) -> LolScoutingResponse:
        patches = expand_patch_window(patch_window)
        patch_placeholders = ",".join("?" for _ in patches)
        game_clause = "AND game_number = ?" if game_number is not None else ""
        side_clause = "AND side = ?" if side in ("BLUE", "RED") else ""

        params: list[object] = [*patches, opponent_id]
        if side in ("BLUE", "RED"):
            params.append(side)
        if game_number is not None:
            params.append(game_number)

        with self._lock:
            slice_games_row = self._con.execute(
                f"""
                SELECT COUNT(DISTINCT series_id || '-' || CAST(game_number AS VARCHAR)),
                       AVG(win)
                FROM lol_champ_events
                WHERE patch IN ({patch_placeholders})
                  AND team_id = ?
                  AND action = 'PICK'
                  {side_clause}
                  {game_clause}
                """,
                params,
            ).fetchone()
            champ_rows = self._con.execute(
                f"""
                SELECT
                    champion_id,
                    SUM(CASE WHEN action = 'PICK' THEN 1 ELSE 0 END) AS picks,
                    SUM(CASE WHEN action = 'BAN' THEN 1 ELSE 0 END) AS bans,
                    SUM(CASE WHEN action = 'PICK' THEN win ELSE 0 END) AS wins,
                    SUM(CASE WHEN action = 'PICK' AND side = 'BLUE' THEN 1 ELSE 0 END) AS bp,
                    SUM(CASE WHEN action = 'PICK' AND side = 'BLUE' THEN win ELSE 0 END) AS bw,
                    SUM(CASE WHEN action = 'PICK' AND side = 'RED' THEN 1 ELSE 0 END) AS rp,
                    SUM(CASE WHEN action = 'PICK' AND side = 'RED' THEN win ELSE 0 END) AS rw
                FROM lol_champ_events
                WHERE patch IN ({patch_placeholders})
                  AND team_id = ?
                  {side_clause}
                  {game_clause}
                GROUP BY champion_id
                ORDER BY (picks + bans) DESC, picks DESC, champion_id
                """,
                params,
            ).fetchall()
            comfort_rows = self._con.execute(
                f"""
                SELECT player_name, role, champion_id, COUNT(*) AS games, SUM(win) AS wins, AVG(kda) AS kda
                FROM lol_player_games
                WHERE patch IN ({patch_placeholders}) AND team_id = ? {side_clause} {game_clause}
                GROUP BY player_name, role, champion_id
                HAVING COUNT(*) >= 1
                ORDER BY games DESC, wins DESC, player_name, role, champion_id
                LIMIT 25
                """,
                params,
            ).fetchall()
            recent_rows = self._con.execute(
                """
                SELECT series_id, game_number, patch, blue_team_id, red_team_id, winner_team_id, match_date
                FROM lol_games
                WHERE (blue_team_id = ? AND red_team_id = ?) OR (blue_team_id = ? AND red_team_id = ?)
                ORDER BY match_date DESC, series_id DESC, game_number DESC
                LIMIT 10
                """,
                [team_id, opponent_id, opponent_id, team_id],
            ).fetchall()

        opp_games = int(slice_games_row[0]) if slice_games_row and slice_games_row[0] else 0
        opp_wr = float(slice_games_row[1]) if slice_games_row and slice_games_row[1] is not None else 0.5
        denom = max(1, opp_games)
        champions: list[LolChampionStatRow] = []
        for r in champ_rows:
            cid = str(r[0])
            meta = CHAMPION_BY_ID.get(cid)
            if not meta:
                continue
            picks, bans, wins = int(r[1]), int(r[2]), int(r[3])
            bp, bw, rp, rw = int(r[4]), int(r[5]), int(r[6]), int(r[7])
            champions.append(
                LolChampionStatRow(
                    championId=cid,
                    displayName=meta["displayName"],
                    role=meta["role"],
                    games=opp_games,
                    picks=picks,
                    bans=bans,
                    wins=wins,
                    pickRate=round(picks / denom, 3),
                    banRate=round(bans / denom, 3),
                    winRate=round((wins + 3.0) / (picks + 6.0), 3),
                    presenceRate=round((picks + bans) / denom, 3),
                    blueWinRate=round((bw + 1.5) / (bp + 3.0), 3),
                    redWinRate=round((rw + 1.5) / (rp + 3.0), 3),
                    confidenceTier=confidence_tier(picks),
                )
            )

        player_comfort: list[LolPlayerComfortRow] = []
        for r in comfort_rows:
            cid = str(r[2])
            meta = CHAMPION_BY_ID.get(cid)
            if not meta:
                continue
            games, wins = int(r[3]), int(r[4])
            kda = float(r[5])
            shrunk_wr = (wins + 2.0) / (games + 4.0)
            comfort_score = min(100.0, round((games * 8.5) + (shrunk_wr * 42.0) + (kda * 2.5), 1))
            player_comfort.append(
                LolPlayerComfortRow(
                    playerName=str(r[0]),
                    role=_parse_role(r[1]),
                    championId=cid,
                    displayName=str(meta["displayName"]),
                    games=games,
                    wins=wins,
                    winRate=round(wins / max(1, games), 3),
                    kda=round(kda, 2),
                    comfortScore=comfort_score,
                )
            )

        recent_series: list[dict[str, str | int | float]] = [
            {
                "seriesId": str(r[0]),
                "gameNumber": int(r[1]),
                "patch": str(r[2]),
                "blueTeamId": str(r[3]),
                "redTeamId": str(r[4]),
                "winnerTeamId": str(r[5]),
                "date": str(r[6]),
            }
            for r in recent_rows
        ]

        game_label = f"G{game_number}" if game_number is not None else "All Games"
        return LolScoutingResponse(
            teamId=team_id,
            opponentId=opponent_id,
            side=side,
            gameNumber=game_number,
            patchWindow=patch_window,
            totalSeriesGames=opp_games,
            opponentSideWinRate=round(opp_wr, 3),
            champions=champions[:24],
            playerComfort=player_comfort,
            recentSeries=recent_series,
            evidenceNote=f"GRID-schema slice: {opponent_id} | {side} | {game_label} | {patch_window} (n={opp_games} games).",
        )

    def get_valorant_scouting(
        self,
        team_id: str,
        opponent_id: str,
        map_name: str = "Ascent",
    ) -> ValorantScoutingResponse:
        with self._lock:
            return build_valorant_scouting(self._con, team_id, opponent_id, map_name)

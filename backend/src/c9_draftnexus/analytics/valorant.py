from __future__ import annotations

import json
from collections import Counter
from typing import Literal

import duckdb

from c9_draftnexus.catalog import VALORANT_MAPS
from c9_draftnexus.models import (
    ConfidenceTier,
    ValorantMapStatRow,
    ValorantOperatorRow,
    ValorantScoutingResponse,
    ValorantUtilityRow,
    ValorantZoneHeat,
)


def _parse_preferred_side(raw: str) -> Literal["ATTACK", "DEFENSE", "BOTH"]:
    if raw == "ATTACK":
        return "ATTACK"
    if raw == "DEFENSE":
        return "DEFENSE"
    return "BOTH"


def _confidence_tier(sample_size: int) -> ConfidenceTier:
    if sample_size >= 15:
        return "high"
    if sample_size >= 6:
        return "medium"
    return "low"


def build_valorant_scouting(
    con: duckdb.DuckDBPyConnection,
    team_id: str,
    opponent_id: str,
    map_name: str,
) -> ValorantScoutingResponse:
    target_map = map_name if map_name in VALORANT_MAPS else VALORANT_MAPS[0]

    map_rows = con.execute(
        """
        SELECT
            map_name,
            COUNT(*) AS maps_played,
            SUM(won) AS wins,
            SUM(attack_wins) AS atk_wins,
            SUM(attack_rounds) AS atk_rounds,
            SUM(defense_wins) AS def_wins,
            SUM(defense_rounds) AS def_rounds
        FROM val_maps
        WHERE team_id = ?
        GROUP BY map_name
        ORDER BY map_name
        """,
        [opponent_id],
    ).fetchall()

    all_comp_rows = con.execute(
        """
        SELECT map_name, comp_json
        FROM val_maps
        WHERE team_id = ?
        ORDER BY series_id, game_number, map_name
        """,
        [opponent_id],
    ).fetchall()
    comps_by_map: dict[str, list[str]] = {}
    for m_raw, c_raw in all_comp_rows:
        comps_by_map.setdefault(str(m_raw), []).append(str(c_raw))

    map_stats: list[ValorantMapStatRow] = []
    for row in map_rows:
        m_name = str(row[0])
        played = int(row[1])
        wins = int(row[2])
        atk_w, atk_r = int(row[3]), max(1, int(row[4]))
        def_w, def_r = int(row[5]), max(1, int(row[6]))
        top_comp_json = Counter(comps_by_map.get(m_name, [])).most_common(1)
        top_comp = json.loads(top_comp_json[0][0]) if top_comp_json else []
        map_stats.append(
            ValorantMapStatRow(
                mapName=m_name,
                mapsPlayed=played,
                wins=wins,
                winRate=round(wins / max(1, played), 3),
                attackWinRate=round(atk_w / atk_r, 3),
                defenseWinRate=round(def_w / def_r, 3),
                topComp=[str(a) for a in top_comp],
                confidenceTier=_confidence_tier(played),
            )
        )

    op_rows = con.execute(
        """
        SELECT
            op_player,
            op_agent,
            map_name,
            total_rounds,
            op_buy_rounds,
            op_fk,
            op_fd,
            op_preferred_side,
            op_zones_json
        FROM val_maps
        WHERE team_id = ? AND map_name = ?
        ORDER BY series_id, game_number
        """,
        [opponent_id, target_map],
    ).fetchall()

    total_maps = len(op_rows)
    total_rounds = sum(int(r[3]) for r in op_rows)

    operator_tendencies: list[ValorantOperatorRow] = []
    if op_rows:
        player = str(op_rows[0][0])
        agent = str(op_rows[0][1])
        rounds = sum(int(r[3]) for r in op_rows)
        buys = sum(int(r[4]) for r in op_rows)
        fk = sum(int(r[5]) for r in op_rows)
        fd = sum(int(r[6]) for r in op_rows)
        side_counts = Counter(str(r[7]) for r in op_rows)
        pref_side = _parse_preferred_side(side_counts.most_common(1)[0][0])

        zone_agg: dict[str, dict[str, float]] = {}
        for r in op_rows:
            for z in json.loads(str(r[8])):
                zname = str(z["zone"])
                if zname not in zone_agg:
                    zone_agg[zname] = {
                        "x": float(z["x"]),
                        "y": float(z["y"]),
                        "sightlines": 0.0,
                        "kills": 0.0,
                        "deaths": 0.0,
                    }
                zone_agg[zname]["sightlines"] += float(z["sightlines"])
                zone_agg[zname]["kills"] += float(z["kills"])
                zone_agg[zname]["deaths"] += float(z["deaths"])
        total_sightlines = max(1.0, sum(v["sightlines"] for v in zone_agg.values()))
        zones = [
            ValorantZoneHeat(
                zone=name,
                x=vals["x"],
                y=vals["y"],
                sightlines=int(vals["sightlines"]),
                kills=int(vals["kills"]),
                deaths=int(vals["deaths"]),
                share=round(vals["sightlines"] / total_sightlines, 3),
            )
            for name, vals in sorted(zone_agg.items(), key=lambda kv: kv[1]["sightlines"], reverse=True)
        ]
        operator_tendencies.append(
            ValorantOperatorRow(
                playerName=player,
                agent=agent,
                mapName=target_map,
                roundsPlayed=rounds,
                opBuyRounds=buys,
                buyRate=round(buys / max(1, rounds), 3),
                firstKills=fk,
                firstDeaths=fd,
                fkFdRatio=round(fk / max(1, fd), 2),
                preferredSide=pref_side,
                zones=zones,
            )
        )

    opp_util = con.execute(
        """
        SELECT
            AVG(flash_assist_pct),
            AVG(smoke_denial_pct),
            AVG(post_plant_recon_pct),
            AVG(trade_efficiency_pct),
            SUM(total_rounds)
        FROM val_maps
        WHERE team_id = ? AND map_name = ?
        """,
        [opponent_id, target_map],
    ).fetchone()
    base_util = con.execute(
        """
        SELECT
            AVG(flash_assist_pct),
            AVG(smoke_denial_pct),
            AVG(post_plant_recon_pct),
            AVG(trade_efficiency_pct)
        FROM val_maps
        WHERE map_name = ?
        """,
        [target_map],
    ).fetchone()

    utility_efficiency: list[ValorantUtilityRow] = []
    if opp_util and base_util and opp_util[0] is not None:
        u_rounds = int(opp_util[4] or 0)
        metrics = [
            ("Flash Assist Conversion", float(opp_util[0]), float(base_util[0]), "%"),
            ("Smoke Denial Success", float(opp_util[1]), float(base_util[1]), "%"),
            ("Post-Plant Recon Hold", float(opp_util[2]), float(base_util[2]), "%"),
            ("Trade Utility Efficiency", float(opp_util[3]), float(base_util[3]), "%"),
        ]
        for label, val, base, unit in metrics:
            utility_efficiency.append(
                ValorantUtilityRow(
                    metric=label,
                    teamValue=round(val, 1),
                    leagueBaseline=round(base, 1),
                    delta=round(val - base, 1),
                    roundsSampled=u_rounds,
                    unit=unit,
                )
            )

    comp_summary_rows = con.execute(
        """
        SELECT comp_json, COUNT(*) AS played, SUM(won) AS wins
        FROM val_maps
        WHERE team_id = ? AND map_name = ?
        GROUP BY comp_json
        ORDER BY played DESC, comp_json
        """,
        [opponent_id, target_map],
    ).fetchall()
    agent_comps: list[dict[str, str | int | float | list[str]]] = [
        {
            "comp": [str(a) for a in json.loads(str(r[0]))],
            "played": int(r[1]),
            "wins": int(r[2]),
            "winRate": round(int(r[2]) / max(1, int(r[1])), 3),
        }
        for r in comp_summary_rows
    ]

    return ValorantScoutingResponse(
        teamId=team_id,
        opponentId=opponent_id,
        mapName=target_map,
        totalMaps=total_maps,
        totalRounds=total_rounds,
        mapStats=map_stats,
        operatorTendencies=operator_tendencies,
        utilityEfficiency=utility_efficiency,
        agentComps=agent_comps,
        evidenceNote=f"GRID-schema aggregate slice for {opponent_id} on {target_map} (n={total_maps} maps, {total_rounds} rounds).",
    )

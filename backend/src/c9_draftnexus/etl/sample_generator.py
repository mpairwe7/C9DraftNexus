"""Deterministic generator for GRID-schema .jsonl.zst archives (LoL Fearless Bo5 + VALORANT)."""

from __future__ import annotations

import json
import random
from pathlib import Path

import zstandard as zstd

from c9_draftnexus.catalog import (
    CHAMPS_BY_ROLE,
    LOL_CHAMPIONS,
    LOL_COMFORT_BIAS,
    LOL_ROSTERS,
    VALORANT_MAP_COMPS,
    VALORANT_MAP_ZONES,
    VALORANT_MAPS,
    VALORANT_ROSTERS,
    Role,
)

ROLES: tuple[Role, ...] = ("TOP", "JNG", "MID", "BOT", "SUP")
LOL_TEAMS = ["CLOUD9", "TL", "FLY", "T1", "GENG"]
VAL_TEAMS = ["CLOUD9", "SEN", "G2", "NRG"]
PATCHES = ["14.22", "14.23", "14.24"]


def _weighted_pick(rng: random.Random, pool: list[str], preferred: set[str], used: set[str]) -> str:
    candidates = [c for c in pool if c not in used]
    if not candidates:
        raise RuntimeError("No legal champion candidates remaining during sample generation")
    weights = [3.1 if c in preferred else 1.0 for c in candidates]
    return rng.choices(candidates, weights=weights, k=1)[0]


def generate_demo_archives(output_dir: Path, seed: int = 202612) -> list[Path]:
    """Write deterministic LoL and VALORANT GRID-schema .jsonl.zst event files into output_dir."""
    output_dir.mkdir(parents=True, exist_ok=True)
    rng = random.Random(seed)
    all_champs = [str(c["championId"]) for c in LOL_CHAMPIONS]
    team_strength = {"CLOUD9": 0.54, "TL": 0.53, "FLY": 0.51, "T1": 0.59, "GENG": 0.60}

    lol_path = output_dir / "grid_lol_fearless_demo.jsonl.zst"
    cctx = zstd.ZstdCompressor(level=3)
    with lol_path.open("wb") as raw_fh, cctx.stream_writer(raw_fh) as writer:
        series_counter = 0
        for i, team_a in enumerate(LOL_TEAMS):
            for team_b in LOL_TEAMS[i + 1 :]:
                # 5 series per matchup (50/50 side starts, across patches 14.22..14.24)
                for s_idx in range(5):
                    series_counter += 1
                    series_id = f"grid-lol-{series_counter:04d}"
                    patch = PATCHES[(series_counter + s_idx) % len(PATCHES)]
                    team_a_wins = 0
                    team_b_wins = 0
                    locked: set[str] = set()
                    blue_team = team_a if s_idx % 2 == 0 else team_b
                    red_team = team_b if blue_team == team_a else team_a

                    pref_a = set(LOL_COMFORT_BIAS[team_a])
                    pref_b = set(LOL_COMFORT_BIAS[team_b])

                    for game_num in range(1, 6):
                        if team_a_wins >= 3 or team_b_wins >= 3:
                            break
                        used = set(locked)
                        blue_pref = pref_a if blue_team == team_a else pref_b
                        red_pref = pref_b if red_team == team_b else pref_a

                        blue_bans: list[str] = []
                        red_bans: list[str] = []
                        # Reserve enough champs per role so Game 5 picks remain legal under full Fearless.
                        role_lookup = {str(c["championId"]): c["role"] for c in LOL_CHAMPIONS}
                        def _ban_candidates() -> list[str]:
                            remaining_by_role = {
                                r: sum(1 for ch in CHAMPS_BY_ROLE[r] if ch not in used)
                                for r in ROLES
                            }
                            safe = [c for c in all_champs if c not in used and remaining_by_role[role_lookup[c]] > 2]
                            return safe if safe else [c for c in all_champs if c not in used]

                        for _ in range(5):
                            b_ban = _weighted_pick(rng, _ban_candidates(), red_pref, used)
                            used.add(b_ban)
                            blue_bans.append(b_ban)
                            r_ban = _weighted_pick(rng, _ban_candidates(), blue_pref, used)
                            used.add(r_ban)
                            red_bans.append(r_ban)

                        blue_picks: list[str] = []
                        red_picks: list[str] = []
                        blue_players: list[dict[str, object]] = []
                        red_players: list[dict[str, object]] = []
                        blue_comfort = 0
                        red_comfort = 0
                        for role in ROLES:
                            b_pick = _weighted_pick(rng, CHAMPS_BY_ROLE[role], blue_pref, used)
                            used.add(b_pick)
                            blue_picks.append(b_pick)
                            if b_pick in blue_pref:
                                blue_comfort += 1
                            r_pick = _weighted_pick(rng, CHAMPS_BY_ROLE[role], red_pref, used)
                            used.add(r_pick)
                            red_picks.append(r_pick)
                            if r_pick in red_pref:
                                red_comfort += 1

                        strength_diff = team_strength[blue_team] - team_strength[red_team]
                        blue_win_prob = 0.535 + strength_diff * 0.65 + (blue_comfort - red_comfort) * 0.045
                        blue_win_prob = max(0.18, min(0.84, blue_win_prob))
                        blue_won = rng.random() < blue_win_prob
                        winner = blue_team if blue_won else red_team
                        if winner == team_a:
                            team_a_wins += 1
                        else:
                            team_b_wins += 1

                        for idx, role in enumerate(ROLES):
                            b_win = 1 if blue_won else 0
                            r_win = 0 if blue_won else 1
                            b_kda = round(rng.uniform(3.4, 6.2) if blue_won else rng.uniform(1.6, 3.6), 2)
                            r_kda = round(rng.uniform(3.4, 6.2) if not blue_won else rng.uniform(1.6, 3.6), 2)
                            blue_players.append(
                                {
                                    "playerName": LOL_ROSTERS[blue_team][role],
                                    "teamId": blue_team,
                                    "role": role,
                                    "championId": blue_picks[idx],
                                    "win": b_win,
                                    "kda": b_kda,
                                }
                            )
                            red_players.append(
                                {
                                    "playerName": LOL_ROSTERS[red_team][role],
                                    "teamId": red_team,
                                    "role": role,
                                    "championId": red_picks[idx],
                                    "win": r_win,
                                    "kda": r_kda,
                                }
                            )

                        event = {
                            "type": "lol_draft_game",
                            "seriesId": series_id,
                            "gameNumber": game_num,
                            "patch": patch,
                            "teamAId": team_a,
                            "teamBId": team_b,
                            "blueTeamId": blue_team,
                            "redTeamId": red_team,
                            "blueBans": blue_bans,
                            "redBans": red_bans,
                            "bluePicks": blue_picks,
                            "redPicks": red_picks,
                            "winnerTeamId": winner,
                            "players": blue_players + red_players,
                            "date": f"2026-11-{1 + (series_counter % 28):02d}",
                        }
                        writer.write((json.dumps(event) + "\n").encode("utf-8"))
                        locked.update(blue_picks)
                        locked.update(red_picks)
                        blue_team, red_team = red_team, blue_team

    val_path = output_dir / "grid_valorant_scouting_demo.jsonl.zst"
    val_strength = {"CLOUD9": 0.54, "SEN": 0.56, "G2": 0.59, "NRG": 0.51}
    op_agents = {"Jett", "Raze", "Chamber"}
    with val_path.open("wb") as raw_fh, cctx.stream_writer(raw_fh) as writer:
        match_counter = 0
        for i, team_a in enumerate(VAL_TEAMS):
            for team_b in VAL_TEAMS[i + 1 :]:
                for map_name in VALORANT_MAPS:
                    for rep in range(3):
                        match_counter += 1
                        series_id = f"grid-val-{match_counter:04d}"
                        base_comp = VALORANT_MAP_COMPS[map_name]
                        for team_id, opp_id in ((team_a, team_b), (team_b, team_a)):
                            p_win = 0.5 + (val_strength[team_id] - val_strength[opp_id]) * 1.15
                            p_win = max(0.25, min(0.78, p_win))
                            won = rng.random() < p_win
                            attack_rounds = 12
                            defense_rounds = rng.randint(8, 13)
                            attack_wins = max(
                                1,
                                min(
                                    attack_rounds,
                                    round(attack_rounds * (p_win + rng.uniform(-0.14, 0.14))),
                                ),
                            )
                            defense_wins = max(
                                1,
                                min(
                                    defense_rounds,
                                    round(defense_rounds * (p_win + 0.04 + rng.uniform(-0.14, 0.14))),
                                ),
                            )
                            total_rounds = attack_rounds + defense_rounds

                            roster = VALORANT_ROSTERS[team_id]
                            duelist = roster[0]
                            zones = VALORANT_MAP_ZONES[map_name]
                            zone_rows = []
                            raw_shares = [rng.uniform(0.10, 0.36) for _ in zones]
                            share_sum = sum(raw_shares)
                            op_buys = max(2, round(total_rounds * rng.uniform(0.22, 0.44)))
                            fk_total = max(1, round(op_buys * rng.uniform(0.24, 0.48)))
                            fd_total = max(1, round(op_buys * rng.uniform(0.16, 0.34)))
                            for z, share in zip(zones, raw_shares, strict=True):
                                norm = share / share_sum
                                zone_rows.append(
                                    {
                                        "zone": z["zone"],
                                        "x": z["x"],
                                        "y": z["y"],
                                        "sightlines": max(1, round(op_buys * norm * 1.6)),
                                        "kills": max(0, round(fk_total * norm)),
                                        "deaths": max(0, round(fd_total * norm)),
                                        "share": round(norm, 3),
                                    }
                                )

                            comp = list(base_comp)
                            if rep == 2 and team_id in ("CLOUD9", "G2"):
                                comp[1] = "KAY/O" if comp[1] != "KAY/O" else "Sova"

                            event = {
                                "type": "valorant_map_summary",
                                "seriesId": series_id,
                                "gameNumber": 1,
                                "teamId": team_id,
                                "opponentId": opp_id,
                                "mapName": map_name,
                                "won": won,
                                "attackRounds": attack_rounds,
                                "attackWins": attack_wins,
                                "defenseRounds": defense_rounds,
                                "defenseWins": defense_wins,
                                "totalRounds": total_rounds,
                                "comp": comp,
                                "operator": {
                                    "playerName": duelist["player"],
                                    "agent": comp[0] if comp[0] in op_agents else duelist["agent"],
                                    "opBuyRounds": op_buys,
                                    "firstKills": fk_total,
                                    "firstDeaths": fd_total,
                                    "preferredSide": "DEFENSE" if rng.random() < 0.58 else "BOTH",
                                    "zones": zone_rows,
                                },
                                "utility": {
                                    "flashAssistPct": round(rng.uniform(24.0, 44.0) + (3.0 if team_id == "CLOUD9" else 0.0), 2),
                                    "smokeDenialPct": round(rng.uniform(52.0, 74.0) + (4.0 if team_id == "G2" else 0.0), 2),
                                    "postPlantReconPct": round(rng.uniform(46.0, 72.0), 2),
                                    "tradeEfficiencyPct": round(rng.uniform(18.0, 34.0), 2),
                                },
                            }
                            writer.write((json.dumps(event) + "\n").encode("utf-8"))

    return [lol_path, val_path]

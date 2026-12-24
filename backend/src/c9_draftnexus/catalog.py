"""Canonical catalog of teams, LoL champions, player rosters, and VALORANT map metadata."""

from __future__ import annotations

from typing import Literal

Role = Literal["TOP", "JNG", "MID", "BOT", "SUP"]

TEAMS: list[dict[str, object]] = [
    {"teamId": "CLOUD9", "name": "Cloud9", "shortCode": "C9", "region": "LTA / VCT Americas", "titles": ["LOL", "VALORANT"]},
    {"teamId": "TL", "name": "Team Liquid", "shortCode": "TL", "region": "LTA North", "titles": ["LOL"]},
    {"teamId": "FLY", "name": "FlyQuest", "shortCode": "FLY", "region": "LTA North", "titles": ["LOL"]},
    {"teamId": "T1", "name": "T1", "shortCode": "T1", "region": "LCK", "titles": ["LOL"]},
    {"teamId": "GENG", "name": "Gen.G", "shortCode": "GEN", "region": "LCK", "titles": ["LOL"]},
    {"teamId": "SEN", "name": "Sentinels", "shortCode": "SEN", "region": "VCT Americas", "titles": ["VALORANT"]},
    {"teamId": "G2", "name": "G2 Esports", "shortCode": "G2", "region": "VCT Americas", "titles": ["VALORANT"]},
    {"teamId": "NRG", "name": "NRG", "shortCode": "NRG", "region": "VCT Americas", "titles": ["VALORANT"]},
]

PATCH_WINDOWS: list[str] = ["14.22-14.24", "14.24", "14.23", "14.22"]

LOL_CHAMPIONS: list[dict[str, object]] = [
    # TOP (12)
    {"championId": "KSante", "displayName": "K'Sante", "role": "TOP", "tags": ["tank", "skirmish"]},
    {"championId": "Rumble", "displayName": "Rumble", "role": "TOP", "tags": ["ap", "teamfight"]},
    {"championId": "Renekton", "displayName": "Renekton", "role": "TOP", "tags": ["bruiser", "dive"]},
    {"championId": "Jax", "displayName": "Jax", "role": "TOP", "tags": ["bruiser", "split"]},
    {"championId": "Gnar", "displayName": "Gnar", "role": "TOP", "tags": ["engage", "flex"]},
    {"championId": "Ambessa", "displayName": "Ambessa", "role": "TOP", "tags": ["bruiser", "dive"]},
    {"championId": "Ornn", "displayName": "Ornn", "role": "TOP", "tags": ["tank", "scaling"]},
    {"championId": "Sion", "displayName": "Sion", "role": "TOP", "tags": ["tank", "frontline"]},
    {"championId": "Gragas", "displayName": "Gragas", "role": "TOP", "secondaryRole": "JNG", "tags": ["flex", "disengage"]},
    {"championId": "Aatrox", "displayName": "Aatrox", "role": "TOP", "tags": ["bruiser", "teamfight"]},
    {"championId": "Camille", "displayName": "Camille", "role": "TOP", "tags": ["pick", "dive"]},
    {"championId": "Aurora", "displayName": "Aurora", "role": "TOP", "secondaryRole": "MID", "tags": ["ap", "flex"]},
    # JNG (12)
    {"championId": "Vi", "displayName": "Vi", "role": "JNG", "tags": ["engage", "pick"]},
    {"championId": "Sejuani", "displayName": "Sejuani", "role": "JNG", "tags": ["tank", "engage"]},
    {"championId": "Skarner", "displayName": "Skarner", "role": "JNG", "tags": ["tank", "pick"]},
    {"championId": "Maokai", "displayName": "Maokai", "role": "JNG", "tags": ["tank", "vision"]},
    {"championId": "LeeSin", "displayName": "Lee Sin", "role": "JNG", "tags": ["early", "playmaker"]},
    {"championId": "XinZhao", "displayName": "Xin Zhao", "role": "JNG", "tags": ["early", "skirmish"]},
    {"championId": "Wukong", "displayName": "Wukong", "role": "JNG", "tags": ["engage", "teamfight"]},
    {"championId": "Poppy", "displayName": "Poppy", "role": "JNG", "secondaryRole": "SUP", "tags": ["anti-dash", "flex"]},
    {"championId": "JarvanIV", "displayName": "Jarvan IV", "role": "JNG", "tags": ["engage", "dive"]},
    {"championId": "Viego", "displayName": "Viego", "role": "JNG", "tags": ["carry", "reset"]},
    {"championId": "Nocturne", "displayName": "Nocturne", "role": "JNG", "tags": ["global", "pick"]},
    {"championId": "Pantheon", "displayName": "Pantheon", "role": "JNG", "tags": ["global", "early"]},
    # MID (12)
    {"championId": "Azir", "displayName": "Azir", "role": "MID", "tags": ["control", "scaling"]},
    {"championId": "Orianna", "displayName": "Orianna", "role": "MID", "tags": ["control", "teamfight"]},
    {"championId": "Ahri", "displayName": "Ahri", "role": "MID", "tags": ["pick", "mobility"]},
    {"championId": "Syndra", "displayName": "Syndra", "role": "MID", "tags": ["burst", "lane"]},
    {"championId": "Yone", "displayName": "Yone", "role": "MID", "secondaryRole": "TOP", "tags": ["carry", "flex"]},
    {"championId": "Corki", "displayName": "Corki", "role": "MID", "tags": ["poke", "scaling"]},
    {"championId": "Taliyah", "displayName": "Taliyah", "role": "MID", "tags": ["roam", "control"]},
    {"championId": "Hwei", "displayName": "Hwei", "role": "MID", "tags": ["control", "poke"]},
    {"championId": "Sylas", "displayName": "Sylas", "role": "MID", "tags": ["skirmish", "counter"]},
    {"championId": "Galio", "displayName": "Galio", "role": "MID", "tags": ["global", "anti-ap"]},
    {"championId": "LeBlanc", "displayName": "LeBlanc", "role": "MID", "tags": ["pick", "burst"]},
    {"championId": "Akali", "displayName": "Akali", "role": "MID", "tags": ["assassin", "dive"]},
    # BOT (12)
    {"championId": "Varus", "displayName": "Varus", "role": "BOT", "tags": ["poke", "lane"]},
    {"championId": "Kalista", "displayName": "Kalista", "role": "BOT", "tags": ["early", "objective"]},
    {"championId": "Ashe", "displayName": "Ashe", "role": "BOT", "tags": ["utility", "engage"]},
    {"championId": "Kaisa", "displayName": "Kai'Sa", "role": "BOT", "tags": ["dive", "scaling"]},
    {"championId": "Ezreal", "displayName": "Ezreal", "role": "BOT", "tags": ["poke", "safe"]},
    {"championId": "Xayah", "displayName": "Xayah", "role": "BOT", "tags": ["anti-dive", "scaling"]},
    {"championId": "Jhin", "displayName": "Jhin", "role": "BOT", "tags": ["utility", "pick"]},
    {"championId": "MissFortune", "displayName": "Miss Fortune", "role": "BOT", "tags": ["teamfight", "lane"]},
    {"championId": "Caitlyn", "displayName": "Caitlyn", "role": "BOT", "tags": ["siege", "lane"]},
    {"championId": "Zeri", "displayName": "Zeri", "role": "BOT", "tags": ["hypercarry", "teamfight"]},
    {"championId": "Lucian", "displayName": "Lucian", "role": "BOT", "tags": ["early", "burst"]},
    {"championId": "CorkiBot", "displayName": "Corki (Bot)", "role": "BOT", "tags": ["poke", "prio"]},
    # SUP (12)
    {"championId": "Rell", "displayName": "Rell", "role": "SUP", "tags": ["engage", "teamfight"]},
    {"championId": "Rakan", "displayName": "Rakan", "role": "SUP", "tags": ["engage", "playmaker"]},
    {"championId": "Alistar", "displayName": "Alistar", "role": "SUP", "tags": ["engage", "frontline"]},
    {"championId": "Nautilus", "displayName": "Nautilus", "role": "SUP", "tags": ["pick", "engage"]},
    {"championId": "Leona", "displayName": "Leona", "role": "SUP", "tags": ["engage", "early"]},
    {"championId": "Braum", "displayName": "Braum", "role": "SUP", "tags": ["warden", "anti-poke"]},
    {"championId": "Renata", "displayName": "Renata Glasc", "role": "SUP", "tags": ["anti-dive", "teamfight"]},
    {"championId": "PoppySup", "displayName": "Poppy (Sup)", "role": "SUP", "tags": ["anti-dash", "roam"]},
    {"championId": "Neeko", "displayName": "Neeko", "role": "SUP", "tags": ["engage", "cheese"]},
    {"championId": "TahmKench", "displayName": "Tahm Kench", "role": "SUP", "tags": ["peel", "warden"]},
    {"championId": "Lulu", "displayName": "Lulu", "role": "SUP", "tags": ["enchanter", "peel"]},
    {"championId": "Bard", "displayName": "Bard", "role": "SUP", "tags": ["roam", "playmaker"]},
]

CHAMPION_BY_ID: dict[str, dict[str, object]] = {
    str(c["championId"]): c for c in LOL_CHAMPIONS
}

CHAMPS_BY_ROLE: dict[Role, list[str]] = {
    "TOP": [str(c["championId"]) for c in LOL_CHAMPIONS if c["role"] == "TOP"],
    "JNG": [str(c["championId"]) for c in LOL_CHAMPIONS if c["role"] == "JNG"],
    "MID": [str(c["championId"]) for c in LOL_CHAMPIONS if c["role"] == "MID"],
    "BOT": [str(c["championId"]) for c in LOL_CHAMPIONS if c["role"] == "BOT"],
    "SUP": [str(c["championId"]) for c in LOL_CHAMPIONS if c["role"] == "SUP"],
}

LOL_ROSTERS: dict[str, dict[Role, str]] = {
    "CLOUD9": {"TOP": "Thanatos", "JNG": "Blaber", "MID": "Loki", "BOT": "Zven", "SUP": "Vulcan"},
    "TL": {"TOP": "Impact", "JNG": "UmTi", "MID": "APA", "BOT": "Yeon", "SUP": "CoreJJ"},
    "FLY": {"TOP": "Bwipo", "JNG": "Inspired", "MID": "Quad", "BOT": "Massu", "SUP": "Busio"},
    "T1": {"TOP": "Zeus", "JNG": "Oner", "MID": "Faker", "BOT": "Gumayusi", "SUP": "Keria"},
    "GENG": {"TOP": "Kiin", "JNG": "Canyon", "MID": "Chovy", "BOT": "Peyz", "SUP": "Lehends"},
}

LOL_COMFORT_BIAS: dict[str, list[str]] = {
    "CLOUD9": ["Ambessa", "Rumble", "LeeSin", "Vi", "Yone", "Azir", "Kaisa", "Ezreal", "Rakan", "Alistar"],
    "TL": ["KSante", "Renekton", "Sejuani", "Skarner", "Taliyah", "Orianna", "Varus", "Kalista", "Rell", "Leona"],
    "FLY": ["Gragas", "Gnar", "Maokai", "Viego", "Hwei", "Ahri", "Ashe", "Xayah", "Nautilus", "Renata"],
    "T1": ["Jax", "Aurora", "XinZhao", "Poppy", "Sylas", "Azir", "Kalista", "Varus", "Bard", "Renata"],
    "GENG": ["KSante", "Camille", "Skarner", "Wukong", "Corki", "Orianna", "Kaisa", "Jhin", "Rell", "Braum"],
}

VALORANT_MAPS: list[str] = ["Ascent", "Bind", "Haven", "Lotus", "Sunset", "Abyss", "Pearl"]

VALORANT_ROSTERS: dict[str, list[dict[str, str]]] = {
    "CLOUD9": [
        {"player": "oxy", "role": "DUELIST", "agent": "Jett"},
        {"player": "Xeppaa", "role": "INITIATOR", "agent": "KAY/O"},
        {"player": "v1c", "role": "CONTROLLER", "agent": "Omen"},
        {"player": "moose", "role": "SENTINEL", "agent": "Cypher"},
        {"player": "rossy", "role": "FLEX", "agent": "Sova"},
    ],
    "SEN": [
        {"player": "zekken", "role": "DUELIST", "agent": "Jett"},
        {"player": "johnqt", "role": "SENTINEL", "agent": "Cypher"},
        {"player": "Zellsis", "role": "FLEX", "agent": "KAY/O"},
        {"player": "bang", "role": "CONTROLLER", "agent": "Omen"},
        {"player": "N4RRATE", "role": "INITIATOR", "agent": "Sova"},
    ],
    "G2": [
        {"player": "jawgemo", "role": "DUELIST", "agent": "Raze"},
        {"player": "valyn", "role": "CONTROLLER", "agent": "Omen"},
        {"player": "trent", "role": "INITIATOR", "agent": "Sova"},
        {"player": "JonahP", "role": "FLEX", "agent": "Viper"},
        {"player": "leaf", "role": "SENTINEL", "agent": "Cypher"},
    ],
    "NRG": [
        {"player": "mada", "role": "DUELIST", "agent": "Jett"},
        {"player": "s0m", "role": "CONTROLLER", "agent": "Omen"},
        {"player": "FNS", "role": "SENTINEL", "agent": "Killjoy"},
        {"player": "Ethan", "role": "FLEX", "agent": "KAY/O"},
        {"player": "Verno", "role": "INITIATOR", "agent": "Sova"},
    ],
}

VALORANT_MAP_ZONES: dict[str, list[dict[str, object]]] = {
    "Ascent": [
        {"zone": "A Main", "x": 24, "y": 32},
        {"zone": "Mid Catwalk", "x": 50, "y": 46},
        {"zone": "Mid Market", "x": 56, "y": 64},
        {"zone": "B Lane", "x": 76, "y": 38},
        {"zone": "A Heaven", "x": 28, "y": 72},
    ],
    "Bind": [
        {"zone": "A Short", "x": 28, "y": 34},
        {"zone": "A Bath", "x": 18, "y": 54},
        {"zone": "Hookah", "x": 66, "y": 42},
        {"zone": "B Long", "x": 82, "y": 30},
        {"zone": "Elbow", "x": 74, "y": 72},
    ],
    "Haven": [
        {"zone": "A Long", "x": 20, "y": 32},
        {"zone": "Mid Window", "x": 48, "y": 48},
        {"zone": "Garage", "x": 62, "y": 56},
        {"zone": "C Long", "x": 84, "y": 36},
        {"zone": "A Short", "x": 30, "y": 58},
    ],
    "Lotus": [
        {"zone": "A Rubble", "x": 22, "y": 38},
        {"zone": "A Tree", "x": 30, "y": 64},
        {"zone": "B Main", "x": 52, "y": 46},
        {"zone": "C Mound", "x": 78, "y": 36},
        {"zone": "C Waterfall", "x": 80, "y": 68},
    ],
    "Sunset": [
        {"zone": "A Elbow", "x": 26, "y": 36},
        {"zone": "Mid Courtyard", "x": 50, "y": 50},
        {"zone": "Mid Tiles", "x": 58, "y": 64},
        {"zone": "B Main", "x": 78, "y": 38},
        {"zone": "B Market", "x": 68, "y": 68},
    ],
    "Abyss": [
        {"zone": "A Main", "x": 22, "y": 36},
        {"zone": "Mid Catwalk", "x": 52, "y": 44},
        {"zone": "Mid Library", "x": 46, "y": 68},
        {"zone": "B Main", "x": 80, "y": 38},
        {"zone": "B Danger", "x": 76, "y": 66},
    ],
    "Pearl": [
        {"zone": "A Art", "x": 28, "y": 34},
        {"zone": "A Main", "x": 22, "y": 58},
        {"zone": "Mid Doors", "x": 50, "y": 48},
        {"zone": "B Ramp", "x": 76, "y": 36},
        {"zone": "B Hall", "x": 74, "y": 68},
    ],
}

VALORANT_MAP_COMPS: dict[str, list[str]] = {
    "Ascent": ["Jett", "Sova", "KAY/O", "Omen", "Cypher"],
    "Bind": ["Raze", "Skye", "Viper", "Brimstone", "Cypher"],
    "Haven": ["Jett", "Sova", "Breach", "Omen", "Cypher"],
    "Lotus": ["Raze", "Fade", "Omen", "Viper", "Killjoy"],
    "Sunset": ["Raze", "Sova", "Breach", "Omen", "Cypher"],
    "Abyss": ["Jett", "Sova", "KAY/O", "Omen", "Cypher"],
    "Pearl": ["Jett", "Sova", "Astra", "KAY/O", "Killjoy"],
}

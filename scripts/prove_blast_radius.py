from __future__ import annotations

import json
import os
import random
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import duckdb
import zstandard as zstd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend" / "src"))

from c9_draftnexus.analytics.store import AnalyticsStore  # noqa: E402
from c9_draftnexus.catalog import PATCH_WINDOWS, TEAMS  # noqa: E402
from c9_draftnexus.config import settings  # noqa: E402
from c9_draftnexus.draft_engine import (  # noqa: E402
    apply_draft_action,
    assert_series_invariants,
    create_series,
    get_available_champions,
    get_current_game,
    get_fearless_locked_set,
    get_next_step,
    record_game_result_and_advance,
    set_first_pick_side,
    state_to_dict,
)
from c9_draftnexus.etl.export_frontend_snapshot import export_snapshot  # noqa: E402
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
                step_info = get_next_step(state)
                assert step_info is not None, f"Missing next step at game {get_current_game(state).game_number}"
                expected_team = step_info[1]
                expected_opp = state.team_b_id if expected_team == state.team_a_id else state.team_a_id
                assert out.recommendations, f"Empty recs at game {get_current_game(state).game_number}"
                assert out.nextTeamId == expected_team, (
                    f"Acting team drift: {out.nextTeamId} != {expected_team}"
                )
                for item in out.recommendations:
                    assert item.championId in legal, f"Illegal rec {item.championId}"
                    assert item.championId not in locked, f"Fearless leak {item.championId}"
                    assert item.championId not in game_used, f"Duplicate leak {item.championId}"
                    assert item.evidence.teamId == expected_team, (
                        f"Evidence teamId drift: {item.evidence.teamId} != {expected_team}"
                    )
                    assert item.evidence.opponentId == expected_opp, (
                        f"Evidence opponentId drift: {item.evidence.opponentId} != {expected_opp}"
                    )
                    assert item.evidence.teamId != item.evidence.opponentId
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
        assert c1 is not None and c1[0] > 0, f"Expected non-empty ingest, got {c1}"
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


def prove_design_system_token_parity() -> str:
    tokens_src = (ROOT / "frontend" / "src" / "design" / "tokens.ts").read_text(encoding="utf-8")
    css_src = (ROOT / "frontend" / "src" / "index.css").read_text(encoding="utf-8")
    key_map = [
        ("--color-canvas", "canvas"),
        ("--color-panel", "panel"),
        ("--color-elevated", "elevated"),
        ("--color-line", "line"),
        ("--color-line-strong", "lineStrong"),
        ("--color-ink", "ink"),
        ("--color-ink-muted", "inkMuted"),
        ("--color-ink-subtle", "inkSubtle"),
        ("--color-c9", "c9"),
        ("--color-c9-action", "c9Action"),
        ("--color-c9-action-hover", "c9ActionHover"),
        ("--color-on-c9", "onC9"),
        ("--color-red-side", "redSide"),
        ("--color-red-action", "redAction"),
        ("--color-red-action-hover", "redActionHover"),
        ("--color-on-red", "onRed"),
        ("--color-positive", "positive"),
        ("--color-warn", "warn"),
        ("--color-chart-grid", "chartGrid"),
        ("--color-chart-axis", "chartAxis"),
        ("--color-chart-ref", "chartRef"),
        ("--color-map-bg", "mapBg"),
        ("--color-map-site", "mapSite"),
        ("--color-map-connector", "mapConnector"),
        ("--color-map-label", "mapLabel"),
    ]
    expected_css_vars = {css_var for css_var, _ in key_map}
    expected_ts_keys = {ts_key for _, ts_key in key_map}
    ts_blocks = {
        "dark": r"\bdark:\s*\{([^}]+)\}",
        "light": r"\blight:\s*\{([^}]+)\}",
        "high-contrast": r'"high-contrast":\s*\{([^}]+)\}',
    }
    ts_palettes: dict[str, dict[str, str]] = {}
    for mode, pattern in ts_blocks.items():
        match = re.search(pattern, tokens_src)
        assert match is not None, f"Missing TS palette block for {mode}"
        ts_palettes[mode] = {
            k: v.lower()
            for k, v in re.findall(r'([a-zA-Z0-9]+):\s*"(#[0-9a-fA-F]{6})"', match.group(1))
        }
        assert set(ts_palettes[mode]) == expected_ts_keys, (
            f"TS palette key mismatch for {mode}: "
            f"extra={sorted(set(ts_palettes[mode]) - expected_ts_keys)} "
            f"missing={sorted(expected_ts_keys - set(ts_palettes[mode]))}"
        )
    css_blocks = [
        ("@theme", "dark", r"@theme\s*\{([^}]+)\}"),
        ("dark", "dark", r':root,\s*:root\[data-theme="dark"\]\s*\{([^}]+)\}'),
        ("light", "light", r':root\[data-theme="light"\]\s*\{([^}]+)\}'),
        ("high-contrast", "high-contrast", r':root\[data-theme="high-contrast"\]\s*\{([^}]+)\}'),
    ]
    checked = 0
    for label, mode, pattern in css_blocks:
        match = re.search(pattern, css_src)
        assert match is not None, f"Missing CSS block for {label}"
        css_vars = {
            k: v.lower()
            for k, v in re.findall(r"(--color-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;", match.group(1))
        }
        assert set(css_vars) == expected_css_vars, (
            f"CSS color var mismatch for {label}: "
            f"extra={sorted(set(css_vars) - expected_css_vars)} "
            f"missing={sorted(expected_css_vars - set(css_vars))}"
        )
        for css_var, ts_key in key_map:
            assert css_vars[css_var] == ts_palettes[mode][ts_key], (
                f"Token drift {label} {css_var}: CSS={css_vars[css_var]} TS={ts_palettes[mode][ts_key]}"
            )
            checked += 1

    ui_files = [
        ROOT / "frontend" / "src" / "App.tsx",
        *sorted((ROOT / "frontend" / "src" / "components").rglob("*.tsx")),
    ]
    assert len(ui_files) >= 12, f"Expected >=12 UI TSX files, found {len(ui_files)}"
    hex_pattern = re.compile(r"#[0-9a-fA-F]{3,8}\b")
    for file_path in ui_files:
        hits = hex_pattern.findall(file_path.read_text(encoding="utf-8"))
        assert not hits, f"Hardcoded hex in {file_path}: {hits}"

    return f"PASS: {checked} theme tokens synchronized across tokens.ts & index.css; 0 raw hex across {len(ui_files)} TSX files."


def _norm_sql(stmt: str) -> str:
    return re.sub(r"\s+", " ", stmt).strip()


def _extract_ts_string_set(text: str, const_name: str) -> list[str]:
    match = re.search(rf"const {re.escape(const_name)} = new Set\(\[([^\]]+)\]\);", text)
    assert match is not None, f"Missing {const_name} Set declaration"
    return re.findall(r'"([^"]+)"', match.group(1))


def prove_neon_schema_parity() -> str:
    sql_text = (ROOT / "backend" / "sql" / "001_draft_sessions.sql").read_text(encoding="utf-8")
    ts_text = (ROOT / "services" / "sessions-api" / "src" / "schema.ts").read_text(encoding="utf-8")
    sql_parts = [part.strip() for part in sql_text.split(";") if part.strip()]
    assert len(sql_parts) == 2, f"Expected 2 SQL statements in 001_draft_sessions.sql, got {len(sql_parts)}"
    table_match = re.search(r"export const SCHEMA_TABLE_SQL = `([^`]+)`;", ts_text)
    index_match = re.search(r"export const SCHEMA_INDEX_SQL = `([^`]+)`;", ts_text)
    assert table_match is not None and index_match is not None, "Missing SQL exports in schema.ts"
    ts_table = table_match.group(1).strip().rstrip(";")
    ts_index = index_match.group(1).strip().rstrip(";")
    assert _norm_sql(sql_parts[0]) == _norm_sql(ts_table), "CREATE TABLE DDL drift between SQL and schema.ts"
    assert _norm_sql(sql_parts[1]) == _norm_sql(ts_index), "CREATE INDEX DDL drift between SQL and schema.ts"

    expected_opps = [
        str(t["teamId"])
        for t in TEAMS
        if t["teamId"] != "CLOUD9" and isinstance(t["titles"], list) and "LOL" in t["titles"]
    ]
    expected_patches = list(PATCH_WINDOWS)
    for rel_path in ("services/sessions-api/src/app.ts", "frontend/src/api/sessions.ts"):
        src = (ROOT / rel_path).read_text(encoding="utf-8")
        assert _extract_ts_string_set(src, "ALLOWED_LOL_OPPONENTS") == expected_opps, (
            f"ALLOWED_LOL_OPPONENTS drift in {rel_path}"
        )
        assert _extract_ts_string_set(src, "ALLOWED_PATCH_WINDOWS") == expected_patches, (
            f"ALLOWED_PATCH_WINDOWS drift in {rel_path}"
        )
    return "PASS: SQL/schema.ts DDL identical and session save allowlists synchronized across Python, Hono, and frontend."


def prove_vercel_csp_policy() -> str:
    vercel_data = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))
    header_entries = vercel_data.get("headers", [])
    catch_all = [entry for entry in header_entries if entry.get("source") == "/(.*)"]
    assert len(catch_all) == 1, f"Expected single catch-all /(.*) headers rule, got {len(catch_all)}"
    headers_map = {
        str(h["key"]).lower(): str(h["value"])
        for h in catch_all[0].get("headers", [])
    }
    required = {
        "x-content-type-options",
        "x-frame-options",
        "referrer-policy",
        "permissions-policy",
        "content-security-policy",
        "cross-origin-opener-policy",
    }
    missing = sorted(required - set(headers_map))
    assert not missing, f"Missing vercel.json security headers: {missing}"
    for entry in header_entries:
        for header in entry.get("headers", []):
            if str(header["key"]).lower() != "content-security-policy":
                continue
            csp = str(header["value"])
            policies = [p.strip() for p in csp.split(",") if p.strip()]
            assert policies, "Empty Content-Security-Policy header"
            for policy in policies:
                directives = {
                    parts[0].lower(): parts[1:]
                    for raw in policy.split(";")
                    if (parts := raw.strip().split())
                }
                connect_src = directives.get("connect-src")
                assert connect_src == ["'self'"], f"Expected connect-src 'self', got {connect_src}"
            lowered = csp.lower()
            assert "localhost" not in lowered and "127.0.0.1" not in lowered, "Localhost leak in CSP"

    harness = """
import { loadConfigFromFile } from "vite";

const cases = [
  { name: "blocked", env: { VITE_API_BASE_URL: "https://api.example.com", VITE_SKIP_VERCEL_CSP_CHECK: "" }, expectError: true },
  { name: "control", env: { VITE_API_BASE_URL: "", VITE_SKIP_VERCEL_CSP_CHECK: "" }, expectError: false },
  { name: "optout", env: { VITE_API_BASE_URL: "https://api.example.com", VITE_SKIP_VERCEL_CSP_CHECK: "1" }, expectError: false },
];

for (const c of cases) {
  process.env.VITE_API_BASE_URL = c.env.VITE_API_BASE_URL;
  process.env.VITE_SKIP_VERCEL_CSP_CHECK = c.env.VITE_SKIP_VERCEL_CSP_CHECK;
  const loaded = await loadConfigFromFile({ command: "build", mode: "production" }, "./vite.config.ts");
  if (!loaded) throw new Error(`Failed to load vite.config.ts for ${c.name}`);
  const flatPlugins = (loaded.config.plugins ?? []).flat(Infinity).filter(Boolean);
  const plugin = flatPlugins.find((p) => p && typeof p === "object" && p.name === "c9-vercel-csp-guard");
  if (!plugin || !plugin.buildStart) throw new Error(`Missing c9-vercel-csp-guard plugin for ${c.name}`);
  const hook = typeof plugin.buildStart === "function" ? plugin.buildStart : plugin.buildStart.handler;
  let errMsg = null;
  const ctx = { error(msg) { errMsg = String(msg); throw new Error(errMsg); } };
  try {
    await hook.call(ctx);
  } catch (err) {
    if (!errMsg) errMsg = String(err);
  }
  if (c.expectError) {
    if (!errMsg || !errMsg.includes("blocked by vercel.json Content-Security-Policy")) {
      throw new Error(`Expected CSP block for ${c.name}, got: ${errMsg}`);
    }
  } else if (errMsg) {
    throw new Error(`Unexpected CSP error for ${c.name}: ${errMsg}`);
  }
}
console.log("CSP_GUARD_HARNESS_OK");
"""
    harness_proc = subprocess.run(
        ["node", "--input-type=module", "-e", harness],
        cwd=str(ROOT / "frontend"),
        capture_output=True,
        text=True,
        check=False,
    )
    assert harness_proc.returncode == 0 and "CSP_GUARD_HARNESS_OK" in harness_proc.stdout, (
        f"Vite CSP plugin harness failed: stdout={harness_proc.stdout} stderr={harness_proc.stderr}"
    )

    blocked_build = subprocess.run(
        ["pnpm", "--filter", "@c9/frontend", "exec", "vite", "build"],
        cwd=str(ROOT),
        env={**os.environ, "VITE_API_BASE_URL": "https://api.example.com", "VITE_SKIP_VERCEL_CSP_CHECK": ""},
        capture_output=True,
        text=True,
        check=False,
    )
    combined = f"{blocked_build.stdout}\n{blocked_build.stderr}"
    assert blocked_build.returncode != 0 and "blocked by vercel.json Content-Security-Policy" in combined, (
        f"Expected blocked vite build failure, rc={blocked_build.returncode}, out={combined}"
    )
    return "PASS: 6 vercel.json /(.*) headers valid, connect-src 'self' enforced, CSP guard executed (blocked + control + opt-out + CLI build)."


def prove_snapshot_matches_live() -> str:
    with tempfile.TemporaryDirectory() as tmp:
        fresh_path = Path(tmp) / "snapshot.json"
        export_snapshot(settings.aggregates_dir, fresh_path)
        fresh = json.loads(fresh_path.read_text(encoding="utf-8"))
        committed = json.loads(
            (ROOT / "frontend" / "src" / "api" / "demoSnapshot.json").read_text(encoding="utf-8")
        )
        for payload in (fresh, committed):
            payload["initialRecommendations"].pop("computeMs")
            payload["initialSimulation"].pop("computeMs")
        stale = sorted(k for k in fresh.keys() | committed.keys() if fresh.get(k) != committed.get(k))
        assert not stale, (
            f"demoSnapshot.json is stale in {stale}; run "
            "`uv run --directory backend python -m c9_draftnexus.etl.export_frontend_snapshot`"
        )

        store = AnalyticsStore(settings.aggregates_dir)
        try:
            recommender = DraftRecommender(store)
            rng = random.Random(2026)
            cases: list[dict[str, object]] = []
            for opponent in ("TL", "FLY", "T1", "GENG"):
                created = create_series(f"parity-{opponent}", "CLOUD9", opponent, store.get_champion_pool())
                assert created.value is not None
                state = created.value
                while not state.completed:
                    if not get_current_game(state).actions and rng.random() < 0.5:
                        red_first = set_first_pick_side(state, "RED")
                        assert red_first.value is not None
                        state = red_first.value
                    if len(get_current_game(state).actions) == 20:
                        nxt = record_game_result_and_advance(state, rng.choice(["CLOUD9", opponent]))
                    else:
                        live = recommender.recommend(state, "CLOUD9", "14.22-14.24", 6)
                        cases.append(
                            {
                                "state": state_to_dict(state),
                                "blueWinProb": live.winProb.blueWinProb,
                                "recs": [
                                    [r.championId, r.score, r.evidence.wins, r.evidence.picks, r.evidence.bans]
                                    for r in live.recommendations
                                ],
                            }
                        )
                        nxt = apply_draft_action(state, rng.choice(list(get_available_champions(state))))
                    assert nxt.value is not None
                    state = nxt.value
        finally:
            store.close()

        cases_path = Path(tmp) / "cases.json"
        cases_path.write_text(json.dumps(cases), encoding="utf-8")
        harness = """
import fs from "node:fs";
import { computeSnapshotRecommendations } from "./src/api/demoSnapshot.ts";
const cases = JSON.parse(fs.readFileSync(process.env.CASES_PATH, "utf8"));
cases.forEach((c, i) => {
  const snap = computeSnapshotRecommendations(c.state, "CLOUD9", "14.22-14.24", 6);
  const got = snap.recommendations.map((r) => [r.championId, r.evidence.wins, r.evidence.picks, r.evidence.bans]);
  const want = c.recs.map(([id, , ...counts]) => [id, ...counts]);
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`Case ${i}: ranking or evidence drift`);
  snap.recommendations.forEach((r, k) => {
    if (!(Math.abs(r.score - c.recs[k][1]) <= 0.02)) throw new Error(`Case ${i}: score drift on ${r.championId}`);
  });
  const gap = Math.abs(snap.winProb.blueWinProb - c.blueWinProb);
  if (!(gap <= 0.0002)) throw new Error(`Case ${i}: win probability drift of ${gap}`);
});
console.log(`COMPARED=${cases.length}`);
"""
        proc = subprocess.run(
            ["node", "--input-type=module", "-e", harness],
            cwd=str(ROOT / "frontend"),
            env={**os.environ, "CASES_PATH": str(cases_path)},
            capture_output=True,
            text=True,
            check=False,
        )
        assert proc.returncode == 0 and f"COMPARED={len(cases)}" in proc.stdout, (
            f"Live/snapshot parity failed: {proc.stderr or proc.stdout}"
        )
    return f"PASS: snapshot export is fresh; ranking, evidence and win probability match live across {len(cases)} draft states."


def main() -> None:
    print("1. TS/Python Fearless Parity:", prove_parity())
    print("2. Zero Illegal Recommendations:", prove_zero_illegal_recommendations_full_bo5())
    print("3. Streaming ETL Idempotency:", prove_etl_idempotency_and_malformed_safety())
    print("4. Raw Data Git Guard:", prove_no_raw_data_tracked())
    print("5. Design System Token Parity:", prove_design_system_token_parity())
    print("6. Neon Schema DDL Parity:", prove_neon_schema_parity())
    print("7. Vercel CSP & Build Guard:", prove_vercel_csp_policy())
    print("8. Live/Snapshot Parity:", prove_snapshot_matches_live())
    print("BLAST RADIUS PROOF: ALL 8 INVARIANTS VERIFIED.")


if __name__ == "__main__":
    main()

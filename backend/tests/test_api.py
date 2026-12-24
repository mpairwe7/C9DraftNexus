from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from c9_draftnexus.api.app import create_app
from c9_draftnexus.etl.sample_generator import generate_demo_archives
from c9_draftnexus.etl.stream_ingest import ingest_jsonl_zst


def _make_client(tmp_path: Path) -> TestClient:
    raw = tmp_path / "raw"
    agg = tmp_path / "agg"
    ingest_jsonl_zst(generate_demo_archives(raw, seed=202612), db_path=agg / "t.duckdb", parquet_dir=agg)
    return TestClient(create_app(aggregates_dir=agg))


def test_all_api_endpoints_happy_path_and_errors(tmp_path: Path) -> None:
    with _make_client(tmp_path) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert "X-Process-Time-Ms" in health.headers
        assert health.json()["mode"] == "demo_aggregates"

        teams = client.get("/api/teams")
        assert teams.status_code == 200
        assert len(teams.json()) == 8

        boot = client.get("/api/demo/bootstrap")
        assert boot.status_code == 200
        boot_json = boot.json()
        demo_state = boot_json["instantDemoState"]
        assert len(demo_state["fearlessLockouts"]) == 20
        assert demo_state["currentGameIndex"] == 2

        lol = client.get("/api/scouting/lol?team_id=CLOUD9&opponent_id=TL&side=BLUE&patch_window=14.22-14.24")
        assert lol.status_code == 200
        assert lol.json()["totalSeriesGames"] > 0

        val = client.get("/api/scouting/valorant?team_id=CLOUD9&opponent_id=SEN&map_name=Ascent")
        assert val.status_code == 200
        assert val.json()["totalRounds"] > 0

        rec = client.post(
            "/api/draft/recommend",
            json={"state": demo_state, "targetTeamId": "CLOUD9", "patchWindow": "14.22-14.24", "topK": 6},
        )
        assert rec.status_code == 200
        assert len(rec.json()["recommendations"]) == 6
        assert "X-Process-Time-Ms" in rec.headers

        sim = client.post(
            "/api/draft/simulate",
            json={"state": demo_state, "patchWindow": "14.22-14.24", "iterations": 200, "seed": 42},
        )
        assert sim.status_code == 200
        assert len(sim.json()["roleStress"]) == 5

        brief = client.post(
            "/api/export/brief",
            json={
                "state": demo_state,
                "targetTeamId": "CLOUD9",
                "patchWindow": "14.22-14.24",
                "title": "VALORANT",
                "valorantOpponentId": "G2",
                "valorantMap": "Ascent",
            },
        )
        assert brief.status_code == 200
        assert "Fearless Lockout Vault" in brief.json()["markdown"]
        assert "VALORANT Scouting Snapshot (G2 on Ascent" in brief.json()["markdown"]

        corrupted = dict(demo_state)
        corrupted["teamAWins"] = 3
        bad = client.post("/api/draft/recommend", json={"state": corrupted, "targetTeamId": "CLOUD9"})
        assert bad.status_code == 400

        diverged = {
            **demo_state,
            "games": [
                {**g, "bluePicks": [*g["bluePicks"], "Ezreal"]} if idx == demo_state["currentGameIndex"] else g
                for idx, g in enumerate(demo_state["games"])
            ],
        }
        bad_div = client.post("/api/draft/recommend", json={"state": diverged, "targetTeamId": "CLOUD9"})
        assert bad_div.status_code == 400

        bad_team = client.post("/api/draft/recommend", json={"state": demo_state, "targetTeamId": "GENG"})
        assert bad_team.status_code == 400

        bad_schema = client.post("/api/draft/recommend", json={"wrong": True})
        assert bad_schema.status_code == 422

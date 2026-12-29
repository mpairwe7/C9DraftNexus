from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime

import psycopg
import pytest
from fastapi.testclient import TestClient
from httpx import Response

from c9_draftnexus.api.app import create_app
from c9_draftnexus.api.routes import build_instant_demo_state
from c9_draftnexus.config import Settings
from c9_draftnexus.db.neon import (
    PUBLIC_DEMO_WORKSPACE,
    DeleteOutcome,
    IdempotencyConflictError,
    NeonDraftSessionRepository,
    SessionIntegrityError,
    WorkspaceQuotaError,
    _as_int,
    _parse_uuid,
    _row_to_detail,
)
from c9_draftnexus.draft_engine import (
    apply_draft_action,
    create_series,
    set_first_pick_side,
    state_to_dict,
)
from c9_draftnexus.models import DraftSeriesStateModel, DraftSessionDetail, DraftSessionSummary

WS_A = "workspace-alpha-01"
WS_B = "workspace-bravo-02"
DEMO_ID = "00000000-0000-4000-8000-00000000c901"


class FakeSessionRepo:
    def __init__(self, configured: bool = True) -> None:
        self._configured = configured
        self._rows: dict[str, tuple[str, DraftSessionDetail]] = {}
        self.fail_next: Exception | None = None

    @property
    def is_configured(self) -> bool:
        return self._configured

    @property
    def provider(self) -> str:
        return "neon_postgres" if self._configured else "none"

    def ensure_schema(self) -> None:
        return None

    def seed_demo(self, state: DraftSeriesStateModel) -> None:
        now = datetime.now(UTC).isoformat().replace("+00:00", "Z")
        self._rows[DEMO_ID] = (
            PUBLIC_DEMO_WORKSPACE,
            DraftSessionDetail(
                id=DEMO_ID,
                title="Cloud9 vs TL · Game 3 Fearless Demo",
                opponentId=state.teamBId,
                patchWindow="14.22-14.24",
                coachNotes="Seeded showcase",
                gameNumber=3,
                teamAWins=state.teamAWins,
                teamBWins=state.teamBWins,
                fearlessLockoutCount=len(state.fearlessLockouts),
                seriesCompleted=state.completed,
                readOnly=True,
                createdAt=now,
                updatedAt=now,
                state=state,
            ),
        )

    def _maybe_fail(self) -> None:
        if self.fail_next is not None:
            exc = self.fail_next
            self.fail_next = None
            raise exc

    def list_sessions(self, *, workspace_id: str, limit: int = 25) -> list[DraftSessionSummary]:
        self._maybe_fail()
        items = [
            detail
            for owner, detail in self._rows.values()
            if owner in (workspace_id, PUBLIC_DEMO_WORKSPACE)
        ]
        items.sort(key=lambda s: (s.updatedAt, s.id), reverse=True)
        return [DraftSessionSummary(**s.model_dump(exclude={"state"})) for s in items[:limit]]

    def get_session(self, session_id: str, *, workspace_id: str) -> DraftSessionDetail:
        self._maybe_fail()
        uid = str(_parse_uuid(session_id))
        hit = self._rows.get(uid)
        if hit is None or hit[0] not in (workspace_id, PUBLIC_DEMO_WORKSPACE):
            raise KeyError(uid)
        return hit[1]

    def create_session(
        self,
        *,
        session_id: uuid.UUID,
        workspace_id: str,
        title: str,
        opponent_id: str,
        patch_window: str,
        coach_notes: str,
        game_number: int,
        team_a_wins: int,
        team_b_wins: int,
        fearless_lockout_count: int,
        series_completed: bool,
        state: DraftSeriesStateModel,
    ) -> DraftSessionDetail:
        self._maybe_fail()
        sid = str(session_id)
        if sid in self._rows:
            owner, existing = self._rows[sid]
            saved = (owner, existing.title, existing.patchWindow, existing.coachNotes, existing.state)
            if saved == (workspace_id, title, patch_window, coach_notes, state):
                return existing
            raise IdempotencyConflictError
        owned = sum(1 for owner, _ in self._rows.values() if owner == workspace_id)
        if owned >= 50:
            raise WorkspaceQuotaError("Workspace session limit reached (50 max).")
        now = datetime.now(UTC).isoformat().replace("+00:00", "Z")
        detail = DraftSessionDetail(
            id=sid,
            title=title,
            opponentId=opponent_id,
            patchWindow=patch_window,
            coachNotes=coach_notes,
            gameNumber=game_number,
            teamAWins=team_a_wins,
            teamBWins=team_b_wins,
            fearlessLockoutCount=fearless_lockout_count,
            seriesCompleted=series_completed,
            readOnly=False,
            createdAt=now,
            updatedAt=now,
            state=state,
        )
        self._rows[sid] = (workspace_id, detail)
        return detail

    def delete_session(self, session_id: str, *, workspace_id: str) -> tuple[DeleteOutcome, str]:
        self._maybe_fail()
        canonical = str(_parse_uuid(session_id))
        hit = self._rows.get(canonical)
        if hit is None:
            return "not_found", canonical
        owner = hit[0]
        if owner == PUBLIC_DEMO_WORKSPACE:
            return "forbidden", canonical
        if owner != workspace_id:
            return "not_found", canonical
        del self._rows[canonical]
        return "deleted", canonical


def test_sessions_crud_workspace_isolation_and_validation() -> None:
    repo = FakeSessionRepo(configured=True)
    app = create_app(session_repo=repo)
    with TestClient(app) as client:
        health = client.get("/api/sessions/health")
        assert health.status_code == 200
        assert health.json()["databaseConfigured"] is True
        assert health.json()["provider"] == "neon_postgres"

        pool = [c["championId"] for c in client.get("/api/demo/bootstrap").json()["championCatalog"]]
        demo_state = build_instant_demo_state(pool)
        repo.seed_demo(demo_state)

        no_header_save = client.post(
            "/api/sessions",
            json={"title": "No WS", "coachNotes": "", "patchWindow": "14.24", "state": demo_state.model_dump()},
        )
        assert no_header_save.status_code == 400

        demo_ws_save = client.post(
            "/api/sessions",
            headers={"X-Workspace-Id": PUBLIC_DEMO_WORKSPACE},
            json={"title": "No Demo Write", "coachNotes": "", "patchWindow": "14.24", "state": demo_state.model_dump()},
        )
        assert demo_ws_save.status_code == 400

        assert client.get("/api/sessions", headers={"X-Workspace-Id": "bad"}).status_code == 400
        assert client.get("/api/sessions?limit=0").status_code == 400
        assert client.get("/api/sessions?limit=51").status_code == 400
        assert client.get("/api/sessions?limit=abc").status_code == 400
        assert client.get("/api/sessions?limit=10abc").status_code == 400
        assert client.get(f"/api/sessions?limit={'9' * 5000}").status_code == 400

        created = client.post(
            "/api/sessions",
            headers={"X-Workspace-Id": WS_A},
            json={
                "title": "  C9 vs TL Game 3 Prep  ",
                "coachNotes": "Deny Skarner and prioritize mid prio.",
                "patchWindow": "14.22-14.24",
                "state": demo_state.model_dump(),
            },
        )
        assert created.status_code == 201
        sid = created.json()["id"]
        assert created.json()["title"] == "C9 vs TL Game 3 Prep"
        assert created.json()["opponentId"] == "TL"
        assert created.json()["gameNumber"] == 3
        assert created.json()["fearlessLockoutCount"] == 20
        assert created.json()["readOnly"] is False

        listed_a = client.get("/api/sessions", headers={"X-Workspace-Id": WS_A})
        assert listed_a.status_code == 200
        assert listed_a.json()["storage"] == "neon_postgres"
        assert len(listed_a.json()["sessions"]) == 2
        assert any(item["id"] == DEMO_ID and item["readOnly"] is True for item in listed_a.json()["sessions"])

        listed_b = client.get("/api/sessions", headers={"X-Workspace-Id": WS_B})
        assert [item["id"] for item in listed_b.json()["sessions"]] == [DEMO_ID]

        assert client.get(f"/api/sessions/{sid}", headers={"X-Workspace-Id": WS_A}).status_code == 200
        assert client.get(f"/api/sessions/{sid}", headers={"X-Workspace-Id": WS_B}).status_code == 404
        assert client.delete(f"/api/sessions/{sid}", headers={"X-Workspace-Id": WS_B}).status_code == 404
        assert client.delete(f"/api/sessions/{DEMO_ID}", headers={"X-Workspace-Id": WS_A}).status_code == 403

        bad_state = demo_state.model_dump()
        bad_state["games"][2]["actions"].append(bad_state["games"][2]["actions"][0])
        assert (
            client.post(
                "/api/sessions",
                headers={"X-Workspace-Id": WS_A},
                json={"title": "Bad", "coachNotes": "", "patchWindow": "14.24", "state": bad_state},
            ).status_code
            == 400
        )

        bad_patch_res = client.post(
            "/api/sessions",
            headers={"X-Workspace-Id": WS_A},
            json={"title": "Bad patch", "coachNotes": "", "patchWindow": "99.99", "state": demo_state.model_dump()},
        )
        assert bad_patch_res.status_code == 400
        assert "Unsupported patchWindow" in bad_patch_res.json()["detail"]["message"]

        bad_opp_state = demo_state.model_dump()
        bad_opp_state["teamBId"] = "FNC"
        assert (
            client.post(
                "/api/sessions",
                headers={"X-Workspace-Id": WS_A},
                json={"title": "Bad opp", "coachNotes": "", "patchWindow": "14.24", "state": bad_opp_state},
            ).status_code
            == 400
        )

        bad_team_a_state = demo_state.model_dump()
        bad_team_a_state["teamAId"] = "G2"
        assert (
            client.post(
                "/api/sessions",
                headers={"X-Workspace-Id": WS_A},
                json={"title": "Bad teamA", "coachNotes": "", "patchWindow": "14.24", "state": bad_team_a_state},
            ).status_code
            == 400
        )

        assert (
            client.post(
                "/api/sessions",
                headers={"X-Workspace-Id": WS_A},
                json={"title": "   ", "coachNotes": "", "patchWindow": "14.24", "state": demo_state.model_dump()},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/sessions",
                headers={"X-Workspace-Id": WS_A},
                json={"title": "Bad patch", "coachNotes": "", "patchWindow": "   ", "state": demo_state.model_dump()},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/sessions",
                headers={"X-Workspace-Id": WS_A},
                json={"title": "Bad notes", "coachNotes": 123, "patchWindow": "14.24", "state": demo_state.model_dump()},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/sessions",
                headers={"X-Workspace-Id": WS_A},
                json={"title": "Bad\x00nul", "coachNotes": "", "patchWindow": "14.24", "state": demo_state.model_dump()},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/sessions",
                headers={"X-Workspace-Id": WS_A},
                json={"title": "Extra", "extraKey": True, "state": demo_state.model_dump()},
            ).status_code
            == 422
        )

        empty_pool_state = demo_state.model_dump()
        empty_pool_state["championPool"].append("")
        assert (
            client.post(
                "/api/sessions",
                headers={"X-Workspace-Id": WS_A},
                json={"title": "Empty pool", "coachNotes": "", "patchWindow": "14.24", "state": empty_pool_state},
            ).status_code
            == 422
        )

        malformed_oversized = "{" + ("x" * 140_000)
        assert (
            client.post(
                "/api/sessions",
                headers={"X-Workspace-Id": WS_A, "Content-Type": "application/json"},
                content=malformed_oversized,
            ).status_code
            == 413
        )

        oversized = json.dumps({"title": "Big", "coachNotes": "x" * 140_000, "state": demo_state.model_dump()})
        assert (
            client.post(
                "/api/sessions",
                headers={"X-Workspace-Id": WS_A, "Content-Type": "application/json"},
                content=oversized,
            ).status_code
            == 413
        )

        assert listed_a.headers["Cache-Control"] == "private, no-store"
        assert client.get("/api/sessions", params={"limit": "10\n"}).status_code == 400
        assert client.get("/api/sessions", params={"limit": "\uff11\uff10"}).status_code == 400

        idem = {"X-Workspace-Id": WS_B, "Idempotency-Key": str(uuid.uuid4())}
        retry_body = {"title": "Retry me", "patchWindow": "14.24", "state": demo_state.model_dump()}
        first, second = (client.post("/api/sessions", headers=idem, json=retry_body) for _ in range(2))
        assert first.status_code == second.status_code == 201
        assert first.json() == second.json()
        assert first.json()["id"] == idem["Idempotency-Key"]
        for change in ({"title": "Different"}, {"coachNotes": "Different"}, {"patchWindow": "14.23"}):
            reused = client.post("/api/sessions", headers=idem, json={**retry_body, **change})
            assert reused.status_code == 422, change
        bad_key = client.post("/api/sessions", headers={**idem, "Idempotency-Key": "nope"}, json=retry_body)
        assert bad_key.status_code == 400

        for idx in range(49):
            res = client.post(
                "/api/sessions",
                headers={"X-Workspace-Id": WS_A},
                json={"title": f"Draft {idx}", "coachNotes": "", "patchWindow": "14.24", "state": demo_state.model_dump()},
            )
            assert res.status_code == 201
        quota_res = client.post(
            "/api/sessions",
            headers={"X-Workspace-Id": WS_A},
            json={"title": "Overflow", "coachNotes": "", "patchWindow": "14.24", "state": demo_state.model_dump()},
        )
        assert quota_res.status_code == 429

        assert client.get("/api/sessions/not-a-uuid").status_code == 400
        assert client.get(f"/api/sessions/{uuid.uuid4()}").status_code == 404
        assert client.delete("/api/sessions/not-a-uuid", headers={"X-Workspace-Id": WS_A}).status_code == 400

        upper_id = sid.upper()
        assert client.get(f"/api/sessions/{upper_id}", headers={"X-Workspace-Id": WS_A}).status_code == 400
        assert client.delete(f"/api/sessions/{upper_id}", headers={"X-Workspace-Id": WS_A}).status_code == 400
        deleted = client.delete(f"/api/sessions/{sid}", headers={"X-Workspace-Id": WS_A})
        assert deleted.status_code == 200
        assert deleted.json() == {"deleted": True, "id": sid}
        assert client.delete(f"/api/sessions/{sid}", headers={"X-Workspace-Id": WS_A}).status_code == 404

        repo.fail_next = psycopg.OperationalError("connection dropped")
        assert client.get("/api/sessions", headers={"X-Workspace-Id": WS_A}).status_code == 503
        repo.fail_next = SessionIntegrityError("corrupt row")
        assert client.get(f"/api/sessions/{DEMO_ID}", headers={"X-Workspace-Id": WS_A}).status_code == 500


def test_red_first_pick_round_trips_and_contradictions_are_rejected() -> None:
    app = create_app(session_repo=FakeSessionRepo(configured=True))
    with TestClient(app) as client:
        pool = [c["championId"] for c in client.get("/api/demo/bootstrap").json()["championCatalog"]]
        created = create_series("red-first", "CLOUD9", "TL", pool)
        assert created.value is not None
        assert "firstPickSide" not in state_to_dict(created.value)["games"][0]
        red_first = set_first_pick_side(created.value, "RED")
        assert red_first.value is not None
        banned = apply_draft_action(red_first.value, "Azir")
        assert banned.value is not None
        state = state_to_dict(banned.value)

        def save(payload: dict) -> Response:
            return client.post(
                "/api/sessions", headers={"X-Workspace-Id": WS_A}, json={"title": "Red first", "state": payload}
            )

        saved = save(state)
        assert saved.status_code == 201
        assert saved.json()["state"] == state
        recs = client.post("/api/draft/recommend", json={"state": state, "targetTeamId": "CLOUD9"}).json()
        assert (recs["nextSide"], recs["nextTeamId"]) == ("BLUE", "CLOUD9")
        brief = client.post("/api/export/brief", json={"state": state, "targetTeamId": "CLOUD9"}).json()
        assert "Red, Red picks first" in brief["markdown"]

        for bad, status in (("BLUE", 400), ("GREEN", 422), (None, 422)):
            game = {**state["games"][0], "firstPickSide": bad}
            assert save({**state, "games": [game]}).status_code == status, bad


def test_sessions_return_503_when_database_unconfigured() -> None:
    repo = FakeSessionRepo(configured=False)
    app = create_app(session_repo=repo)
    with TestClient(app) as client:
        assert client.get("/api/health").json()["databaseConfigured"] is False
        assert client.get("/api/sessions/health").json()["provider"] == "none"
        unconfigured = client.get("/api/sessions")
        assert unconfigured.status_code == 503
        assert unconfigured.json()["detail"]["code"] == "database_unconfigured"
        assert client.get(f"/api/sessions/{uuid.uuid4()}").status_code == 503
        assert client.delete(f"/api/sessions/{uuid.uuid4()}", headers={"X-Workspace-Id": WS_A}).status_code == 503


def test_neon_repository_helpers_and_integrity_checks(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("C9_DATABASE_URL", "")
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:pass@localhost/db")
    cfg = Settings(_env_file=None)
    assert cfg.effective_database_url == "postgresql://user:pass@localhost/db"
    monkeypatch.setenv("C9_DATABASE_URL", "postgresql://override:pass@localhost/db2")
    cfg_override = Settings(_env_file=None)
    assert cfg_override.effective_database_url == "postgresql://override:pass@localhost/db2"

    bad_repo = NeonDraftSessionRepository("http://not-postgres.example/db")
    assert bad_repo.is_configured is False
    assert bad_repo.provider == "none"

    with pytest.raises(ValueError, match="Invalid session UUID."):
        _parse_uuid(DEMO_ID.replace("-", ""))
    with pytest.raises(ValueError, match="Invalid session UUID."):
        _parse_uuid(DEMO_ID.upper())

    with pytest.raises(TypeError):
        _as_int(True)
    assert _as_int(3) == 3

    pool = [f"Champ{i}" for i in range(60)]
    demo_state = build_instant_demo_state(
        [
            "Rumble", "Aurora", "Skarner", "Kalista", "Yone", "Ambessa",
            "Azir", "Vi", "Orianna", "KSante", "Sejuani", "Varus",
            "Jax", "Ahri", "Ashe", "Rell", "Renekton", "Kaisa", "Rakan", "Alistar",
            "Gnar", "Camille", "Maokai", "Viego", "Syndra", "Galio",
            "LeeSin", "XinZhao", "Wukong", "Poppy", "Taliyah", "Hwei",
            "Corki", "Ezreal", "Xayah", "Nautilus", "Leona", "Braum", "Renata", "TahmKench",
            "Sylas", "Lucian", *pool[:18],
        ]
    )
    now = datetime.now(UTC)
    corrupt_row: dict[str, object] = {
        "id": DEMO_ID,
        "workspace_id": PUBLIC_DEMO_WORKSPACE,
        "title": "Mismatch",
        "opponent_id": "GEN",
        "patch_window": "14.22-14.24",
        "coach_notes": "",
        "game_number": 3,
        "team_a_wins": 1,
        "team_b_wins": 1,
        "fearless_lockout_count": 20,
        "series_completed": False,
        "state_json": demo_state.model_dump(),
        "created_at": now,
        "updated_at": now,
    }
    with pytest.raises(SessionIntegrityError):
        _row_to_detail(corrupt_row)

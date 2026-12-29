from __future__ import annotations

import json
import logging
import re
import threading
import uuid
from datetime import datetime
from pathlib import Path
from typing import Literal, Protocol
from urllib.parse import urlsplit

import psycopg
from psycopg.rows import dict_row

from c9_draftnexus.draft_engine import assert_series_invariants, get_current_game, state_from_dict
from c9_draftnexus.models import DraftSeriesStateModel, DraftSessionDetail, DraftSessionSummary

logger = logging.getLogger(__name__)

SCHEMA_PATH = Path(__file__).resolve().parents[3] / "sql" / "001_draft_sessions.sql"
PUBLIC_DEMO_WORKSPACE = "public-demo"
MAX_SESSIONS_PER_WORKSPACE = 50
UUID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
DeleteOutcome = Literal["deleted", "not_found", "forbidden"]


class WorkspaceQuotaError(Exception):
    pass


class SessionIntegrityError(Exception):
    pass


class IdempotencyConflictError(Exception):
    pass


class DraftSessionRepository(Protocol):
    @property
    def is_configured(self) -> bool: ...

    @property
    def provider(self) -> str: ...

    def ensure_schema(self) -> None: ...

    def list_sessions(self, *, workspace_id: str, limit: int = 25) -> list[DraftSessionSummary]: ...

    def get_session(self, session_id: str, *, workspace_id: str) -> DraftSessionDetail: ...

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
    ) -> DraftSessionDetail: ...

    def delete_session(self, session_id: str, *, workspace_id: str) -> tuple[DeleteOutcome, str]: ...


def _parse_uuid(session_id: str) -> uuid.UUID:
    if not UUID_RE.fullmatch(session_id):
        raise ValueError("Invalid session UUID.")
    return uuid.UUID(session_id)


def _iso(ts: object) -> str:
    if isinstance(ts, datetime):
        return ts.isoformat().replace("+00:00", "Z")
    return str(ts)


def _as_int(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise TypeError(f"Expected integer column value, got {type(value).__name__}.")
    return value


def _validate_database_url(database_url: str | None) -> str | None:
    cleaned = (database_url or "").strip()
    if not cleaned:
        return None
    parts = urlsplit(cleaned)
    if parts.scheme not in ("postgresql", "postgres") or not parts.hostname:
        logger.warning("Ignoring invalid DATABASE_URL scheme or host.")
        return None
    return cleaned


def _row_to_summary(row: dict[str, object]) -> DraftSessionSummary:
    return DraftSessionSummary(
        id=str(row["id"]).lower(),
        title=str(row["title"]),
        opponentId=str(row["opponent_id"]),
        patchWindow=str(row["patch_window"]),
        coachNotes=str(row["coach_notes"]),
        gameNumber=_as_int(row["game_number"]),
        teamAWins=_as_int(row["team_a_wins"]),
        teamBWins=_as_int(row["team_b_wins"]),
        fearlessLockoutCount=_as_int(row["fearless_lockout_count"]),
        seriesCompleted=bool(row["series_completed"]),
        readOnly=str(row["workspace_id"]) == PUBLIC_DEMO_WORKSPACE,
        createdAt=_iso(row["created_at"]),
        updatedAt=_iso(row["updated_at"]),
    )


def _row_to_detail(row: dict[str, object]) -> DraftSessionDetail:
    summary = _row_to_summary(row)
    raw_state = row["state_json"]
    try:
        state_obj = json.loads(raw_state) if isinstance(raw_state, str) else raw_state
        state_model = DraftSeriesStateModel.model_validate(state_obj)
        engine_state = state_from_dict(state_model.model_dump())
    except Exception as exc:
        raise SessionIntegrityError("Stored draft session failed integrity validation.") from exc
    violations = assert_series_invariants(engine_state)
    if violations:
        raise SessionIntegrityError("Stored draft session failed integrity validation.")
    game = get_current_game(engine_state)
    if (
        summary.opponentId != engine_state.team_b_id
        or summary.gameNumber != game.game_number
        or summary.teamAWins != engine_state.team_a_wins
        or summary.teamBWins != engine_state.team_b_wins
        or summary.fearlessLockoutCount != len(engine_state.fearless_lockouts)
        or summary.seriesCompleted != engine_state.completed
    ):
        raise SessionIntegrityError("Stored draft session failed integrity validation.")
    return DraftSessionDetail(**summary.model_dump(), state=state_model)


class NeonDraftSessionRepository:
    def __init__(self, database_url: str | None) -> None:
        self._database_url = _validate_database_url(database_url)
        self._schema_ready = False
        self._schema_lock = threading.Lock()

    @property
    def is_configured(self) -> bool:
        return self._database_url is not None

    @property
    def provider(self) -> str:
        return "neon_postgres" if self._database_url is not None else "none"

    def _connect(self) -> psycopg.Connection[dict[str, object]]:
        if not self._database_url:
            raise RuntimeError("Neon database is not configured.")
        return psycopg.connect(
            self._database_url,
            connect_timeout=5,
            row_factory=dict_row,
        )

    def ensure_schema(self) -> None:
        if not self._database_url or self._schema_ready:
            return
        with self._schema_lock:
            if self._schema_ready:
                return
            with self._connect() as conn, conn.cursor() as cur:
                cur.execute("SET LOCAL statement_timeout = 5000")
                cur.execute("SELECT to_regclass('public.draft_sessions') AS tbl")
                existing = cur.fetchone()
                if existing is None or existing["tbl"] is None:
                    cur.execute("SELECT pg_advisory_xact_lock(729001)")
                    ddl = SCHEMA_PATH.read_text(encoding="utf-8")
                    cur.execute(ddl)
                conn.commit()
            self._schema_ready = True

    def list_sessions(self, *, workspace_id: str, limit: int = 25) -> list[DraftSessionSummary]:
        if not self._schema_ready:
            self.ensure_schema()
        bounded = max(1, min(limit, 50))
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute("SET LOCAL statement_timeout = 5000")
            cur.execute(
                """
                SELECT id, workspace_id, title, opponent_id, patch_window, coach_notes,
                       game_number, team_a_wins, team_b_wins, fearless_lockout_count,
                       series_completed, created_at, updated_at
                FROM draft_sessions
                WHERE workspace_id IN (%s, %s)
                ORDER BY updated_at DESC, id DESC
                LIMIT %s
                """,
                (workspace_id, PUBLIC_DEMO_WORKSPACE, bounded),
            )
            rows = cur.fetchall()
        return [_row_to_summary(r) for r in rows]

    def get_session(self, session_id: str, *, workspace_id: str) -> DraftSessionDetail:
        uid = _parse_uuid(session_id)
        if not self._schema_ready:
            self.ensure_schema()
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute("SET LOCAL statement_timeout = 5000")
            cur.execute(
                """
                SELECT id, workspace_id, title, opponent_id, patch_window, coach_notes,
                       game_number, team_a_wins, team_b_wins, fearless_lockout_count,
                       series_completed, state_json, created_at, updated_at
                FROM draft_sessions
                WHERE id = %s AND workspace_id IN (%s, %s)
                """,
                (uid, workspace_id, PUBLIC_DEMO_WORKSPACE),
            )
            row = cur.fetchone()
        if row is None:
            raise KeyError(str(uid))
        return _row_to_detail(row)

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
        if not self._schema_ready:
            self.ensure_schema()
        payload = json.dumps(state.model_dump())
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute("SET LOCAL statement_timeout = 5000")
            cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (workspace_id,))
            cur.execute(
                """
                SELECT id, workspace_id, title, opponent_id, patch_window, coach_notes,
                       game_number, team_a_wins, team_b_wins, fearless_lockout_count,
                       series_completed, state_json, created_at, updated_at,
                       (workspace_id = %s AND title = %s AND patch_window = %s
                         AND coach_notes = %s AND state_json = %s::jsonb) AS same_request
                FROM draft_sessions
                WHERE id = %s
                """,
                (workspace_id, title, patch_window, coach_notes, payload, session_id),
            )
            saved = cur.fetchone()
            if saved is not None:
                if not saved["same_request"]:
                    raise IdempotencyConflictError
                return _row_to_detail(saved)
            cur.execute(
                "SELECT COUNT(*)::int AS cnt FROM draft_sessions WHERE workspace_id = %s",
                (workspace_id,),
            )
            cnt_row = cur.fetchone()
            existing_count = _as_int(cnt_row["cnt"]) if cnt_row is not None else 0
            if existing_count >= MAX_SESSIONS_PER_WORKSPACE:
                raise WorkspaceQuotaError("Workspace session limit reached (50 max).")
            cur.execute(
                """
                INSERT INTO draft_sessions (
                  id, workspace_id, title, opponent_id, patch_window, coach_notes,
                  game_number, team_a_wins, team_b_wins, fearless_lockout_count,
                  series_completed, state_json
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
                ON CONFLICT (id) DO NOTHING
                RETURNING id, workspace_id, title, opponent_id, patch_window, coach_notes,
                          game_number, team_a_wins, team_b_wins, fearless_lockout_count,
                          series_completed, state_json, created_at, updated_at
                """,
                (
                    session_id,
                    workspace_id,
                    title,
                    opponent_id,
                    patch_window,
                    coach_notes,
                    game_number,
                    team_a_wins,
                    team_b_wins,
                    fearless_lockout_count,
                    series_completed,
                    payload,
                ),
            )
            row = cur.fetchone()
            conn.commit()
        if row is None:
            # The lock covers this workspace, so only another workspace can have just taken this id.
            raise IdempotencyConflictError
        return _row_to_detail(row)

    def delete_session(self, session_id: str, *, workspace_id: str) -> tuple[DeleteOutcome, str]:
        uid = _parse_uuid(session_id)
        canonical = str(uid)
        if not self._schema_ready:
            self.ensure_schema()
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute("SET LOCAL statement_timeout = 5000")
            cur.execute("SELECT workspace_id FROM draft_sessions WHERE id = %s", (uid,))
            existing = cur.fetchone()
            if existing is None:
                return "not_found", canonical
            owner = str(existing["workspace_id"])
            if owner == PUBLIC_DEMO_WORKSPACE:
                return "forbidden", canonical
            if owner != workspace_id:
                return "not_found", canonical
            cur.execute(
                "DELETE FROM draft_sessions WHERE id = %s AND workspace_id = %s RETURNING id",
                (uid, workspace_id),
            )
            deleted = cur.fetchone() is not None
            conn.commit()
        return ("deleted" if deleted else "not_found"), canonical

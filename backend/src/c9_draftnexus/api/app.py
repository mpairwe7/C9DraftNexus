from __future__ import annotations

import logging
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path

import psycopg
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from c9_draftnexus.analytics.store import AnalyticsStore
from c9_draftnexus.api.routes import router
from c9_draftnexus.config import settings
from c9_draftnexus.db.neon import DraftSessionRepository, NeonDraftSessionRepository
from c9_draftnexus.etl.grid_client import GridGraphQLClient
from c9_draftnexus.ml.recommender import DraftRecommender

logger = logging.getLogger(__name__)


def create_app(
    aggregates_dir: Path | None = None,
    session_repo: DraftSessionRepository | None = None,
) -> FastAPI:
    target_agg = aggregates_dir or settings.aggregates_dir

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        store = AnalyticsStore(target_agg)
        recommender = DraftRecommender(store)
        grid_client = GridGraphQLClient(
            api_key=settings.grid_api_key,
            central_url=settings.grid_central_url,
            series_state_url=settings.grid_series_state_url,
        )
        repo: DraftSessionRepository = (
            session_repo
            if session_repo is not None
            else NeonDraftSessionRepository(settings.database_url)
        )
        if repo.is_configured:
            try:
                repo.ensure_schema()
            except (psycopg.Error, OSError) as exc:
                logger.warning("Neon schema bootstrap deferred: %s", type(exc).__name__)
        application.state.store = store
        application.state.recommender = recommender
        application.state.grid_client = grid_client
        application.state.session_repo = repo
        try:
            yield
        finally:
            store.close()

    application = FastAPI(
        title="C9 DraftNexus API",
        version="0.1.0",
        description="GRID-powered scouting and deterministic Fearless Bo5 draft API for Cloud9 coaches.",
        lifespan=lifespan,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-Workspace-Id"],
    )

    @application.middleware("http")
    async def timing_header(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        started = time.perf_counter()
        response = await call_next(request)
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        response.headers["X-Process-Time-Ms"] = f"{elapsed_ms:.2f}"
        return response

    application.include_router(router)
    return application


app = create_app()

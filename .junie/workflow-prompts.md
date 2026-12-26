# JetBrains Junie & Air Workflow Prompts

Reusable prompt templates used during Cloud9 x JetBrains development in WebStorm and PyCharm.

## 1. Fearless State Machine Verification (WebStorm + Junie)
> Audit `packages/draft-engine/src/engine.ts` and `invariants.ts` against `shared/fixtures/fearless-bo5-vectors.json`. Confirm that mutual Fearless lockouts reject both picks and bans from prior games, `swapCurrentGameSides` fails with `CANNOT_SWAP_IN_PROGRESS` once any action is recorded, game completion order matches `currentGameIndex`, and `applyDraftAction` never mutates the caller's state.

## 2. Streaming GRID ETL Hardening (PyCharm + Junie)
> Inspect `backend/src/c9_draftnexus/etl/stream_ingest.py`. Verify `.jsonl.zst` archives stream incrementally through `zstandard.ZstdDecompressor().stream_reader` without buffering the whole file in memory. Confirm malformed JSON lines increment `malformed_lines` without aborting ingestion and running ingest twice produces identical DuckDB row counts and win sums.

## 3. Evidence-First Recommendation Check (PyCharm + Air)
> Trace `DraftRecommender.recommend` in `backend/src/c9_draftnexus/ml/recommender.py`. Confirm candidate selection starts strictly from `get_available_champions(state)`, empirical-Bayes shrinkage handles `n = 0` with `confidence_tier = "low"` and no `NaN`/`Infinity`, and `/api/draft/recommend` responds in under 100 ms.

## 4. Neon Sessions DDL & Workspace Isolation Audit (PyCharm + WebStorm)
> Compare `backend/sql/001_draft_sessions.sql` with `services/sessions-api/src/schema.ts`, verify Invariant #6 in `scripts/prove_blast_radius.py`, and confirm both FastAPI (`psycopg`) and Hono (`@neondatabase/serverless` `client.transaction`) enforce `SET LOCAL statement_timeout = 5000`, `pg_advisory_xact_lock`, strict lowercase UUIDs, `X-Workspace-Id` isolation, and read-only protection (`403`) on `public-demo`.

## 5. Design System Token & WCAG 2.2 AA Check (WebStorm + Junie)
> Verify Invariant #5 in `scripts/prove_blast_radius.py` confirms all 100 theme tokens (25 keys across `@theme`, `dark`, `light`, `high-contrast`) stay synchronized between `frontend/src/design/tokens.ts` and `frontend/src/index.css`, with zero raw hex literals across all TSX files and full keyboard navigation across `DraftBoard`, `ScoutingMatrix`, `RecommendationsPanel`, `SavedSessionsPanel`, and `ValorantScoutingView`.

## 6. VALORANT Bo3 Veto & Scouting Extension (WebStorm + PyCharm)
> Inspect `frontend/src/api/valorantVeto.ts` and `ValorantScoutingView.tsx`. Confirm the 7-step VCT Bo3 schedule rejects duplicate/unknown/post-completion maps, auto-assigns step 7 `DECIDER`, unwinds decider+step 6 on undo, recommends Attack/Defense starts from exact `n` map splits, and exports the veto sequence into coach briefs.

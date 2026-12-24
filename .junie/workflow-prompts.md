# JetBrains Junie & Air Workflow Prompts

Reusable prompt templates used during Cloud9 x JetBrains development in WebStorm and PyCharm.

## 1. Fearless State Machine Verification (WebStorm + Junie)
> Audit `packages/draft-engine/src/engine.ts` against `shared/fixtures/fearless-bo5-vectors.json`. Confirm that mutual Fearless lockouts reject both picks and bans from prior games, `swapCurrentGameSides` fails with `CANNOT_SWAP_IN_PROGRESS` once any action is recorded, and `applyDraftAction` never mutates the caller's state. Add any missing invariant tests in `packages/draft-engine/tests/`.

## 2. Streaming GRID ETL Hardening (PyCharm + Junie)
> Inspect `backend/src/c9_draftnexus/etl/stream_ingest.py`. Verify `.jsonl.zst` archives stream incrementally through `zstandard.ZstdDecompressor().stream_reader` without buffering the whole file in memory. Confirm malformed JSON lines increment `malformed_lines` without aborting ingestion and running ingest twice produces identical DuckDB row counts and win sums.

## 3. Evidence-First Recommendation Check (PyCharm + Air)
> Trace `DraftRecommender.recommend` in `backend/src/c9_draftnexus/ml/recommender.py`. Confirm candidate selection starts strictly from `get_available_champions(state)`, empirical-Bayes shrinkage handles `n = 0` with `confidence_tier = "low"` and no `NaN`/`Infinity`, and `/api/draft/recommend` responds in under 100 ms.

## 4. Dual-Title Scouting Extension (WebStorm + PyCharm)
> Add a new opponent filter or utility metric to `backend/src/c9_draftnexus/analytics/valorant.py`, mirror the field in `backend/src/c9_draftnexus/models.py` and `frontend/src/api/types.ts`, regenerate `frontend/src/api/demoSnapshot.json`, and update `ValorantScoutingView.tsx` with explicit `n` round badges.

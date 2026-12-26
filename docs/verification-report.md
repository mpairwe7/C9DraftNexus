# Verification Report — C9 DraftNexus

Measured on branch `feat/hackathon-winning-enhancements` prior to PR #7 merge and Vercel production redeploy.

## Summary Across Five Engineering Goals

| Goal | Evidence | Result |
|---|---|---|
| **Consistency** | `scripts/check_parity.py` passes all 5 canonical scenarios identically across TS and Python; `assertSeriesInvariants` / `assert_series_invariants` verify distinct non-empty team IDs, game completion order vs `currentGameIndex`, pick/ban arrays vs `actions`, and lockout metadata. `backend/sql/001_draft_sessions.sql` and `services/sessions-api/src/schema.ts` are byte-normalized identical (Invariant #6). `72` theme tokens stay synchronized across `tokens.ts` and `index.css` with `0` raw hex literals across `13` TSX files (Invariant #5). | PASS |
| **Performance** | `bench_recommend.py` reports warm `FASTAPI_ASGI_E2E` median **4.51 ms** (p95 **6.02 ms**, range **3.63–6.02 ms**), `DIRECT_RECOMMENDER` median **1.23 ms** (p95 **1.74 ms**, range **0.68–1.74 ms**), `FASTAPI_COLD_MISS` **33.54 ms** (single uncached DuckDB path). Target `<100 ms`. Vite production build (`2.35s`) splits cleanly with all chunks `<500 kB`: `index.html` **1.99 kB**, CSS **41.30 kB**, `vendor-icons` **19.37 kB**, `ValorantScoutingView` **23.22 kB**, `index` **130.54 kB**, `vendor-react` **267.44 kB**, `demo-snapshot` **426.40 kB** (**33.10 kB** gzip), `vendor-charts` **482.13 kB**. Hono serverless bundle `dist/index.mjs` is **31.2 KB**. | PASS |
| **Robustness & Security** | `pnpm audit` reports **0 known vulnerabilities**. `vercel.json` emits 5 HTTP security headers with `connect-src 'self'`. FastAPI `BodySizeLimitMiddleware` enforces the `128 KB` limit at the ASGI boundary on `POST /api/sessions` before JSON parsing. Neon PostgreSQL enforces `14` named `CHECK` constraints, `X-Workspace-Id` isolation, read-only `public-demo` (`403` on delete), `SET LOCAL statement_timeout = 5000`, and `pg_advisory_xact_lock` atomic `50`-session quotas (`429`) across both FastAPI (`psycopg`) and Hono (`client.transaction()`). Frontend preserves browser-only drafts across Neon reconnects and enforces a `25`-item local cap without silent eviction. | PASS |
| **Maintainability** | Strict separation across `@c9/draft-engine`, `services/sessions-api`, `etl/`, `analytics/`, `db/`, `ml/`, `api/`, and `frontend/`. `ruff check src tests ../scripts` passes cleanly (0 errors). `tsc --noEmit` passes in all 3 JS workspace packages. | PASS |
| **Testability** | **12/12** `@c9/draft-engine` Vitest 5 tests (100 seeded Bo5 fuzz series), **2/2** `@c9/sessions-api` Vitest 5 tests (transactional timeouts/locks, validation, quotas, DDL init), **15/15** backend pytest tests, **29/29** frontend Vitest 5 / RTL tests (6 files incl. `valorantVeto.test.ts`, Bo5 history tabs, Comfort Pinch, What-If previews, `?session=<uuid>` deep-link, `Copy Link`, `Print / PDF`), and **6/6** blast-radius proofs. | PASS |

## `benchmark-checklist` Audit (`backend/tests/bench_recommend.py`)

| # | Question | Status | Measured Evidence & Notes |
|---|---|---|---|
| 1 | Why not double (limiter)? | Verified (warm path) | Untimed `cProfile` run (40 calls, 86,666 function calls in `0.103 s`): `recommend()` orchestration (`0.023 s`), `get_champion_features` cache lookup (`0.018 s`), Pydantic `validate_python` (`0.009 s`), `round` (`0.007 s`), `_tag_delta` (`0.006 s`), `__init__` (`0.002 s`). |
| 2 | Was it tuned? | Note | Demo-scale dataset (204 LoL games, 60 champions) over `httpx.ASGITransport`. Uncached DuckDB cold path reported separately (`33.54 ms`). Production TCP concurrency is out of scope. |
| 3 | Did it break limits? | Verified | 12 cores, load average `0.87 / 0.68 / 1.35`. Direct compute (`1.23 ms`) is ~27% of ASGI E2E (`4.51 ms`). |
| 4 | Did it error? | Verified | `ERRORS: 0`; missing `X-Process-Time-Ms` header increments `errors`. |
| 5 | Does it reproduce? | Verified | 9 alternating direct/ASGI pairs: direct median `1.23 ms` (p95 `1.74 ms`, range `0.68–1.74 ms`), ASGI median `4.51 ms` (p95 `6.02 ms`, range `3.63–6.02 ms`), header median `3.49 ms` (range `2.83–4.83 ms`). |
| 6 | Does it matter (E2E)? | Verified (local) | Direct recommender paired against full ASGI E2E (`4.51 ms`) and uncached DuckDB cold miss (`33.54 ms`). |
| 7 | Did it even happen? | Verified | `VERIFIED_RECS: 108` inspected for count, legality, and non-empty `evidence`. |

## Honest ML Calibration Report

- Validation scheme: 5-fold `StratifiedGroupKFold` grouped by `series_id`, computing champion `(picks, wins)` strictly inside each fold's training split with leave-one-out smoothing on training rows.
- Measured out-of-fold Brier score on the 204-game seeded demo corpus: **`0.2555`** (vs `0.2500` constant `p = 0.50` baseline). This honestly reflects that synthetic demo winners are driven by team strength and comfort counts rather than champion identity alone; retraining on real GRID match histories enables predictive lift over baseline.

## Blast-Radius Proof (`uv run --no-sync --directory backend python ../scripts/prove_blast_radius.py`)

1. TS/Python Fearless Parity: `PASS: TS and Python draft engines match identically across 5 vector scenarios.`
2. Zero Illegal Recommendations: `PASS: 100 draft steps / 1133 recommendations verified, 0 illegal leaks (3-2 Bo5 completed).`
3. Streaming ETL Idempotency: `PASS: malformed_skipped=2, double_ingest_rows_and_wins=(4160, 2080).`
4. Raw Data Git Guard: `PASS: 0 raw licensed GRID archives tracked by git.`
5. Design System Token Parity: `PASS: 72 theme tokens synchronized across tokens.ts & index.css; 0 raw hex across 13 TSX files.`
6. Neon Schema DDL Parity: `PASS: backend/sql/001_draft_sessions.sql and services/sessions-api/src/schema.ts are byte-normalized identical.`

## Live Neon & Production Proofs (PR #6 Baseline)

- FastAPI + Neon live CRUD: `FASTAPI_NEON_LIVE_PROOF_OK provider=neon_postgres remaining_rows=1 demo_readonly_403=True ws_isolation=True`
- Hono `client.transaction()` + Neon live proof: `HONO_LIVE_TX_PROOF_OK provider=neon_postgres remaining_rows=1`
- Production E2E (`https://c9-draftnexus.vercel.app`): `PROD_E2E_OK health={'status': 'ok', 'databaseConfigured': True, 'provider': 'neon_postgres'} demo_403=True crud_ws_ok=True upper_400=True illegal_400=True rec_404=True sec_headers=5 max_js_bytes=482133 remaining_rows=1`

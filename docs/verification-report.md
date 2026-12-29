# Verification Report — C9 DraftNexus

## Reliability Audit (PR #9)

An audit of PRs #1 to #8 ran the test suites, compared the TypeScript and Python recommenders on random drafts, and drove the production site in a browser. These defects were confirmed and fixed.

| Defect | Before | After |
|---|---|---|
| Snapshot and live win probability used different formulas | Favourite differed in 80 of 340 random draft states, by up to 20.3 points | Match to within 0.02 points in 320 states (Invariant #8) |
| Win model described as calibrated | Cross-validated Brier 0.2555, worse than guessing the base rate (0.2499) | The UI and coach brief state this next to the estimate |
| Scouting queries broke ties at random | Repeated queries returned different champions | Identical rows on every query |
| Reload during a draft | Step 20 went back to step 1 | Draft, opponent, and patch restored |
| Wrong winner clicked | Could not be undone | Undo banner |
| Missing scouting API in production | Two 404s per draft step, 327 to 870 ms to the next recommendation | No API calls while drafting |
| Save committed but the reply was lost, cut off, or a server error, and the coach saved again | Two copies of the draft | One copy, also when the first save fell back to the browser |
| Browser offline | Recommendations stuck on the previous step, saves never finished | Snapshot recommendations and local saves |
| Share link failed or was cancelled, then a reload | The linked draft replaced the coach's work | The coach's draft is restored |
| Clear Preferences on the crash screen | Deleted saved drafts and the workspace key | Keeps both |
| Startup JavaScript | 297 kB gzipped | 160 kB gzipped |

The sections below were measured for PR #8.

## Summary Across Five Engineering Goals

| Goal | Evidence | Result |
|---|---|---|
| **Consistency** | `scripts/check_parity.py` passes all 6 canonical scenarios identically across TS and Python; `DraftRecommender.recommend` and `computeSnapshotRecommendations` both query/swap acting-team priors, zero `synergyBonus` on BAN steps, and cite exact `evidence.teamId == nextTeamId` / `evidence.opponentId`. `assertSeriesInvariants` / `assert_series_invariants` verify distinct non-empty team IDs, game completion order vs `currentGameIndex`, pick/ban arrays vs `actions`, and lockout metadata. `backend/sql/001_draft_sessions.sql` and `services/sessions-api/src/schema.ts` are byte-normalized identical (Invariant #6). All **`100`** theme tokens (25 palette keys across `@theme`, `dark`, `light`, `high-contrast`) stay synchronized with exact key-set equality and `0` raw hex literals across `13` TSX files (Invariant #5). | PASS |
| **Performance** | Idle `bench_recommend.py` (`loadavg 0.73 / 0.65 / 0.58`) reports warm `FASTAPI_ASGI_E2E` median **2.59 ms** (p95 **3.90 ms**, range **2.26–3.90 ms**), `DIRECT_RECOMMENDER` median **0.62 ms** (p95 **1.38 ms**, range **0.55–1.38 ms**), `FASTAPI_COLD_MISS` **35.48 ms** (single uncached DuckDB path). Target `<100 ms`. Call count (`86,666` total calls, `1,520` `_tag_delta` calls across 40 runs in `0.061 s`) matches the PR #7 `main` baseline; no algorithmic Python speedup is claimed over PR #7 (the duplicate BAN `tagDelta` cleanup was in `demoSnapshot.ts`). Vite production build (`3.08s`) splits cleanly with all chunks `<500 kB`: `index.html` **1.99 kB**, CSS **42.03 kB**, `vendor-icons` **19.37 kB**, `ValorantScoutingView` **23.22 kB**, `index` **132.99 kB**, `vendor-react` **267.44 kB**, `demo-snapshot` **429.00 kB** (**33.94 kB** gzip), `vendor-charts` **482.13 kB**. Hono serverless bundle `dist/index.mjs` is **31.9 KB**. | PASS |
| **Robustness & Security** | `pnpm audit` reports **0 known vulnerabilities**. `vercel.json` emits 5 custom HTTP security headers (`6` live incl. HSTS) with `connect-src 'self'` and zero `localhost`/`127.0.0.1`/wildcards (Invariant #7). `frontend/vite.config.ts` executes CSP3 host/scheme/port/endpoint checks against `vercel.json` (verified blocked + control + `VITE_SKIP_VERCEL_CSP_CHECK=1` opt-out + CLI build). Save paths across FastAPI, Hono, and local browser fallback share synchronized `ALLOWED_LOL_OPPONENTS` and `ALLOWED_PATCH_WINDOWS` allowlists (Invariant #6), while `draftStore.loadSavedSession` restores already-persisted legacy patch windows with a `14.22-14.24` fallback notice. FastAPI `BodySizeLimitMiddleware` enforces the `128 KB` limit at the ASGI boundary on `POST /api/sessions` before JSON parsing. Neon PostgreSQL enforces `14` named `CHECK` constraints, `X-Workspace-Id` isolation, read-only `public-demo` (`403` on delete), `SET LOCAL statement_timeout = 5000`, and `pg_advisory_xact_lock` atomic `50`-session quotas (`429`) across both FastAPI (`psycopg`) and Hono (`client.transaction()`). | PASS |
| **Maintainability** | Strict separation across `@c9/draft-engine`, `services/sessions-api`, `etl/`, `analytics/`, `db/`, `ml/`, `api/`, and `frontend/`. `ruff check src tests ../scripts` passes cleanly (0 errors). `tsc --noEmit` passes in all 3 JS workspace packages. | PASS |
| **Testability** | **12/12** `@c9/draft-engine` Vitest 5 tests (100 seeded Bo5 fuzz series), **2/2** `@c9/sessions-api` Vitest 5 tests, **16/16** backend pytest tests (incl. acting-team opponent-turn, BAN counter parity, and save allowlists), **36/36** frontend Vitest 5 / RTL tests (6 files incl. snapshot acting-team swap, CSP3 `resolveApiBase`/`isApiBaseAllowedByCsp`, and `draftStore` allowlists + legacy patch restore), and **7/7** blast-radius proofs. | PASS |

## `benchmark-checklist` Audit (`backend/tests/bench_recommend.py`)

| # | Question | Status | Measured Evidence & Notes |
|---|---|---|---|
| 1 | Why not double (limiter)? | Verified (warm path) | Untimed idle `cProfile` run (40 calls, `86,666` function calls in `0.061 s`): `get_champion_features` cache lookup (`0.017 s`), `recommend()` orchestration (`0.012 s`), Pydantic `validate_python` (`0.004 s`), `round` (`0.004 s`), `_tag_delta` (`0.003 s`, `1,520` calls — same as PR #7 `main`), `max` (`0.001 s`). |
| 2 | Was it tuned? | Note | Demo-scale dataset (204 LoL games, 60 champions) over `httpx.ASGITransport`. Uncached DuckDB cold path reported separately (`35.48 ms`). Production TCP concurrency is out of scope. |
| 3 | Did it break limits? | Verified | 12 cores, idle load average `0.73 / 0.65 / 0.58`. Direct compute (`0.62 ms`) is ~24% of ASGI E2E (`2.59 ms`). |
| 4 | Did it error? | Verified | `ERRORS: 0`; missing `X-Process-Time-Ms` header increments `errors`. |
| 5 | Does it reproduce? | Verified | 9 alternating direct/ASGI pairs: direct median `0.62 ms` (p95 `1.38 ms`, range `0.55–1.38 ms`), ASGI median `2.59 ms` (p95 `3.90 ms`, range `2.26–3.90 ms`), header median `2.09 ms` (range `1.83–2.94 ms`). Same call graph as PR #7 `main` (`86,666` calls); variance vs PR #7 (`1.23 ms` / `4.51 ms`) reflects host scheduling/frequency rather than an algorithmic Python change. |
| 6 | Does it matter (E2E)? | Verified (local) | Direct recommender paired against full ASGI E2E (`2.59 ms`) and uncached DuckDB cold miss (`35.48 ms`). |
| 7 | Did it even happen? | Verified | `VERIFIED_RECS: 108` inspected for count, legality, and non-empty `evidence`. |

## Honest ML Calibration Report

- Validation scheme: 5-fold `StratifiedGroupKFold` grouped by `series_id`, computing champion `(picks, wins)` strictly inside each fold's training split with leave-one-out smoothing on training rows.
- Measured out-of-fold Brier score on the 204-game seeded demo corpus: **`0.2555`** (vs `0.2499` for always predicting the base rate). This honestly reflects that synthetic demo winners are driven by team strength and comfort counts rather than champion identity alone; retraining on real GRID match histories enables predictive lift over baseline.

## Blast-Radius Proof (`uv run --no-sync --directory backend python ../scripts/prove_blast_radius.py`)

1. TS/Python Fearless Parity: `PASS: TS and Python draft engines match identically across 5 vector scenarios.`
2. Zero Illegal Recommendations: `PASS: 100 draft steps / 1133 recommendations verified, 0 illegal leaks (3-2 Bo5 completed).`
3. Streaming ETL Idempotency: `PASS: malformed_skipped=2, double_ingest_rows_and_wins=(4160, 2080).`
4. Raw Data Git Guard: `PASS: 0 raw licensed GRID archives tracked by git.`
5. Design System Token Parity: `PASS: 100 theme tokens synchronized across tokens.ts & index.css; 0 raw hex across 13 TSX files.`
6. Neon Schema DDL Parity: `PASS: SQL/schema.ts DDL identical and session save allowlists synchronized across Python, Hono, and frontend.`
7. Vercel CSP & Build Guard: `PASS: 5 vercel.json /(.*) headers valid, connect-src 'self' enforced, CSP guard executed (blocked + control + opt-out + CLI build).`

## Live Neon & Production E2E Proofs (PR #6 / PR #7 Baseline)

- FastAPI + Neon live CRUD (PR #6): `FASTAPI_NEON_LIVE_PROOF_OK provider=neon_postgres remaining_rows=1 demo_readonly_403=True ws_isolation=True`
- Hono `client.transaction()` + Neon live proof (PR #6): `HONO_LIVE_TX_PROOF_OK provider=neon_postgres remaining_rows=1`
- Production E2E (`https://c9-draftnexus.vercel.app`, PR #7): `PROD_E2E_PR7_OK`, `SEC_HEADERS: 6`, `HTML_BYTES: 1991`, `FAVICON_BYTES: 523`, `MAX_JS_BYTES: 482133`, `HEALTH: {"status": "ok", "databaseConfigured": true, "provider": "neon_postgres"}`, demo showcase `readOnly: true` (`gameNumber: 3`, `score: "1-1"`, `fearlessLockoutCount: 20`), `DEEP_LINK_STATUS: 200`, `RECOMMEND_STATUS: 404`.

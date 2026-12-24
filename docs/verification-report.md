# Verification Report — C9 DraftNexus

Measured on branch `feat/security-and-hackathon-polish` prior to PR merge and Vercel production redeploy.

## Summary Across Five Engineering Goals

| Goal | Evidence | Result |
|---|---|---|
| **Consistency** | `scripts/check_parity.py` passes all 5 canonical scenarios identically across TS and Python; 60 distinct Riot champions (`Sivir` and `Thresh` replaced `CorkiBot` and `PoppySup`, zero stale references); `assertSeriesInvariants` / `assert_series_invariants` cross-check `gameNumber`, pick/ban arrays vs `actions`, incomplete `winnerTeamId`, and lockout metadata; `Snapshot Mode` matches backend synergy/counter scoring and explicitly flags `14.22-14.24` aggregates when another patch filter is selected. | PASS |
| **Performance** | `bench_recommend.py` reports warm `FASTAPI_ASGI_E2E` median **4.32 ms** (p95 7.48 ms, range 4.01–7.48 ms), `DIRECT_RECOMMENDER` median **1.18 ms**, `FASTAPI_COLD_MISS` **56.47 ms** (single uncached DuckDB path). Target `<100 ms`. Vite production build splits into 5 chunks, all `<500 KB` (`index`: **88.13 kB**, `vendor-icons`: **13.00 kB**, `vendor-react`: **263.53 kB**, `demo-snapshot`: **426.43 kB** / **33.13 kB** gzip, `vendor-charts`: **482.13 kB**), zero chunk warnings. | PASS |
| **Robustness & Security** | `pnpm audit` reports **0 known vulnerabilities** (resolved all 8 Dependabot alerts: `2 critical`, `1 high`, `5 moderate` via `vitest 5.1.2`, `jsdom 31.3.0`, `recharts 3.11.3`, `vite ^6.4.0`). `vercel.json` emits `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Content-Security-Policy`. CORS restricted to `GET/POST/OPTIONS`, `Content-Type`, `allow_credentials=False`. Streaming `.jsonl.zst` ETL skipped 2 malformed lines cleanly and preserved identical row/win sums `(4160, 2080)` on double ingest. React `ErrorBoundary` wraps root app. | PASS |
| **Maintainability** | Strict separation across `@c9/draft-engine`, `etl/`, `analytics/`, `ml/`, `api/`, and `frontend/`. `ruff check src tests ../scripts` passes cleanly (0 errors). `tsc --noEmit` passes in both JS packages. `comment-sicko` confirmed **0** comments, docstrings, or suppressions across all 25 touched polish files. | PASS |
| **Testability** | **12/12** `@c9/draft-engine` Vitest 5 tests (100 seeded Bo5 fuzz series), **12/12** backend pytest tests (including leak-free CV Brier test), **13/13** frontend Vitest 5 / RTL tests (zero jsdom stderr spam; covers `AI Step` rapid double-click, `Auto-Fill Game`, `Ctrl+Shift+Z`, roving `ArrowRight` tab focus, `?title=valorant`, Anti-Strat Playbook, `404/405/500`/HTML fallback vs `400/422` propagation), and **4/4** blast-radius proofs. | PASS |

## `benchmark-checklist` Audit (`backend/tests/bench_recommend.py`)

| # | Question | Status | Measured Evidence & Notes |
|---|---|---|---|
| 1 | Why not double (limiter)? | Verified (warm path) | Untimed `cProfile` run (40 calls, 86,666 function calls in 0.134 s): `get_champion_features` cache lookup (0.034 s), `recommend()` orchestration (0.027 s), Pydantic `validate_python` (0.010 s), `round` (0.008 s), `_tag_delta` (0.007 s). |
| 2 | Was it tuned? | Note | Demo-scale dataset (204 LoL games, 60 champions) over `httpx.ASGITransport`. Uncached DuckDB cold path reported separately (`56.47 ms`). Production TCP concurrency is out of scope. |
| 3 | Did it break limits? | Verified | 12 cores, load average `2.21 / 4.16 / 4.11`. Direct compute (`1.18 ms`) is ~27% of ASGI E2E (`4.32 ms`). |
| 4 | Did it error? | Verified | `ERRORS: 0`; missing `X-Process-Time-Ms` header increments `errors`. |
| 5 | Does it reproduce? | Verified | 9 alternating direct/ASGI pairs: direct median `1.18 ms` (p95 `2.36 ms`, range `1.12–2.36 ms`), ASGI median `4.32 ms` (p95 `7.48 ms`, range `4.01–7.48 ms`), header median `3.39 ms` (range `3.11–5.71 ms`). |
| 6 | Does it matter (E2E)? | Verified (local) | Direct recommender paired against full ASGI E2E (`4.32 ms`) and uncached DuckDB cold miss (`56.47 ms`). |
| 7 | Did it even happen? | Verified | `VERIFIED_RECS: 108` inspected for count, legality, and non-empty `evidence`. |

## Honest ML Calibration Report

- Validation scheme: 5-fold `StratifiedGroupKFold` grouped by `series_id`, computing champion `(picks, wins)` strictly inside each fold's training split with leave-one-out smoothing on training rows.
- Measured out-of-fold Brier score on the 204-game seeded demo corpus: **`0.2555`** (vs `0.2500` constant `p = 0.50` baseline). This honestly reflects that synthetic demo winners are driven by team strength and comfort counts rather than champion identity alone; retraining on real GRID match histories enables predictive lift over baseline.

## Blast-Radius Proof (`uv run --directory backend python ../scripts/prove_blast_radius.py`)

1. TS/Python Fearless Parity: `PASS: TS and Python draft engines match identically across 5 vector scenarios.`
2. Zero Illegal Recommendations: `PASS: 100 draft steps / 1133 recommendations verified, 0 illegal leaks (3-2 Bo5 completed).`
3. Streaming ETL Idempotency: `PASS: malformed_skipped=2, double_ingest_rows_and_wins=(4160, 2080).`
4. Raw Data Git Guard: `PASS: 0 raw licensed GRID archives tracked by git.`

## Audit Disposition

- **Fixed all 4 blocking defects from the polish `poteto-agent` audit**: `AI Step` stale `keepPreviousData` guard, leak-free `StratifiedGroupKFold` CV grouped by `series_id` (plus dead `self._champ_base_wr` removal), truthful `14.22-14.24` patch labels in `Snapshot Mode`, and roving `tabIndex` focus transfer on `ArrowLeft`/`ArrowRight`.
- **Fixed key non-blocking defects**: stricter keyboard shortcut guards (`!shiftKey`, `!altKey`, `activeTitle === "LOL"`, `isContentEditable`), `DraftMomentumChart` team swing label + `[5, 95]` domain + heuristic badge + safe tooltip formatter, `DraftBoard` role chips with `aria-label` and dashed/solid borders, `ValorantScoutingView` corrected Attack/Defense exploitation copy + `BOTH` halves wording + `opBuyRounds` + `pp` delta units + `aria-pressed` + keyboard-accessible table rows, `Content-Security-Policy` header in `vercel.json`, and tightened CORS in `app.py`.
- **Open cosmetic note**: Starlette emits one deprecation warning about `httpx` vs `httpx2` in `TestClient`.

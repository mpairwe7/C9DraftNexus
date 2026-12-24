# Verification Report — C9 DraftNexus

Measured on branch `feat/c9-draftnexus-system` after commit `fix: resolve audit P1/P2 defects, harden invariants, and add regression tests`.

## Summary Across Five Engineering Goals

| Goal | Evidence | Result |
|---|---|---|
| **Consistency** | `scripts/check_parity.py` passes all 5 canonical scenarios identically across TS and Python; `assertSeriesInvariants` / `assert_series_invariants` cross-check `gameNumber`, pick/ban arrays vs `actions`, incomplete `winnerTeamId`, and lockout metadata; `BAN` recommendations slice opponent's opposite side with `sampleSize == evidence.picks`. | PASS |
| **Performance** | `bench_recommend.py` reports warm `FASTAPI_ASGI_E2E` median **3.47 ms** (p95 3.88 ms, range 2.98–3.88 ms), `DIRECT_RECOMMENDER` median **1.13 ms**, `FASTAPI_COLD_MISS` **25.77 ms** (single uncached DuckDB path). Live `uvicorn` loopback `/api/draft/recommend` measured **4.72 ms** `X-Process-Time-Ms` (target `<100 ms`). Chunked `_bulk_upsert` cut ETL test runtime from 89.20 s to 2.12 s. | PASS |
| **Robustness** | Streaming `.jsonl.zst` ETL skipped 2 malformed lines cleanly and preserved identical row/win sums `(4160, 2080)` on double ingest; `AnalyticsStore` wraps DuckDB in `threading.Lock()` with bounded 128-entry LRU cache; sparse `99.99` patch returns finite bounded probabilities tagged `low`; frontend falls back to `Snapshot Mode` on network/5xx without masking 4xx errors. | PASS |
| **Maintainability** | Strict separation between `@c9/draft-engine`, `etl/`, `analytics/`, `ml/`, `api/`, and `frontend/`. `ruff check src tests ../scripts` passes cleanly (0 errors). `tsc --noEmit` passes in both `@c9/draft-engine` and `@c9/frontend`. `comment-sicko` cleanup removed 53 redundant comments/docstrings/suppressions and replaced untyped catalog dicts with `ChampionSpec` `TypedDict`. | PASS |
| **Testability** | **12/12** `@c9/draft-engine` Vitest tests (including 100 seeded Bo5 fuzz series), **11/11** backend pytest tests, **9/9** frontend Vitest/RTL tests, **4/4** executable blast-radius proofs (`100` draft steps / `1133` recommendations / `0` illegal leaks), and **8/8** live FastAPI HTTP 200 checks. | PASS |

## Live Loopback FastAPI Smoke Test (`uvicorn`, port 8011)

| Endpoint | Status | `X-Process-Time-Ms` |
|---|---|---|
| `GET /api/health` | 200 | 1.47 ms |
| `GET /api/teams` | 200 | 1.78 ms |
| `GET /api/demo/bootstrap` | 200 | 94.57 ms |
| `GET /api/scouting/lol?team_id=CLOUD9&opponent_id=TL` | 200 | 23.71 ms |
| `GET /api/scouting/valorant?team_id=CLOUD9&opponent_id=G2&map_name=Ascent` | 200 | 18.12 ms |
| `POST /api/draft/recommend` | 200 | 4.72 ms |
| `POST /api/draft/simulate` | 200 | 4.84 ms |
| `POST /api/export/brief` (`title="VALORANT"`, `valorantOpponentId="G2"`) | 200 | 22.76 ms |

## `benchmark-checklist` Audit (`backend/tests/bench_recommend.py`)

Claim tested: `/api/draft/recommend` responds well under 100 ms with 0 errors and legal evidence-backed outputs.

| # | Question | Status | Measured Evidence & Notes |
|---|---|---|---|
| 1 | Why not double (limiter)? | Verified (warm path) | Separate untimed `cProfile` run (40 calls, 86,666 function calls in 0.053 s) shows limiter is `recommend()` orchestration (0.013 s), `get_champion_features` cache lookup (0.007 s), Pydantic `validate_python` (0.004 s), `round` (0.004 s), and `_tag_delta` (0.004 s). |
| 2 | Was it tuned? | Note | Demo-scale dataset (204 LoL games, 60 champions) over `httpx.ASGITransport`. Cold uncached DuckDB path reported separately (`25.77 ms` single call). Production load with live TCP/concurrency is not benchmarked here. |
| 3 | Did it break limits? | Verified | 12 cores, load average `7.48 / 3.37 / 3.37`. Direct compute (1.13 ms) is ~33% of ASGI E2E (3.47 ms); remaining ~2.3 ms is Pydantic/JSON serialization and Starlette routing, well within single-core budget. |
| 4 | Did it error? | Verified | `ERRORS: 0`, missing `X-Process-Time-Ms` header now increments `errors` instead of defaulting to `"0"`. |
| 5 | Does it reproduce? | Verified | 9 alternating direct/ASGI pairs after warmup: direct median `1.13 ms` (p95 `1.16 ms`, range `0.63–1.16 ms`), ASGI median `3.47 ms` (p95 `3.88 ms`, range `2.98–3.88 ms`), header median `2.69 ms` (range `2.36–3.12 ms`). |
| 6 | Does it matter (E2E)? | Verified (local) | Direct recommender paired against full FastAPI ASGI path (`3.47 ms`), cold-miss DuckDB path (`25.77 ms`), and live `uvicorn` loopback (`4.72 ms`). |
| 7 | Did it even happen? | Verified | `VERIFIED_RECS: 108` (`9 × 2 × 6` recommendations inspected for count, legality, and non-empty `evidence`). |

Overall benchmark verdict for local demo target (`<100 ms`): **PASS** (with production-concurrency and large-corpus scaling explicitly marked out of scope).

## Blast-Radius Proof (`uv run --directory backend python ../scripts/prove_blast_radius.py`)

1. TS/Python Fearless Parity: `PASS: TS and Python draft engines match identically across 5 vector scenarios.`
2. Zero Illegal Recommendations: `PASS: 100 draft steps / 1133 recommendations verified, 0 illegal leaks (3-2 Bo5 completed).`
3. Streaming ETL Idempotency: `PASS: malformed_skipped=2, double_ingest_rows_and_wins=(4160, 2080).`
4. Raw Data Git Guard: `PASS: 0 raw licensed GRID archives tracked by git.`

## Audit Disposition (`comment-sicko` + `poteto-agent`)

- **Fixed all 7 P1 defects**: TanStack Query cache keys (`actionKey` + `blueTeamId`), `BAN` opposite-side slicing, aligned `sampleSize == evidence.picks` (no double counting) + `target_team_id` validation, `valorantOpponentId` forwarding on Brief Export (live + snapshot), full invariant cross-checks in TS & Python, DuckDB `threading.Lock()`, and bounded 128-entry LRU `_feature_cache`.
- **Fixed key P2/P3 defects**: `scikit-learn>=1.10.0` floor matching `alpha=1.0`, atomic `players` validation and list checks in `stream_ingest.py`, safe JSON/errors parsing in `grid_client.py`, removed constant `1.0` and always-0 columns in `_fit_win_model`, eliminated N+1 comp query in `valorant.py`, `propensity` uses `opp_picks`, frontend avoids masking 4xx errors as offline mode, `RecommendationsPanel` displays `All Games`, `DraftBoard` avoids `Game 6`, `FearlessVault` uses team `shortCode`, tab-gated queries + clipboard error/timer cleanup, `.gitignore` blocks `backend/data/raw/**`, `package.json` pins `node >=22.6.0`, CI runs `prove_blast_radius.py`.
- **Remaining documented minor items**:
  - `PoppySup` and `CorkiBot` remain distinct catalog IDs in the 60-champion demo fixture to preserve parity fixture compatibility (`shared/fixtures/fearless-bo5-vectors.json`).
  - `_fit_win_model` computes base champion win rates in-sample on the 204 demo games; cross-validated feature generation is recommended when training on production GRID corpora.
  - `ValorantScoutingView` uses a shared schematic SVG layout across all 7 maps.
  - Recharts emits `width(0)/height(0)` warnings under `jsdom` during RTL tests (cosmetic; no runtime failure).
  - Starlette logs a deprecation warning about `httpx` vs `httpx2` in `TestClient`.

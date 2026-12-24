# Architecture — C9 DraftNexus

C9 DraftNexus separates deterministic draft rules, GRID ingestion, analytical querying, recommendation scoring, and UI rendering so illegal Fearless states cannot occur and every displayed recommendation traces to exact sample counts.

## System Diagram

```mermaid
flowchart TD
    UI["Coach UI (React 19 + TS + Tailwind + Zustand + TanStack Query)"]
    Snap["Static Snapshot Fallback (demoSnapshot.json + TS scorer)"]
    API["FastAPI Layer (/api/* + X-Process-Time-Ms middleware)"]
    EngineTS["@c9/draft-engine (Pure TS state machine)"]
    EnginePY["draft_engine.py (Python semantic mirror)"]
    Rec["DraftRecommender (scikit-learn LogisticRegression + empirical Bayes)"]
    Store["AnalyticsStore (in-memory DuckDB + LRU cache + thread lock)"]
    Parquet["Precomputed Parquet Aggregates (backend/data/aggregates/*.parquet)"]
    ETL["Streaming ETL (.jsonl.zst via zstandard stream_reader)"]
    GRID["GRID GraphQL Client (Central Data + Series State)"]

    UI --> EngineTS
    UI --> API
    UI -. network/5xx fallback .-> Snap
    API --> EnginePY
    API --> Rec
    API --> Store
    Rec --> EnginePY
    Rec --> Store
    Store --> Parquet
    ETL --> Parquet
    GRID -. optional live API key .-> ETL
```

## Module Boundaries

- `packages/draft-engine` — Zero-dependency pure TypeScript 20-step Bo5 Fearless state machine (`createSeries`, `applyDraftAction`, `undoLastAction`, `swapCurrentGameSides`, `recordGameResultAndAdvance`, `assertSeriesInvariants`).
- `backend/src/c9_draftnexus/draft_engine.py` — Exact Python mirror verified against `shared/fixtures/fearless-bo5-vectors.json` via `scripts/check_parity.py`.
- `backend/src/c9_draftnexus/etl/` — `stream_ingest.py` streams `.jsonl.zst` through `zstandard.ZstdDecompressor().stream_reader`, skips and counts malformed lines without crashing, upserts idempotently via chunked `_bulk_upsert`, and writes ZSTD-compressed Parquet files. `grid_client.py` wraps GRID Central Data + Series State GraphQL with clean demo fallback when `C9_GRID_API_KEY` is absent.
- `backend/src/c9_draftnexus/analytics/` — `store.py` loads Parquet aggregates into an in-memory DuckDB connection guarded by a `threading.Lock()` and bounded 128-entry `OrderedDict` LRU cache keyed on valid teams. `valorant.py` builds map win-rate splits, Operator tendencies (buy rate, FK/FD, zone sightlines), and utility efficiency metrics.
- `backend/src/c9_draftnexus/ml/recommender.py` — Filters candidate champions strictly through `get_available_champions(state)`. Fits `LogisticRegression(alpha=1.0)` on `[win_rate_diff, game_progress]` for Blue-side win probability. Scores `BAN` recommendations against the opponent's opposite side (`opp_side`) and `PICK` recommendations against the picking team's side, reporting matching `sampleSize == evidence.picks` with Laplace/empirical-Bayes shrinkage (`prior_n=6, prior_p=0.5`).
- `frontend/` — React 19 tactical coach workstation (dark palette `#0B0F17` / `#111827` / `#00AEEF`). TanStack Query keys include full draft action sequences and `blueTeamId` to eliminate stale undo/swap caches. Falls back seamlessly to `demoSnapshot.ts` on network errors or 5xx responses while surfacing 4xx validation errors.

## Fearless Bo5 Rules Contract

1. **Schedule**: 20 actions per game: `6 bans (B,R,B,R,B,R) -> 6 picks (B,R,R,B,B,R) -> 4 bans (R,B,R,B) -> 4 picks (R,B,B,R)`.
2. **Mutual lockouts**: Any champion picked by either team in Games `1..k-1` is blocked from both picks and bans in Game `k+`. Champions that were only banned remain eligible.
3. **Side swaps**: `blueTeamId` and `redTeamId` swap per game independently of `teamAId` / `teamBId` series scores. Swaps mid-draft return `CANNOT_SWAP_IN_PROGRESS`.
4. **Completion**: First team to 3 wins completes the series; `getAvailableChampions` returns `[]` once a game reaches 20 actions or the series finishes.
5. **Invariants**: `assertSeriesInvariants` / `assert_series_invariants` verify sequential `gameNumber`, schedule adherence, exact equality between `actions` and `blueBans`/`redBans`/`bluePicks`/`redPicks`, null winners on incomplete games, and `fearlessLockouts` metadata fidelity.

## Scalability Path

- **Database**: Replace local Parquet loading with PostgreSQL (Neon/Supabase) + Redis cache for multi-region coach teams without changing FastAPI response contracts.
- **Live Series Updates**: Plug GRID Series Events WebSocket into the draft state sync path to call `applyDraftAction` / `recordGameResultAndAdvance` incrementally during live broadcasts.
- **Data Privacy**: `.gitignore` blocks `backend/data/raw/**` (except `.gitkeep`) and `backend/data/aggregates/*.duckdb`. CI and `scripts/prove_blast_radius.py` fail if raw licensed files are tracked in git.

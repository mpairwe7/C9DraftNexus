# Architecture — C9 DraftNexus

C9 DraftNexus separates deterministic draft/veto rules, GRID ingestion, analytical querying, Neon persistence, recommendation scoring, and UI rendering so illegal Fearless states cannot occur and every displayed recommendation traces to exact sample counts.

## System Diagram

```mermaid
flowchart TD
    UI["Coach UI (React 19 + TS + Tailwind v4 + Zustand + TanStack Query)"]
    Snap["Static Snapshot Fallback (demoSnapshot.json + TS scorer)"]
    Veto["VALORANT Bo3 Veto Engine (valorantVeto.ts)"]
    SessionsAPI["Vercel Hono Serverless API (services/sessions-api)"]
    Neon[("Neon PostgreSQL (draft_sessions + 14 CHECKs)")]
    API["FastAPI Layer (/api/* + BodySizeLimitMiddleware)"]
    EngineTS["@c9/draft-engine (Pure TS state machine)"]
    EnginePY["draft_engine.py (Python semantic mirror)"]
    Rec["DraftRecommender (scikit-learn LogisticRegression + empirical Bayes)"]
    Store["AnalyticsStore (in-memory DuckDB + LRU cache + thread lock)"]
    Parquet["Precomputed Parquet Aggregates (backend/data/aggregates/*.parquet)"]
    ETL["Streaming ETL (.jsonl.zst via zstandard stream_reader)"]
    GRID["GRID GraphQL Client (Central Data + Series State)"]

    UI --> EngineTS
    UI --> Veto
    UI --> SessionsAPI
    SessionsAPI --> Neon
    UI --> API
    UI -. API missing or down .-> Snap
    API --> EnginePY
    API --> Rec
    API --> Store
    API --> Neon
    Rec --> EnginePY
    Rec --> Store
    Store --> Parquet
    ETL --> Parquet
    GRID -. optional live API key .-> ETL
```

## Module Boundaries

- `packages/draft-engine` — Zero-dependency pure TypeScript 20-step Bo5 Fearless state machine (`createSeries`, `applyDraftAction`, `undoLastAction`, `swapCurrentGameSides`, `setFirstPickSide`, `recordGameResultAndAdvance`, `assertSeriesInvariants`). Under 2026 First Selection either side can pick first, and the side that picks first also bans first. A game stores this as `firstPickSide`. The field is left out when Blue picks first, so drafts saved before the rule stay valid and need no migration.
- `services/sessions-api` — Vercel Hono serverless API (`@neondatabase/serverless`) using atomic `client.transaction(...)` batches for `SET LOCAL statement_timeout = 5000`, `pg_advisory_xact_lock`, and conditional workspace-quota inserts (`50` max per `X-Workspace-Id`, `public-demo` read-only with `403` on delete). An optional `Idempotency-Key` becomes the row id, so retried saves are stored once. Lost connections and timeouts return `503`, which tells the client to save locally. Tests run the real SQL on PGlite. DDL in `src/schema.ts` is byte-normalized identical to `backend/sql/001_draft_sessions.sql` (Invariant #6).
- `backend/src/c9_draftnexus/draft_engine.py` — Exact Python mirror verified against `shared/fixtures/fearless-bo5-vectors.json` via `scripts/check_parity.py`.
- `backend/src/c9_draftnexus/db/neon.py` — `psycopg[binary]` Neon repository enforcing workspace isolation, strict lowercase UUIDs, `SET LOCAL statement_timeout = 5000` (PgBouncer-safe), advisory-locked quota checks, and Fearless invariant validation on read.
- `backend/src/c9_draftnexus/etl/` — `stream_ingest.py` streams `.jsonl.zst` through `zstandard.ZstdDecompressor().stream_reader`, skips and counts malformed lines without crashing, upserts idempotently via chunked `_bulk_upsert`, and writes ZSTD-compressed Parquet files. `grid_client.py` wraps GRID Central Data + Series State GraphQL with clean demo fallback when `C9_GRID_API_KEY` is absent.
- `backend/src/c9_draftnexus/analytics/` — `store.py` loads Parquet aggregates into an in-memory DuckDB connection guarded by a `threading.Lock()` and bounded 128-entry `OrderedDict` LRU cache keyed on valid teams. `valorant.py` builds map win-rate splits, Operator tendencies (buy rate, FK/FD, zone sightlines), and utility efficiency metrics.
- `backend/src/c9_draftnexus/ml/recommender.py` — Filters candidate champions strictly through `get_available_champions(state)`. Fits `LogisticRegression(alpha=1.0)` on `[win_rate_diff, game_progress]` for Blue-side win probability. Queries acting team vs acting opponent on every turn, scores `BAN` actions against the opponent's opposite side (`opp_side`) with ally-protection counter edges and `PICK` actions against the acting team's side, reporting matching `sampleSize == evidence.picks` and `teamId`/`opponentId` parity with Laplace/empirical-Bayes shrinkage (`prior_n=6`, shrinking `base_wr` toward `0.5` and `side_wr`/`opp_wr`/`team_wr` toward `base_wr`).
- `frontend/src/api/client.ts` — Calls the live API when it exists and the embedded snapshot otherwise. A missing route (`404`, `405`, or HTML) switches to the snapshot until the user retries. An outage pauses live calls for 30 seconds. The snapshot scores drafts with the coefficients exported from the fitted Python model, and Invariant #8 fails if the committed snapshot is stale or the two modes disagree on the default `14.22-14.24` window. The snapshot has no per-patch data, so a single-patch filter still uses the full window offline, and the recommendations panel marks this with `*`.
- `frontend/` — React 19 tactical coach workstation using a 3-layer Tailwind CSS v4 design token system (`dark`, `light`, `high-contrast`, `100` synchronized tokens across all `25` palette keys, `0` raw hex across `13` TSX files), allowlist-validated `loadSavedSession` and store setters, build-time `vercel.json` CSP `connect-src` guard (`src/api/config.ts` + `vite.config.ts`), Bo5 game history tabs, Fearless Comfort Pinch alerts, What-If counterfactual previews, interactive 7-map VALORANT Bo3 Veto (`src/api/valorantVeto.ts`), `SavedSessionsPanel` with `/?session=<uuid>` deep-links, `Copy Link`, and `Print / PDF`.

## Fearless Bo5 Rules Contract

1. **Schedule**: 20 actions per game: `6 bans (B,R,B,R,B,R) -> 6 picks (B,R,R,B,B,R) -> 4 bans (R,B,R,B) -> 4 picks (R,B,B,R)`. When `firstPickSide` is `RED`, every side in that order is mirrored. Win probability and the series simulator do not use pick order, because the source data has no Red-first drafts to learn from.
2. **Mutual lockouts**: Any champion picked by either team in Games `1..k-1` is blocked from both picks and bans in Game `k+`. Champions that were only banned remain eligible.
3. **Side swaps**: `blueTeamId` and `redTeamId` swap per game independently of `teamAId` / `teamBId` series scores. Swaps mid-draft return `CANNOT_SWAP_IN_PROGRESS`.
4. **Completion**: First team to 3 wins completes the series; `getAvailableChampions` returns `[]` once a game reaches 20 actions or the series finishes.
5. **Invariants**: `assertSeriesInvariants` / `assert_series_invariants` verify sequential `gameNumber`, non-empty distinct team IDs, game completion ordering matching `currentGameIndex`, schedule adherence, exact equality between `actions` and `blueBans`/`redBans`/`bluePicks`/`redPicks`, null winners on incomplete games, and `fearlessLockouts` metadata fidelity.

## Scalability & Security Path

- **Authentication & RLS**: Public hackathon demo scopes sessions by `X-Workspace-Id` (`localStorage["c9-dn-workspace-id"]`) alongside shared read-only `public-demo`. Private multi-team deployments should replace header scoping with authenticated sessions and PostgreSQL Row-Level Security (RLS).
- **Live Series Updates**: Plug GRID Series Events WebSocket into the draft state sync path to call `applyDraftAction` / `recordGameResultAndAdvance` incrementally during live broadcasts.
- **Data Privacy**: `.gitignore` blocks `backend/data/raw/**` (except `.gitkeep`), `backend/data/aggregates/*.duckdb`, `.env*` (except `.env.example`), and `.neon`. CI and `scripts/prove_blast_radius.py` fail if raw licensed files are tracked in git.

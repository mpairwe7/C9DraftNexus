# C9 DraftNexus

GRID-powered scouting and 20-step Bo5 Fearless draft workstation for Cloud9 League of Legends and VALORANT coaches.

- **Live Demo**: https://c9-draftnexus.vercel.app
- **Instant Demo (Game 3, 20 Fearless lockouts)**: https://c9-draftnexus.vercel.app/?demo=1
- **VALORANT Tactical View**: https://c9-draftnexus.vercel.app/?title=valorant

## Key Capabilities

- **Deterministic 20-step Bo5 Fearless Engine**: Pure zero-dependency TypeScript state machine (`packages/draft-engine`) mirrored in Python (`backend/src/c9_draftnexus/draft_engine.py`) with 60 distinct Riot champions and cross-language parity checked on every CI run.
- **Mutual Series Lockouts & Side Swaps**: Champions picked in Games 1..k-1 cannot be picked or banned in Game k+; banned-only champions stay eligible. Per-game Blue/Red side swaps track independently of series score.
- **2026 First Selection**: Side and pick order are separate choices. Turn on **Red Picks First** before the first ban, and the whole 20-step order, the recommendations, and the coach brief follow.
- **Evidence-First Recommendations & AI Sparring**: Strictly filtered through `get_available_champions`, opposite-side `BAN` slicing, matching `sampleSize == evidence.picks`, leave-one-out win-model training with 5-fold CV Brier score, **AI Step** & **Auto-Fill Game** sparring, **Win-Probability Momentum** timeline, and role coverage + composition tag strips.
- **Dual-Title VALORANT Scouting**: 7 map-specific tactical SVG floorplans, Operator tendencies (buy rate, FK/FD ratio, labeled zone sightline heatmap), utility efficiency vs league baseline, and an automated **Cloud9 Anti-Strat Playbook** citing exact `n`.
- **Streaming GRID `.jsonl.zst` ETL + DuckDB/Parquet**: `zstandard` streaming decompression, malformed-line resilience, idempotent chunked DuckDB upserts, and ZSTD-compressed Parquet aggregates. No `GRID_API_KEY` required for demos.
- **Zero-Vulnerability Stack & Snapshot Parity**: `pnpm audit` reports 0 known vulnerabilities (`vitest 5.1.2`, `jsdom 31.3.0`, `recharts 3.11.3`), split Vite bundles (`<500 KB` per chunk), Vercel HTTP security headers, React `ErrorBoundary`, keyboard shortcuts (`Ctrl/Cmd+Z`, `/`, `Esc`, `ArrowLeft`/`ArrowRight`), and full multi-opponent/multi-side offline `Snapshot Mode` parity.

## Repository Layout

```text
C9DraftNexus/
├── packages/draft-engine/      # Pure TS deterministic Bo5 Fearless state machine
├── services/sessions-api/      # Vercel Hono serverless API backed by Neon PostgreSQL
├── backend/                    # FastAPI, Python mirror, streaming ETL, DuckDB, scikit-learn
│   ├── sql/                    # Idempotent Neon PostgreSQL schema (001_draft_sessions.sql)
│   └── data/aggregates/        # Precomputed Parquet files (raw .jsonl.zst never committed)
├── frontend/                   # React 19 + Vite + Tailwind v4 + Zustand + TanStack Query + Recharts
├── shared/fixtures/            # Canonical TS/Python parity test vectors
├── scripts/                    # verify_all.sh, check_parity.py, prove_blast_radius.py
├── .idea/runConfigurations/    # Committed JetBrains WebStorm / PyCharm run configs
├── .junie/                     # Junie guidelines & workflow prompts
└── docs/                       # Architecture, AI workflow, and verification report
```

## Quickstart

### Prerequisites
- Node.js `>=22.6.0` (tested on `v26.15.1`) and `pnpm` `12.x`
- Python `>=3.12` (tested on `3.13.5`) and `uv`

### 1. Install Dependencies
```bash
pnpm install
uv sync --directory backend
```

### 2. Optional: Connect Neon PostgreSQL (Saved Bo5 Draft Sessions)
Draft recommendations and scouting run zero-config without any database. To enable persistent saved Bo5 draft sessions and coach notes within the same browser workspace via **Neon PostgreSQL** (copy/share `localStorage["c9-dn-workspace-id"]` if you want to access the same workspace on another browser):
```bash
# Link an existing Neon project (or provision via `vercel integration add neon` for Vercel-managed orgs)
neon link --project-id <YOUR_NEON_PROJECT_ID> --no-config -y
neon env pull -e DATABASE_URL -e DATABASE_URL_UNPOOLED --file .env
```
The FastAPI backend (`psycopg[binary]`) and Vercel Hono serverless service (`services/sessions-api`, `@neondatabase/serverless`) keep their DDL synchronized with [`backend/sql/001_draft_sessions.sql`](backend/sql/001_draft_sessions.sql) (enforced by `scripts/prove_blast_radius.py`) and lazily initialize the table if absent when `DATABASE_URL` is configured. Sessions are scoped per browser via the `X-Workspace-Id` header (`50` max per workspace, `128 KB` body limit) alongside a shared read-only `public-demo` showcase row, and gracefully fall back to browser `localStorage` when the database is unconfigured, down, or `/api/sessions` is unreachable. `POST /api/sessions` accepts an `Idempotency-Key` (lowercase UUID) that becomes the draft's id, so a repeated save is stored once. For private multi-team deployments, replace header-based workspace scoping with authenticated sessions and PostgreSQL Row-Level Security (RLS).

### 3. Optional: Regenerate Local Demo Archives & Parquet Aggregates
```bash
uv run --directory backend python -m c9_draftnexus.etl.cli --generate-demo
```

### 4. Run Backend & Frontend
```bash
# Terminal 1 — FastAPI backend (http://127.0.0.1:8000)
uv run --directory backend uvicorn c9_draftnexus.api.app:app --reload --host 127.0.0.1 --port 8000

# Terminal 2 — Vite Coach UI (http://127.0.0.1:5173)
pnpm --filter @c9/frontend dev
```

Or run the committed JetBrains configurations (`Backend FastAPI`, `Frontend Vite`, `ETL Ingest Sample`, `Tests Backend Pytest`, `Tests Frontend Vitest`).

### 5. Verify Everything
```bash
bash scripts/verify_all.sh
```
This runs every suite, the production build, and the 8 blast-radius proofs. To also run the Python session repository's SQL, set `C9_TEST_DATABASE_URL` to a disposable PostgreSQL database first. CI does this against PostgreSQL 17.

## Documentation

- [Devpost Submission Package](docs/devpost-submission.md)
- [Architecture](docs/architecture.md)
- [JetBrains & AI Workflow](docs/ai-workflow.md)
- [Verification Report](docs/verification-report.md)

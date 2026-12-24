# C9 DraftNexus

GRID-powered scouting and 20-step Bo5 Fearless draft workstation for Cloud9 League of Legends and VALORANT coaches.

- **Live Demo**: https://c9-draftnexus.vercel.app
- **Instant Demo (Game 3, 20 Fearless lockouts)**: https://c9-draftnexus.vercel.app/?demo=1
- **VALORANT Tactical View**: https://c9-draftnexus.vercel.app/?title=valorant

## Key Capabilities

- **Deterministic 20-step Bo5 Fearless Engine**: Pure zero-dependency TypeScript state machine (`packages/draft-engine`) mirrored in Python (`backend/src/c9_draftnexus/draft_engine.py`) with 60 distinct Riot champions and cross-language parity checked on every CI run.
- **Mutual Series Lockouts & Side Swaps**: Champions picked in Games 1..k-1 cannot be picked or banned in Game k+; banned-only champions stay eligible. Per-game Blue/Red side swaps track independently of series score.
- **Evidence-First Recommendations & AI Sparring**: Strictly filtered through `get_available_champions`, opposite-side `BAN` slicing, matching `sampleSize == evidence.picks`, leave-one-out win-model training with 5-fold CV Brier score, **AI Step** & **Auto-Fill Game** sparring, **Win-Probability Momentum** timeline, and role coverage + composition tag strips.
- **Dual-Title VALORANT Scouting**: 7 map-specific tactical SVG floorplans, Operator tendencies (buy rate, FK/FD ratio, labeled zone sightline heatmap), utility efficiency vs league baseline, and an automated **Cloud9 Anti-Strat Playbook** citing exact `n`.
- **Streaming GRID `.jsonl.zst` ETL + DuckDB/Parquet**: `zstandard` streaming decompression, malformed-line resilience, idempotent chunked DuckDB upserts, and ZSTD-compressed Parquet aggregates. No `GRID_API_KEY` required for demos.
- **Zero-Vulnerability Stack & Snapshot Parity**: `pnpm audit` reports 0 known vulnerabilities (`vitest 5.1.2`, `jsdom 31.3.0`, `recharts 3.11.3`), split Vite bundles (`<500 KB` per chunk), Vercel HTTP security headers, React `ErrorBoundary`, keyboard shortcuts (`Ctrl/Cmd+Z`, `/`, `Esc`, `ArrowLeft`/`ArrowRight`), and full multi-opponent/multi-side offline `Snapshot Mode` parity.

## Repository Layout

```text
C9DraftNexus/
├── packages/draft-engine/      # Pure TS deterministic Bo5 Fearless state machine
├── backend/                    # FastAPI, Python mirror, streaming ETL, DuckDB, scikit-learn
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

### 2. Optional: Regenerate Local Demo Archives & Parquet Aggregates
```bash
uv run --directory backend python -m c9_draftnexus.etl.cli --generate-demo
```

### 3. Run Backend & Frontend
```bash
# Terminal 1 — FastAPI backend (http://127.0.0.1:8000)
uv run --directory backend uvicorn c9_draftnexus.api.app:app --reload --host 127.0.0.1 --port 8000

# Terminal 2 — Vite Coach UI (http://127.0.0.1:5173)
pnpm --filter @c9/frontend dev
```

Or run the committed JetBrains configurations (`Backend FastAPI`, `Frontend Vite`, `ETL Ingest Sample`, `Tests Backend Pytest`, `Tests Frontend Vitest`).

### 4. Verify Everything
```bash
bash scripts/verify_all.sh
uv run --directory backend python ../scripts/prove_blast_radius.py
```

## Documentation

- [Devpost Submission Package](docs/devpost-submission.md)
- [Architecture](docs/architecture.md)
- [JetBrains & AI Workflow](docs/ai-workflow.md)
- [Verification Report](docs/verification-report.md)

# C9 DraftNexus Junie Guidelines

## Repository Layout
- `packages/draft-engine` — Pure TypeScript deterministic 20-step Bo5 Fearless state machine (zero runtime deps).
- `services/sessions-api` — Vercel Hono serverless API backed by Neon PostgreSQL (`@neondatabase/serverless`, atomic HTTP transactions, `X-Workspace-Id` isolation).
- `backend` — Python 3.12+ FastAPI service, semantic Python draft engine mirror, streaming `.jsonl.zst` GRID ETL, DuckDB/Parquet analytics store, Neon repository (`psycopg[binary]`), and scikit-learn recommender.
- `frontend` — React 19 + TypeScript + Vite + Tailwind CSS v4 + Zustand + TanStack Query + Recharts coach UI (`3`-layer design tokens, WCAG 2.2 AA).
- `shared/fixtures/fearless-bo5-vectors.json` — Canonical cross-language parity fixtures.

## Non-Negotiable Invariants
1. **Mutual Fearless lockouts**: Any champion *picked* by either team in Games 1..k-1 cannot be picked OR banned by either team in Game k+. Champions that were only *banned* remain eligible.
2. **20-step draft order**: `6 bans (B,R,B,R,B,R) -> 6 picks (B,R,R,B,B,R) -> 4 bans (R,B,R,B) -> 4 picks (R,B,B,R)`. When a game has `firstPickSide: "RED"` (2026 First Selection), every step switches side. A missing `firstPickSide` means Blue picks first.
3. **Side independence**: `blueTeamId` and `redTeamId` swap independently of `teamAId` / `teamBId` series scores.
4. **Evidence-first recommendations**: Every recommendation must come from `get_available_champions` and include `win_delta`, `comfort_hit`, `propensity`, `sample_size` (`n`), `confidence_tier`, and structured GRID filter evidence (`side`, `game_number`, `patch_window`, `team_id`).
5. **No raw licensed data**: Never commit files under `backend/data/raw/` other than `.gitkeep`. Only precomputed aggregates belong in `backend/data/aggregates/`. Never commit `.env`, `.env.local`, or `.neon`.
6. **Immutability & DDL/token parity**: Draft engine and VALORANT Bo3 veto transitions never mutate input state; `backend/sql/001_draft_sessions.sql` matches `services/sessions-api/src/schema.ts`, and `frontend/src/design/tokens.ts` matches `frontend/src/index.css` with 0 raw hex literals in TSX components.

## Standard Verification Commands
- Draft engine: `pnpm --filter @c9/draft-engine typecheck && pnpm --filter @c9/draft-engine test`
- Sessions API: `pnpm --filter @c9/sessions-api typecheck && pnpm --filter @c9/sessions-api build && pnpm --filter @c9/sessions-api test`
- Backend: `uv run --directory backend pytest -v && uv run --directory backend ruff check src tests ../scripts`
- Cross-language parity: `python3 scripts/check_parity.py`
- Blast-radius proofs (8 invariants): `uv run --directory backend python ../scripts/prove_blast_radius.py`
- Frontend: `pnpm --filter @c9/frontend typecheck && pnpm --filter @c9/frontend test && pnpm --filter @c9/frontend build`
- Full suite: `bash scripts/verify_all.sh` (offline Python rerun: add `--no-sync` to `uv run`)

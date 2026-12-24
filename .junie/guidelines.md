# C9 DraftNexus Junie Guidelines

## Repository Layout
- `packages/draft-engine` — Pure TypeScript deterministic 20-step Bo5 Fearless state machine (zero runtime deps).
- `backend` — Python 3.12+ FastAPI service, semantic Python draft engine mirror, streaming `.jsonl.zst` GRID ETL, DuckDB/Parquet analytics store, and calibrated scikit-learn recommender.
- `frontend` — React 19 + TypeScript + Vite + Tailwind CSS + Zustand + TanStack Query + Recharts coach UI.
- `shared/fixtures/fearless-bo5-vectors.json` — Canonical cross-language parity fixtures.

## Non-Negotiable Invariants
1. **Mutual Fearless lockouts**: Any champion *picked* by either team in Games 1..k-1 cannot be picked OR banned by either team in Game k+. Champions that were only *banned* remain eligible.
2. **20-step draft order**: `6 bans (B,R,B,R,B,R) -> 6 picks (B,R,R,B,B,R) -> 4 bans (R,B,R,B) -> 4 picks (R,B,B,R)`.
3. **Side independence**: `blueTeamId` and `redTeamId` swap independently of `teamAId` / `teamBId` series scores.
4. **Evidence-first recommendations**: Every recommendation must come from `get_available_champions` and include `win_delta`, `comfort_hit`, `propensity`, `sample_size` (`n`), `confidence_tier`, and structured GRID filter evidence (`side`, `game_number`, `patch_window`, `team_id`).
5. **No raw licensed data**: Never commit files under `backend/data/raw/` other than `.gitkeep`. Only precomputed aggregates belong in `backend/data/aggregates/`.
6. **Immutability**: Draft engine transitions return new states and never mutate input states.

## Standard Verification Commands
- Draft engine: `pnpm --filter @c9/draft-engine typecheck && pnpm --filter @c9/draft-engine test`
- Backend: `cd backend && uv run pytest -v && uv run ruff check src tests`
- Cross-language parity: `python3 scripts/check_parity.py`
- Frontend: `pnpm --filter @c9/frontend typecheck && pnpm --filter @c9/frontend test && pnpm --filter @c9/frontend build`
- Full suite: `bash scripts/verify_all.sh`

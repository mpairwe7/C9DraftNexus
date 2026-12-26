#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "==> 1/8 TypeScript draft engine typecheck & tests"
pnpm --filter @c9/draft-engine typecheck
pnpm --filter @c9/draft-engine test

echo "==> 2/8 Neon sessions API typecheck, build & tests"
pnpm --filter @c9/sessions-api typecheck
pnpm --filter @c9/sessions-api build
pnpm --filter @c9/sessions-api test

echo "==> 3/8 Python backend pytest"
uv run --directory backend pytest -v

echo "==> 4/8 Python backend ruff lint"
uv run --directory backend ruff check src tests ../scripts

echo "==> 5/8 Cross-language Fearless draft parity"
python3 scripts/check_parity.py

echo "==> 6/8 Recommender latency benchmark (<100 ms target)"
uv run --directory backend python tests/bench_recommend.py

echo "==> 7/8 Frontend typecheck, tests & production build"
pnpm --filter @c9/frontend typecheck
pnpm --filter @c9/frontend test
pnpm --filter @c9/frontend build

echo "==> 8/8 Raw licensed data git guard"
RAW_TRACKED="$(git ls-files backend/data/raw | grep -v '\.gitkeep$' || true)"
if [[ -n "$RAW_TRACKED" ]]; then
  echo "ERROR: Raw files tracked in git:"
  echo "$RAW_TRACKED"
  exit 1
fi
echo "PASS: Zero raw licensed GRID archives tracked in git."
echo "ALL CHECKS PASSED."

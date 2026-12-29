#!/usr/bin/env bash
# Runs every check. Independent checks run at the same time; the latency benchmark runs alone.
set -uo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
LOGS="$(mktemp -d)"
trap 'rm -rf "$LOGS"' EXIT
names=()
pids=()

check() {
  local name=$1
  shift
  (
    start=$SECONDS
    "$@" >"$LOGS/$name" 2>&1
    code=$?
    echo "$((SECONDS - start))s" >"$LOGS/$name.time"
    exit "$code"
  ) &
  names+=("$name")
  pids+=("$!")
}

js_package() {
  for script in typecheck "${@:2}"; do
    pnpm --filter "$1" "$script" || return 1
  done
}

raw_data_guard() {
  local tracked
  tracked="$(git ls-files backend/data/raw | grep -v '\.gitkeep$')"
  [[ -z "$tracked" ]] || { echo "Raw GRID files tracked in git: $tracked"; return 1; }
}

failed=0
report() {
  for i in "${!names[@]}"; do
    local name=${names[$i]} verdict=PASS
    if ! wait "${pids[$i]}"; then
      verdict=FAIL
      failed=1
    fi
    echo "$verdict  $name ($(cat "$LOGS/$name.time"))"
    if [[ $verdict == FAIL ]]; then
      tail -n 80 "$LOGS/$name"
    else
      grep -hE '^ +Tests |[0-9]+ passed|^VERDICT|INVARIANTS VERIFIED' "$LOGS/$name" | sed 's/^ */      /'
    fi
  done
  names=()
  pids=()
}

check draft-engine js_package @c9/draft-engine test
check sessions-api js_package @c9/sessions-api build test
check frontend-tests pnpm --filter @c9/frontend test
check frontend-build pnpm --filter @c9/frontend build
check backend-recommender uv run --directory backend pytest tests/test_recommender.py
check backend-api uv run --directory backend pytest tests/test_api.py tests/test_sessions_api.py tests/test_neon_repository_postgres.py
check backend-other uv run --directory backend pytest --ignore=tests/test_recommender.py \
  --ignore=tests/test_api.py --ignore=tests/test_sessions_api.py --ignore=tests/test_neon_repository_postgres.py
check backend-lint uv run --directory backend ruff check src tests ../scripts
check invariants uv run --directory backend python ../scripts/prove_blast_radius.py
check raw-data-guard raw_data_guard
report

check recommender-latency uv run --directory backend python tests/bench_recommend.py
report

[[ $failed == 0 ]] && echo "ALL CHECKS PASSED."
exit "$failed"

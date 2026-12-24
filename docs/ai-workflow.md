# JetBrains & AI-Assisted Workflow

C9 DraftNexus ships committed JetBrains run configurations and Junie guidelines tailored for WebStorm and PyCharm workflows in the Cloud9 x JetBrains hackathon format.

## Committed Run Configurations (`.idea/runConfigurations/`)

| File | Purpose | Command |
|---|---|---|
| `Backend_FastAPI.xml` | Start FastAPI dev server with reload | `uv run uvicorn c9_draftnexus.api.app:app --reload --host 127.0.0.1 --port 8000` |
| `Frontend_Vite.xml` | Start Vite frontend dev server (proxies `/api`) | `pnpm --filter @c9/frontend dev` |
| `ETL_Ingest_Sample.xml` | Generate local demo `.jsonl.zst` and rebuild Parquet aggregates | `uv run python -m c9_draftnexus.etl.cli --generate-demo` |
| `Tests_Backend_Pytest.xml` | Run backend pytest suite | `uv run pytest -v` |
| `Tests_Frontend_Vitest.xml` | Run TypeScript draft engine + frontend Vitest suites | `pnpm test:ts` |

## Committed Junie Context (`.junie/`)

- `.junie/guidelines.md` — Repository layout, the 6 non-negotiable Fearless and data-handling invariants, and standard verification commands.
- `.junie/workflow-prompts.md` — Reusable prompts for Junie and JetBrains Air covering:
  1. Fearless state machine verification in WebStorm against `shared/fixtures/fearless-bo5-vectors.json`.
  2. Streaming `.jsonl.zst` ETL hardening in PyCharm.
  3. Evidence-first recommendation auditing and latency verification in PyCharm / Air.
  4. Dual-title VALORANT scouting schema extensions across backend Pydantic models, frontend TS types, and `demoSnapshot.json`.

## Engineering Workflow Used to Build This Repo

1. **Phased implementation**: Pure TS engine -> Python mirror + streaming ETL + DuckDB -> ML recommender + FastAPI -> React 19 UI -> CI + verification + docs.
2. **Cross-language parity check**: Every change to draft rules runs `scripts/check_parity.py` to confirm identical traces and error codes in Node and Python.
3. **Comment & type-safety review**: A dedicated `comment-sicko` pass removed 53 redundant comments, docstrings, and suppressions, replacing untyped `dict[str, object]` catalog lookups with `ChampionSpec` `TypedDict` and explicit role/side parsers.
4. **Independent audit**: A read-only `poteto-agent` audit uncovered 7 P1 issues (query cache keys, BAN opposite-side slicing, evidence double-counting, VALORANT export opponent forwarding, invariant summary cross-checks, DuckDB thread lock, bounded LRU cache). Every P1 was fixed and pinned by regression tests.

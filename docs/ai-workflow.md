# JetBrains & AI-Assisted Workflow

C9 DraftNexus ships 7 committed JetBrains run configurations and Junie guidelines tailored for WebStorm and PyCharm workflows in the Cloud9 x JetBrains hackathon format.

## Committed Run Configurations (`.idea/runConfigurations/`)

| File | Purpose | Command |
|---|---|---|
| `Backend_FastAPI.xml` | Start FastAPI dev server with reload | `uv run uvicorn c9_draftnexus.api.app:app --reload --host 127.0.0.1 --port 8000` |
| `Frontend_Vite.xml` | Start Vite frontend dev server (proxies `/api`) | `pnpm --filter @c9/frontend dev` |
| `ETL_Ingest_Sample.xml` | Generate local demo `.jsonl.zst` and rebuild Parquet aggregates | `uv run python -m c9_draftnexus.etl.cli --generate-demo` |
| `Tests_Backend_Pytest.xml` | Run backend pytest suite | `uv run pytest -v` |
| `Tests_Frontend_Vitest.xml` | Run TypeScript workspace Vitest suites | `pnpm test:ts` |
| `Tests_Sessions_API.xml` | Typecheck, bundle, and test Hono Neon sessions service | `pnpm --filter @c9/sessions-api typecheck && pnpm --filter @c9/sessions-api build && pnpm --filter @c9/sessions-api test` |
| `Verify_All.xml` | Run all 8 CI verification steps plus 7 blast-radius proofs | `bash scripts/verify_all.sh && uv run --directory backend python ../scripts/prove_blast_radius.py` |

## Committed Junie Context (`.junie/`)

- `.junie/guidelines.md` — Repository layout, the 6 non-negotiable Fearless, security, and DDL/token parity invariants, and standard verification commands.
- `.junie/workflow-prompts.md` — 6 reusable prompts for Junie and JetBrains Air covering:
  1. Fearless state machine and completion-order verification in WebStorm.
  2. Streaming `.jsonl.zst` ETL hardening in PyCharm.
  3. Evidence-first recommendation auditing and latency verification in PyCharm / Air.
  4. Neon sessions DDL parity, atomic transactions, and workspace isolation audit.
  5. Design-system token parity (`100` tokens across all `25` palette keys, `0` raw hex) and WCAG 2.2 AA review.
  6. Dual-title VALORANT Bo3 veto and scouting schema extensions.

## Engineering Workflow Used to Build This Repo

1. **Phased implementation**: Pure TS engine -> Python mirror + streaming ETL + DuckDB -> ML recommender + FastAPI -> React 19 UI -> 3-layer WCAG 2.2 AA design system -> Neon PostgreSQL dual-runtime persistence -> Hackathon-winning LoL/VALORANT enhancements.
2. **Cross-language & schema parity**: Every change runs `scripts/check_parity.py` and `scripts/prove_blast_radius.py` (7 invariants across TS/Python draft rules, 100-step recommendation legality & acting-team evidence parity, streaming ETL idempotency, raw data git guard, 100 design tokens, Neon DDL parity, and Vercel CSP + Vite build guard).
3. **Comment & type-safety review**: Dedicated `comment-sicko` passes eliminate noisy comments, suppressions, dead code, and workaround patterns across every PR.
4. **Independent audits & PR review**: Fresh `poteto-agent` audits and CodeRabbit PR reviews catch subtle security, concurrency, contract-parity, and UX issues before merge (14 findings resolved on PR #6, full audit coverage on PR #7, and all 4 pre-existing non-blocking gaps closed on PR #8).

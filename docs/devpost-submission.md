# Devpost Submission Package — C9 DraftNexus

## Live Links
- **Production App**: https://c9-draftnexus.vercel.app
- **Instant Demo Link (Game 3, 20 Fearless lockouts preloaded)**: https://c9-draftnexus.vercel.app/?demo=1
- **VALORANT Tactical Scouting**: https://c9-draftnexus.vercel.app/?title=valorant
- **Source Repository**: https://github.com/mpairwe7/C9DraftNexus

## 60-Second Judge Demo Script
1. Open [https://c9-draftnexus.vercel.app/?demo=1](https://c9-draftnexus.vercel.app/?demo=1) — no API key or login required. Cloud9 1–1 Team Liquid loads at Game 3 with 20 champions mutually locked from Games 1–2.
2. Click **Azir** in the Champion Pool to verify deterministic Fearless enforcement (`CHAMPION_FEARLESS_LOCKED`, inline alert, zero state mutation).
3. Click **Evidence** on the top Ban recommendation to inspect exact GRID-schema sample count (`n`), opposite-side filtering, synergy/counter deltas, and confidence tier.
4. Click **AI Step** twice, then **Auto-Fill Game** to watch the **Win-Probability Momentum** curve update turn-by-turn and complete the 20-step draft.
5. Click **Cloud9 Wins Game 3** to advance into Game 4 with 30 Fearless lockouts and updated Bo5 role-pool stress gauges.
6. Switch to **VALORANT** (or press `ArrowRight` on the tab bar), click through **Haven** (3-site) and **Bind** (teleporters), review the **Cloud9 Anti-Strat Playbook**, and click **Export Brief** for a ready-to-paste Markdown/JSON scouting brief.

## Inspiration
Full Bo5 Fearless Draft transforms pro League of Legends preparation: coaches can no longer rely on a 12-champion pool across a five-game series. Scouting tools must prove legality deterministically, quantify comfort-pool depletion, cite exact sample sizes on every recommendation, and remain usable during live stage prep without external API failures.

## What It Does
- **Pure Deterministic Bo5 Fearless Engine**: Zero-dependency TypeScript state machine (`@c9/draft-engine`) mirrored semantically in Python (`draft_engine.py`), verified by shared cross-language vectors and 100-series seeded fuzz tests.
- **Evidence-First Draft Recommender & Sparring**: Strictly filters legal candidates, scores `BAN` actions against the opponent's opposite side, matches `sampleSize == evidence.picks`, tags confidence tiers via empirical-Bayes shrinkage, and reports honest leak-free 5-fold `StratifiedGroupKFold` (grouped by `series_id`) Brier evaluation (`0.2555` vs `0.2500` coin-flip baseline on the 204-game synthetic demo corpus — ready to calibrate on real GRID match histories).
- **Dual-Title VALORANT Scouting**: 7 distinct map floorplan schematics (`Ascent`, `Bind`, `Haven`, `Lotus`, `Sunset`, `Abyss`, `Pearl`), Operator sightline heatmaps, utility efficiency deltas vs league baseline, and an automated **Cloud9 Anti-Strat Playbook**.
- **Zero-Friction Streaming ETL & Snapshot Fallback**: Constant-format `.jsonl.zst` streaming decompression via `zstandard`, idempotent chunked DuckDB upserts, ZSTD-compressed Parquet aggregates, and automatic client-side `Snapshot Mode` parity when no backend is reachable.

## How We Built It
- **Frontend**: React 19, TypeScript, Vite 6.4, Tailwind CSS v4, Zustand 5, TanStack Query 5, Recharts 3.11, Lucide icons, split bundles (entry chunk `~70 KB`, zero `>500 KB` warnings).
- **Backend**: Python 3.13, FastAPI, DuckDB 2.0 (`threading.Lock()` + 128-entry LRU cache), `scikit-learn 1.10` (`LogisticRegression(alpha=1.0)` with leave-one-out champion priors + 5-fold CV Brier score), `zstandard`, Pydantic v2.
- **Security & CI**: `pnpm audit` reports 0 vulnerabilities (upgraded `vitest 5.1.2`, `jsdom 31.3.0`, `recharts 3.11.3`), HTTP security headers configured in `vercel.json`, React `ErrorBoundary`, and GitHub Actions CI running typechecks, unit/fuzz tests, `ruff`, TS/Python parity, 100-step blast-radius proofs, and raw GRID data git guards.

## JetBrains & Junie Bonus Category Story
- Committed `.idea/runConfigurations/` (`Backend_FastAPI.xml`, `Frontend_Vite.xml`, `ETL_Ingest_Sample.xml`, `Tests_Backend_Pytest.xml`, `Tests_Frontend_Vitest.xml`) for one-click launch in WebStorm and PyCharm.
- Committed `.junie/guidelines.md` encoding the 6 non-negotiable Fearless and data-handling invariants plus `.junie/workflow-prompts.md` for repeatable verification workflows across both IDEs.
- See [docs/ai-workflow.md](ai-workflow.md) for the full review, refactor, and audit trail.

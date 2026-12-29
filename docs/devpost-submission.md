# Devpost Submission Package — C9 DraftNexus

## Live Links
- **Production App**: https://c9-draftnexus.vercel.app
- **Instant Demo Link (Game 3, 20 Fearless lockouts preloaded)**: https://c9-draftnexus.vercel.app/?demo=1
- **Shared Neon Showcase Deep-Link (read-only DB session)**: https://c9-draftnexus.vercel.app/?session=00000000-0000-4000-8000-00000000c901
- **VALORANT Tactical Scouting & Bo3 Veto**: https://c9-draftnexus.vercel.app/?title=valorant
- **Source Repository**: https://github.com/mpairwe7/C9DraftNexus

## 60-Second Judge Demo Script
1. Open [https://c9-draftnexus.vercel.app/?session=00000000-0000-4000-8000-00000000c901](https://c9-draftnexus.vercel.app/?session=00000000-0000-4000-8000-00000000c901) — loads the live **Neon PostgreSQL** read-only showcase (Cloud9 1–1 Team Liquid, Game 3, 20 Fearless lockouts) with zero API key or login. Or use `/?demo=1` for instant client-side load.
2. Click **G1 · CLOUD9 W** and **G2 · TL W** in the **Series Game History** bar to inspect completed picks/bans and locked pools, then click **Return to Live Game 3**.
3. Click **Azir** in the Champion Pool to verify deterministic Fearless enforcement (`CHAMPION_FEARLESS_LOCKED`, inline alert, zero state mutation).
4. Review the inline **What-if** counterfactual win-probability shift and role-fill note on the top recommendation, click **Evidence** for exact `n` and opposite-side filters, and use **Fearless Comfort Pinch** one-click actions in Opponent Scouting.
5. Click **AI Step** twice, then **Auto-Fill Game** to watch the **Win-Probability Momentum** curve update and complete the 20-step draft; save your own draft to your browser-scoped Neon workspace or click **Copy Link** on the shared showcase.
6. Switch to **VALORANT** (or press `ArrowRight` on the tab bar), step through the 7-map **Bo3 Map Veto Simulator** (`AI Veto Step`, `Undo Veto`, `Reset Veto`), inspect **Haven** (3-site) and **Bind** (teleporters), click **Export Brief** (includes the Bo3 veto sequence & side calls), and click **Print / PDF**.

## Inspiration
Full Bo5 Fearless Draft transforms pro League of Legends preparation: coaches can no longer rely on a 12-champion pool across a five-game series. Scouting tools must prove legality deterministically, quantify comfort-pool depletion, show counterfactual draft impact, cite exact sample sizes on every recommendation, and remain usable during live stage prep without external API failures.

## What It Does
- **Pure Deterministic Bo5 Fearless Engine**: Zero-dependency TypeScript state machine (`@c9/draft-engine`) mirrored semantically in Python (`draft_engine.py`), verified by shared cross-language vectors and 100-series seeded fuzz tests.
- **Bo5 Series History & Comfort-Pinch Scouting**: Switch across Games 1..5 to audit prior drafts while locking out mutations across sibling panels and keyboard undo; **Fearless Comfort Pinch** filters legal targets via `getAvailableChampions` and offers one-click remaining picks/bans.
- **Evidence-First Recommender & What-If Previews**: Strictly filters legal candidates, scores `BAN` actions against the opponent's opposite side, matches `sampleSize == evidence.picks`, shows stale-guarded offline `14.22-14.24` win-model counterfactuals on PICK steps and opponent presence / team comfort overlap on BAN steps, and reports honest leak-free 5-fold `StratifiedGroupKFold` (grouped by `series_id`) Brier evaluation (`0.2555` vs `0.2499` base-rate baseline, which the UI states next to the estimate on the 204-game synthetic demo corpus).
- **Dual-Title VALORANT Scouting & 7-Map Bo3 Veto Simulator**: 7 distinct map floorplan schematics (`Ascent`, `Bind`, `Haven`, `Lotus`, `Sunset`, `Abyss`, `Pearl`), Operator sightline heatmaps, utility efficiency deltas vs league baseline, **Cloud9 Anti-Strat Playbook**, and an interactive 7-step VCT Bo3 map veto simulator with auto-decider, undo, VCT side-choice ownership labels, live announcements, and brief export.
- **Neon PostgreSQL Saved Drafts & Deep-Links**: Persistent Bo5 sessions and coach notes backed by Neon (`psycopg[binary]` in FastAPI + atomic `client.transaction()` Hono serverless API on Vercel) with `X-Workspace-Id` browser isolation, read-only `public-demo` showcase (`403` on delete), `/?session=<uuid>` deep-links, offline `localStorage` fallback (25-item cap, no silent eviction), and `Print / PDF` export.
- **3-Layer WCAG 2.2 AA Design System**: Synchronized `dark`, `light`, and `high-contrast` themes (`100` tokens verified across all `25` keys in `tokens.ts` and `index.css`, `0` raw hex literals in `13` TSX files), `Comfortable`/`Compact` density, mobile bottom quick-nav, and `44px` coarse-pointer targets.

## How We Built It
- **Frontend**: React 19, TypeScript, Vite 6.4, Tailwind CSS v4, Zustand 5, TanStack Query 5, Recharts 3.11, Lucide icons, split bundles (entry chunk `132.99 kB`, largest chunk `482.13 kB`, zero `>500 kB` warnings).
- **Serverless & Persistence**: Vercel Hono service (`services/sessions-api`, `@neondatabase/serverless`, `esbuild` `31.9 KB` bundle) + Neon PostgreSQL (`14` named `CHECK` constraints, DDL parity enforced in CI).
- **Backend**: Python 3.13, FastAPI, DuckDB (`threading.Lock()` + 128-entry LRU cache), `scikit-learn` (`LogisticRegression(alpha=1.0)` + 5-fold CV Brier score), `psycopg[binary]`, `zstandard`, Pydantic v2, streaming ASGI `128 KB` body cap on `POST /api/sessions`.
- **Security & CI**: `pnpm audit` reports `0` known vulnerabilities, HTTP security headers with `connect-src 'self'` in `vercel.json`, build-time `VITE_API_BASE_URL` CSP guard in `frontend/vite.config.ts`, allowlist validation in `draftStore.ts`, React `ErrorBoundary`, OpenGraph/Twitter metadata + custom SVG favicon, and GitHub Actions CI running typechecks, unit/fuzz tests, `ruff`, TS/Python parity, 8 blast-radius invariants, and raw GRID data git guards.

## JetBrains & Junie Bonus Category Story
- **7 committed `.idea/runConfigurations/`**: `Backend_FastAPI.xml`, `Frontend_Vite.xml`, `ETL_Ingest_Sample.xml`, `Tests_Backend_Pytest.xml`, `Tests_Frontend_Vitest.xml`, `Tests_Sessions_API.xml`, and `Verify_All.xml` for one-click launch in WebStorm and PyCharm.
- Committed `.junie/guidelines.md` encoding the 6 non-negotiable Fearless, security, and parity invariants plus `.junie/workflow-prompts.md` covering 6 repeatable IDE verification prompts.
- See [docs/ai-workflow.md](ai-workflow.md) for the full review, refactor, and audit trail.

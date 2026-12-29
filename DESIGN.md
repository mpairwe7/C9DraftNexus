# C9 DraftNexus Design System

A high-stakes, **Operate-mode** esports drafting and tactical scouting design system built on **Tailwind CSS v4** CSS-first tokens, **WCAG 2.2 AA/AAA** contrast discipline, container-query responsiveness, and resilient operational state recovery.

## 1. Three-Layer Token Architecture

1. **Primitive & Theme Layer** ([tokens.ts](frontend/src/design/tokens.ts), [index.css](frontend/src/index.css)):
   - Runtime-switchable semantic tokens bound via `:root[data-theme="dark" | "light" | "high-contrast"]`.
   - Zero hardcoded hex literals inside `.tsx` components or `App.tsx` (enforced by automated test in [designSystem.test.tsx](frontend/src/tests/designSystem.test.tsx)).
   - Chart and SVG visualizations consume `useThemePalette()` so Recharts grids, axes, tooltips, and VALORANT map floorplans stay harmonized across all three themes.
2. **Semantic Layer**:
   - Surfaces: `canvas`, `panel`, `elevated`.
   - Borders: `line` (subtle dividers) and `line-strong` (`≥ 3:1` UI component boundary contrast, WCAG 2.2 SC 1.4.11).
   - Text: `ink`, `ink-muted`, `ink-subtle`.
   - Roles & States: `c9`, `c9-action`, `c9-action-hover`, `on-c9`, `red-side`, `red-action`, `red-action-hover`, `on-red`, `positive`, `warn`.
3. **Component Layer** (`@layer components` in `index.css`):
   - `.ds-panel`, `.ds-btn`, `.ds-btn-primary`, `.ds-btn-danger`, `.ds-btn-subtle`, `.ds-icon-btn`, `.ds-control`, `.skip-link`, `.cv-auto`.

## 2. Verified Contrast Matrix (WCAG 2.2)

Verified mathematically by [designSystem.test.tsx](frontend/src/tests/designSystem.test.tsx):

| Token Pair | Target | Tactical Dark | Stage Light | High Contrast |
| --- | --- | --- | --- | --- |
| `ink` on `canvas` | `>= 7.0:1` (AAA) | `17.20:1` | `16.48:1` | `20.16:1` |
| `ink` on `panel` | `>= 7.0:1` (AAA) | `15.91:1` | `17.85:1` | `18.89:1` |
| `ink-muted` on `panel` | `>= 4.5:1` (AA) | `8.80:1` | `10.35:1` | `14.17:1` |
| `ink-subtle` on `panel` | `>= 4.5:1` (AA) | `6.66:1` | `7.58:1` | `11.01:1` |
| `ink-subtle` on `elevated` | `>= 4.5:1` (AA) | `5.99:1` | `6.50:1` | `9.63:1` |
| `on-c9` on `c9-action` | `>= 4.5:1` (AA) | `7.44:1` | `5.93:1` | `9.80:1` |
| `on-red` on `red-action` | `>= 4.5:1` (AA) | `5.22:1` | `6.29:1` | `4.99:1` |
| `positive` on `panel` | `>= 4.5:1` (AA) | `9.23:1` | `7.68:1` | `10.84:1` |
| `warn` on `panel` | `>= 4.5:1` (AA) | `10.63:1` | `8.67:1` | `14.33:1` |
| `c9` on `20%` badge blend | `>= 4.5:1` (AA) | `5.62:1` | `5.47:1` | `8.23:1` |
| `red-side` on `20%` badge blend | `>= 4.5:1` (AA) | `4.85:1` | `5.56:1` | `6.75:1` |
| `line-strong` on `panel` | `>= 3.0:1` (SC 1.4.11) | `3.63:1` | `4.19:1` | `5.01:1` |
| `line-strong` on `elevated` | `>= 3.0:1` (SC 1.4.11) | `3.27:1` | `3.60:1` | `4.38:1` |

## 3. Target Sizing, Focus & Platform Modes

- **WCAG 2.2 SC 2.5.8 Target Size**: Icon buttons enforce `min-width`/`min-height: max(28px, var(--control-min-h))`.
- **Touch Adaptation (`@media (pointer: coarse)`)**: Overrides `--control-min-h` to `2.75rem` (`44px`) even in compact mode.
- **WCAG 2.2 SC 2.4.11 Focus Not Obscured**: `scroll-padding-top: var(--scroll-offset)` (`calc(8.5rem + env(safe-area-inset-top))` below `768px` / `calc(6rem + env(safe-area-inset-top))` at `768px+`, dynamically updated via `ResizeObserver`) and `scroll-padding-bottom: calc(4.5rem + env(safe-area-inset-bottom))` keep focused elements clear of sticky header and mobile bottom navigation.
- **Reduced Motion**: Stops infinite decorative loops (`.animate-pulse`, `.animate-spin`) and snaps bar width transitions without blanket-killing meaningful hover/focus color feedback.
- **Forced Colors Mode**: Preserves `1px solid CanvasText` structural borders and `2px solid Highlight` selected/active outlines under Windows High Contrast.
- **Print Mode**: Hides navigation/controls (`[data-print="hide"]`), disables sticky positioning/shadows, and applies high-contrast black-on-white panel boundaries.

## 4. Typography & Density

- Primary UI stack: `"Inter", ui-sans-serif, system-ui, ...`; data codes/keys: `ui-monospace, SFMono-Regular, ...`.
- Fixed `rem` scale tuned for dense coaching workflows with `tabular-nums` across scores, odds, sample sizes (`n`), latencies, and win deltas.
- Two user-selectable density modes persisted in `localStorage`: **Comfortable** (`32px` controls, `16px` padding) and **Compact** (`28px` controls, `12px` padding).

## 5. Responsive & Mobile Architecture

- **Safe-area insets**: `viewport-fit=cover` with `env(safe-area-inset-top)` on header and `max(0.5rem, env(safe-area-inset-bottom))` on the mobile bottom nav.
- **Container queries**: Core panels (`DraftBoard`, `ChampionPoolGrid`, `RecommendationsPanel`, `ScoutingMatrix`, `SeriesSimulator`, `ValorantScoutingView`) declare `@container` so grids adapt to parent width.
- **Mobile-first ordering**: Below `xl`, **Recommendations** surface immediately beneath **DraftBoard**, and a sticky thumb-zone bottom bar switches between `All`, `Draft`, `Pool`, `Scout`, and `Vault`.
- **Responsive tables**: Sticky leading entity column, sr-only `<caption>`, `<th scope="col">`, color-blind safe markers (`▲` / `●` / `▼`), and subtle horizontal scroll hint on narrow screens.

## 6. High-Stakes Operational Safety & Recovery

- **2-step Armed Reset**: When draft progress exists, `Reset` arms `"Confirm Reset"` for 4 seconds (auto-disarms or cancels on `Esc`).
- **1-click Undo Recovery Banner**: Destructive/batch transitions (`Reset`, `Opponent switch`, `Auto-Fill Game`, `Instant Demo`, `Game N result`) capture a pre-change `recoverySnapshot` (including `patchWindow`) for instant rollback; drafting on the new board clears the stale banner, swapping sides or changing the pick order does not. The undo copy survives a reload. An opened demo or saved draft that was never edited does not replace it.
- **Draft Survives Reload**: The series, opponent, and patch are stored whenever they change, per tab first, so two tabs scouting different opponents stay separate. A new tab starts from the most recently edited draft. Opening a demo or a link, or changing the patch filter, does not count as an edit. A stored draft that fails the Fearless invariants is ignored. Demo and share links leave the URL as soon as the draft on screen changes, so a reload restores the coach's progress.
- **Works Offline**: Requests run even when the browser reports no connection, so recommendations fall back to the snapshot and saves go to browser storage. Reconnecting refetches from the live API at once. A VALORANT view that cannot be downloaded shows a message in its own tab and leaves the draft board usable.
- **Crash Recovery Keeps Saved Work**: `ErrorBoundary` can clear the current draft and display preferences. It never clears saved drafts or the workspace key.
- **State Model Skill Next to the Number**: When cross-validation shows no skill over the base rate, the win-probability bar says so in plain words and the coach brief repeats it.
- **Clipboard & Export Failure Recovery**: Failed brief exports surface an inline `role="alert"` banner with `Retry Export`; unavailable or rejected clipboard writes surface an inline alert directing the user to `Download .md`.
- **Dynamic Scroll Offset**: `HeaderBar` measures its rendered height via `ResizeObserver` into `--scroll-offset` so sticky wrapped headers never obscure focused elements (WCAG 2.2 SC 2.4.11).
- **Polite Live Announcements**: `sr-only` `role="status" aria-live="polite" aria-atomic="true"` region announces draft actions, undos, side swaps, batch fills, game completions, and tab switches without interrupting screen readers.

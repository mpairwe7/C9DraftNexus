import {
  Download,
  Play,
  RefreshCw,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";
import type { DataSourceMode, TitleMode } from "../api/types.ts";

interface HeaderBarProps {
  activeTitle: TitleMode;
  opponentId: string;
  valorantOpponentId: string;
  patchWindow: string;
  dataSource: DataSourceMode;
  lastLatencyMs: number | null;
  hasDraftProgress: boolean;
  retrying: boolean;
  shortcutsOpen: boolean;
  onTitleChange: (title: TitleMode) => void;
  onOpponentChange: (opp: string) => void;
  onValorantOpponentChange: (opp: string) => void;
  onPatchChange: (patch: string) => void;
  onLaunchDemo: () => void;
  onReset: () => void;
  onExportBrief: () => void;
  onRetryLiveApi: () => void;
  onToggleShortcuts: () => void;
  onAnnounce: (message: string) => void;
  exporting: boolean;
}

export function HeaderBar({
  activeTitle,
  opponentId,
  valorantOpponentId,
  patchWindow,
  dataSource,
  lastLatencyMs,
  hasDraftProgress,
  retrying,
  shortcutsOpen,
  onTitleChange,
  onOpponentChange,
  onValorantOpponentChange,
  onPatchChange,
  onLaunchDemo,
  onReset,
  onExportBrief,
  onRetryLiveApi,
  onToggleShortcuts,
  onAnnounce,
  exporting,
}: HeaderBarProps) {
  const headerRef = useRef<HTMLElement | null>(null);
  const lolTabRef = useRef<HTMLButtonElement | null>(null);
  const valTabRef = useRef<HTMLButtonElement | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [resetArmed, setResetArmed] = useState(false);

  const lolOpponents = DEMO_SNAPSHOT.teams.filter(
    (t) => t.teamId !== "CLOUD9" && t.titles.includes("LOL"),
  );
  const valOpponents = DEMO_SNAPSHOT.teams.filter(
    (t) => t.teamId !== "CLOUD9" && t.titles.includes("VALORANT"),
  );

  function clearResetTimer() {
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }

  function disarmReset() {
    clearResetTimer();
    setResetArmed(false);
  }

  useEffect(() => {
    return () => clearResetTimer();
  }, []);

  useEffect(() => {
    if (!hasDraftProgress || activeTitle !== "LOL") {
      disarmReset();
    }
  }, [hasDraftProgress, activeTitle, opponentId]);

  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const syncOffset = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) {
        document.documentElement.style.setProperty("--scroll-offset", `${h + 8}px`);
      }
    };
    syncOffset();
    const observer = new ResizeObserver(syncOffset);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!resetArmed && !controlsOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        disarmReset();
        setControlsOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [resetArmed, controlsOpen]);

  function handleResetClick() {
    if (!hasDraftProgress || resetArmed) {
      disarmReset();
      onReset();
      return;
    }
    setResetArmed(true);
    clearResetTimer();
    onAnnounce("Click Reset again within 4 seconds to confirm, or press Escape to cancel.");
    resetTimerRef.current = window.setTimeout(() => {
      setResetArmed(false);
      resetTimerRef.current = null;
    }, 4000);
  }

  function handleLaunchDemoClick() {
    disarmReset();
    onLaunchDemo();
  }

  function focusTitle(nextTitle: TitleMode) {
    onTitleChange(nextTitle);
    (nextTitle === "LOL" ? lolTabRef.current : valTabRef.current)?.focus();
  }

  return (
    <header
      ref={headerRef}
      data-print="hide"
      className="sticky top-0 z-30 max-h-[calc(100dvh-env(safe-area-inset-top))] overflow-y-auto border-b border-line bg-canvas/95 pt-[env(safe-area-inset-top)] backdrop-blur-md"
    >
      <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 lg:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-c9/45 bg-c9/12 text-c9">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="flex items-baseline gap-2">
              <h1 className="text-base font-semibold tracking-tight text-ink">
                C9 DraftNexus
              </h1>
              <span className="hidden text-xs font-medium text-ink-muted sm:inline">
                Bo5 Fearless &amp; Scouting
              </span>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Game title"
            className="inline-flex rounded-md border border-line-strong bg-panel p-0.5"
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                focusTitle(activeTitle === "LOL" ? "VALORANT" : "LOL");
              } else if (e.key === "Home") {
                e.preventDefault();
                focusTitle("LOL");
              } else if (e.key === "End") {
                e.preventDefault();
                focusTitle("VALORANT");
              }
            }}
          >
            <button
              ref={lolTabRef}
              id="tab-lol"
              type="button"
              role="tab"
              aria-selected={activeTitle === "LOL"}
              aria-controls="panel-lol"
              tabIndex={activeTitle === "LOL" ? 0 : -1}
              onClick={() => onTitleChange("LOL")}
              className={`ds-btn px-2.5 py-1 ${
                activeTitle === "LOL"
                  ? "bg-c9-action font-semibold text-on-c9"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              League of Legends
            </button>
            <button
              ref={valTabRef}
              id="tab-valorant"
              type="button"
              role="tab"
              aria-selected={activeTitle === "VALORANT"}
              aria-controls="panel-valorant"
              tabIndex={activeTitle === "VALORANT" ? 0 : -1}
              onClick={() => onTitleChange("VALORANT")}
              className={`ds-btn px-2.5 py-1 ${
                activeTitle === "VALORANT"
                  ? "bg-c9-action font-semibold text-on-c9"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              VALORANT
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 md:hidden">
          <button
            type="button"
            aria-expanded={shortcutsOpen}
            aria-controls="display-settings-panel"
            aria-label="Display settings and keyboard shortcuts"
            onClick={onToggleShortcuts}
            className="ds-icon-btn border border-line-strong bg-panel"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-expanded={controlsOpen}
            aria-controls="header-controls"
            onClick={() => setControlsOpen((prev) => !prev)}
            className="ds-btn ds-btn-subtle"
          >
            Controls
          </button>
        </div>

        <div
          id="header-controls"
          className={`${
            controlsOpen ? "flex" : "hidden"
          } w-full flex-wrap items-center gap-2 pt-1 md:flex md:w-auto md:pt-0`}
        >
          {activeTitle === "LOL" ? (
            <>
              <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                <span>Opponent</span>
                <select
                  aria-label="LoL opponent"
                  value={opponentId}
                  onChange={(e) => onOpponentChange(e.target.value)}
                  className="ds-control font-medium"
                >
                  {lolOpponents.map((t) => (
                    <option key={t.teamId} value={t.teamId}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                <span>Patch</span>
                <select
                  aria-label="Patch window"
                  value={patchWindow}
                  onChange={(e) => onPatchChange(e.target.value)}
                  className="ds-control tabular-nums font-medium"
                >
                  {DEMO_SNAPSHOT.patchWindows.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <label className="flex items-center gap-1.5 text-xs text-ink-muted">
              <span>Opponent</span>
              <select
                aria-label="VALORANT opponent"
                value={valorantOpponentId}
                onChange={(e) => onValorantOpponentChange(e.target.value)}
                className="ds-control font-medium"
              >
                {valOpponents.map((t) => (
                  <option key={t.teamId} value={t.teamId}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div
            className={`inline-flex min-h-[var(--control-min-h)] items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium tabular-nums ${
              dataSource === "live"
                ? "border-positive/45 bg-positive/12 text-positive"
                : "border-warn/45 bg-warn/12 text-warn"
            }`}
            title={
              dataSource === "live"
                ? "Connected to FastAPI DuckDB service"
                : "Backend unreachable — running on embedded GRID-schema snapshot"
            }
          >
            {dataSource === "live" ? (
              <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{dataSource === "live" ? "Live API" : "Snapshot Mode"}</span>
            {lastLatencyMs !== null ? (
              <span className="opacity-90">{lastLatencyMs.toFixed(1)} ms</span>
            ) : null}
            {dataSource === "snapshot" ? (
              <button
                type="button"
                disabled={retrying}
                aria-label="Retry live API connection"
                onClick={onRetryLiveApi}
                className="ml-0.5 inline-flex min-h-[max(24px,var(--control-min-h))] min-w-[max(24px,var(--control-min-h))] items-center justify-center rounded border border-warn/50 px-1 text-[11px] hover:bg-warn/20 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${retrying ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              </button>
            ) : null}
          </div>

          <button
            type="button"
            onClick={handleLaunchDemoClick}
            className="ds-btn ds-btn-primary"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            Launch Instant Demo
          </button>

          {activeTitle === "LOL" ? (
            <button
              type="button"
              onClick={handleResetClick}
              aria-label={resetArmed ? "Confirm reset to Game 1" : "Reset to Game 1"}
              className={`ds-btn ${
                resetArmed
                  ? "border border-warn bg-warn/15 font-semibold text-warn hover:bg-warn/25"
                  : "ds-btn-subtle"
              }`}
              title={resetArmed ? "Click again within 4s to confirm reset" : "Reset to Game 1"}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {resetArmed ? "Confirm Reset" : "Reset"}
            </button>
          ) : null}

          <button
            type="button"
            onClick={onExportBrief}
            disabled={exporting}
            className="ds-btn ds-btn-subtle"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {exporting ? "Exporting..." : "Export Brief"}
          </button>

          <button
            type="button"
            aria-expanded={shortcutsOpen}
            aria-controls="display-settings-panel"
            aria-label="Display settings and keyboard shortcuts"
            onClick={onToggleShortcuts}
            className="ds-icon-btn hidden border border-line-strong bg-panel md:inline-flex"
            title="Display settings & shortcuts (?)"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}

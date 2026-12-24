import { Shield, Play, RotateCcw, Download, Wifi, WifiOff } from "lucide-react";
import { useRef } from "react";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";
import type { DataSourceMode, TitleMode } from "../api/types.ts";

interface HeaderBarProps {
  activeTitle: TitleMode;
  opponentId: string;
  valorantOpponentId: string;
  patchWindow: string;
  dataSource: DataSourceMode;
  lastLatencyMs: number | null;
  onTitleChange: (title: TitleMode) => void;
  onOpponentChange: (opp: string) => void;
  onValorantOpponentChange: (opp: string) => void;
  onPatchChange: (patch: string) => void;
  onLaunchDemo: () => void;
  onReset: () => void;
  onExportBrief: () => void;
  exporting: boolean;
}

export function HeaderBar({
  activeTitle,
  opponentId,
  valorantOpponentId,
  patchWindow,
  dataSource,
  lastLatencyMs,
  onTitleChange,
  onOpponentChange,
  onValorantOpponentChange,
  onPatchChange,
  onLaunchDemo,
  onReset,
  onExportBrief,
  exporting,
}: HeaderBarProps) {
  const lolTabRef = useRef<HTMLButtonElement | null>(null);
  const valTabRef = useRef<HTMLButtonElement | null>(null);
  const lolOpponents = DEMO_SNAPSHOT.teams.filter(
    (t) => t.teamId !== "CLOUD9" && t.titles.includes("LOL"),
  );
  const valOpponents = DEMO_SNAPSHOT.teams.filter(
    (t) => t.teamId !== "CLOUD9" && t.titles.includes("VALORANT"),
  );

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-[#0B0F17]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3 px-4 py-3 lg:px-6">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-c9/40 bg-c9/12 text-c9">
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
            className="inline-flex rounded-md border border-line bg-panel p-0.5"
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                const nextTitle: TitleMode = activeTitle === "LOL" ? "VALORANT" : "LOL";
                onTitleChange(nextTitle);
                (nextTitle === "LOL" ? lolTabRef.current : valTabRef.current)?.focus();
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
              className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                activeTitle === "LOL"
                  ? "bg-c9 text-[#04131D]"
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
              className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                activeTitle === "VALORANT"
                  ? "bg-c9 text-[#04131D]"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              VALORANT
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTitle === "LOL" ? (
            <>
              <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                <span>Opponent</span>
                <select
                  aria-label="LoL opponent"
                  value={opponentId}
                  onChange={(e) => onOpponentChange(e.target.value)}
                  className="rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-ink hover:border-c9/60"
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
                  className="tabular-nums rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-ink hover:border-c9/60"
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
                className="rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-ink hover:border-c9/60"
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
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium tabular-nums ${
              dataSource === "live"
                ? "border-positive/40 bg-positive/10 text-positive"
                : "border-warn/40 bg-warn/10 text-warn"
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
              <span className="opacity-80">{lastLatencyMs.toFixed(1)} ms</span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onLaunchDemo}
            className="inline-flex items-center gap-1.5 rounded-md bg-c9 px-3 py-1.5 text-xs font-semibold text-[#04131D] transition-colors hover:bg-[#33C1F5] active:bg-[#0099D4]"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            Launch Instant Demo
          </button>

          {activeTitle === "LOL" ? (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-line hover:bg-elevated hover:text-ink"
              title="Reset to Game 1"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </button>
          ) : null}

          <button
            type="button"
            onClick={onExportBrief}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-c9/60 hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {exporting ? "Exporting..." : "Export Brief"}
          </button>
        </div>
      </div>
    </header>
  );
}

import {
  getAvailableChampions,
  getCurrentGame,
  getNextStep,
  type DraftSeriesState,
} from "@c9/draft-engine";
import { AlertTriangle, BarChart3 } from "lucide-react";
import { memo, useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { LolPlayerComfortRow, LolScoutingResponse } from "../api/types.ts";
import { useThemePalette } from "../store/uiStore.ts";

interface ScoutingMatrixProps {
  data: LolScoutingResponse | null;
  loading: boolean;
  sideFilter: "BLUE" | "RED" | "ALL";
  series: DraftSeriesState;
  historyMode?: boolean;
  onSideChange: (side: "BLUE" | "RED" | "ALL") => void;
  onSelectChampion: (championId: string) => void;
}

interface ComfortPinchAlert {
  playerName: string;
  role: string;
  lockedCount: number;
  totalCount: number;
  remaining: LolPlayerComfortRow[];
}

function heatCellMeta(rate: number): { cls: string; glyph: string; label: string } {
  if (rate >= 0.58) {
    return { cls: "bg-positive/20 text-positive", glyph: "▲", label: "high" };
  }
  if (rate >= 0.48) {
    return { cls: "bg-c9/15 text-ink", glyph: "●", label: "neutral" };
  }
  return { cls: "bg-red-side/18 text-red-side", glyph: "▼", label: "low" };
}

export const ScoutingMatrix = memo(function ScoutingMatrix({
  data,
  loading,
  sideFilter,
  series,
  historyMode = false,
  onSideChange,
  onSelectChampion,
}: ScoutingMatrixProps) {
  const palette = useThemePalette();
  const game = getCurrentGame(series);
  const nextStep = historyMode ? null : getNextStep(series);
  const actionLabel = nextStep?.action === "BAN" ? "Ban" : "Pick";

  const { lockoutMap, bannedSet, pickedSet, availableSet } = useMemo(
    () => ({
      lockoutMap: new Map(series.fearlessLockouts.map((e) => [e.championId, e.gameNumber])),
      bannedSet: new Set([...game.blueBans, ...game.redBans]),
      pickedSet: new Set([...game.bluePicks, ...game.redPicks]),
      availableSet: new Set(getAvailableChampions(series)),
    }),
    [series, game.blueBans, game.redBans, game.bluePicks, game.redPicks],
  );

  const comfortPinches = useMemo<ComfortPinchAlert[]>(() => {
    const grouped = new Map<string, LolPlayerComfortRow[]>();
    for (const row of data?.playerComfort ?? []) {
      const list = grouped.get(row.playerName) ?? [];
      list.push(row);
      grouped.set(row.playerName, list);
    }
    const alerts: ComfortPinchAlert[] = [];
    for (const [playerName, rows] of grouped.entries()) {
      const lockedCount = rows.filter((r) => lockoutMap.has(r.championId)).length;
      const remaining = rows.filter((r) => availableSet.has(r.championId));
      if (lockedCount >= 1 && remaining.length >= 1) {
        alerts.push({
          playerName,
          role: rows[0]?.role ?? "",
          lockedCount,
          totalCount: rows.length,
          remaining,
        });
      }
    }
    return alerts;
  }, [data?.playerComfort, lockoutMap, availableSet]);

  const chartData = useMemo(
    () =>
      (data?.champions ?? []).slice(0, 8).map((c) => ({
        name: c.displayName,
        pickPct: Math.round(c.pickRate * 100),
        banPct: Math.round(c.banRate * 100),
        winPct: Math.round(c.winRate * 100),
      })),
    [data?.champions],
  );

  function renderChampStatusOrAction(championId: string, displayName: string, extraLabel: string) {
    const lockedGame = lockoutMap.get(championId);
    if (lockedGame !== undefined) {
      return (
        <span className="inline-flex rounded border border-warn/40 bg-warn/12 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-warn">
          Locked G{lockedGame}
        </span>
      );
    }
    if (bannedSet.has(championId)) {
      return (
        <span className="inline-flex rounded border border-red-side/35 bg-red-side/12 px-1.5 py-0.5 text-[10px] font-medium text-red-side">
          Banned
        </span>
      );
    }
    if (pickedSet.has(championId)) {
      return (
        <span className="inline-flex rounded border border-c9/35 bg-c9/12 px-1.5 py-0.5 text-[10px] font-medium text-c9">
          Picked
        </span>
      );
    }
    if (!nextStep) {
      return <span className="text-[10px] text-ink-subtle">—</span>;
    }
    return (
      <button
        type="button"
        aria-label={`${actionLabel} ${displayName}${extraLabel}`}
        onClick={() => onSelectChampion(championId)}
        className={`ds-btn px-2 text-[11px] ${
          nextStep.action === "BAN" ? "ds-btn-danger" : "ds-btn-primary"
        }`}
      >
        {actionLabel}
      </button>
    );
  }

  return (
    <section
      aria-label="Opponent LoL scouting matrix"
      className="ds-panel cv-auto @container"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <BarChart3 className="h-4 w-4 text-c9" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ink">
            Opponent Scouting · {data?.opponentId ?? "—"}
          </h2>
          {data ? (
            <span className="tabular-nums rounded border border-line bg-elevated px-2 py-0.5 text-[11px] text-ink-muted">
              n={data.totalSeriesGames} games · WR{" "}
              {(data.opponentSideWinRate * 100).toFixed(1)}%
            </span>
          ) : null}
        </div>

        <div
          role="group"
          aria-label="Filter scouting by side"
          data-print="hide"
          className="inline-flex rounded border border-line-strong bg-canvas p-0.5"
        >
          {(["ALL", "BLUE", "RED"] as const).map((side) => (
            <button
              key={side}
              type="button"
              aria-pressed={sideFilter === side}
              onClick={() => onSideChange(side)}
              className={`inline-flex min-h-[var(--control-min-h)] items-center rounded px-2.5 text-[11px] font-medium transition-colors ${
                sideFilter === side
                  ? "bg-elevated text-ink"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {side === "ALL" ? "All Sides" : `${side} Side`}
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <div className="p-4" aria-busy="true" aria-label="Loading scouting matrix">
          <div className="h-48 animate-pulse rounded bg-elevated" />
        </div>
      ) : !data || data.champions.length === 0 ? (
        <div className="px-4 py-8 text-xs text-ink-muted">
          No historical games recorded for this filter slice. Broaden the patch window or switch to &ldquo;All Sides&rdquo;.
        </div>
      ) : (
        <div className="grid grid-cols-1 divide-y divide-line @3xl:grid-cols-12 @3xl:divide-x @3xl:divide-y-0">
          <div className="@3xl:col-span-7">
            <div className="px-3 pt-2 text-[11px] text-ink-subtle @2xl:hidden">
              Scroll horizontally to compare Blue and Red win rates.
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <caption className="sr-only">
                  {data.opponentId} champion pick, ban, and side win-rate breakdown
                </caption>
                <thead className="border-b border-line bg-canvas/50 text-[11px] text-ink-muted">
                  <tr>
                    <th scope="col" className="sticky left-0 z-10 bg-panel px-3 py-2 font-medium">
                      Champion
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">Role</th>
                    <th scope="col" className="px-3 py-2 font-medium">Picks</th>
                    <th scope="col" className="px-3 py-2 font-medium">Bans</th>
                    <th scope="col" className="px-3 py-2 font-medium">Blue WR</th>
                    <th scope="col" className="px-3 py-2 font-medium">Red WR</th>
                    <th scope="col" className="px-3 py-2 font-medium">Conf</th>
                    <th scope="col" data-print="hide" className="px-3 py-2 font-medium">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {data.champions.slice(0, 10).map((row) => {
                    const blueCell = heatCellMeta(row.blueWinRate);
                    const redCell = heatCellMeta(row.redWinRate);
                    return (
                      <tr key={row.championId} className="group hover:bg-elevated/40">
                        <td className="sticky left-0 bg-panel px-3 py-2 font-medium text-ink group-hover:bg-elevated">
                          {row.displayName}
                        </td>
                        <td className="px-3 py-2 text-ink-muted">{row.role}</td>
                        <td className="px-3 py-2 text-ink">{row.picks}</td>
                        <td className="px-3 py-2 text-ink-muted">{row.bans}</td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] ${blueCell.cls}`}>
                            <span aria-hidden="true" className="text-[9px]">{blueCell.glyph}</span>
                            <span className="sr-only">{blueCell.label}</span>
                            {(row.blueWinRate * 100).toFixed(0)}%
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] ${redCell.cls}`}>
                            <span aria-hidden="true" className="text-[9px]">{redCell.glyph}</span>
                            <span className="sr-only">{redCell.label}</span>
                            {(row.redWinRate * 100).toFixed(0)}%
                          </span>
                        </td>
                        <td className="px-3 py-2 capitalize text-ink-subtle">{row.confidenceTier}</td>
                        <td data-print="hide" className="px-3 py-1.5">
                          {renderChampStatusOrAction(row.championId, row.displayName, " (scouting table)")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col gap-4 p-4 @3xl:col-span-5">
            <div>
              <h3 className="mb-2 text-xs font-semibold text-ink">
                Pick vs Ban Presence (%)
              </h3>
              <div
                role="group"
                aria-label={`Pick and ban presence chart against ${data.opponentId}: ${chartData
                  .slice(0, 4)
                  .map((c) => `${c.name} ${c.pickPct}% pick / ${c.banPct}% ban`)
                  .join(", ")}`}
                className="h-44 w-full"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid stroke={palette.chartGrid} strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: palette.chartAxis, fontSize: 10 }}
                      interval={0}
                      angle={-20}
                      textAnchor="end"
                      height={42}
                    />
                    <YAxis tick={{ fill: palette.chartAxis, fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: palette.panel,
                        border: `1px solid ${palette.lineStrong}`,
                        borderRadius: "6px",
                        fontSize: "12px",
                        color: palette.ink,
                      }}
                    />
                    <Bar dataKey="pickPct" name="Pick %" fill={palette.c9} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                    <Bar dataKey="banPct" name="Ban %" fill={palette.redSide} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {comfortPinches.length > 0 ? (
              <div
                aria-label="Fearless comfort pinch alerts"
                className="space-y-2 rounded-md border border-warn/45 bg-warn/10 p-3 text-xs"
              >
                <div className="flex items-center gap-1.5 font-semibold text-warn">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Fearless Comfort Pinch</span>
                </div>
                <div className="space-y-2">
                  {comfortPinches.slice(0, 3).map((alert) => (
                    <div key={alert.playerName} className="space-y-1">
                      <div className="text-[11px] tabular-nums text-ink">
                        <strong>{alert.playerName}</strong> ({alert.role}) —{" "}
                        {alert.lockedCount}/{alert.totalCount} comfort locked
                      </div>
                      {nextStep ? (
                        <div className="flex flex-wrap gap-1" data-print="hide">
                          {alert.remaining.slice(0, 2).map((target) => (
                            <button
                              key={`${alert.playerName}-${target.championId}`}
                              type="button"
                              aria-label={`${actionLabel} ${target.displayName} (comfort pinch)`}
                              onClick={() => onSelectChampion(target.championId)}
                              className={`ds-btn px-2 text-[11px] ${
                                nextStep.action === "BAN" ? "ds-btn-danger" : "ds-btn-subtle"
                              }`}
                            >
                              {actionLabel} {target.displayName}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="border-t border-line pt-3">
              <h3 className="mb-2 text-xs font-semibold text-ink">Player Comfort Pools</h3>
              <div className="space-y-1.5">
                {data.playerComfort.slice(0, 5).map((p) => (
                  <div
                    key={`${p.playerName}-${p.championId}`}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
                  >
                    <span className="min-w-0 truncate text-ink">
                      <strong>{p.playerName}</strong>{" "}
                      <span className="text-ink-muted">({p.displayName})</span>
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-ink-muted">
                        {p.games}g · {(p.winRate * 100).toFixed(0)}% WR · {p.kda.toFixed(1)} KDA
                      </span>
                      <span data-print="hide">
                        {renderChampStatusOrAction(p.championId, p.displayName, " (comfort pool)")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="border-t border-line bg-canvas/50 px-4 py-2 text-[11px] text-ink-subtle">
        {data?.evidenceNote ?? "Awaiting scouting slice."}
      </div>
    </section>
  );
});

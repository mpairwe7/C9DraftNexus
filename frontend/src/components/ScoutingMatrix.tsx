import { BarChart3 } from "lucide-react";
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
import type { LolScoutingResponse } from "../api/types.ts";
import { useThemePalette } from "../store/uiStore.ts";

interface ScoutingMatrixProps {
  data: LolScoutingResponse | null;
  loading: boolean;
  sideFilter: "BLUE" | "RED" | "ALL";
  onSideChange: (side: "BLUE" | "RED" | "ALL") => void;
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
  onSideChange,
}: ScoutingMatrixProps) {
  const palette = useThemePalette();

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

            <div className="border-t border-line pt-3">
              <h3 className="mb-2 text-xs font-semibold text-ink">Player Comfort Pools</h3>
              <div className="space-y-1.5">
                {data.playerComfort.slice(0, 5).map((p) => (
                  <div
                    key={`${p.playerName}-${p.championId}`}
                    className="flex items-center justify-between gap-2 text-xs tabular-nums"
                  >
                    <span className="truncate text-ink">
                      <strong>{p.playerName}</strong>{" "}
                      <span className="text-ink-muted">({p.displayName})</span>
                    </span>
                    <span className="shrink-0 text-ink-muted">
                      {p.games}g · {(p.winRate * 100).toFixed(0)}% WR · {p.kda.toFixed(1)} KDA
                    </span>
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

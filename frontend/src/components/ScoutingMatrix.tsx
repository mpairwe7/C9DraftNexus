import { BarChart3 } from "lucide-react";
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

interface ScoutingMatrixProps {
  data: LolScoutingResponse | null;
  loading: boolean;
  sideFilter: "BLUE" | "RED" | "ALL";
  onSideChange: (side: "BLUE" | "RED" | "ALL") => void;
}

function heatCellClass(rate: number): string {
  if (rate >= 0.58) return "bg-positive/20 text-positive";
  if (rate >= 0.48) return "bg-c9/15 text-ink";
  return "bg-red-side/15 text-red-side";
}

export function ScoutingMatrix({
  data,
  loading,
  sideFilter,
  onSideChange,
}: ScoutingMatrixProps) {
  const chartData = (data?.champions ?? []).slice(0, 8).map((c) => ({
    name: c.displayName,
    pickPct: Math.round(c.pickRate * 100),
    banPct: Math.round(c.banRate * 100),
    winPct: Math.round(c.winRate * 100),
  }));

  return (
    <section
      aria-label="Opponent LoL scouting matrix"
      className="rounded-lg border border-line bg-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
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

        <div className="inline-flex rounded border border-line bg-canvas p-0.5">
          {(["ALL", "BLUE", "RED"] as const).map((side) => (
            <button
              key={side}
              type="button"
              onClick={() => onSideChange(side)}
              className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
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
        <div className="p-4">
          <div className="h-48 animate-pulse rounded bg-elevated" />
        </div>
      ) : !data || data.champions.length === 0 ? (
        <div className="px-4 py-8 text-xs text-ink-muted">
          No historical games recorded for this filter slice. Broaden the patch window or switch to &ldquo;All Sides&rdquo;.
        </div>
      ) : (
        <div className="grid grid-cols-1 divide-y divide-line lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          <div className="overflow-x-auto lg:col-span-7">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-line bg-canvas/50 text-[11px] text-ink-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Champion</th>
                  <th className="px-3 py-2 font-medium">Role</th>
                  <th className="px-3 py-2 font-medium">Picks</th>
                  <th className="px-3 py-2 font-medium">Bans</th>
                  <th className="px-3 py-2 font-medium">Blue WR</th>
                  <th className="px-3 py-2 font-medium">Red WR</th>
                  <th className="px-3 py-2 font-medium">Conf</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {data.champions.slice(0, 10).map((row) => (
                  <tr key={row.championId} className="hover:bg-elevated/40">
                    <td className="px-3 py-2 font-medium text-ink">{row.displayName}</td>
                    <td className="px-3 py-2 text-ink-muted">{row.role}</td>
                    <td className="px-3 py-2 text-ink">{row.picks}</td>
                    <td className="px-3 py-2 text-ink-muted">{row.bans}</td>
                    <td className="px-3 py-2">
                      <span className={`rounded px-1.5 py-0.5 text-[11px] ${heatCellClass(row.blueWinRate)}`}>
                        {(row.blueWinRate * 100).toFixed(0)}%
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span className={`rounded px-1.5 py-0.5 text-[11px] ${heatCellClass(row.redWinRate)}`}>
                        {(row.redWinRate * 100).toFixed(0)}%
                      </span>
                    </td>
                    <td className="px-3 py-2 capitalize text-ink-subtle">{row.confidenceTier}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-4 p-4 lg:col-span-5">
            <div>
              <h3 className="mb-2 text-xs font-semibold text-ink">
                Pick vs Ban Presence (%)
              </h3>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid stroke="#24324A" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: "#93A4BD", fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={42} />
                    <YAxis tick={{ fill: "#93A4BD", fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#111827",
                        border: "1px solid #24324A",
                        borderRadius: "6px",
                        fontSize: "12px",
                        color: "#E6EDF7",
                      }}
                    />
                    <Bar dataKey="pickPct" name="Pick %" fill="#00AEEF" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="banPct" name="Ban %" fill="#F43F5E" radius={[3, 3, 0, 0]} />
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
                    className="flex items-center justify-between text-xs tabular-nums"
                  >
                    <span className="text-ink">
                      <strong>{p.playerName}</strong>{" "}
                      <span className="text-ink-muted">({p.displayName})</span>
                    </span>
                    <span className="text-ink-muted">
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
}

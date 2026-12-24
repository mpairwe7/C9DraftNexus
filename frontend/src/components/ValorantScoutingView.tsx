import { Crosshair, Map as MapIcon, Radar } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";
import type { ValorantScoutingResponse } from "../api/types.ts";

interface ValorantScoutingViewProps {
  data: ValorantScoutingResponse | null;
  loading: boolean;
  selectedMap: string;
  onMapChange: (mapName: string) => void;
}

export function ValorantScoutingView({
  data,
  loading,
  selectedMap,
  onMapChange,
}: ValorantScoutingViewProps) {
  const op = data?.operatorTendencies[0] ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-panel px-4 py-3">
        <div className="flex items-center gap-2">
          <MapIcon className="h-4 w-4 text-c9" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ink">
            VALORANT Tactical Scouting · Cloud9 vs {data?.opponentId ?? "—"}
          </h2>
          {data ? (
            <span className="tabular-nums rounded border border-line bg-elevated px-2 py-0.5 text-[11px] text-ink-muted">
              n={data.totalMaps} maps · {data.totalRounds} rounds
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1">
          {DEMO_SNAPSHOT.valorantMaps.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onMapChange(m)}
              className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                selectedMap === m
                  ? "border-c9 bg-c9 text-[#04131D]"
                  : "border-line bg-canvas text-ink-muted hover:text-ink"
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <div className="h-64 animate-pulse rounded-lg border border-line bg-panel" />
      ) : !data ? (
        <div className="rounded-lg border border-line bg-panel p-6 text-xs text-ink-muted">
          No VALORANT scouting slice available.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section
            aria-label="Operator tendencies"
            className="rounded-lg border border-line bg-panel lg:col-span-6"
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div className="flex items-center gap-2">
                <Crosshair className="h-4 w-4 text-red-side" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-ink">
                  Operator Tendencies · {selectedMap}
                </h3>
              </div>
              {op ? (
                <span className="tabular-nums text-xs text-ink-muted">
                  {op.playerName} ({op.agent}) · n={op.roundsPlayed} rds
                </span>
              ) : null}
            </div>

            {op ? (
              <div className="p-4">
                <div className="mb-4 grid grid-cols-3 gap-3 border-b border-line pb-3 text-xs tabular-nums">
                  <div>
                    <div className="text-ink-subtle">Op Buy Rate</div>
                    <div className="text-base font-semibold text-ink">
                      {(op.buyRate * 100).toFixed(1)}%
                    </div>
                    <div className="text-[11px] text-ink-muted">{op.opBuyRounds} buys</div>
                  </div>
                  <div>
                    <div className="text-ink-subtle">FK / FD Ratio</div>
                    <div className="text-base font-semibold text-positive">
                      {op.fkFdRatio.toFixed(2)}
                    </div>
                    <div className="text-[11px] text-ink-muted">
                      {op.firstKills} FK / {op.firstDeaths} FD
                    </div>
                  </div>
                  <div>
                    <div className="text-ink-subtle">Primary Side</div>
                    <div className="text-base font-semibold text-c9">{op.preferredSide}</div>
                    <div className="text-[11px] text-ink-muted">Peak lane control</div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[240px_1fr]">
                  <svg
                    viewBox="0 0 100 100"
                    role="img"
                    aria-label={`Operator sightline heatmap on ${selectedMap}`}
                    className="h-52 w-full rounded border border-line bg-[#080C14]"
                  >
                    <rect x="8" y="12" width="32" height="76" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
                    <rect x="44" y="24" width="16" height="52" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
                    <rect x="64" y="14" width="28" height="72" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
                    <line x1="40" y1="44" x2="44" y2="44" stroke="#24324A" strokeWidth="1.2" />
                    <line x1="60" y1="54" x2="64" y2="54" stroke="#24324A" strokeWidth="1.2" />
                    {op.zones.map((z) => {
                      const r = 4 + z.share * 18;
                      return (
                        <g key={z.zone}>
                          <circle
                            cx={z.x}
                            cy={z.y}
                            r={r}
                            fill="#F43F5E"
                            fillOpacity={Math.min(0.65, 0.22 + z.share)}
                            stroke="#F43F5E"
                            strokeWidth="0.6"
                          />
                          <circle cx={z.x} cy={z.y} r="1.4" fill="#E6EDF7" />
                        </g>
                      );
                    })}
                  </svg>

                  <div className="space-y-2 text-xs tabular-nums">
                    {op.zones.map((z) => (
                      <div
                        key={z.zone}
                        className="flex items-center justify-between border-b border-line/60 pb-1.5"
                      >
                        <span className="font-medium text-ink">{z.zone}</span>
                        <span className="text-ink-muted">
                          {(z.share * 100).toFixed(0)}% · {z.kills}K/{z.deaths}D
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          <section
            aria-label="Utility efficiency"
            className="rounded-lg border border-line bg-panel lg:col-span-6"
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div className="flex items-center gap-2">
                <Radar className="h-4 w-4 text-positive" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-ink">
                  Utility Efficiency vs League Baseline
                </h3>
              </div>
              <span className="tabular-nums text-xs text-ink-muted">
                n={data.totalRounds} rounds
              </span>
            </div>

            <div className="p-4">
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.utilityEfficiency}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 20, bottom: 4 }}
                  >
                    <CartesianGrid stroke="#24324A" strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" tick={{ fill: "#93A4BD", fontSize: 10 }} unit="%" />
                    <YAxis
                      type="category"
                      dataKey="metric"
                      tick={{ fill: "#E6EDF7", fontSize: 11 }}
                      width={132}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#111827",
                        border: "1px solid #24324A",
                        borderRadius: "6px",
                        fontSize: "12px",
                        color: "#E6EDF7",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "11px" }} />
                    <Bar dataKey="teamValue" name={data.opponentId} fill="#00AEEF" radius={[0, 3, 3, 0]} />
                    <Bar dataKey="leagueBaseline" name="League Avg" fill="#475569" radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 text-xs tabular-nums">
                {data.utilityEfficiency.map((u) => (
                  <div key={u.metric} className="flex items-center justify-between">
                    <span className="truncate text-ink-muted">{u.metric}</span>
                    <span className={u.delta >= 0 ? "text-positive" : "text-red-side"}>
                      {u.delta >= 0 ? `+${u.delta.toFixed(1)}` : u.delta.toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section
            aria-label="Map pool and agent compositions"
            className="overflow-hidden rounded-lg border border-line bg-panel lg:col-span-12"
          >
            <div className="border-b border-line px-4 py-3">
              <h3 className="text-sm font-semibold text-ink">
                Map Pool &amp; Attack / Defense Split
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-line bg-canvas/50 text-[11px] text-ink-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">Map</th>
                    <th className="px-4 py-2 font-medium">Maps (n)</th>
                    <th className="px-4 py-2 font-medium">Win Rate</th>
                    <th className="px-4 py-2 font-medium">Attack WR</th>
                    <th className="px-4 py-2 font-medium">Defense WR</th>
                    <th className="px-4 py-2 font-medium">Top Agent Comp</th>
                    <th className="px-4 py-2 font-medium">Confidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {data.mapStats.map((m) => (
                    <tr
                      key={m.mapName}
                      onClick={() => onMapChange(m.mapName)}
                      className={`cursor-pointer transition-colors hover:bg-elevated/50 ${
                        m.mapName === selectedMap ? "bg-c9/8" : ""
                      }`}
                    >
                      <td className="px-4 py-2 font-semibold text-ink">{m.mapName}</td>
                      <td className="px-4 py-2 text-ink-muted">{m.mapsPlayed}</td>
                      <td className="px-4 py-2 font-medium text-ink">
                        {(m.winRate * 100).toFixed(1)}%
                      </td>
                      <td className="px-4 py-2 text-c9">
                        {(m.attackWinRate * 100).toFixed(1)}%
                      </td>
                      <td className="px-4 py-2 text-positive">
                        {(m.defenseWinRate * 100).toFixed(1)}%
                      </td>
                      <td className="px-4 py-2 text-ink-muted">{m.topComp.join(" · ")}</td>
                      <td className="px-4 py-2 capitalize text-ink-subtle">{m.confidenceTier}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-line bg-canvas/50 px-4 py-2 text-[11px] text-ink-subtle">
              {data.evidenceNote}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

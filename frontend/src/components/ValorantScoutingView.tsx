import { Crosshair, Map as MapIcon, Radar, ShieldAlert } from "lucide-react";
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

function MapFloorplan({ mapName }: { mapName: string }) {
  if (mapName === "Haven") {
    return (
      <>
        <rect x="6" y="16" width="24" height="68" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <rect x="34" y="20" width="26" height="60" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <rect x="64" y="16" width="30" height="68" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <line x1="30" y1="50" x2="34" y2="50" stroke="#334155" strokeWidth="1.2" />
        <line x1="60" y1="50" x2="64" y2="50" stroke="#334155" strokeWidth="1.2" />
        <text x="14" y="24" fill="#64748B" fontSize="5" fontWeight="600">A</text>
        <text x="45" y="28" fill="#64748B" fontSize="5" fontWeight="600">B</text>
        <text x="77" y="24" fill="#64748B" fontSize="5" fontWeight="600">C</text>
      </>
    );
  }
  if (mapName === "Lotus") {
    return (
      <>
        <rect x="8" y="18" width="26" height="66" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <rect x="38" y="28" width="24" height="44" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <rect x="66" y="14" width="26" height="72" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <circle cx="36" cy="48" r="3" fill="none" stroke="#00AEEF" strokeWidth="0.8" strokeDasharray="1.5 1" />
        <circle cx="64" cy="48" r="3" fill="none" stroke="#00AEEF" strokeWidth="0.8" strokeDasharray="1.5 1" />
        <text x="18" y="26" fill="#64748B" fontSize="5" fontWeight="600">A</text>
        <text x="48" y="36" fill="#64748B" fontSize="5" fontWeight="600">B</text>
        <text x="77" y="22" fill="#64748B" fontSize="5" fontWeight="600">C</text>
      </>
    );
  }
  if (mapName === "Bind") {
    return (
      <>
        <rect x="8" y="14" width="34" height="72" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <rect x="58" y="14" width="34" height="72" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <path d="M 42 30 Q 50 18 58 30" fill="none" stroke="#00AEEF" strokeWidth="0.9" strokeDasharray="2 1.5" />
        <path d="M 58 70 Q 50 82 42 70" fill="none" stroke="#F59E0B" strokeWidth="0.9" strokeDasharray="2 1.5" />
        <text x="22" y="24" fill="#64748B" fontSize="5" fontWeight="600">A</text>
        <text x="72" y="24" fill="#64748B" fontSize="5" fontWeight="600">B</text>
        <text x="47" y="21" fill="#00AEEF" fontSize="3.4">TP</text>
        <text x="47" y="83" fill="#F59E0B" fontSize="3.4">TP</text>
      </>
    );
  }
  if (mapName === "Sunset") {
    return (
      <>
        <rect x="10" y="16" width="28" height="68" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <rect x="40" y="34" width="20" height="42" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <rect x="62" y="16" width="28" height="68" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <line x1="38" y1="54" x2="40" y2="54" stroke="#334155" strokeWidth="1.2" />
        <line x1="60" y1="54" x2="62" y2="54" stroke="#334155" strokeWidth="1.2" />
        <text x="21" y="24" fill="#64748B" fontSize="5" fontWeight="600">A</text>
        <text x="45" y="42" fill="#64748B" fontSize="4.2" fontWeight="600">MID</text>
        <text x="74" y="24" fill="#64748B" fontSize="5" fontWeight="600">B</text>
      </>
    );
  }
  if (mapName === "Abyss") {
    return (
      <>
        <rect x="8" y="14" width="28" height="72" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <rect x="42" y="22" width="16" height="56" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <rect x="64" y="14" width="28" height="72" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <rect x="37" y="42" width="4" height="16" fill="#0B0F17" stroke="#F43F5E" strokeWidth="0.5" strokeDasharray="1.2 1" />
        <rect x="59" y="42" width="4" height="16" fill="#0B0F17" stroke="#F43F5E" strokeWidth="0.5" strokeDasharray="1.2 1" />
        <text x="19" y="22" fill="#64748B" fontSize="5" fontWeight="600">A</text>
        <text x="45" y="30" fill="#64748B" fontSize="4.2" fontWeight="600">MID</text>
        <text x="76" y="22" fill="#64748B" fontSize="5" fontWeight="600">B</text>
      </>
    );
  }
  if (mapName === "Pearl") {
    return (
      <>
        <polygon points="8,16 38,16 40,84 8,84" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <rect x="42" y="20" width="16" height="60" rx="2" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <polygon points="62,16 92,16 92,84 60,84" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
        <line x1="39" y1="36" x2="42" y2="36" stroke="#334155" strokeWidth="1.2" />
        <line x1="58" y1="62" x2="61" y2="62" stroke="#334155" strokeWidth="1.2" />
        <text x="20" y="24" fill="#64748B" fontSize="5" fontWeight="600">A</text>
        <text x="45" y="28" fill="#64748B" fontSize="4.2" fontWeight="600">MID</text>
        <text x="75" y="24" fill="#64748B" fontSize="5" fontWeight="600">B</text>
      </>
    );
  }
  return (
    <>
      <rect x="8" y="12" width="32" height="76" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
      <rect x="44" y="24" width="16" height="52" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
      <rect x="64" y="14" width="28" height="72" rx="3" fill="#131C2B" stroke="#24324A" strokeWidth="0.8" />
      <line x1="40" y1="44" x2="44" y2="44" stroke="#334155" strokeWidth="1.2" />
      <line x1="60" y1="54" x2="64" y2="54" stroke="#334155" strokeWidth="1.2" />
      <text x="21" y="20" fill="#64748B" fontSize="5" fontWeight="600">A</text>
      <text x="47" y="32" fill="#64748B" fontSize="4.2" fontWeight="600">MID</text>
      <text x="76" y="22" fill="#64748B" fontSize="5" fontWeight="600">B</text>
    </>
  );
}

export function ValorantScoutingView({
  data,
  loading,
  selectedMap,
  onMapChange,
}: ValorantScoutingViewProps) {
  const op = data?.operatorTendencies[0] ?? null;
  const displayedMap = data?.mapName ?? selectedMap;
  const isMapMismatch = Boolean(data && data.mapName !== selectedMap);
  const activeMapStat = data?.mapStats.find((m) => m.mapName === displayedMap) ?? null;
  const topZone = op?.zones[0] ?? null;
  const sortedUtil = [...(data?.utilityEfficiency ?? [])].sort((a, b) => a.delta - b.delta);
  const weakestUtil = sortedUtil[0] ?? null;
  const strongestUtil = sortedUtil[sortedUtil.length - 1] ?? null;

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
              aria-pressed={selectedMap === m}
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

      {loading && (!data || isMapMismatch) ? (
        <div
          aria-busy="true"
          aria-label={`Loading ${selectedMap} scouting data`}
          className="h-64 animate-pulse rounded-lg border border-line bg-panel"
        />
      ) : !data ? (
        <div className="rounded-lg border border-line bg-panel p-6 text-xs text-ink-muted">
          No VALORANT scouting slice available.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section
            aria-label="Cloud9 anti-strat playbook"
            className="rounded-lg border border-line bg-panel lg:col-span-12"
          >
            <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
              <ShieldAlert className="h-4 w-4 text-warn" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-ink">
                Cloud9 Anti-Strat Playbook · {data.opponentId} on {displayedMap}
              </h3>
            </div>
            <div className="grid grid-cols-1 divide-y divide-line md:grid-cols-3 md:divide-x md:divide-y-0">
              <div className="p-4 text-xs">
                <div className="mb-1 font-semibold text-red-side">Operator Counter-Plan</div>
                {op && topZone ? (
                  <p className="text-ink-muted tabular-nums">
                    Smoke and flash <strong className="text-ink">{topZone.zone}</strong>{" "}
                    {op.preferredSide === "BOTH"
                      ? "across Attack & Defense halves"
                      : (
                        <>
                          on <strong className="text-ink">{op.preferredSide}</strong> halves
                        </>
                      )}{" "}
                    — {op.playerName} ({op.agent}) takes{" "}
                    <strong className="text-ink">{(topZone.share * 100).toFixed(0)}%</strong> of
                    Op sightlines (FK/FD {op.fkFdRatio.toFixed(2)}, {op.opBuyRounds} buys / n=
                    {op.roundsPlayed} rds).
                  </p>
                ) : (
                  <p className="text-ink-subtle">Insufficient Operator samples on {displayedMap}.</p>
                )}
              </div>

              <div className="p-4 text-xs">
                <div className="mb-1 font-semibold text-c9">Side Exploitation Call</div>
                {activeMapStat ? (
                  <p className="text-ink-muted tabular-nums">
                    {activeMapStat.attackWinRate <= activeMapStat.defenseWinRate ? (
                      <>
                        Prioritize <strong className="text-ink">Defense start</strong> to pressure{" "}
                        {data.opponentId}&rsquo;s weaker Attack:{" "}
                        <strong className="text-ink">
                          {(activeMapStat.attackWinRate * 100).toFixed(1)}%
                        </strong>{" "}
                        Attack WR vs{" "}
                        <strong className="text-ink">
                          {(activeMapStat.defenseWinRate * 100).toFixed(1)}%
                        </strong>{" "}
                        Defense WR (n={activeMapStat.mapsPlayed} maps).
                      </>
                    ) : (
                      <>
                        Prioritize <strong className="text-ink">Attack start</strong> to exploit{" "}
                        {data.opponentId}&rsquo;s weaker Defense:{" "}
                        <strong className="text-ink">
                          {(activeMapStat.defenseWinRate * 100).toFixed(1)}%
                        </strong>{" "}
                        Defense WR vs{" "}
                        <strong className="text-ink">
                          {(activeMapStat.attackWinRate * 100).toFixed(1)}%
                        </strong>{" "}
                        Attack WR (n={activeMapStat.mapsPlayed} maps).
                      </>
                    )}
                  </p>
                ) : (
                  <p className="text-ink-subtle">No side split available for {displayedMap}.</p>
                )}
              </div>

              <div className="p-4 text-xs">
                <div className="mb-1 font-semibold text-positive">Utility Focus Call</div>
                {weakestUtil && strongestUtil && weakestUtil.metric !== strongestUtil.metric ? (
                  <p className="text-ink-muted tabular-nums">
                    Press <strong className="text-ink">{weakestUtil.metric}</strong> (
                    {weakestUtil.delta >= 0 ? "+" : ""}
                    {weakestUtil.delta.toFixed(1)} pp vs league) while respecting{" "}
                    <strong className="text-ink">{strongestUtil.metric}</strong> (
                    {strongestUtil.delta >= 0 ? "+" : ""}
                    {strongestUtil.delta.toFixed(1)} pp, n={weakestUtil.roundsSampled} rds).
                  </p>
                ) : weakestUtil ? (
                  <p className="text-ink-muted tabular-nums">
                    Track <strong className="text-ink">{weakestUtil.metric}</strong> (
                    {weakestUtil.delta >= 0 ? "+" : ""}
                    {weakestUtil.delta.toFixed(1)} pp vs league, n={weakestUtil.roundsSampled} rds).
                  </p>
                ) : (
                  <p className="text-ink-subtle">Insufficient utility rounds sampled.</p>
                )}
              </div>
            </div>
          </section>

          <section
            aria-label="Operator tendencies"
            className="rounded-lg border border-line bg-panel lg:col-span-6"
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div className="flex items-center gap-2">
                <Crosshair className="h-4 w-4 text-red-side" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-ink">
                  Operator Tendencies · {displayedMap}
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
                    aria-label={`Operator sightline heatmap on ${displayedMap}`}
                    className="h-52 w-full rounded border border-line bg-[#080C14]"
                  >
                    <MapFloorplan mapName={displayedMap} />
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
                          <text
                            x={z.x}
                            y={z.y - r - 1.2}
                            textAnchor="middle"
                            fill="#E6EDF7"
                            fontSize="3.2"
                          >
                            {Math.round(z.share * 100)}%
                          </text>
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
                      tabIndex={0}
                      onClick={() => onMapChange(m.mapName)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onMapChange(m.mapName);
                        }
                      }}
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

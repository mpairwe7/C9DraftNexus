import { Activity, RefreshCw } from "lucide-react";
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
import type { SimulateResponse } from "../api/types.ts";
import { useThemePalette } from "../store/uiStore.ts";

interface SeriesSimulatorProps {
  data: SimulateResponse | null;
  loading: boolean;
  onRerun: () => void;
}

export const SeriesSimulator = memo(function SeriesSimulator({
  data,
  loading,
  onRerun,
}: SeriesSimulatorProps) {
  const palette = useThemePalette();

  const distData = useMemo(
    () =>
      data
        ? Object.entries(data.scoreDistribution).map(([score, prob]) => ({
            score,
            pct: Math.round(prob * 1000) / 10,
          }))
        : [],
    [data],
  );

  return (
    <section
      aria-label="Bo5 series simulation"
      className="ds-panel cv-auto @container"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-positive" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ink">Bo5 Series Simulation</h2>
        </div>
        <button
          type="button"
          onClick={onRerun}
          disabled={loading}
          data-print="hide"
          className="ds-btn ds-btn-subtle"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          Re-simulate
        </button>
      </div>

      {!data ? (
        <div className="p-4" aria-busy="true" aria-label="Loading series simulation">
          <div className="h-40 animate-pulse rounded bg-elevated" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3 text-xs tabular-nums">
            <div>
              <span className="text-ink-muted">{data.teamAId} Series Odds: </span>
              <strong className="text-sm text-c9">
                {(data.teamASeriesWinProb * 100).toFixed(1)}%
              </strong>
            </div>
            <div>
              <span className="text-ink-muted">{data.teamBId}: </span>
              <strong className="text-sm text-red-side">
                {(data.teamBSeriesWinProb * 100).toFixed(1)}%
              </strong>
            </div>
            <div>
              <span className="text-ink-muted">E[games]: </span>
              <strong className="text-ink">{data.expectedGames.toFixed(2)}</strong>
            </div>
            <span className="text-[11px] text-ink-subtle">
              n={data.iterations} runs · seed {data.seed}
            </span>
          </div>

          <div
            role="group"
            aria-label={`Bo5 score distribution for ${data.teamAId} vs ${data.teamBId} across ${data.iterations} simulated series: ${distData
              .map((d) => `${d.score} ${d.pct}%`)
              .join(", ")}`}
            className="h-36 w-full"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={distData} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                <CartesianGrid stroke={palette.chartGrid} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="score" tick={{ fill: palette.chartAxis, fontSize: 11 }} />
                <YAxis tick={{ fill: palette.chartAxis, fontSize: 10 }} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: palette.panel,
                    border: `1px solid ${palette.lineStrong}`,
                    borderRadius: "6px",
                    fontSize: "12px",
                    color: palette.ink,
                  }}
                />
                <Bar dataKey="pct" name="Probability %" fill={palette.c9} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="space-y-2 border-t border-line pt-3">
            <h3 className="text-xs font-semibold text-ink">Fearless Role Pool Stress</h3>
            {data.roleStress.map((rs) => {
              const rounded = Math.round(rs.stressPct);
              const barColor =
                rs.stressPct >= 50
                  ? "bg-red-action"
                  : rs.stressPct >= 30
                    ? "bg-warn"
                    : "bg-c9-action";
              return (
                <div
                  key={rs.role}
                  className="grid grid-cols-[44px_1fr_82px] items-center gap-2 text-xs tabular-nums"
                >
                  <span className="font-medium text-ink-muted">{rs.role}</span>
                  <div
                    role="progressbar"
                    aria-label={`${rs.role} Fearless pool stress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={rounded}
                    aria-valuetext={`${rs.remainingViable} champions remaining, ${rounded}% stressed`}
                    className="h-2.5 overflow-hidden rounded-full bg-elevated"
                  >
                    <div
                      className={`h-full transition-[width] duration-200 ${barColor}`}
                      style={{ width: `${Math.min(100, rs.stressPct)}%` }}
                    />
                  </div>
                  <span className="text-right text-[11px] text-ink-muted">
                    {rs.remainingViable} left ({rs.stressPct.toFixed(0)}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
});

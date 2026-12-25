import { getCurrentGame, type DraftSeriesState } from "@c9/draft-engine";
import { TrendingUp } from "lucide-react";
import { memo, useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DEMO_SNAPSHOT, estimateBlueWinProbFromPicks } from "../api/demoSnapshot.ts";
import { useThemePalette } from "../store/uiStore.ts";

const CHAMP_NAMES = new Map(
  DEMO_SNAPSHOT.championCatalog.map((c) => [c.championId, c.displayName]),
);

interface DraftMomentumChartProps {
  series: DraftSeriesState;
  opponentId: string;
}

export const DraftMomentumChart = memo(function DraftMomentumChart({
  series,
  opponentId,
}: DraftMomentumChartProps) {
  const palette = useThemePalette();
  const game = getCurrentGame(series);

  const points = useMemo(() => {
    const bluePicks: string[] = [];
    const redPicks: string[] = [];
    const rows = [
      {
        step: "S0",
        label: "Start",
        bluePct: Math.round(estimateBlueWinProbFromPicks([], [], opponentId) * 1000) / 10,
      },
    ];
    for (const action of game.actions) {
      if (action.action === "PICK") {
        if (action.side === "BLUE") bluePicks.push(action.championId);
        else redPicks.push(action.championId);
      }
      const prob = estimateBlueWinProbFromPicks(bluePicks, redPicks, opponentId);
      rows.push({
        step: `S${action.stepIndex + 1}`,
        label: `${action.side} ${action.action}: ${CHAMP_NAMES.get(action.championId) ?? action.championId}`,
        bluePct: Math.round(prob * 1000) / 10,
      });
    }
    return rows;
  }, [game.actions, opponentId]);

  const currentPct = points[points.length - 1]?.bluePct ?? 50;
  const startPct = points[0]?.bluePct ?? 50;
  const swing = Math.round((currentPct - startPct) * 10) / 10;
  const swingLabel = swing >= 0 ? `+${swing.toFixed(1)}%` : `${swing.toFixed(1)}%`;

  return (
    <section
      aria-label="Draft momentum timeline"
      className="ds-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-c9" aria-hidden="true" />
          <h2 className="text-xs font-semibold text-ink">
            Game {game.gameNumber} Win-Probability Momentum
          </h2>
        </div>
        <div className="flex items-center gap-3 text-[11px] tabular-nums text-ink-muted">
          <span>
            {game.blueTeamId} Swing{" "}
            <strong className={swing >= 0 ? "text-positive" : "text-red-side"}>
              {swingLabel}
            </strong>
          </span>
          <span className="rounded border border-line bg-elevated px-1.5 py-0.5">
            Heuristic curve
          </span>
        </div>
      </div>

      <div
        role="group"
        aria-label={`${game.blueTeamId} Blue win probability curve from ${startPct.toFixed(1)}% at draft start to ${currentPct.toFixed(1)}% (${swingLabel} swing across ${game.actions.length} steps)`}
        className="h-32 w-full px-3 py-2"
      >
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={points} margin={{ top: 6, right: 8, left: -24, bottom: 0 }}>
            <CartesianGrid stroke={palette.chartGrid} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="step" tick={{ fill: palette.chartAxis, fontSize: 10 }} />
            <YAxis domain={[5, 95]} tick={{ fill: palette.chartAxis, fontSize: 10 }} unit="%" />
            <ReferenceLine y={50} stroke={palette.chartRef} strokeDasharray="4 4" />
            <Tooltip
              contentStyle={{
                backgroundColor: palette.panel,
                border: `1px solid ${palette.lineStrong}`,
                borderRadius: "6px",
                fontSize: "12px",
                color: palette.ink,
              }}
              formatter={(value: unknown) => [
                value !== undefined && value !== null ? `${String(value)}%` : "—",
                `${game.blueTeamId} Blue WR`,
              ]}
              labelFormatter={(_label: unknown, payload: readonly { payload?: { label?: string } }[]) =>
                payload?.[0]?.payload?.label ?? ""
              }
            />
            <Area
              type="monotone"
              dataKey="bluePct"
              stroke={palette.c9}
              strokeWidth={2}
              fill={palette.c9}
              fillOpacity={0.14}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
});

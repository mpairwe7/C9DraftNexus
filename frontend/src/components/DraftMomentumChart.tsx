import { getCurrentGame, type DraftSeriesState } from "@c9/draft-engine";
import { TrendingUp } from "lucide-react";
import { useMemo } from "react";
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

const CHAMP_NAMES = new Map(
  DEMO_SNAPSHOT.championCatalog.map((c) => [c.championId, c.displayName]),
);

interface DraftMomentumChartProps {
  series: DraftSeriesState;
  opponentId: string;
}

export function DraftMomentumChart({ series, opponentId }: DraftMomentumChartProps) {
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

  return (
    <section
      aria-label="Draft momentum timeline"
      className="rounded-lg border border-line bg-panel"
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
            Swing{" "}
            <strong className={swing >= 0 ? "text-positive" : "text-red-side"}>
              {swing >= 0 ? `+${swing.toFixed(1)}%` : `${swing.toFixed(1)}%`}
            </strong>
          </span>
          {DEMO_SNAPSHOT.modelCvBrierScore !== null ? (
            <span className="rounded border border-line bg-elevated px-1.5 py-0.5">
              5-fold Brier {DEMO_SNAPSHOT.modelCvBrierScore.toFixed(3)}
            </span>
          ) : null}
        </div>
      </div>

      <div className="h-32 w-full px-3 py-2">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={points} margin={{ top: 6, right: 8, left: -24, bottom: 0 }}>
            <CartesianGrid stroke="#24324A" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="step" tick={{ fill: "#93A4BD", fontSize: 10 }} />
            <YAxis domain={[20, 80]} tick={{ fill: "#93A4BD", fontSize: 10 }} unit="%" />
            <ReferenceLine y={50} stroke="#475569" strokeDasharray="4 4" />
            <Tooltip
              contentStyle={{
                backgroundColor: "#111827",
                border: "1px solid #24324A",
                borderRadius: "6px",
                fontSize: "12px",
                color: "#E6EDF7",
              }}
              formatter={(value: unknown) => [`${String(value)}%`, `${game.blueTeamId} Blue WR`]}
              labelFormatter={(_label: unknown, payload: readonly { payload?: { label?: string } }[]) =>
                payload?.[0]?.payload?.label ?? ""
              }
            />
            <Area
              type="monotone"
              dataKey="bluePct"
              stroke="#00AEEF"
              strokeWidth={2}
              fill="#00AEEF"
              fillOpacity={0.14}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

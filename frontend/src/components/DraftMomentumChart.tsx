import { getCurrentGame, type DraftSeriesState } from "@c9/draft-engine";
import { TrendingUp } from "lucide-react";
import { memo, useMemo } from "react";
import { DEMO_SNAPSHOT, estimateBlueWinProbFromPicks } from "../api/demoSnapshot.ts";
import { LazyMomentumChart } from "./LazyCharts.tsx";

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
  const game = getCurrentGame(series);

  const points = useMemo(() => {
    const bluePicks: string[] = [];
    const redPicks: string[] = [];
    const rows = [
      {
        step: "S0",
        label: "Start",
        bluePct: Math.round(estimateBlueWinProbFromPicks([], [], opponentId, game.gameNumber) * 1000) / 10,
      },
    ];
    for (const action of game.actions) {
      if (action.action === "PICK") {
        if (action.side === "BLUE") bluePicks.push(action.championId);
        else redPicks.push(action.championId);
      }
      const prob = estimateBlueWinProbFromPicks(bluePicks, redPicks, opponentId, game.gameNumber);
      rows.push({
        step: `S${action.stepIndex + 1}`,
        label: `${action.side} ${action.action}: ${CHAMP_NAMES.get(action.championId) ?? action.championId}`,
        bluePct: Math.round(prob * 1000) / 10,
      });
    }
    return rows;
  }, [game.actions, game.gameNumber, opponentId]);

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
            Win model estimate
          </span>
        </div>
      </div>

      <div
        role="group"
        aria-label={`${game.blueTeamId} Blue win probability curve from ${startPct.toFixed(1)}% at draft start to ${currentPct.toFixed(1)}% (${swingLabel} swing across ${game.actions.length} steps)`}
        className="h-32 w-full px-3 py-2"
      >
        <LazyMomentumChart points={points} blueTeamId={game.blueTeamId} />
      </div>
    </section>
  );
});

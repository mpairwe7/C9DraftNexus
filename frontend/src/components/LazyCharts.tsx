import { lazy, Suspense, type ComponentType } from "react";
import type { MomentumChartProps, PresenceChartProps, ScoreChartProps } from "./DraftCharts.tsx";

function ChartUnavailable() {
  return (
    <p className="grid h-full place-items-center text-xs text-ink-muted">
      Chart could not be loaded. Reload to try again.
    </p>
  );
}

/** The chart library is nearly half of the JavaScript, so it loads after the board is usable. */
function deferChart<Props extends object>(
  pick: (charts: typeof import("./DraftCharts.tsx")) => ComponentType<Props>,
): ComponentType<Props> {
  const Chart = lazy<ComponentType<Props>>(() =>
    import("./DraftCharts.tsx").then(
      (charts) => ({ default: pick(charts) }),
      () => ({ default: ChartUnavailable }),
    ),
  );
  return function DeferredChart(props) {
    return (
      <Suspense fallback={null}>
        <Chart {...props} />
      </Suspense>
    );
  };
}

export const LazyMomentumChart = deferChart<MomentumChartProps>((c) => c.MomentumChart);
export const LazyScoreChart = deferChart<ScoreChartProps>((c) => c.ScoreChart);
export const LazyPresenceChart = deferChart<PresenceChartProps>((c) => c.PresenceChart);

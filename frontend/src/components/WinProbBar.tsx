import { DEMO_SNAPSHOT, winModelLacksSkill } from "../api/demoSnapshot.ts";
import type { WinProbEstimate } from "../api/types.ts";

interface WinProbBarProps {
  blueTeamId: string;
  redTeamId: string;
  winProb: WinProbEstimate | null;
  loading: boolean;
}

export function WinProbBar({ blueTeamId, redTeamId, winProb, loading }: WinProbBarProps) {
  const bluePct = winProb ? Math.round(winProb.blueWinProb * 1000) / 10 : 50;
  const redPct = winProb ? Math.round(winProb.redWinProb * 1000) / 10 : 50;
  // Shown while loading too, so the board below does not move when the estimate arrives.
  const skill = winProb ?? DEMO_SNAPSHOT.initialRecommendations.winProb;
  const delta = winProb ? Math.round(winProb.deltaFromNeutral * 1000) / 10 : 0;

  return (
    <div className="border-b border-line bg-panel px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-c9">{blueTeamId} Blue</span>
          <span className="tabular-nums text-sm font-semibold text-ink">
            {loading && !winProb ? "—" : `${bluePct.toFixed(1)}%`}
          </span>
        </div>

        <div className="flex items-center gap-3 text-ink-muted tabular-nums">
          <span>
            Delta{" "}
            <strong
              className={
                delta > 0 ? "text-positive" : delta < 0 ? "text-red-side" : "text-ink"
              }
            >
              {delta >= 0 ? `+${delta.toFixed(1)}%` : `${delta.toFixed(1)}%`}
            </strong>
          </span>
          <span className="rounded border border-line bg-elevated px-1.5 py-0.5 text-[11px]">
            n={winProb?.sampleSize ?? 0}
          </span>
          <span className="hidden text-[11px] text-ink-subtle sm:inline">
            {winProb?.modelSource === "sklearn_logreg" ? "Logistic regression" : "Empirical-Bayes"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="tabular-nums text-sm font-semibold text-ink">
            {loading && !winProb ? "—" : `${redPct.toFixed(1)}%`}
          </span>
          <span className="font-semibold text-red-side">{redTeamId} Red</span>
        </div>
      </div>

      <div
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-elevated"
        role="meter"
        aria-label="Blue side win probability"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={bluePct}
        aria-valuetext={`${blueTeamId} ${bluePct.toFixed(1)}%, ${redTeamId} ${redPct.toFixed(1)}%`}
      >
        <div
          className="h-full bg-c9-action transition-[width] duration-200 ease-out"
          style={{ width: `${bluePct}%` }}
        />
        <div
          className="h-full bg-red-action transition-[width] duration-200 ease-out"
          style={{ width: `${redPct}%` }}
        />
      </div>

      {winModelLacksSkill(skill) ? (
        <p className="mt-2 text-[11px] text-warn">
          Treat as roughly even odds. In cross-validation this model did no better than always
          guessing the average (Brier {skill.cvBrierScore?.toFixed(3)} vs{" "}
          {skill.baselineBrierScore?.toFixed(3)}, lower is better).
        </p>
      ) : null}
    </div>
  );
}

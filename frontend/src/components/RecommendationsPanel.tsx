import { ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import { useState } from "react";
import type { ConfidenceTier, RecommendResponse } from "../api/types.ts";

function tierBadgeClass(tier: ConfidenceTier): string {
  if (tier === "high") return "border-positive/45 bg-positive/12 text-positive";
  if (tier === "medium") return "border-c9/45 bg-c9/12 text-c9";
  return "border-warn/45 bg-warn/12 text-warn";
}

interface RecommendationsPanelProps {
  data: RecommendResponse | null;
  loading: boolean;
  onApply: (championId: string) => void;
}

export function RecommendationsPanel({ data, loading, onApply }: RecommendationsPanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <section
      aria-label="Evidence-first recommendations"
      className="ds-panel @container"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-c9" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ink">
            {data?.nextAction ? `Top ${data.nextAction} Recommendations` : "Recommendations"}
          </h2>
        </div>
        {data ? (
          <div className="flex items-center gap-2 text-[11px] text-ink-muted tabular-nums">
            <span className="rounded border border-line bg-elevated px-2 py-0.5">
              {data.filterSummary}
            </span>
            <span>{data.computeMs.toFixed(1)} ms</span>
          </div>
        ) : null}
      </div>

      {loading && !data ? (
        <div className="space-y-2 p-4" aria-busy="true" aria-label="Loading recommendations">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-14 animate-pulse rounded bg-elevated" />
          ))}
        </div>
      ) : !data || data.recommendations.length === 0 ? (
        <div className="px-4 py-6 text-xs text-ink-muted">
          No active draft action remaining. Record the game winner on the draft board or reset to start a new game.
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {data.recommendations.map((item) => {
            const expanded = expandedId === item.championId;
            const evidenceId = `rec-evidence-${item.championId}`;
            return (
              <li key={item.championId} className="px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-ink">
                        {item.displayName}
                      </span>
                      <span className="rounded border border-line bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                        {item.role}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium capitalize tabular-nums ${tierBadgeClass(
                          item.confidenceTier,
                        )}`}
                      >
                        {item.confidenceTier} · n={item.sampleSize}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-ink-muted">
                      <span>
                        Win Δ{" "}
                        <strong
                          className={
                            item.winDelta >= 0 ? "text-positive" : "text-red-side"
                          }
                        >
                          {item.winDelta >= 0 ? "+" : ""}
                          {(item.winDelta * 100).toFixed(1)}%
                        </strong>
                      </span>
                      <span>Comfort {Math.round(item.comfortHit * 100)}%</span>
                      <span>Propensity {Math.round(item.propensity * 100)}%</span>
                      <span>Score {item.score.toFixed(1)}</span>
                    </div>

                    <p className="mt-1 text-xs text-ink-subtle">{item.rationale}</p>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1.5" data-print="hide">
                    <button
                      type="button"
                      aria-label={`${item.action === "BAN" ? "Ban" : "Pick"} ${item.displayName}`}
                      onClick={() => onApply(item.championId)}
                      className={`ds-btn px-3 ${
                        item.action === "BAN" ? "ds-btn-danger" : "ds-btn-primary"
                      }`}
                    >
                      {item.action === "BAN" ? "Ban" : "Pick"}
                    </button>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-controls={evidenceId}
                      onClick={() => setExpandedId(expanded ? null : item.championId)}
                      className="inline-flex min-h-[max(28px,var(--control-min-h))] items-center gap-1 rounded px-1.5 text-[11px] text-ink-muted hover:bg-elevated hover:text-ink"
                    >
                      Evidence
                      {expanded ? (
                        <ChevronUp className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3 w-3" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {expanded ? (
                  <div
                    id={evidenceId}
                    className="mt-2.5 grid grid-cols-2 gap-2 rounded border border-line bg-canvas/70 p-2.5 text-[11px] text-ink-muted tabular-nums"
                  >
                    <div>
                      <span className="text-ink-subtle">Source: </span>
                      <span className="text-ink">{item.evidence.source}</span>
                    </div>
                    <div>
                      <span className="text-ink-subtle">Filter: </span>
                      <span className="text-ink">
                        {item.evidence.side} ·{" "}
                        {item.evidence.gameNumber !== null && item.evidence.gameNumber !== undefined
                          ? `G${item.evidence.gameNumber}`
                          : "All Games"}{" "}
                        · {item.evidence.patchWindow}
                      </span>
                    </div>
                    <div>
                      <span className="text-ink-subtle">Record: </span>
                      <span className="text-ink">
                        {item.evidence.wins}W / {item.evidence.picks}P / {item.evidence.bans}B
                      </span>
                    </div>
                    <div>
                      <span className="text-ink-subtle">Synergy / Counter: </span>
                      <span className="text-ink">
                        +{(item.synergyBonus * 100).toFixed(1)}% / +
                        {(item.counterBonus * 100).toFixed(1)}%
                      </span>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

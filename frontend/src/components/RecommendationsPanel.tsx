import { getCurrentGame, getNextStep, type DraftSeriesState } from "@c9/draft-engine";
import { ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { DEMO_SNAPSHOT, estimateBlueWinProbFromPicks } from "../api/demoSnapshot.ts";
import type { ConfidenceTier, RecommendResponse, Role } from "../api/types.ts";

const CHAMP_META = new Map(
  DEMO_SNAPSHOT.championCatalog.map((c) => [c.championId, c]),
);

function tierBadgeClass(tier: ConfidenceTier): string {
  if (tier === "high") return "border-positive/45 bg-positive/12 text-positive";
  if (tier === "medium") return "border-c9/45 bg-c9/12 text-c9";
  return "border-warn/45 bg-warn/12 text-warn";
}

interface RecommendationsPanelProps {
  data: RecommendResponse | null;
  loading: boolean;
  isStale?: boolean;
  historyMode?: boolean;
  series: DraftSeriesState;
  opponentId: string;
  onApply: (championId: string) => void;
}

interface WhatIfPreview {
  summary: string;
  detail: string;
}

export function RecommendationsPanel({
  data,
  loading,
  isStale = false,
  historyMode = false,
  series,
  opponentId,
  onApply,
}: RecommendationsPanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const game = getCurrentGame(series);
  const nextStep = getNextStep(series);
  const dataMatchesStep =
    !isStale &&
    data !== null &&
    nextStep !== null &&
    data.nextStepIndex === game.actions.length &&
    data.nextTeamId === nextStep.teamId;

  const previews = useMemo(() => {
    const map = new Map<string, WhatIfPreview>();
    if (!dataMatchesStep || !data || !nextStep) return map;
    const isBlue = nextStep.side === "BLUE";
    const baseBlue = estimateBlueWinProbFromPicks(game.bluePicks, game.redPicks, opponentId, game.gameNumber);
    const allyPicks = isBlue ? game.bluePicks : game.redPicks;
    const oppPicks = isBlue ? game.redPicks : game.bluePicks;
    const allyRoles = new Set<Role>();
    for (const id of allyPicks) {
      const r = CHAMP_META.get(id)?.role;
      if (r) allyRoles.add(r);
    }
    const oppRoles = new Set<Role>();
    for (const id of oppPicks) {
      const r = CHAMP_META.get(id)?.role;
      if (r) oppRoles.add(r);
    }

    for (const item of data.recommendations) {
      if (nextStep.action === "PICK") {
        const nextBluePicks = isBlue ? [...game.bluePicks, item.championId] : game.bluePicks;
        const nextRedPicks = isBlue ? game.redPicks : [...game.redPicks, item.championId];
        const projBlue = estimateBlueWinProbFromPicks(nextBluePicks, nextRedPicks, opponentId, game.gameNumber);
        const sideBase = isBlue ? baseBlue : 1 - baseBlue;
        const sideProj = isBlue ? projBlue : 1 - projBlue;
        const shiftPp = (sideProj - sideBase) * 100;
        const roleNote = allyRoles.has(item.role)
          ? `Flex ${item.role}`
          : `Fills open ${item.role}`;
        const tags = (CHAMP_META.get(item.championId)?.tags ?? []).slice(0, 2);
        const shiftStr = `${shiftPp >= 0 ? "+" : ""}${shiftPp.toFixed(1)} pp`;
        map.set(item.championId, {
          summary: `What-if: Proj ${nextStep.teamId} ${(sideProj * 100).toFixed(1)}% (${shiftStr}) · ${roleNote}`,
          detail:
            tags.length > 0
              ? `14.22-14.24 win model · Adds ${tags.join(", ")} tags`
              : "14.22-14.24 win model · Neutral comp profile",
        });
      } else {
        const oppTeam = isBlue ? game.redTeamId : game.blueTeamId;
        const roleNote = oppRoles.has(item.role)
          ? `Denies ${item.role} depth`
          : `Blocks open opp ${item.role}`;
        const presencePct = Math.round(item.propensity * 100);
        const teamOverlapPct = Math.round(item.comfortHit * 100);
        map.set(item.championId, {
          summary: `What-if: ${roleNote} · Opp presence ${presencePct}%`,
          detail: `Targets ${oppTeam} priority · ${nextStep.teamId} comfort overlap ${teamOverlapPct}%`,
        });
      }
    }
    return map;
  }, [dataMatchesStep, data, nextStep, game.bluePicks, game.redPicks, game.blueTeamId, game.redTeamId, game.gameNumber, opponentId]);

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
            const preview = previews.get(item.championId);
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

                    {preview ? (
                      <div className="mt-1 text-[11px] font-medium tabular-nums text-c9">
                        {preview.summary}
                      </div>
                    ) : null}

                    <p className="mt-1 text-xs text-ink-subtle">{item.rationale}</p>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1.5" data-print="hide">
                    <button
                      type="button"
                      disabled={historyMode || !dataMatchesStep}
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
                    {preview ? (
                      <div className="col-span-2 border-t border-line/60 pt-1.5">
                        <span className="text-ink-subtle">What-if detail: </span>
                        <span className="text-ink">{preview.detail}</span>
                      </div>
                    ) : null}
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

import {
  getCurrentGame,
  getFirstPickSide,
  getNextStep,
  type DraftError,
  type DraftSeriesState,
  type Side,
} from "@c9/draft-engine";
import {
  AlertTriangle,
  ArrowLeftRight,
  Bot,
  CheckCircle2,
  FastForward,
  History,
  ListOrdered,
  Trophy,
  Undo2,
  X,
} from "lucide-react";
import { useMemo, useRef } from "react";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";
import type { Role, WinProbEstimate } from "../api/types.ts";
import { WinProbBar } from "./WinProbBar.tsx";

const ROLES: Role[] = ["TOP", "JNG", "MID", "BOT", "SUP"];
const CHAMP_META = new Map(
  DEMO_SNAPSHOT.championCatalog.map((c) => [c.championId, c]),
);

function champLabel(id: string | undefined): string {
  if (!id) return "—";
  return CHAMP_META.get(id)?.displayName ?? id;
}

function summarizeComp(picks: readonly string[]): {
  filledRoles: Set<Role>;
  topTags: string[];
} {
  const filledRoles = new Set<Role>();
  const tagCounts = new Map<string, number>();
  for (const id of picks) {
    const meta = CHAMP_META.get(id);
    if (!meta) continue;
    filledRoles.add(meta.role);
    for (const tag of meta.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }
  const topTags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([tag]) => tag);
  return { filledRoles, topTags };
}

interface DraftBoardProps {
  series: DraftSeriesState;
  viewedGameIndex: number | null;
  winProb: WinProbEstimate | null;
  loadingRecs: boolean;
  lastError: DraftError | null;
  demoBanner: string | null;
  onViewGame: (index: number | null) => void;
  onUndo: () => void;
  onSwapSides: () => void;
  onSetFirstPick: (side: Side) => void;
  onCompleteGame: (winnerTeamId: string) => void;
  onAiStep: () => void;
  onAutoFillGame: () => void;
  onDismissError: () => void;
}

export function DraftBoard({
  series,
  viewedGameIndex,
  winProb,
  loadingRecs,
  lastError,
  demoBanner,
  onViewGame,
  onUndo,
  onSwapSides,
  onSetFirstPick,
  onCompleteGame,
  onAiStep,
  onAutoFillGame,
  onDismissError,
}: DraftBoardProps) {
  const liveTabRef = useRef<HTMLButtonElement | null>(null);
  const liveGame = getCurrentGame(series);
  const activeIndex =
    viewedGameIndex !== null && viewedGameIndex >= 0 && viewedGameIndex < series.games.length
      ? viewedGameIndex
      : series.currentGameIndex;
  const displayedGame = series.games[activeIndex] ?? liveGame;
  const isViewingHistory = activeIndex !== series.currentGameIndex;
  const nextStep = isViewingHistory ? null : getNextStep(series);
  const redPicksFirst = getFirstPickSide(displayedGame) === "RED";
  const canSwap =
    !isViewingHistory && !series.completed && !liveGame.completed && liveGame.actions.length === 0;
  const readyForWinner =
    !isViewingHistory && !series.completed && !liveGame.completed && liveGame.actions.length === 20;
  const canSpar =
    !isViewingHistory && !series.completed && !liveGame.completed && liveGame.actions.length < 20;

  const blueComp = useMemo(() => summarizeComp(displayedGame.bluePicks), [displayedGame.bluePicks]);
  const redComp = useMemo(() => summarizeComp(displayedGame.redPicks), [displayedGame.redPicks]);

  return (
    <section
      aria-label="Fearless Bo5 draft board"
      className="ds-panel @container overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold text-ink">
            Game {displayedGame.gameNumber} of 5 · Fearless Bo5
          </h2>
          <span className="tabular-nums rounded border border-line bg-elevated px-2 py-0.5 text-xs font-medium text-ink">
            {series.teamAId} {series.teamAWins} – {series.teamBWins} {series.teamBId}
          </span>
          <span className="tabular-nums text-xs text-ink-muted">
            {isViewingHistory
              ? "Completed history"
              : `Step ${Math.min(displayedGame.actions.length + 1, 20)} / 20`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" data-print="hide">
          <button
            type="button"
            onClick={onAiStep}
            disabled={!canSpar}
            className="ds-btn border border-c9/50 bg-c9/12 text-c9 hover:bg-c9/20"
            title="Apply the top-ranked legal recommendation for the current step"
          >
            <Bot className="h-3.5 w-3.5" aria-hidden="true" />
            AI Step
          </button>
          <button
            type="button"
            onClick={onAutoFillGame}
            disabled={!canSpar}
            className="ds-btn ds-btn-subtle"
            title="Fill remaining steps of this game with top legal recommendations"
          >
            <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
            Auto-Fill Game
          </button>
          <button
            type="button"
            onClick={onSwapSides}
            disabled={!canSwap}
            className="ds-btn ds-btn-subtle"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            Swap Sides
          </button>
          <button
            type="button"
            aria-pressed={redPicksFirst}
            onClick={() => onSetFirstPick(redPicksFirst ? "BLUE" : "RED")}
            disabled={!canSwap}
            className={`ds-btn ${
              redPicksFirst ? "border border-red-side/50 bg-red-side/12 text-red-side" : "ds-btn-subtle"
            }`}
            title="First Selection: the side that picks first also bans first. Set it before the first ban."
          >
            <ListOrdered className="h-3.5 w-3.5" aria-hidden="true" />
            Red Picks First
          </button>
          <button
            type="button"
            onClick={onUndo}
            disabled={isViewingHistory || liveGame.actions.length === 0 || series.completed}
            className="ds-btn ds-btn-subtle"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            Undo
          </button>
        </div>
      </div>

      {series.games.length > 1 ? (
        <div
          role="group"
          aria-label="Series game history"
          data-print="hide"
          className="flex flex-wrap items-center gap-1.5 border-b border-line bg-canvas/55 px-4 py-2"
        >
          <History className="mr-1 h-3.5 w-3.5 text-ink-subtle" aria-hidden="true" />
          {series.games.map((g, idx) => {
            const isSelected = idx === activeIndex;
            const isLive = idx === series.currentGameIndex && !series.completed;
            const label = g.completed && g.winnerTeamId
              ? `G${g.gameNumber} · ${g.winnerTeamId} W`
              : isLive
                ? `G${g.gameNumber} · Live`
                : `G${g.gameNumber}`;
            return (
              <button
                key={`hist-g${g.gameNumber}`}
                ref={idx === series.currentGameIndex ? liveTabRef : undefined}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onViewGame(idx === series.currentGameIndex ? null : idx)}
                className={`ds-btn px-2.5 text-[11px] tabular-nums ${
                  isSelected
                    ? "bg-c9-action font-semibold text-on-c9"
                    : "border border-line-strong bg-panel text-ink-muted hover:border-c9 hover:text-ink"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      ) : null}

      <WinProbBar
        blueTeamId={displayedGame.blueTeamId}
        redTeamId={displayedGame.redTeamId}
        winProb={isViewingHistory ? null : winProb}
        loading={!isViewingHistory && loadingRecs}
      />

      {demoBanner ? (
        <div className="flex items-center gap-2 border-b border-line bg-c9/10 px-4 py-2 text-xs text-ink">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-c9" aria-hidden="true" />
          <span>{demoBanner}</span>
        </div>
      ) : null}

      {lastError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-red-side/45 bg-red-side/12 px-4 py-2 text-xs text-ink"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-side" aria-hidden="true" />
            <span>
              <strong className="font-mono text-[11px]">{lastError.code}</strong> — {lastError.message}
            </span>
          </div>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={onDismissError}
            className="ds-icon-btn"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 divide-y divide-line @3xl:grid-cols-[1fr_240px_1fr] @3xl:divide-x @3xl:divide-y-0">
        <div className="p-[var(--panel-pad)]">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-c9">
              {displayedGame.blueTeamId} (Blue{redPicksFirst ? "" : ", first pick"})
            </span>
            <span className="text-[11px] text-ink-muted tabular-nums">
              {displayedGame.bluePicks.length}/5 Picks
            </span>
          </div>

          <div className="mb-3 flex flex-wrap gap-1.5">
            {Array.from({ length: 5 }).map((_, i) => {
              const isActiveBan =
                nextStep?.side === "BLUE" &&
                nextStep.action === "BAN" &&
                nextStep.slot === i + 1;
              return (
                <span
                  key={`bb-${i}`}
                  aria-current={isActiveBan ? "step" : undefined}
                  data-active-slot={isActiveBan ? "true" : undefined}
                  className={`rounded border px-2 py-1 text-[11px] tabular-nums ${
                    isActiveBan
                      ? "border-c9 bg-c9/15 font-semibold text-c9"
                      : displayedGame.blueBans[i]
                        ? "border-c9/30 bg-elevated text-ink-muted line-through"
                        : "border-dashed border-line-strong text-ink-subtle"
                  }`}
                >
                  {displayedGame.blueBans[i] ? champLabel(displayedGame.blueBans[i]) : `Ban ${i + 1}`}
                  {isActiveBan ? <span className="sr-only"> (active step)</span> : null}
                </span>
              );
            })}
          </div>

          <ol className="space-y-1.5">
            {Array.from({ length: 5 }).map((_, i) => {
              const pick = displayedGame.bluePicks[i];
              const isActive =
                nextStep?.side === "BLUE" &&
                nextStep.action === "PICK" &&
                nextStep.slot === i + 1;
              return (
                <li
                  key={`bp-${i}`}
                  aria-current={isActive ? "step" : undefined}
                  data-active-slot={isActive ? "true" : undefined}
                  className={`flex items-center justify-between rounded border px-3 py-2 text-xs transition-colors ${
                    isActive
                      ? "border-c9 bg-c9/15 text-ink"
                      : pick
                        ? "border-line bg-elevated text-ink"
                        : "border-line/70 bg-canvas/60 text-ink-subtle"
                  }`}
                >
                  <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                    B{i + 1}
                  </span>
                  <span className="font-medium">
                    {pick ? champLabel(pick) : "Open slot"}
                    {isActive ? <span className="sr-only"> (active step)</span> : null}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2.5 text-[10px]">
            <div className="flex gap-1">
              {ROLES.map((r) => {
                const filled = blueComp.filledRoles.has(r);
                return (
                  <span
                    key={`br-${r}`}
                    className={`rounded border px-1.5 py-0.5 font-medium ${
                      filled
                        ? "border-c9/50 bg-c9/20 text-c9"
                        : "border-dashed border-line-strong bg-canvas text-ink-subtle"
                    }`}
                  >
                    {r}
                    <span className="sr-only">
                      {` ${displayedGame.blueTeamId} ${filled ? "filled" : "open"}`}
                    </span>
                  </span>
                );
              })}
            </div>
            {blueComp.topTags.length > 0 ? (
              <span className="capitalize text-ink-muted">
                {blueComp.topTags.join(" · ")}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col items-center justify-center gap-3 bg-canvas/50 p-[var(--panel-pad)] text-center">
          {isViewingHistory ? (
            <>
              <Trophy className="h-6 w-6 text-positive" aria-hidden="true" />
              <div className="text-sm font-semibold text-ink">
                Game {displayedGame.gameNumber} Winner: {displayedGame.winnerTeamId ?? "—"}
              </div>
              <p className="text-xs text-ink-muted">
                10 champions locked into Fearless Vault
              </p>
              <button
                type="button"
                onClick={() => {
                  onViewGame(null);
                  liveTabRef.current?.focus();
                }}
                className="ds-btn ds-btn-primary w-full"
              >
                Return to Live Game {liveGame.gameNumber}
              </button>
            </>
          ) : series.completed ? (
            <>
              <Trophy className="h-6 w-6 text-positive" aria-hidden="true" />
              <div className="text-sm font-semibold text-ink">Series Complete</div>
              <p className="text-xs text-ink-muted">
                {series.winnerTeamId} won {series.teamAWins}–{series.teamBWins} with{" "}
                <span className="tabular-nums">{series.fearlessLockouts.length}</span> champs locked.
              </p>
            </>
          ) : readyForWinner ? (
            <>
              <div className="text-xs font-semibold text-ink">
                Game {liveGame.gameNumber} draft complete
              </div>
              <p className="text-xs text-ink-muted">
                {liveGame.gameNumber >= 5
                  ? "Record the winner to finish this Bo5 series."
                  : "Record the winner to lock all 10 picked champions and advance the series (or close it out on 3 wins)."}
              </p>
              <div className="flex w-full flex-col gap-2">
                <button
                  type="button"
                  onClick={() => onCompleteGame(liveGame.blueTeamId)}
                  className="ds-btn ds-btn-primary w-full"
                >
                  {liveGame.blueTeamId} Wins Game {liveGame.gameNumber}
                </button>
                <button
                  type="button"
                  onClick={() => onCompleteGame(liveGame.redTeamId)}
                  className="ds-btn ds-btn-danger w-full"
                >
                  {liveGame.redTeamId} Wins Game {liveGame.gameNumber}
                </button>
              </div>
            </>
          ) : nextStep ? (
            <>
              <span
                className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                  nextStep.side === "BLUE"
                    ? "border-c9/50 bg-c9/15 text-c9"
                    : "border-red-side/50 bg-red-side/15 text-red-side"
                }`}
              >
                {nextStep.side} · {nextStep.action} {nextStep.slot}
              </span>
              <div className="text-base font-semibold text-ink">{nextStep.teamId}</div>
              <p className="text-xs text-ink-muted">
                Phase {nextStep.phase.replace("_", " ")} — pick from recommendations, pool, or click AI Step.
              </p>
              <div className="tabular-nums text-[11px] text-ink-subtle">
                {series.fearlessLockouts.length} series Fearless lockouts active
              </div>
            </>
          ) : null}
        </div>

        <div className="p-[var(--panel-pad)]">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[11px] text-ink-muted tabular-nums">
              {displayedGame.redPicks.length}/5 Picks
            </span>
            <span className="text-xs font-semibold text-red-side">
              {displayedGame.redTeamId} (Red{redPicksFirst ? ", first pick" : ""})
            </span>
          </div>

          <div className="mb-3 flex flex-wrap justify-end gap-1.5">
            {Array.from({ length: 5 }).map((_, i) => {
              const isActiveBan =
                nextStep?.side === "RED" &&
                nextStep.action === "BAN" &&
                nextStep.slot === i + 1;
              return (
                <span
                  key={`rb-${i}`}
                  aria-current={isActiveBan ? "step" : undefined}
                  data-active-slot={isActiveBan ? "true" : undefined}
                  className={`rounded border px-2 py-1 text-[11px] tabular-nums ${
                    isActiveBan
                      ? "border-red-side bg-red-side/15 font-semibold text-red-side"
                      : displayedGame.redBans[i]
                        ? "border-red-side/30 bg-elevated text-ink-muted line-through"
                        : "border-dashed border-line-strong text-ink-subtle"
                  }`}
                >
                  {displayedGame.redBans[i] ? champLabel(displayedGame.redBans[i]) : `Ban ${i + 1}`}
                  {isActiveBan ? <span className="sr-only"> (active step)</span> : null}
                </span>
              );
            })}
          </div>

          <ol className="space-y-1.5">
            {Array.from({ length: 5 }).map((_, i) => {
              const pick = displayedGame.redPicks[i];
              const isActive =
                nextStep?.side === "RED" &&
                nextStep.action === "PICK" &&
                nextStep.slot === i + 1;
              return (
                <li
                  key={`rp-${i}`}
                  aria-current={isActive ? "step" : undefined}
                  data-active-slot={isActive ? "true" : undefined}
                  className={`flex items-center justify-between rounded border px-3 py-2 text-xs transition-colors ${
                    isActive
                      ? "border-red-side bg-red-side/15 text-ink"
                      : pick
                        ? "border-line bg-elevated text-ink"
                        : "border-line/70 bg-canvas/60 text-ink-subtle"
                  }`}
                >
                  <span className="font-medium">
                    {pick ? champLabel(pick) : "Open slot"}
                    {isActive ? <span className="sr-only"> (active step)</span> : null}
                  </span>
                  <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                    R{i + 1}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2.5 text-[10px]">
            {redComp.topTags.length > 0 ? (
              <span className="capitalize text-ink-muted">
                {redComp.topTags.join(" · ")}
              </span>
            ) : (
              <span />
            )}
            <div className="flex gap-1">
              {ROLES.map((r) => {
                const filled = redComp.filledRoles.has(r);
                return (
                  <span
                    key={`rr-${r}`}
                    className={`rounded border px-1.5 py-0.5 font-medium ${
                      filled
                        ? "border-red-side/50 bg-red-side/20 text-red-side"
                        : "border-dashed border-line-strong bg-canvas text-ink-subtle"
                    }`}
                  >
                    {r}
                    <span className="sr-only">
                      {` ${displayedGame.redTeamId} ${filled ? "filled" : "open"}`}
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

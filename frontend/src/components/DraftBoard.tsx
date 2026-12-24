import {
  getCurrentGame,
  getNextStep,
  type DraftError,
  type DraftSeriesState,
} from "@c9/draft-engine";
import {
  AlertTriangle,
  ArrowLeftRight,
  Bot,
  CheckCircle2,
  FastForward,
  Trophy,
  Undo2,
  X,
} from "lucide-react";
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
  winProb: WinProbEstimate | null;
  loadingRecs: boolean;
  lastError: DraftError | null;
  demoBanner: string | null;
  onUndo: () => void;
  onSwapSides: () => void;
  onCompleteGame: (winnerTeamId: string) => void;
  onAiStep: () => void;
  onAutoFillGame: () => void;
  onDismissError: () => void;
}

export function DraftBoard({
  series,
  winProb,
  loadingRecs,
  lastError,
  demoBanner,
  onUndo,
  onSwapSides,
  onCompleteGame,
  onAiStep,
  onAutoFillGame,
  onDismissError,
}: DraftBoardProps) {
  const game = getCurrentGame(series);
  const nextStep = getNextStep(series);
  const canSwap = !series.completed && !game.completed && game.actions.length === 0;
  const readyForWinner = !series.completed && !game.completed && game.actions.length === 20;
  const canSpar = !series.completed && !game.completed && game.actions.length < 20;

  const blueComp = summarizeComp(game.bluePicks);
  const redComp = summarizeComp(game.redPicks);

  return (
    <section
      aria-label="Fearless Bo5 draft board"
      className="overflow-hidden rounded-lg border border-line bg-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold text-ink">
            Game {game.gameNumber} of 5 · Fearless Bo5
          </h2>
          <span className="tabular-nums rounded border border-line bg-elevated px-2 py-0.5 text-xs font-medium text-ink">
            {series.teamAId} {series.teamAWins} – {series.teamBWins} {series.teamBId}
          </span>
          <span className="tabular-nums text-xs text-ink-muted">
            Step {Math.min(game.actions.length + 1, 20)} / 20
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onAiStep}
            disabled={!canSpar}
            className="inline-flex items-center gap-1.5 rounded border border-c9/45 bg-c9/12 px-2.5 py-1 text-xs font-medium text-c9 transition-colors hover:bg-c9/20 disabled:cursor-not-allowed disabled:opacity-40"
            title="Apply the top-ranked legal recommendation for the current step"
          >
            <Bot className="h-3.5 w-3.5" aria-hidden="true" />
            AI Step
          </button>
          <button
            type="button"
            onClick={onAutoFillGame}
            disabled={!canSpar}
            className="inline-flex items-center gap-1.5 rounded border border-line bg-elevated px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-c9/60 disabled:cursor-not-allowed disabled:opacity-40"
            title="Fill remaining steps of this game with top legal recommendations"
          >
            <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
            Auto-Fill Game
          </button>
          <button
            type="button"
            onClick={onSwapSides}
            disabled={!canSwap}
            className="inline-flex items-center gap-1.5 rounded border border-line bg-elevated px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-c9/60 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            Swap Sides
          </button>
          <button
            type="button"
            onClick={onUndo}
            disabled={game.actions.length === 0 || series.completed}
            className="inline-flex items-center gap-1.5 rounded border border-line bg-elevated px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-c9/60 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            Undo
          </button>
        </div>
      </div>

      <WinProbBar
        blueTeamId={game.blueTeamId}
        redTeamId={game.redTeamId}
        winProb={winProb}
        loading={loadingRecs}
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
          className="flex items-center justify-between gap-2 border-b border-red-side/40 bg-red-side/12 px-4 py-2 text-xs text-ink"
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
            className="rounded p-0.5 text-ink-muted hover:text-ink"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 divide-y divide-line md:grid-cols-[1fr_240px_1fr] md:divide-x md:divide-y-0">
        <div className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-c9">{game.blueTeamId} (Blue)</span>
            <span className="text-[11px] text-ink-muted tabular-nums">
              {game.bluePicks.length}/5 Picks
            </span>
          </div>

          <div className="mb-3 flex flex-wrap gap-1.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <span
                key={`bb-${i}`}
                className={`rounded border px-2 py-1 text-[11px] tabular-nums ${
                  game.blueBans[i]
                    ? "border-c9/30 bg-elevated text-ink-muted line-through"
                    : "border-dashed border-line text-ink-subtle"
                }`}
              >
                {game.blueBans[i] ? champLabel(game.blueBans[i]) : `Ban ${i + 1}`}
              </span>
            ))}
          </div>

          <ol className="space-y-1.5">
            {Array.from({ length: 5 }).map((_, i) => {
              const pick = game.bluePicks[i];
              const isActive =
                nextStep?.side === "BLUE" &&
                nextStep.action === "PICK" &&
                nextStep.slot === i + 1;
              return (
                <li
                  key={`bp-${i}`}
                  className={`flex items-center justify-between rounded border px-3 py-2 text-xs transition-colors ${
                    isActive
                      ? "border-c9 bg-c9/12 text-ink"
                      : pick
                        ? "border-line bg-elevated text-ink"
                        : "border-line/60 bg-canvas/60 text-ink-subtle"
                  }`}
                >
                  <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                    B{i + 1}
                  </span>
                  <span className="font-medium">{pick ? champLabel(pick) : "Open slot"}</span>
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
                    aria-label={`${game.blueTeamId} ${r} ${filled ? "filled" : "open"}`}
                    className={`rounded border px-1.5 py-0.5 font-medium ${
                      filled
                        ? "border-c9/50 bg-c9/20 text-c9"
                        : "border-dashed border-line bg-canvas text-ink-subtle"
                    }`}
                  >
                    {r}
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

        <div className="flex flex-col items-center justify-center gap-3 bg-canvas/50 p-4 text-center">
          {series.completed ? (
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
                Game {game.gameNumber} draft complete
              </div>
              <p className="text-xs text-ink-muted">
                {game.gameNumber >= 5
                  ? "Record the winner to finish this Bo5 series."
                  : "Record the winner to lock all 10 picked champions and advance the series (or close it out on 3 wins)."}
              </p>
              <div className="flex w-full flex-col gap-2">
                <button
                  type="button"
                  onClick={() => onCompleteGame(game.blueTeamId)}
                  className="w-full rounded bg-c9 px-3 py-2 text-xs font-semibold text-[#04131D] hover:bg-[#33C1F5]"
                >
                  {game.blueTeamId} Wins Game {game.gameNumber}
                </button>
                <button
                  type="button"
                  onClick={() => onCompleteGame(game.redTeamId)}
                  className="w-full rounded bg-red-side px-3 py-2 text-xs font-semibold text-white hover:bg-[#FB7185]"
                >
                  {game.redTeamId} Wins Game {game.gameNumber}
                </button>
              </div>
            </>
          ) : nextStep ? (
            <>
              <span
                className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                  nextStep.side === "BLUE"
                    ? "border-c9/50 bg-c9/12 text-c9"
                    : "border-red-side/50 bg-red-side/12 text-red-side"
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

        <div className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[11px] text-ink-muted tabular-nums">
              {game.redPicks.length}/5 Picks
            </span>
            <span className="text-xs font-semibold text-red-side">{game.redTeamId} (Red)</span>
          </div>

          <div className="mb-3 flex flex-wrap justify-end gap-1.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <span
                key={`rb-${i}`}
                className={`rounded border px-2 py-1 text-[11px] tabular-nums ${
                  game.redBans[i]
                    ? "border-red-side/30 bg-elevated text-ink-muted line-through"
                    : "border-dashed border-line text-ink-subtle"
                }`}
              >
                {game.redBans[i] ? champLabel(game.redBans[i]) : `Ban ${i + 1}`}
              </span>
            ))}
          </div>

          <ol className="space-y-1.5">
            {Array.from({ length: 5 }).map((_, i) => {
              const pick = game.redPicks[i];
              const isActive =
                nextStep?.side === "RED" &&
                nextStep.action === "PICK" &&
                nextStep.slot === i + 1;
              return (
                <li
                  key={`rp-${i}`}
                  className={`flex items-center justify-between rounded border px-3 py-2 text-xs transition-colors ${
                    isActive
                      ? "border-red-side bg-red-side/12 text-ink"
                      : pick
                        ? "border-line bg-elevated text-ink"
                        : "border-line/60 bg-canvas/60 text-ink-subtle"
                  }`}
                >
                  <span className="font-medium">{pick ? champLabel(pick) : "Open slot"}</span>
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
                    aria-label={`${game.redTeamId} ${r} ${filled ? "filled" : "open"}`}
                    className={`rounded border px-1.5 py-0.5 font-medium ${
                      filled
                        ? "border-red-side/50 bg-red-side/20 text-red-side"
                        : "border-dashed border-line bg-canvas text-ink-subtle"
                    }`}
                  >
                    {r}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto border-t border-line bg-canvas/60 px-4 py-2">
        {Array.from({ length: 20 }).map((_, idx) => {
          const done = idx < game.actions.length;
          const active = idx === game.actions.length && !series.completed;
          const action = game.actions[idx];
          return (
            <span
              key={`step-${idx}`}
              title={
                action
                  ? `Step ${idx + 1}: ${action.side} ${action.action} ${champLabel(action.championId)}`
                  : `Step ${idx + 1}`
              }
              className={`h-1.5 min-w-[14px] flex-1 rounded-full transition-colors ${
                active
                  ? nextStep?.side === "BLUE"
                    ? "bg-c9"
                    : "bg-red-side"
                  : done
                    ? action?.side === "BLUE"
                      ? "bg-c9/55"
                      : "bg-red-side/55"
                    : "bg-elevated"
              }`}
            />
          );
        })}
      </div>
    </section>
  );
}

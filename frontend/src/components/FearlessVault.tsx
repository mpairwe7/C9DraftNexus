import type { DraftSeriesState } from "@c9/draft-engine";
import { Lock } from "lucide-react";
import { memo, useMemo } from "react";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";

const CHAMP_NAMES = new Map(
  DEMO_SNAPSHOT.championCatalog.map((c) => [c.championId, c.displayName]),
);
const TEAM_SHORT = new Map(
  DEMO_SNAPSHOT.teams.map((t) => [t.teamId, t.shortCode]),
);

interface FearlessVaultProps {
  series: DraftSeriesState;
}

export const FearlessVault = memo(function FearlessVault({ series }: FearlessVaultProps) {
  const { byGame, gameNumbers } = useMemo(() => {
    const grouped = new Map<number, typeof series.fearlessLockouts>();
    for (const entry of series.fearlessLockouts) {
      const existing = grouped.get(entry.gameNumber) ?? [];
      grouped.set(entry.gameNumber, [...existing, entry]);
    }
    return {
      byGame: grouped,
      gameNumbers: [...grouped.keys()].sort((a, b) => a - b),
    };
  }, [series.fearlessLockouts]);

  return (
    <section
      aria-label="Fearless lockout vault"
      className="ds-panel"
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-warn" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ink">Fearless Lockout Vault</h2>
        </div>
        <span className="tabular-nums rounded border border-warn/45 bg-warn/12 px-2 py-0.5 text-[11px] font-medium text-warn">
          {series.fearlessLockouts.length} / {series.championPool.length} locked
        </span>
      </div>

      {gameNumbers.length === 0 ? (
        <div className="px-4 py-6 text-xs text-ink-muted">
          No mutual Fearless lockouts yet. Complete Game 1 to lock all 10 picked champions for the rest of this Bo5 series.
        </div>
      ) : (
        <div className="divide-y divide-line">
          {gameNumbers.map((gNum) => {
            const entries = byGame.get(gNum) ?? [];
            return (
              <div key={gNum} className="px-4 py-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink">Game {gNum} Picks (Locked)</span>
                  <span className="tabular-nums text-[11px] text-ink-subtle">
                    n={entries.length}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {entries.map((entry) => (
                    <span
                      key={`${gNum}-${entry.championId}`}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
                        entry.pickedByTeamId === series.teamAId
                          ? "border-c9/40 bg-c9/12 text-ink"
                          : "border-red-side/40 bg-red-side/12 text-ink"
                      }`}
                    >
                      <span className="font-medium">
                        {CHAMP_NAMES.get(entry.championId) ?? entry.championId}
                      </span>
                      <span className="text-[10px] text-ink-muted">
                        {TEAM_SHORT.get(entry.pickedByTeamId) ?? entry.pickedByTeamId}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
});

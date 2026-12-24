import { getCurrentGame, type DraftSeriesState } from "@c9/draft-engine";
import { Lock, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";
import type { Role } from "../api/types.ts";

const ROLES: Array<Role | "ALL"> = ["ALL", "TOP", "JNG", "MID", "BOT", "SUP"];

interface ChampionPoolGridProps {
  series: DraftSeriesState;
  onSelectChampion: (championId: string) => void;
}

export function ChampionPoolGrid({ series, onSelectChampion }: ChampionPoolGridProps) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<Role | "ALL">("ALL");
  const [hideLocked, setHideLocked] = useState(false);

  const game = getCurrentGame(series);
  const lockoutMap = useMemo(
    () => new Map(series.fearlessLockouts.map((entry) => [entry.championId, entry.gameNumber])),
    [series.fearlessLockouts],
  );
  const bannedSet = useMemo(
    () => new Set([...game.blueBans, ...game.redBans]),
    [game.blueBans, game.redBans],
  );
  const pickedSet = useMemo(
    () => new Set([...game.bluePicks, ...game.redPicks]),
    [game.bluePicks, game.redPicks],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return DEMO_SNAPSHOT.championCatalog.filter((champ) => {
      if (roleFilter !== "ALL" && champ.role !== roleFilter) return false;
      if (q && !champ.displayName.toLowerCase().includes(q) && !champ.championId.toLowerCase().includes(q)) {
        return false;
      }
      if (hideLocked && (lockoutMap.has(champ.championId) || bannedSet.has(champ.championId) || pickedSet.has(champ.championId))) {
        return false;
      }
      return true;
    });
  }, [search, roleFilter, hideLocked, lockoutMap, bannedSet, pickedSet]);

  return (
    <section
      aria-label="Champion pool selector"
      className="rounded-lg border border-line bg-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-ink">Champion Pool</h2>
          <span className="tabular-nums text-xs text-ink-muted">
            {filtered.length} shown
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-subtle" aria-hidden="true" />
            <input
              id="champion-search"
              type="search"
              aria-label="Search champions"
              placeholder="Search champion (/)..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-44 rounded border border-line bg-canvas py-1.5 pl-8 pr-2.5 text-xs text-ink placeholder:text-ink-subtle focus:border-c9"
            />
          </div>

          <div className="inline-flex rounded border border-line bg-canvas p-0.5">
            {ROLES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoleFilter(r)}
                className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                  roleFilter === r
                    ? "bg-elevated text-ink"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-ink-muted">
            <input
              type="checkbox"
              checked={hideLocked}
              onChange={(e) => setHideLocked(e.target.checked)}
              className="rounded border-line bg-canvas accent-c9"
            />
            Hide locked
          </label>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-ink-muted">
          No champions match this filter. Clear the search box or disable &ldquo;Hide locked&rdquo;.
        </div>
      ) : (
        <div className="grid max-h-[320px] grid-cols-2 gap-1.5 overflow-y-auto p-3 sm:grid-cols-3 lg:grid-cols-5">
          {filtered.map((champ) => {
            const lockedGame = lockoutMap.get(champ.championId);
            const isBanned = bannedSet.has(champ.championId);
            const isPicked = pickedSet.has(champ.championId);
            const unavailable = lockedGame !== undefined || isBanned || isPicked;

            return (
              <button
                key={champ.championId}
                type="button"
                onClick={() => onSelectChampion(champ.championId)}
                className={`flex items-center justify-between gap-2 rounded border px-2.5 py-2 text-left text-xs transition-colors ${
                  lockedGame !== undefined
                    ? "border-warn/30 bg-warn/8 text-ink-muted hover:border-warn/60"
                    : isBanned
                      ? "border-red-side/25 bg-canvas/70 text-ink-subtle line-through hover:border-red-side/50"
                      : isPicked
                        ? "border-c9/30 bg-c9/8 text-ink-muted hover:border-c9/60"
                        : "border-line bg-elevated/70 text-ink hover:border-c9 hover:bg-elevated"
                }`}
                title={
                  lockedGame !== undefined
                    ? `Fearless-locked in Game ${lockedGame} (click to verify rejection)`
                    : isBanned
                      ? "Already banned this game"
                      : isPicked
                        ? "Already picked this game"
                        : `Apply ${champ.displayName}`
                }
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{champ.displayName}</div>
                  <div className="text-[10px] text-ink-subtle">{champ.role}</div>
                </div>
                {unavailable ? (
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-canvas/80 px-1 py-0.5 text-[10px] font-medium tabular-nums text-warn">
                    {lockedGame !== undefined ? (
                      <>
                        <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                        G{lockedGame}
                      </>
                    ) : isBanned ? (
                      <span className="text-red-side">BAN</span>
                    ) : (
                      <span className="text-c9">IN</span>
                    )}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

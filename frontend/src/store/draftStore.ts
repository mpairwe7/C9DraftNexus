import {
  applyDraftAction,
  createSeries,
  getCurrentGame,
  recordGameResultAndAdvance,
  swapCurrentGameSides,
  undoLastAction,
  type DraftError,
  type DraftSeriesState,
} from "@c9/draft-engine";
import { create } from "zustand";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";
import type { DataSourceMode, TitleMode } from "../api/types.ts";

const CHAMP_NAMES = new Map(
  DEMO_SNAPSHOT.championCatalog.map((c) => [c.championId, c.displayName]),
);

function makeFreshSeries(opponentId: string): DraftSeriesState {
  const pool = DEMO_SNAPSHOT.championCatalog.map((c) => c.championId);
  const res = createSeries({
    seriesId: `live-c9-${opponentId.toLowerCase()}`,
    teamAId: "CLOUD9",
    teamBId: opponentId,
    blueTeamId: "CLOUD9",
    championPool: pool,
  });
  if (!res.ok) {
    throw new Error(res.error.message);
  }
  return res.value;
}

function hasProgress(series: DraftSeriesState): boolean {
  const current = getCurrentGame(series);
  return current.actions.length > 0 || series.currentGameIndex > 0;
}

export interface RecoverySnapshot {
  label: string;
  series: DraftSeriesState;
  opponentId: string;
  patchWindow: string;
}

export interface DraftStore {
  series: DraftSeriesState;
  activeTitle: TitleMode;
  opponentId: string;
  valorantOpponentId: string;
  valorantMap: string;
  patchWindow: string;
  scoutingSide: "BLUE" | "RED" | "ALL";
  lastError: DraftError | null;
  dataSource: DataSourceMode;
  lastLatencyMs: number | null;
  demoBanner: string | null;
  recoverySnapshot: RecoverySnapshot | null;
  lastAnnouncement: string;

  applyAction: (championId: string) => void;
  applySeriesBatch: (nextSeries: DraftSeriesState, label: string) => void;
  undo: () => void;
  swapSides: () => void;
  completeGame: (winnerTeamId: string) => void;
  loadInstantDemo: () => void;
  resetSeries: (opponentId?: string) => void;
  restoreRecoverySnapshot: () => void;
  dismissRecoverySnapshot: () => void;
  setActiveTitle: (title: TitleMode) => void;
  setOpponent: (opponentId: string) => void;
  setValorantOpponent: (opponentId: string) => void;
  setValorantMap: (mapName: string) => void;
  setPatchWindow: (patchWindow: string) => void;
  setScoutingSide: (side: "BLUE" | "RED" | "ALL") => void;
  setTelemetry: (source: DataSourceMode, latencyMs: number) => void;
  announce: (message: string) => void;
  clearError: () => void;
}

export const useDraftStore = create<DraftStore>((set, get) => ({
  series: makeFreshSeries("TL"),
  activeTitle: "LOL",
  opponentId: "TL",
  valorantOpponentId: "SEN",
  valorantMap: "Ascent",
  patchWindow: "14.22-14.24",
  scoutingSide: "ALL",
  lastError: null,
  dataSource: "snapshot",
  lastLatencyMs: null,
  demoBanner: null,
  recoverySnapshot: null,
  lastAnnouncement: "",

  applyAction: (championId) => {
    const res = applyDraftAction(get().series, championId);
    if (!res.ok) {
      set({ lastError: res.error, lastAnnouncement: `${res.error.code}: ${res.error.message}` });
      return;
    }
    const game = getCurrentGame(res.value);
    const last = game.actions[game.actions.length - 1];
    const label = CHAMP_NAMES.get(championId) ?? championId;
    set({
      series: res.value,
      lastError: null,
      demoBanner: null,
      recoverySnapshot: null,
      lastAnnouncement: last
        ? `${last.side} ${last.action} ${label}. Step ${Math.min(game.actions.length + 1, 20)} of 20.`
        : `Applied ${label}.`,
    });
  },

  applySeriesBatch: (nextSeries, label) => {
    const prev = get();
    const game = getCurrentGame(nextSeries);
    set({
      recoverySnapshot: {
        label,
        series: prev.series,
        opponentId: prev.opponentId,
        patchWindow: prev.patchWindow,
      },
      series: nextSeries,
      lastError: null,
      demoBanner: null,
      lastAnnouncement: `${label} applied. Game ${game.gameNumber} now at ${game.actions.length} of 20 actions.`,
    });
  },

  undo: () => {
    const res = undoLastAction(get().series);
    if (!res.ok) {
      set({ lastError: res.error, lastAnnouncement: `${res.error.code}: ${res.error.message}` });
      return;
    }
    const game = getCurrentGame(res.value);
    set({
      series: res.value,
      lastError: null,
      recoverySnapshot: null,
      lastAnnouncement: `Undid last action. Step ${Math.min(game.actions.length + 1, 20)} of 20.`,
    });
  },

  swapSides: () => {
    const res = swapCurrentGameSides(get().series);
    if (!res.ok) {
      set({ lastError: res.error, lastAnnouncement: `${res.error.code}: ${res.error.message}` });
      return;
    }
    const game = getCurrentGame(res.value);
    set({
      series: res.value,
      lastError: null,
      recoverySnapshot: null,
      lastAnnouncement: `Sides swapped. ${game.blueTeamId} on Blue, ${game.redTeamId} on Red.`,
    });
  },

  completeGame: (winnerTeamId) => {
    const res = recordGameResultAndAdvance(get().series, winnerTeamId);
    if (!res.ok) {
      set({ lastError: res.error, lastAnnouncement: `${res.error.code}: ${res.error.message}` });
      return;
    }
    set({
      series: res.value,
      lastError: null,
      recoverySnapshot: null,
      lastAnnouncement: res.value.completed
        ? `Series complete. ${res.value.winnerTeamId} won ${res.value.teamAWins} to ${res.value.teamBWins}.`
        : `${winnerTeamId} won. Advancing to Game ${res.value.currentGameIndex + 1} with ${res.value.fearlessLockouts.length} Fearless lockouts.`,
    });
  },

  loadInstantDemo: () => {
    const prev = get();
    const capture = hasProgress(prev.series)
      ? {
          label: "Instant Demo",
          series: prev.series,
          opponentId: prev.opponentId,
          patchWindow: prev.patchWindow,
        }
      : null;
    set({
      activeTitle: "LOL",
      opponentId: "TL",
      patchWindow: "14.22-14.24",
      series: DEMO_SNAPSHOT.instantDemoState,
      lastError: null,
      recoverySnapshot: capture,
      demoBanner: "Instant Demo loaded: Cloud9 1–1 Team Liquid (Game 3, 20 champions Fearless-locked).",
      lastAnnouncement: "Instant Demo loaded: Cloud9 1 to 1 Team Liquid, Game 3 with 20 Fearless lockouts.",
    });
  },

  resetSeries: (nextOpponent) => {
    const prev = get();
    const opp = nextOpponent ?? prev.opponentId;
    const capture = hasProgress(prev.series)
      ? {
          label: "Series reset",
          series: prev.series,
          opponentId: prev.opponentId,
          patchWindow: prev.patchWindow,
        }
      : prev.recoverySnapshot;
    set({
      opponentId: opp,
      series: makeFreshSeries(opp),
      lastError: null,
      demoBanner: null,
      recoverySnapshot: capture,
      lastAnnouncement: `Series reset to Game 1 against ${opp}.`,
    });
  },

  restoreRecoverySnapshot: () => {
    const snap = get().recoverySnapshot;
    if (!snap) return;
    set({
      series: snap.series,
      opponentId: snap.opponentId,
      patchWindow: snap.patchWindow,
      demoBanner: null,
      recoverySnapshot: null,
      lastError: null,
      lastAnnouncement: `Restored state before ${snap.label}.`,
    });
  },

  dismissRecoverySnapshot: () => set({ recoverySnapshot: null }),

  setActiveTitle: (activeTitle) =>
    set({
      activeTitle,
      lastError: null,
      lastAnnouncement: `Switched to ${activeTitle === "LOL" ? "League of Legends" : "VALORANT"} view.`,
    }),

  setOpponent: (opponentId) => {
    const prev = get();
    if (opponentId === prev.opponentId) return;
    const capture = hasProgress(prev.series)
      ? {
          label: "Opponent switch",
          series: prev.series,
          opponentId: prev.opponentId,
          patchWindow: prev.patchWindow,
        }
      : prev.recoverySnapshot;
    set({
      opponentId,
      series: makeFreshSeries(opponentId),
      lastError: null,
      demoBanner: null,
      recoverySnapshot: capture,
      lastAnnouncement: `Switched LoL opponent to ${opponentId}.`,
    });
  },

  setValorantOpponent: (valorantOpponentId) => set({ valorantOpponentId }),
  setValorantMap: (valorantMap) => set({ valorantMap }),
  setPatchWindow: (patchWindow) => set({ patchWindow }),
  setScoutingSide: (scoutingSide) => set({ scoutingSide }),
  setTelemetry: (dataSource, lastLatencyMs) => {
    const prev = get();
    const changedMode = prev.dataSource !== dataSource;
    set({
      dataSource,
      lastLatencyMs,
      ...(changedMode
        ? {
            lastAnnouncement:
              dataSource === "live"
                ? "Connected to Live FastAPI backend."
                : "Switched to offline Snapshot Mode.",
          }
        : {}),
    });
  },
  announce: (lastAnnouncement) => set({ lastAnnouncement }),
  clearError: () => set({ lastError: null }),
}));

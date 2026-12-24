import {
  applyDraftAction,
  createSeries,
  recordGameResultAndAdvance,
  swapCurrentGameSides,
  undoLastAction,
  type DraftError,
  type DraftSeriesState,
} from "@c9/draft-engine";
import { create } from "zustand";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";
import type { DataSourceMode, TitleMode } from "../api/types.ts";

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

  applyAction: (championId: string) => void;
  undo: () => void;
  swapSides: () => void;
  completeGame: (winnerTeamId: string) => void;
  loadInstantDemo: () => void;
  resetSeries: (opponentId?: string) => void;
  setActiveTitle: (title: TitleMode) => void;
  setOpponent: (opponentId: string) => void;
  setValorantOpponent: (opponentId: string) => void;
  setValorantMap: (mapName: string) => void;
  setPatchWindow: (patchWindow: string) => void;
  setScoutingSide: (side: "BLUE" | "RED" | "ALL") => void;
  setTelemetry: (source: DataSourceMode, latencyMs: number) => void;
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

  applyAction: (championId) => {
    const res = applyDraftAction(get().series, championId);
    if (!res.ok) {
      set({ lastError: res.error });
      return;
    }
    set({ series: res.value, lastError: null, demoBanner: null });
  },

  undo: () => {
    const res = undoLastAction(get().series);
    if (!res.ok) {
      set({ lastError: res.error });
      return;
    }
    set({ series: res.value, lastError: null });
  },

  swapSides: () => {
    const res = swapCurrentGameSides(get().series);
    if (!res.ok) {
      set({ lastError: res.error });
      return;
    }
    set({ series: res.value, lastError: null });
  },

  completeGame: (winnerTeamId) => {
    const res = recordGameResultAndAdvance(get().series, winnerTeamId);
    if (!res.ok) {
      set({ lastError: res.error });
      return;
    }
    set({ series: res.value, lastError: null });
  },

  loadInstantDemo: () => {
    set({
      activeTitle: "LOL",
      opponentId: "TL",
      patchWindow: "14.22-14.24",
      series: DEMO_SNAPSHOT.instantDemoState,
      lastError: null,
      demoBanner: "Instant Demo loaded: Cloud9 1–1 Team Liquid (Game 3, 20 champions Fearless-locked).",
    });
  },

  resetSeries: (nextOpponent) => {
    const opp = nextOpponent ?? get().opponentId;
    set({
      opponentId: opp,
      series: makeFreshSeries(opp),
      lastError: null,
      demoBanner: null,
    });
  },

  setActiveTitle: (activeTitle) => set({ activeTitle, lastError: null }),

  setOpponent: (opponentId) => {
    set({
      opponentId,
      series: makeFreshSeries(opponentId),
      lastError: null,
      demoBanner: null,
    });
  },

  setValorantOpponent: (valorantOpponentId) => set({ valorantOpponentId }),
  setValorantMap: (valorantMap) => set({ valorantMap }),
  setPatchWindow: (patchWindow) => set({ patchWindow }),
  setScoutingSide: (scoutingSide) => set({ scoutingSide }),
  setTelemetry: (dataSource, lastLatencyMs) => set({ dataSource, lastLatencyMs }),
  clearError: () => set({ lastError: null }),
}));

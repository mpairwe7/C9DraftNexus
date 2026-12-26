import {
  applyDraftAction,
  assertSeriesInvariants,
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
import { isDraftSeriesStateShape } from "../api/sessions.ts";
import type { DataSourceMode, DraftSessionDetail, TitleMode } from "../api/types.ts";

const CHAMP_NAMES = new Map(
  DEMO_SNAPSHOT.championCatalog.map((c) => [c.championId, c.displayName]),
);
const ALLOWED_LOL_OPPONENTS = new Set(
  DEMO_SNAPSHOT.teams
    .filter((t) => t.teamId !== "CLOUD9" && t.titles.includes("LOL"))
    .map((t) => t.teamId),
);
const ALLOWED_PATCH_WINDOWS = new Set(DEMO_SNAPSHOT.patchWindows);
const ALLOWED_VAL_OPPONENTS = new Set(
  DEMO_SNAPSHOT.teams
    .filter((t) => t.teamId !== "CLOUD9" && t.titles.includes("VALORANT"))
    .map((t) => t.teamId),
);
const ALLOWED_VAL_MAPS = new Set(DEMO_SNAPSHOT.valorantMaps);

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

function hasRecoverableState(series: DraftSeriesState): boolean {
  const current = getCurrentGame(series);
  return (
    current.actions.length > 0 ||
    series.currentGameIndex > 0 ||
    current.blueTeamId !== series.teamAId
  );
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
  viewedGameIndex: number | null;
  lastError: DraftError | null;
  dataSource: DataSourceMode;
  lastLatencyMs: number | null;
  demoBanner: string | null;
  recoverySnapshot: RecoverySnapshot | null;
  lastAnnouncement: string;
  announcementSeq: number;

  applyAction: (championId: string) => void;
  applySeriesBatch: (nextSeries: DraftSeriesState, label: string) => void;
  undo: () => void;
  swapSides: () => void;
  completeGame: (winnerTeamId: string) => void;
  loadInstantDemo: () => void;
  loadSavedSession: (session: DraftSessionDetail) => string | null;
  resetSeries: (opponentId?: string) => void;
  restoreRecoverySnapshot: () => void;
  dismissRecoverySnapshot: () => void;
  setActiveTitle: (title: TitleMode) => void;
  setOpponent: (opponentId: string) => void;
  setValorantOpponent: (opponentId: string) => void;
  setValorantMap: (mapName: string) => void;
  setPatchWindow: (patchWindow: string) => void;
  setScoutingSide: (side: "BLUE" | "RED" | "ALL") => void;
  setViewedGameIndex: (index: number | null) => void;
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
  viewedGameIndex: null,
  lastError: null,
  dataSource: "snapshot",
  lastLatencyMs: null,
  demoBanner: null,
  recoverySnapshot: null,
  lastAnnouncement: "",
  announcementSeq: 0,

  applyAction: (championId) => {
    const prev = get();
    if (prev.viewedGameIndex !== null) return;
    const res = applyDraftAction(prev.series, championId);
    if (!res.ok) {
      set({
        lastError: res.error,
        lastAnnouncement: `${res.error.code}: ${res.error.message}`,
        announcementSeq: prev.announcementSeq + 1,
      });
      return;
    }
    const game = getCurrentGame(res.value);
    const last = game.actions[game.actions.length - 1];
    const label = CHAMP_NAMES.get(championId) ?? championId;
    set({
      series: res.value,
      viewedGameIndex: null,
      lastError: null,
      demoBanner: null,
      recoverySnapshot: null,
      lastAnnouncement: last
        ? `${last.side} ${last.action} ${label}. Step ${Math.min(game.actions.length + 1, 20)} of 20.`
        : `Applied ${label}.`,
      announcementSeq: prev.announcementSeq + 1,
    });
  },

  applySeriesBatch: (nextSeries, label) => {
    const prev = get();
    if (prev.viewedGameIndex !== null) return;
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
      announcementSeq: prev.announcementSeq + 1,
    });
  },

  undo: () => {
    const prev = get();
    if (prev.viewedGameIndex !== null) return;
    const res = undoLastAction(prev.series);
    if (!res.ok) {
      set({
        lastError: res.error,
        lastAnnouncement: `${res.error.code}: ${res.error.message}`,
        announcementSeq: prev.announcementSeq + 1,
      });
      return;
    }
    const game = getCurrentGame(res.value);
    set({
      series: res.value,
      viewedGameIndex: null,
      lastError: null,
      recoverySnapshot: null,
      lastAnnouncement: `Undid last action. Step ${Math.min(game.actions.length + 1, 20)} of 20.`,
      announcementSeq: prev.announcementSeq + 1,
    });
  },

  swapSides: () => {
    const prev = get();
    if (prev.viewedGameIndex !== null) return;
    const res = swapCurrentGameSides(prev.series);
    if (!res.ok) {
      set({
        lastError: res.error,
        lastAnnouncement: `${res.error.code}: ${res.error.message}`,
        announcementSeq: prev.announcementSeq + 1,
      });
      return;
    }
    const game = getCurrentGame(res.value);
    set({
      series: res.value,
      viewedGameIndex: null,
      lastError: null,
      recoverySnapshot: null,
      lastAnnouncement: `Sides swapped. ${game.blueTeamId} on Blue, ${game.redTeamId} on Red.`,
      announcementSeq: prev.announcementSeq + 1,
    });
  },

  completeGame: (winnerTeamId) => {
    const prev = get();
    if (prev.viewedGameIndex !== null) return;
    const res = recordGameResultAndAdvance(prev.series, winnerTeamId);
    if (!res.ok) {
      set({
        lastError: res.error,
        lastAnnouncement: `${res.error.code}: ${res.error.message}`,
        announcementSeq: prev.announcementSeq + 1,
      });
      return;
    }
    const winnerIsTeamB = res.value.winnerTeamId === res.value.teamBId;
    const winnerScore = winnerIsTeamB ? res.value.teamBWins : res.value.teamAWins;
    const loserScore = winnerIsTeamB ? res.value.teamAWins : res.value.teamBWins;
    set({
      series: res.value,
      viewedGameIndex: null,
      lastError: null,
      recoverySnapshot: null,
      lastAnnouncement: res.value.completed
        ? `Series complete. ${res.value.winnerTeamId} won ${winnerScore} to ${loserScore}.`
        : `${winnerTeamId} won. Advancing to Game ${res.value.currentGameIndex + 1} with ${res.value.fearlessLockouts.length} Fearless lockouts.`,
      announcementSeq: prev.announcementSeq + 1,
    });
  },

  loadInstantDemo: () => {
    const prev = get();
    const capture = hasRecoverableState(prev.series)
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
      viewedGameIndex: null,
      lastError: null,
      recoverySnapshot: capture,
      demoBanner: "Instant Demo loaded: Cloud9 1–1 Team Liquid (Game 3, 20 champions Fearless-locked).",
      lastAnnouncement: "Instant Demo loaded: Cloud9 1 to 1 Team Liquid, Game 3 with 20 Fearless lockouts.",
      announcementSeq: prev.announcementSeq + 1,
    });
  },

  loadSavedSession: (session) => {
    const prev = get();
    const fail = (prefix: string, detail: string): string => {
      const msg = `Saved draft "${session.title}" ${prefix}: ${detail}`;
      set({
        lastAnnouncement: msg,
        announcementSeq: prev.announcementSeq + 1,
      });
      return msg;
    };
    if (!isDraftSeriesStateShape(session.state)) {
      return fail("failed Fearless validation", "malformed state payload.");
    }
    if (session.state.teamAId !== "CLOUD9") {
      return fail("cannot be loaded", `unsupported teamAId "${session.state.teamAId}".`);
    }
    if (!ALLOWED_LOL_OPPONENTS.has(session.state.teamBId)) {
      return fail("cannot be loaded", `unsupported opponent "${session.state.teamBId}".`);
    }
    if (session.opponentId !== session.state.teamBId) {
      return fail(
        "cannot be loaded",
        `opponent mismatch ("${session.opponentId}" vs "${session.state.teamBId}").`,
      );
    }
    if (!session.patchWindow.trim()) {
      return fail("cannot be loaded", "patch window is empty.");
    }
    const violations = assertSeriesInvariants(session.state);
    if (violations.length > 0) {
      return fail("failed Fearless validation", violations[0] ?? "invariant violation.");
    }
    const hasCatalogPatch = ALLOWED_PATCH_WINDOWS.has(session.patchWindow);
    const resolvedPatch = hasCatalogPatch ? session.patchWindow : "14.22-14.24";
    const patchNote = hasCatalogPatch
      ? ""
      : ` (patch "${session.patchWindow}" unavailable in catalog; using 14.22-14.24)`;
    const capture = hasRecoverableState(prev.series)
      ? {
          label: "Loaded saved draft",
          series: prev.series,
          opponentId: prev.opponentId,
          patchWindow: prev.patchWindow,
        }
      : null;
    set({
      activeTitle: "LOL",
      opponentId: session.state.teamBId,
      patchWindow: resolvedPatch,
      series: session.state,
      viewedGameIndex: null,
      lastError: null,
      recoverySnapshot: capture,
      demoBanner: `Loaded saved draft: ${session.title}${patchNote}`,
      lastAnnouncement: `Loaded saved draft ${session.title}, Game ${getCurrentGame(session.state).gameNumber} against ${session.state.teamBId}${patchNote}.`,
      announcementSeq: prev.announcementSeq + 1,
    });
    return null;
  },

  resetSeries: (nextOpponent) => {
    if (nextOpponent !== undefined && !ALLOWED_LOL_OPPONENTS.has(nextOpponent)) return;
    const prev = get();
    const opp = nextOpponent ?? prev.opponentId;
    const capture = hasRecoverableState(prev.series)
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
      viewedGameIndex: null,
      lastError: null,
      demoBanner: null,
      recoverySnapshot: capture,
      lastAnnouncement: `Series reset to Game 1 against ${opp}.`,
      announcementSeq: prev.announcementSeq + 1,
    });
  },

  restoreRecoverySnapshot: () => {
    const prev = get();
    const snap = prev.recoverySnapshot;
    if (!snap) return;
    set({
      series: snap.series,
      opponentId: snap.opponentId,
      patchWindow: snap.patchWindow,
      viewedGameIndex: null,
      demoBanner: null,
      recoverySnapshot: null,
      lastError: null,
      lastAnnouncement: `Restored state before ${snap.label}.`,
      announcementSeq: prev.announcementSeq + 1,
    });
  },

  dismissRecoverySnapshot: () => set({ recoverySnapshot: null }),

  setActiveTitle: (activeTitle) =>
    set((prev) => ({
      activeTitle,
      lastError: null,
      lastAnnouncement: `Switched to ${activeTitle === "LOL" ? "League of Legends" : "VALORANT"} view.`,
      announcementSeq: prev.announcementSeq + 1,
    })),

  setOpponent: (opponentId) => {
    const prev = get();
    if (!ALLOWED_LOL_OPPONENTS.has(opponentId) || opponentId === prev.opponentId) return;
    const capture = hasRecoverableState(prev.series)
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
      viewedGameIndex: null,
      lastError: null,
      demoBanner: null,
      recoverySnapshot: capture,
      lastAnnouncement: `Switched LoL opponent to ${opponentId}.`,
      announcementSeq: prev.announcementSeq + 1,
    });
  },

  setValorantOpponent: (valorantOpponentId) => {
    if (!ALLOWED_VAL_OPPONENTS.has(valorantOpponentId)) return;
    set({ valorantOpponentId });
  },
  setValorantMap: (valorantMap) => {
    if (!ALLOWED_VAL_MAPS.has(valorantMap)) return;
    set({ valorantMap });
  },
  setPatchWindow: (patchWindow) => {
    if (!ALLOWED_PATCH_WINDOWS.has(patchWindow)) return;
    set({ patchWindow });
  },
  setScoutingSide: (scoutingSide) => set({ scoutingSide }),
  setViewedGameIndex: (index) =>
    set((prev) => {
      if (index === null || index === prev.series.currentGameIndex) {
        return { viewedGameIndex: null };
      }
      if (index < 0 || index >= prev.series.games.length) {
        return {};
      }
      return { viewedGameIndex: index };
    }),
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
            announcementSeq: prev.announcementSeq + 1,
          }
        : {}),
    });
  },
  announce: (lastAnnouncement) =>
    set((prev) => ({ lastAnnouncement, announcementSeq: prev.announcementSeq + 1 })),
  clearError: () => set({ lastError: null }),
}));

import { applyDraftAction, getCurrentGame, getNextStep } from "@c9/draft-engine";
import { useIsFetching, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Keyboard,
  Layers,
  LayoutGrid,
  Lock,
  Printer,
  Radar,
  RotateCcw,
  Swords,
  X,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { useShallow } from "zustand/react/shallow";
import { exportCoachBrief, retryLiveApi } from "./api/client.ts";
import { computeSnapshotRecommendations, DEMO_SNAPSHOT } from "./api/demoSnapshot.ts";
import {
  deleteDraftSession,
  getDraftSession,
  listDraftSessions,
  saveDraftSession,
} from "./api/sessions.ts";
import type { ExportBriefResponse } from "./api/types.ts";
import {
  applyVetoMap,
  createVetoState,
  formatVetoBriefMarkdown,
  recommendNextVeto,
  undoVetoStep,
  type ValorantVetoState,
} from "./api/valorantVeto.ts";
import { ChampionPoolGrid } from "./components/ChampionPoolGrid.tsx";
import { DraftBoard } from "./components/DraftBoard.tsx";
import { DraftMomentumChart } from "./components/DraftMomentumChart.tsx";
import { FearlessVault } from "./components/FearlessVault.tsx";
import { HeaderBar } from "./components/HeaderBar.tsx";
import { RecommendationsPanel } from "./components/RecommendationsPanel.tsx";
import { SavedSessionsPanel } from "./components/SavedSessionsPanel.tsx";
import { ScoutingMatrix } from "./components/ScoutingMatrix.tsx";
import type { ValorantScoutingViewProps } from "./components/ValorantScoutingView.tsx";
import { SeriesSimulator } from "./components/SeriesSimulator.tsx";
import { THEME_LABELS, type MobilePane, type ThemeMode } from "./design/tokens.ts";
import {
  useLolScoutingQuery,
  useRecommendationsQuery,
  useSimulationQuery,
  useValorantScoutingQuery,
} from "./hooks/useDraftApi.ts";
import { useDraftStore } from "./store/draftStore.ts";
import { useUiStore } from "./store/uiStore.ts";

function ValorantUnavailable() {
  return (
    <p role="alert" className="ds-panel p-6 text-xs text-ink-muted">
      The VALORANT view could not be loaded. Check your connection, then reload. Your draft is kept.
    </p>
  );
}

const importValorantView = () => import("./components/ValorantScoutingView.tsx");
const ValorantScoutingView = lazy<ComponentType<ValorantScoutingViewProps>>(() =>
  importValorantView().then(
    (m) => ({ default: m.ValorantScoutingView }),
    () => ({ default: ValorantUnavailable }),
  ),
);

const MOBILE_PANES: Array<{ id: MobilePane; label: string; icon: typeof Layers }> = [
  { id: "all", label: "All", icon: Layers },
  { id: "draft", label: "Draft", icon: Swords },
  { id: "pool", label: "Pool", icon: LayoutGrid },
  { id: "scouting", label: "Scout", icon: Radar },
  { id: "vault", label: "Vault", icon: Lock },
];

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function dropDraftLinkFromUrl() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("demo") && !url.searchParams.has("session")) return;
  url.searchParams.delete("demo");
  url.searchParams.delete("session");
  window.history.replaceState(window.history.state, "", url);
}

function LiveAnnouncer() {
  const announcement = useDraftStore((s) => s.lastAnnouncement);
  const seq = useDraftStore((s) => s.announcementSeq);
  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {announcement ? `${announcement}${seq % 2 === 1 ? "\u00A0" : ""}` : ""}
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const isFetching = useIsFetching();
  const draft = useDraftStore(
    useShallow((s) => ({
      series: s.series,
      activeTitle: s.activeTitle,
      opponentId: s.opponentId,
      valorantOpponentId: s.valorantOpponentId,
      valorantMap: s.valorantMap,
      patchWindow: s.patchWindow,
      scoutingSide: s.scoutingSide,
      viewedGameIndex: s.viewedGameIndex,
      lastError: s.lastError,
      dataSource: s.dataSource,
      lastLatencyMs: s.lastLatencyMs,
      demoBanner: s.demoBanner,
      recoverySnapshot: s.recoverySnapshot,
      applyAction: s.applyAction,
      applySeriesBatch: s.applySeriesBatch,
      undo: s.undo,
      swapSides: s.swapSides,
      setFirstPick: s.setFirstPick,
      completeGame: s.completeGame,
      loadInstantDemo: s.loadInstantDemo,
      loadSavedSession: s.loadSavedSession,
      resetSeries: s.resetSeries,
      restoreRecoverySnapshot: s.restoreRecoverySnapshot,
      dismissRecoverySnapshot: s.dismissRecoverySnapshot,
      setActiveTitle: s.setActiveTitle,
      setOpponent: s.setOpponent,
      setValorantOpponent: s.setValorantOpponent,
      setValorantMap: s.setValorantMap,
      setPatchWindow: s.setPatchWindow,
      setScoutingSide: s.setScoutingSide,
      setViewedGameIndex: s.setViewedGameIndex,
      setTelemetry: s.setTelemetry,
      announce: s.announce,
      clearError: s.clearError,
    })),
  );
  const ui = useUiStore(
    useShallow((s) => ({
      theme: s.theme,
      density: s.density,
      mobilePane: s.mobilePane,
      shortcutsOpen: s.shortcutsOpen,
      setTheme: s.setTheme,
      setDensity: s.setDensity,
      setMobilePane: s.setMobilePane,
      setShortcutsOpen: s.setShortcutsOpen,
      toggleShortcuts: s.toggleShortcuts,
    })),
  );

  const [simSeed, setSimSeed] = useState(42);
  const [brief, setBrief] = useState<ExportBriefResponse | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);
  const [vetoState, setVetoState] = useState<ValorantVetoState>(() =>
    createVetoState(useDraftStore.getState().valorantOpponentId, DEMO_SNAPSHOT.valorantMaps),
  );
  const [vetoError, setVetoError] = useState<string | null>(null);
  const prevValOppRef = useRef(draft.valorantOpponentId);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const exportSeqRef = useRef(0);
  const loadSeqRef = useRef(0);
  const settingsRef = useRef<HTMLElement | null>(null);
  const isLol = draft.activeTitle === "LOL";
  const currentGame = getCurrentGame(draft.series);
  const hasDraftProgress = currentGame.actions.length > 0 || draft.series.currentGameIndex > 0;
  const historyMode = draft.viewedGameIndex !== null;

  useEffect(() => {
    if (prevValOppRef.current === draft.valorantOpponentId) return;
    prevValOppRef.current = draft.valorantOpponentId;
    setVetoState(createVetoState(draft.valorantOpponentId, DEMO_SNAPSHOT.valorantMaps));
    setVetoError(null);
  }, [draft.valorantOpponentId]);

  const loadSessionById = useCallback(
    async (
      id: string,
      source?: "neon_postgres" | "local_browser",
      isCancelled?: () => boolean,
    ) => {
      const seq = ++loadSeqRef.current;
      const seriesAtStart = useDraftStore.getState().series;
      setSessionError(null);
      setLoadingSessionId(id);
      try {
        const res = await getDraftSession(id, source);
        if (seq !== loadSeqRef.current || isCancelled?.()) return;
        if (useDraftStore.getState().series !== seriesAtStart) {
          setSessionError("Load cancelled because the active draft changed while loading.");
          return;
        }
        const loadErr = useDraftStore.getState().loadSavedSession(res.session);
        if (loadErr) {
          setSessionError(loadErr);
        }
      } catch (err) {
        if (seq !== loadSeqRef.current || isCancelled?.()) return;
        setSessionError(err instanceof Error ? err.message : "Failed to load saved draft.");
      } finally {
        if (seq === loadSeqRef.current && !isCancelled?.()) {
          setLoadingSessionId(null);
        }
      }
    },
    [],
  );

  /** Once the draft on screen changes, a reload must restore that draft instead of the link. */
  useEffect(
    () =>
      useDraftStore.subscribe((now, before) => {
        if (now.series !== before.series) dropDraftLinkFromUrl();
      }),
    [],
  );

  /** Fetched early so the tab still opens if the connection drops later. */
  useEffect(() => {
    importValorantView().catch(() => {});
  }, []);

  useEffect(() => {
    const { demoBanner, announce } = useDraftStore.getState();
    if (demoBanner) announce(demoBanner);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    if (params.has("session")) {
      const sessionParam = params.get("session")?.trim() ?? "";
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
      if (uuidRe.test(sessionParam)) {
        void loadSessionById(sessionParam, undefined, () => cancelled);
      } else {
        setSessionError("Invalid shared session link format (expected lowercase UUID).");
      }
    } else if (params.get("demo") === "1") {
      useDraftStore.getState().loadInstantDemo();
    } else if (params.get("title")?.toLowerCase() === "valorant") {
      useDraftStore.getState().setActiveTitle("VALORANT");
    }
    return () => {
      cancelled = true;
    };
  }, [loadSessionById]);

  useEffect(() => {
    if (ui.shortcutsOpen) {
      settingsRef.current?.focus();
    }
  }, [ui.shortcutsOpen]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "z" &&
        !inField &&
        useDraftStore.getState().activeTitle === "LOL" &&
        useDraftStore.getState().viewedGameIndex === null
      ) {
        e.preventDefault();
        useDraftStore.getState().undo();
      } else if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !inField &&
        useDraftStore.getState().activeTitle === "LOL"
      ) {
        e.preventDefault();
        const uiState = useUiStore.getState();
        if (uiState.mobilePane !== "all" && uiState.mobilePane !== "pool") {
          uiState.setMobilePane("pool");
          window.requestAnimationFrame(() => {
            document.getElementById("champion-search")?.focus();
          });
        } else {
          document.getElementById("champion-search")?.focus();
        }
      } else if (e.key === "?" && !e.metaKey && !e.ctrlKey && !e.altKey && !inField) {
        e.preventDefault();
        useUiStore.getState().toggleShortcuts();
      } else if (e.key === "Escape") {
        useDraftStore.getState().clearError();
        useUiStore.getState().setShortcutsOpen(false);
        setBrief(null);
        setExportError(null);
        setCopyError(null);
        setVetoError(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const recsQuery = useRecommendationsQuery(draft.series, draft.patchWindow, isLol);
  const lolScoutQuery = useLolScoutingQuery(
    draft.opponentId,
    draft.scoutingSide,
    null,
    draft.patchWindow,
    isLol,
  );
  const valScoutQuery = useValorantScoutingQuery(
    draft.valorantOpponentId,
    draft.valorantMap,
    !isLol,
  );
  const simQuery = useSimulationQuery(draft.series, draft.patchWindow, simSeed, isLol);
  const sessionsQuery = useQuery({
    queryKey: ["saved-sessions"],
    queryFn: listDraftSessions,
    staleTime: 15_000,
    enabled: isLol,
  });

  const saveSessionMutation = useMutation({
    mutationFn: saveDraftSession,
    onSuccess: (res) => {
      setSessionError(null);
      useDraftStore
        .getState()
        .announce(
          `Saved "${res.session.title}" to ${res.storage === "neon_postgres" ? "Neon Postgres" : "local browser storage"}.`,
        );
      void queryClient.invalidateQueries({ queryKey: ["saved-sessions"] });
    },
    onError: (err) => {
      setSessionError(err instanceof Error ? err.message : "Failed to save draft session.");
    },
  });

  const deleteSessionMutation = useMutation({
    mutationFn: ({ id, source }: { id: string; source?: "neon_postgres" | "local_browser" }) =>
      deleteDraftSession(id, source),
    onSuccess: (res) => {
      if (!res.deleted) {
        setSessionError("Draft session was not deleted while offline. Retry when reconnected.");
        return;
      }
      setSessionError(null);
      useDraftStore.getState().announce("Deleted saved draft session.");
      void queryClient.invalidateQueries({ queryKey: ["saved-sessions"] });
    },
    onError: (err) => {
      setSessionError(err instanceof Error ? err.message : "Failed to delete draft session.");
    },
  });

  const handleSaveSession = useCallback(
    async (title: string, coachNotes: string): Promise<boolean> => {
      const { series, patchWindow } = useDraftStore.getState();
      try {
        await saveSessionMutation.mutateAsync({ title, coachNotes, patchWindow, state: series });
        return true;
      } catch {
        return false;
      }
    },
    [saveSessionMutation],
  );

  const handleLoadSession = useCallback(
    async (id: string) => {
      const source = sessionsQuery.data?.sessions.find((s) => s.id === id)?.source;
      await loadSessionById(id, source);
    },
    [loadSessionById, sessionsQuery.data],
  );

  const handleDeleteSession = useCallback(
    (id: string) => {
      const source = sessionsQuery.data?.sessions.find((s) => s.id === id)?.source;
      deleteSessionMutation.mutate({ id, source });
    },
    [deleteSessionMutation, sessionsQuery.data],
  );

  const handleRefreshSessions = useCallback(() => {
    setSessionError(null);
    void queryClient.invalidateQueries({ queryKey: ["saved-sessions"] });
  }, [queryClient]);

  const handleRerunSim = useCallback(() => {
    setSimSeed((prev) => prev + 1);
  }, []);

  const matchingMapStats =
    valScoutQuery.data?.data.opponentId === vetoState.opponentId &&
    !valScoutQuery.isPlaceholderData
      ? valScoutQuery.data.data.mapStats
      : [];

  const handleApplyVetoMap = useCallback(
    (mapName: string) => {
      const res = applyVetoMap(vetoState, mapName);
      if (!res.ok) {
        setVetoError(res.error);
        useDraftStore.getState().announce(res.error);
        return;
      }
      setVetoError(null);
      setVetoState(res.value);
      const last = res.value.steps[res.value.steps.length - 1];
      const msg = res.value.completed && last
        ? `Veto complete. Decider map: ${last.mapName}.`
        : last
          ? `${last.action} ${last.mapName} (${last.teamId}). Step ${res.value.steps.length + 1} of 7.`
          : "Applied veto step.";
      useDraftStore.getState().announce(msg);
    },
    [vetoState],
  );

  const handleAiVetoStep = useCallback(() => {
    const rec = recommendNextVeto(vetoState, matchingMapStats);
    if (!rec) return;
    handleApplyVetoMap(rec.mapName);
  }, [vetoState, matchingMapStats, handleApplyVetoMap]);

  const handleUndoVeto = useCallback(() => {
    setVetoError(null);
    const next = undoVetoStep(vetoState);
    setVetoState(next);
    useDraftStore.getState().announce(`Undid veto step. Step ${next.steps.length + 1} of 7.`);
  }, [vetoState]);

  const handleResetVeto = useCallback(() => {
    setVetoError(null);
    setVetoState(createVetoState(draft.valorantOpponentId, DEMO_SNAPSHOT.valorantMaps));
    useDraftStore.getState().announce(`Reset Bo3 map veto against ${draft.valorantOpponentId}.`);
  }, [draft.valorantOpponentId]);

  const handleRetryLiveApi = useCallback(() => {
    retryLiveApi();
    void queryClient.invalidateQueries();
    useDraftStore.getState().announce("Retrying live API connection.");
  }, [queryClient]);

  function handleAiStep() {
    const { series: state, patchWindow } = useDraftStore.getState();
    const game = getCurrentGame(state);
    const nextStep = getNextStep(state);
    const cached = recsQuery.data?.data;
    const cacheMatches =
      !recsQuery.isPlaceholderData &&
      cached &&
      nextStep !== null &&
      cached.nextStepIndex === game.actions.length &&
      cached.nextTeamId === nextStep.teamId;
    const topRec = cacheMatches
      ? cached.recommendations[0]
      : computeSnapshotRecommendations(state, "CLOUD9", patchWindow, 1).recommendations[0];
    if (topRec) {
      useDraftStore.getState().applyAction(topRec.championId);
    }
  }

  function handleAutoFillGame() {
    const { series: initial, patchWindow } = useDraftStore.getState();
    let nextState = initial;
    const startActions = getCurrentGame(nextState).actions.length;
    let stopError: string | null = null;
    for (let i = 0; i < 20; i += 1) {
      const game = getCurrentGame(nextState);
      if (nextState.completed || game.completed || game.actions.length >= 20) break;
      const top = computeSnapshotRecommendations(nextState, "CLOUD9", patchWindow, 1)
        .recommendations[0];
      if (!top) break;
      const applied = applyDraftAction(nextState, top.championId);
      if (!applied.ok) {
        stopError = `${applied.error.code}: ${applied.error.message}`;
        break;
      }
      nextState = applied.value;
    }
    if (getCurrentGame(nextState).actions.length > startActions) {
      useDraftStore.getState().applySeriesBatch(nextState, "Auto-Fill Game");
    }
    if (stopError) {
      useDraftStore.getState().announce(`Auto-Fill stopped early: ${stopError}`);
    }
  }

  async function handleExportBrief() {
    const seq = exportSeqRef.current + 1;
    exportSeqRef.current = seq;
    const { series, patchWindow, activeTitle, valorantMap, valorantOpponentId } =
      useDraftStore.getState();
    setExporting(true);
    setExportError(null);
    setCopyError(null);
    try {
      const res = await exportCoachBrief(
        series,
        "CLOUD9",
        patchWindow,
        activeTitle,
        valorantMap,
        valorantOpponentId,
      );
      if (exportSeqRef.current !== seq) return;
      let finalBrief = res.data;
      if (activeTitle === "VALORANT" && vetoState.steps.length > 0) {
        const vetoMd = formatVetoBriefMarkdown(vetoState, matchingMapStats);
        if (vetoMd) {
          finalBrief = {
            ...finalBrief,
            markdown: `${finalBrief.markdown.trimEnd()}\n\n${vetoMd}\n`,
            payload: { ...finalBrief.payload, valorantVeto: vetoState },
          };
        }
      }
      setBrief(finalBrief);
      draft.setTelemetry(res.source, res.latencyMs);
    } catch (err) {
      if (exportSeqRef.current !== seq) return;
      setExportError(err instanceof Error ? err.message : "Failed to generate coach brief.");
    } finally {
      if (exportSeqRef.current === seq) {
        setExporting(false);
      }
    }
  }

  async function handleCopyMarkdown() {
    if (!brief) return;
    setCopyError(null);
    if (!navigator.clipboard?.writeText) {
      setCopied(false);
      setCopyError("Clipboard API is unavailable in this browser context. Use Download .md instead.");
      return;
    }
    try {
      await navigator.clipboard.writeText(brief.markdown);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch (err) {
      setCopied(false);
      setCopyError(
        err instanceof Error
          ? `Copy failed (${err.message}). Use Download .md instead.`
          : "Clipboard copy was denied. Use Download .md instead.",
      );
    }
  }

  function paneClass(pane: Exclude<MobilePane, "all">, baseOrder: string): string {
    return `${baseOrder} ${ui.mobilePane === "all" || ui.mobilePane === pane ? "" : "hidden xl:block"}`;
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <a href="#main-workspace" className="skip-link">
        Skip to main workspace
      </a>

      <LiveAnnouncer />

      <HeaderBar
        activeTitle={draft.activeTitle}
        opponentId={draft.opponentId}
        valorantOpponentId={draft.valorantOpponentId}
        patchWindow={draft.patchWindow}
        dataSource={draft.dataSource}
        lastLatencyMs={draft.lastLatencyMs}
        hasDraftProgress={hasDraftProgress}
        retrying={isFetching > 0}
        shortcutsOpen={ui.shortcutsOpen}
        onTitleChange={draft.setActiveTitle}
        onOpponentChange={draft.setOpponent}
        onValorantOpponentChange={draft.setValorantOpponent}
        onPatchChange={draft.setPatchWindow}
        onLaunchDemo={draft.loadInstantDemo}
        onReset={() => draft.resetSeries()}
        onExportBrief={handleExportBrief}
        onRetryLiveApi={handleRetryLiveApi}
        onToggleShortcuts={ui.toggleShortcuts}
        onAnnounce={draft.announce}
        exporting={exporting}
      />

      <main
        id="main-workspace"
        tabIndex={-1}
        className={`mx-auto max-w-[1480px] space-y-4 px-4 py-4 lg:px-6 ${
          isLol ? "pb-24 xl:pb-6" : "pb-6"
        }`}
      >
        {ui.shortcutsOpen ? (
          <section
            id="display-settings-panel"
            ref={settingsRef}
            tabIndex={-1}
            aria-label="Display settings and keyboard shortcuts"
            data-print="hide"
            className="ds-panel p-4"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
              <div className="flex items-center gap-2">
                <Keyboard className="h-4 w-4 text-c9" aria-hidden="true" />
                <h2 className="text-xs font-semibold text-ink">
                  Display Settings &amp; Keyboard Shortcuts
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close display settings"
                onClick={() => ui.setShortcutsOpen(false)}
                className="ds-icon-btn"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-ink-muted">Theme</div>
                <div role="group" aria-label="Color theme" className="flex flex-wrap gap-1.5">
                  {(["dark", "light", "high-contrast"] as ThemeMode[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={ui.theme === t}
                      onClick={() => ui.setTheme(t)}
                      className={`ds-btn ${
                        ui.theme === t ? "ds-btn-primary" : "ds-btn-subtle"
                      }`}
                    >
                      {THEME_LABELS[t]}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-medium text-ink-muted">Density</div>
                <div role="group" aria-label="Interface density" className="flex gap-1.5">
                  {(["comfortable", "compact"] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={ui.density === d}
                      onClick={() => ui.setDensity(d)}
                      className={`ds-btn capitalize ${
                        ui.density === d ? "ds-btn-primary" : "ds-btn-subtle"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-[11px] text-ink-muted">
                <div className="mb-1.5 font-medium">Shortcuts</div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  <dt className="font-mono text-ink">/</dt>
                  <dd>Focus champion search</dd>
                  <dt className="font-mono text-ink">Ctrl/Cmd+Z</dt>
                  <dd>Undo last draft step</dd>
                  <dt className="font-mono text-ink">← → Home End</dt>
                  <dd>Switch title tabs</dd>
                  <dt className="font-mono text-ink">? / Esc</dt>
                  <dd>Toggle settings / dismiss</dd>
                </dl>
              </div>
            </div>
          </section>
        ) : null}

        {draft.recoverySnapshot ? (
          <div
            role="status"
            data-print="hide"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/45 bg-warn/10 px-4 py-2 text-xs text-ink"
          >
            <span>
              Previous draft saved before <strong>{draft.recoverySnapshot.label}</strong>.
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={draft.restoreRecoverySnapshot}
                className="ds-btn ds-btn-subtle"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Undo {draft.recoverySnapshot.label}
              </button>
              <button
                type="button"
                aria-label="Dismiss recovery banner"
                onClick={draft.dismissRecoverySnapshot}
                className="ds-icon-btn"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}

        {exportError ? (
          <div
            role="alert"
            data-print="hide"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-side/45 bg-red-side/10 px-4 py-2 text-xs text-ink"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-side" aria-hidden="true" />
              <span>Coach brief export failed: {exportError}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleExportBrief}
                disabled={exporting}
                className="ds-btn ds-btn-danger"
              >
                Retry Export
              </button>
              <button
                type="button"
                aria-label="Dismiss export error"
                onClick={() => setExportError(null)}
                className="ds-icon-btn"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}

        {brief ? (
          <section
            aria-label="Exported coach brief"
            className="ds-panel border-c9/45"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
              <h2 className="text-xs font-semibold text-ink">
                Coach Brief Ready · {brief.filename}
              </h2>
              <div className="flex flex-wrap items-center gap-2" data-print="hide">
                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  className="ds-btn ds-btn-subtle"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-positive" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {copied ? "Copied" : "Copy Markdown"}
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile(brief.filename, brief.markdown, "text/markdown")}
                  className="ds-btn ds-btn-primary"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Download .md
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      brief.filename.replace(/\.md$/, ".json"),
                      JSON.stringify(brief.payload, null, 2),
                      "application/json",
                    )
                  }
                  className="ds-btn ds-btn-subtle"
                >
                  Download .json
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="ds-btn ds-btn-subtle"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  Print / PDF
                </button>
                <button
                  type="button"
                  aria-label="Close brief panel"
                  onClick={() => {
                    setBrief(null);
                    setCopyError(null);
                  }}
                  className="ds-icon-btn"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
            {copyError ? (
              <div
                role="alert"
                data-print="hide"
                className="flex items-center justify-between gap-2 border-b border-red-side/40 bg-red-side/10 px-4 py-2 text-xs text-ink"
              >
                <span>{copyError}</span>
                <button
                  type="button"
                  aria-label="Dismiss copy error"
                  onClick={() => setCopyError(null)}
                  className="ds-icon-btn"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : null}
            <pre
              data-print="expand"
              className="max-h-56 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-ink-muted"
            >
              {brief.markdown}
            </pre>
          </section>
        ) : null}

        {isLol ? (
          <div
            id="panel-lol"
            role="tabpanel"
            aria-labelledby="tab-lol"
            className="flex flex-col gap-4 xl:grid xl:grid-cols-12 xl:items-start"
          >
            <div className="contents xl:col-span-8 xl:flex xl:flex-col xl:gap-4">
              <div className={paneClass("draft", "order-1 xl:order-none")}>
                <DraftBoard
                  series={draft.series}
                  viewedGameIndex={draft.viewedGameIndex}
                  winProb={recsQuery.data?.data.winProb ?? null}
                  loadingRecs={recsQuery.isLoading}
                  lastError={draft.lastError}
                  demoBanner={draft.demoBanner}
                  onViewGame={draft.setViewedGameIndex}
                  onUndo={draft.undo}
                  onSwapSides={draft.swapSides}
                  onSetFirstPick={draft.setFirstPick}
                  onCompleteGame={draft.completeGame}
                  onAiStep={handleAiStep}
                  onAutoFillGame={handleAutoFillGame}
                  onDismissError={draft.clearError}
                />
              </div>
              <div className={paneClass("draft", "order-3 xl:order-none")}>
                <DraftMomentumChart series={draft.series} opponentId={draft.opponentId} />
              </div>
              <div className={paneClass("pool", "order-4 xl:order-none")}>
                <ChampionPoolGrid
                  series={draft.series}
                  historyMode={historyMode}
                  onSelectChampion={draft.applyAction}
                />
              </div>
              <div className={paneClass("scouting", "order-5 xl:order-none")}>
                <ScoutingMatrix
                  data={lolScoutQuery.data?.data ?? null}
                  loading={lolScoutQuery.isLoading}
                  sideFilter={draft.scoutingSide}
                  series={draft.series}
                  historyMode={historyMode}
                  onSideChange={draft.setScoutingSide}
                  onSelectChampion={draft.applyAction}
                />
              </div>
            </div>

            <div className="contents xl:col-span-4 xl:flex xl:flex-col xl:gap-4">
              <div className={paneClass("draft", "order-2 xl:order-none")}>
                <RecommendationsPanel
                  data={recsQuery.data?.data ?? null}
                  loading={recsQuery.isLoading}
                  isStale={recsQuery.isPlaceholderData}
                  historyMode={historyMode}
                  series={draft.series}
                  opponentId={draft.opponentId}
                  onApply={draft.applyAction}
                />
              </div>
              <div className={paneClass("vault", "order-6 xl:order-none")}>
                <FearlessVault series={draft.series} />
              </div>
              <div className={paneClass("vault", "order-7 xl:order-none")}>
                <SeriesSimulator
                  data={simQuery.data?.data ?? null}
                  loading={simQuery.isFetching}
                  onRerun={handleRerunSim}
                />
              </div>
              <div className={paneClass("vault", "order-8 xl:order-none")}>
                <SavedSessionsPanel
                  series={draft.series}
                  patchWindow={draft.patchWindow}
                  sessions={sessionsQuery.data?.sessions ?? []}
                  storage={
                    sessionsQuery.isLoading
                      ? "connecting"
                      : sessionsQuery.isError
                        ? "unavailable"
                        : (sessionsQuery.data?.storage ?? "connecting")
                  }
                  fallbackReason={sessionsQuery.data?.fallbackReason}
                  loading={sessionsQuery.isFetching}
                  saving={saveSessionMutation.isPending}
                  loadingId={loadingSessionId}
                  deletingId={deleteSessionMutation.isPending ? (deleteSessionMutation.variables?.id ?? null) : null}
                  errorMessage={
                    sessionError ??
                    (sessionsQuery.error instanceof Error
                      ? sessionsQuery.error.message
                      : sessionsQuery.isError
                        ? "Unable to load saved draft sessions."
                        : null)
                  }
                  onRefresh={handleRefreshSessions}
                  onSave={handleSaveSession}
                  onLoad={handleLoadSession}
                  onDelete={handleDeleteSession}
                  onAnnounce={draft.announce}
                />
              </div>
            </div>
          </div>
        ) : (
          <div id="panel-valorant" role="tabpanel" aria-labelledby="tab-valorant">
            <Suspense
              fallback={
                <div
                  aria-busy="true"
                  aria-label="Loading VALORANT scouting view"
                  className="h-72 animate-pulse rounded-lg border border-line bg-panel"
                />
              }
            >
              <ValorantScoutingView
                data={valScoutQuery.data?.data ?? null}
                loading={valScoutQuery.isLoading}
                selectedMap={draft.valorantMap}
                onMapChange={draft.setValorantMap}
                vetoState={vetoState}
                vetoMapStats={matchingMapStats}
                vetoError={vetoError}
                onApplyVetoMap={handleApplyVetoMap}
                onAiVetoStep={handleAiVetoStep}
                onUndoVeto={handleUndoVeto}
                onResetVeto={handleResetVeto}
              />
            </Suspense>
          </div>
        )}
      </main>

      {isLol ? (
        <nav
          aria-label="Workspace sections"
          data-print="hide"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas/95 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md xl:hidden"
        >
          <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
            {MOBILE_PANES.map(({ id, label, icon: Icon }) => {
              const active = ui.mobilePane === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => ui.setMobilePane(id)}
                  className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-md text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-c9-action text-on-c9"
                      : "text-ink-muted hover:bg-elevated hover:text-ink"
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}
    </div>
  );
}

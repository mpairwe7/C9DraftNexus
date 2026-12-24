import { getCurrentGame, getNextStep } from "@c9/draft-engine";
import { Check, Copy, Download, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { exportCoachBrief } from "./api/client.ts";
import { computeSnapshotRecommendations } from "./api/demoSnapshot.ts";
import type { ExportBriefResponse } from "./api/types.ts";
import { ChampionPoolGrid } from "./components/ChampionPoolGrid.tsx";
import { DraftBoard } from "./components/DraftBoard.tsx";
import { DraftMomentumChart } from "./components/DraftMomentumChart.tsx";
import { FearlessVault } from "./components/FearlessVault.tsx";
import { HeaderBar } from "./components/HeaderBar.tsx";
import { RecommendationsPanel } from "./components/RecommendationsPanel.tsx";
import { ScoutingMatrix } from "./components/ScoutingMatrix.tsx";
import { SeriesSimulator } from "./components/SeriesSimulator.tsx";
import { ValorantScoutingView } from "./components/ValorantScoutingView.tsx";
import {
  useLolScoutingQuery,
  useRecommendationsQuery,
  useSimulationQuery,
  useValorantScoutingQuery,
} from "./hooks/useDraftApi.ts";
import { useDraftStore } from "./store/draftStore.ts";

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function App() {
  const store = useDraftStore();
  const [simSeed, setSimSeed] = useState(42);
  const [brief, setBrief] = useState<ExportBriefResponse | null>(null);
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const isLol = store.activeTitle === "LOL";

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("demo") === "1") {
      useDraftStore.getState().loadInstantDemo();
    } else if (params.get("title")?.toLowerCase() === "valorant") {
      useDraftStore.getState().setActiveTitle("VALORANT");
    }
  }, []);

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
        useDraftStore.getState().activeTitle === "LOL"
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
        document.getElementById("champion-search")?.focus();
      } else if (e.key === "Escape") {
        useDraftStore.getState().clearError();
        setBrief(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const recsQuery = useRecommendationsQuery(store.series, store.patchWindow, isLol);
  const lolScoutQuery = useLolScoutingQuery(
    store.opponentId,
    store.scoutingSide,
    null,
    store.patchWindow,
    isLol,
  );
  const valScoutQuery = useValorantScoutingQuery(
    store.valorantOpponentId,
    store.valorantMap,
    !isLol,
  );
  const simQuery = useSimulationQuery(store.series, store.patchWindow, simSeed, isLol);

  function handleAiStep() {
    const state = useDraftStore.getState().series;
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
      : computeSnapshotRecommendations(state, "CLOUD9", store.patchWindow, 1).recommendations[0];
    if (topRec) {
      useDraftStore.getState().applyAction(topRec.championId);
    }
  }

  function handleAutoFillGame() {
    for (let i = 0; i < 20; i += 1) {
      const state = useDraftStore.getState().series;
      const game = getCurrentGame(state);
      if (state.completed || game.completed || game.actions.length >= 20) break;
      const top = computeSnapshotRecommendations(state, "CLOUD9", store.patchWindow, 1)
        .recommendations[0];
      if (!top) break;
      useDraftStore.getState().applyAction(top.championId);
    }
  }

  async function handleExportBrief() {
    setExporting(true);
    try {
      const res = await exportCoachBrief(
        store.series,
        "CLOUD9",
        store.patchWindow,
        store.activeTitle,
        store.valorantMap,
        store.valorantOpponentId,
      );
      setBrief(res.data);
      store.setTelemetry(res.source, res.latencyMs);
    } finally {
      setExporting(false);
    }
  }

  async function handleCopyMarkdown() {
    if (!brief) return;
    try {
      await navigator.clipboard?.writeText(brief.markdown);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <HeaderBar
        activeTitle={store.activeTitle}
        opponentId={store.opponentId}
        valorantOpponentId={store.valorantOpponentId}
        patchWindow={store.patchWindow}
        dataSource={store.dataSource}
        lastLatencyMs={store.lastLatencyMs}
        onTitleChange={store.setActiveTitle}
        onOpponentChange={store.setOpponent}
        onValorantOpponentChange={store.setValorantOpponent}
        onPatchChange={store.setPatchWindow}
        onLaunchDemo={store.loadInstantDemo}
        onReset={() => store.resetSeries()}
        onExportBrief={handleExportBrief}
        exporting={exporting}
      />

      <main className="mx-auto max-w-[1480px] space-y-4 px-4 py-4 lg:px-6">
        {brief ? (
          <section
            aria-label="Exported coach brief"
            className="rounded-lg border border-c9/40 bg-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
              <h2 className="text-xs font-semibold text-ink">
                Coach Brief Ready · {brief.filename}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  className="inline-flex items-center gap-1 rounded border border-line bg-elevated px-2.5 py-1 text-xs text-ink hover:border-c9/60"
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
                  className="inline-flex items-center gap-1 rounded bg-c9 px-2.5 py-1 text-xs font-semibold text-[#04131D] hover:bg-[#33C1F5]"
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
                  className="inline-flex items-center gap-1 rounded border border-line bg-elevated px-2.5 py-1 text-xs text-ink hover:border-c9/60"
                >
                  Download .json
                </button>
                <button
                  type="button"
                  aria-label="Close brief panel"
                  onClick={() => setBrief(null)}
                  className="rounded p-1 text-ink-muted hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
            <pre className="max-h-56 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-ink-muted">
              {brief.markdown}
            </pre>
          </section>
        ) : null}

        {isLol ? (
          <div
            id="panel-lol"
            role="tabpanel"
            aria-labelledby="tab-lol"
            className="grid grid-cols-1 gap-4 xl:grid-cols-12"
          >
            <div className="space-y-4 xl:col-span-8">
              <DraftBoard
                series={store.series}
                winProb={recsQuery.data?.data.winProb ?? null}
                loadingRecs={recsQuery.isLoading}
                lastError={store.lastError}
                demoBanner={store.demoBanner}
                onUndo={store.undo}
                onSwapSides={store.swapSides}
                onCompleteGame={store.completeGame}
                onAiStep={handleAiStep}
                onAutoFillGame={handleAutoFillGame}
                onDismissError={store.clearError}
              />
              <DraftMomentumChart series={store.series} opponentId={store.opponentId} />
              <ChampionPoolGrid
                series={store.series}
                onSelectChampion={store.applyAction}
              />
              <ScoutingMatrix
                data={lolScoutQuery.data?.data ?? null}
                loading={lolScoutQuery.isLoading}
                sideFilter={store.scoutingSide}
                onSideChange={store.setScoutingSide}
              />
            </div>

            <div className="space-y-4 xl:col-span-4">
              <RecommendationsPanel
                data={recsQuery.data?.data ?? null}
                loading={recsQuery.isLoading}
                onApply={store.applyAction}
              />
              <FearlessVault series={store.series} />
              <SeriesSimulator
                data={simQuery.data?.data ?? null}
                loading={simQuery.isFetching}
                onRerun={() => setSimSeed((prev) => prev + 1)}
              />
            </div>
          </div>
        ) : (
          <div id="panel-valorant" role="tabpanel" aria-labelledby="tab-valorant">
            <ValorantScoutingView
              data={valScoutQuery.data?.data ?? null}
              loading={valScoutQuery.isLoading}
              selectedMap={store.valorantMap}
              onMapChange={store.setValorantMap}
            />
          </div>
        )}
      </main>
    </div>
  );
}

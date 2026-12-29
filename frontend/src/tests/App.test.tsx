import { applyDraftAction, createSeries, type DraftResult } from "@c9/draft-engine";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as apiClient from "../api/client.ts";
import {
  deleteDraftSession,
  getDraftSession,
  listDraftSessions,
  saveDraftSession,
} from "../api/sessions.ts";
import { retryLiveApi } from "../api/client.ts";
import { createVetoState } from "../api/valorantVeto.ts";
import {
  buildSnapshotBrief,
  computeSnapshotRecommendations,
  DEMO_SNAPSHOT,
  getSnapshotValorantScouting,
} from "../api/demoSnapshot.ts";
import { App } from "../App.tsx";
import { ValorantScoutingView } from "../components/ValorantScoutingView.tsx";
import { useDraftStore } from "../store/draftStore.ts";
import { useUiStore } from "../store/uiStore.ts";

function renderApp() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

describe("C9 DraftNexus UI", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/");
    act(() => {
      useDraftStore.getState().resetSeries("TL");
      useDraftStore.getState().dismissRecoverySnapshot();
      useDraftStore.getState().setActiveTitle("LOL");
      useUiStore.getState().setTheme("dark");
      useUiStore.getState().setDensity("comfortable");
      useUiStore.getState().setMobilePane("all");
      useUiStore.getState().setShortcutsOpen(false);
    });
    vi.restoreAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("offline"))),
    );
  });

  it("falls back to Snapshot Mode, loads Instant Demo, rejects Fearless-locked click, spars with AI Step/Auto-Fill, switches to VALORANT via keyboard, and exports brief", async () => {
    renderApp();

    await waitFor(() => {
      expect(screen.getByText("Snapshot Mode")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Launch Instant Demo/i }));
    expect(screen.getByText(/Game 3 of 5/i)).toBeInTheDocument();
    expect(screen.getByText(/20 \/ 60 locked/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Draft momentum timeline")).toBeInTheDocument();

    const azirBtn = screen.getByRole("button", { name: /^Azir\s+MID/i });
    fireEvent.click(azirBtn);
    expect(screen.getByRole("alert")).toHaveTextContent("CHAMPION_FEARLESS_LOCKED");

    fireEvent.click(screen.getByRole("button", { name: /AI Step/i }));
    fireEvent.click(screen.getByRole("button", { name: /AI Step/i }));
    expect(screen.getByText(/Step 5 \/ 20/i)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    expect(screen.getByText(/Step 5 \/ 20/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Auto-Fill Game/i }));
    expect(screen.getByText(/Game 3 draft complete/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Export Brief/i }));
    await waitFor(() => {
      expect(screen.getByLabelText("Exported coach brief")).toBeInTheDocument();
    });

    const lolTab = screen.getByRole("tab", { name: "League of Legends" });
    lolTab.focus();
    fireEvent.keyDown(lolTab, { key: "ArrowRight" });
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "VALORANT" })).toHaveFocus();
      expect(screen.getByLabelText("Operator tendencies")).toBeInTheDocument();
      expect(screen.getByLabelText("Utility efficiency")).toBeInTheDocument();
      expect(screen.getByLabelText("Cloud9 anti-strat playbook")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("VALORANT opponent"), { target: { value: "G2" } });
    fireEvent.click(screen.getByRole("button", { name: /Export Brief/i }));
    await waitFor(() => {
      expect(screen.getByLabelText("Exported coach brief")).toHaveTextContent(
        "VALORANT Scouting Snapshot (G2 on Ascent",
      );
    });
  });

  it("supports ?title=valorant query param on initial load", async () => {
    window.history.replaceState({}, "", "/?title=valorant");
    renderApp();
    await waitFor(() => {
      expect(screen.getByLabelText("Cloud9 anti-strat playbook")).toBeInTheDocument();
    });
  });

  it("scores snapshot ban counters against ally picks and reports the win model's measured skill", () => {
    const pool = DEMO_SNAPSHOT.championCatalog.map((c) => c.championId);
    const buildToBan2 = (blueTop: string, redJng: string) => {
      const seq = [
        "KSante", "Rumble", "Vi", "Sejuani", "Orianna", "Ahri",
        blueTop, redJng, "Rell", "Jhin", "Lulu", "Azir",
        "Hwei",
      ];
      const created = createSeries({
        seriesId: "ban-cnt-test",
        teamAId: "CLOUD9",
        teamBId: "TL",
        blueTeamId: "CLOUD9",
        championPool: pool,
      });
      if (!created.ok) throw new Error(created.error.message);
      let s = created.value;
      for (const cid of seq) {
        const next: DraftResult<typeof s> = applyDraftAction(s, cid);
        if (!next.ok) throw new Error(next.error.message);
        s = next.value;
      }
      return s;
    };

    const redDive = buildToBan2("Sion", "JarvanIV");
    const redDiveRecs = computeSnapshotRecommendations(redDive, "CLOUD9", "14.22-14.24", 60);
    const { cvBrierScore, baselineBrierScore } = DEMO_SNAPSHOT.winModel;
    expect(redDiveRecs.winProb).toMatchObject({ cvBrierScore, baselineBrierScore });
    expect(redDiveRecs.recommendations.find((r) => r.championId === "Poppy")?.counterBonus).toBe(0);

    const blueDive = buildToBan2("Camille", "Skarner");
    const blueDiveRecs = computeSnapshotRecommendations(blueDive, "CLOUD9", "14.22-14.24", 60);
    expect(blueDiveRecs.recommendations.find((r) => r.championId === "Poppy")?.counterBonus).toBe(0.016);

    let finished = blueDive;
    for (const cid of ["Braum", "Nautilus", "Alistar", "Varus", "Kalista", "Ashe", "Ezreal"]) {
      const next: DraftResult<typeof finished> = applyDraftAction(finished, cid);
      if (!next.ok) throw new Error(next.error.message);
      finished = next.value;
    }
    const completeRecs = computeSnapshotRecommendations(finished, "CLOUD9", "14.22-14.24", 6);
    expect(completeRecs.nextStepIndex).toBeNull();
    expect(completeRecs.winProb).toMatchObject({ cvBrierScore, baselineBrierScore });
  });

  it("never labels retained Ascent scouting data as Bind", () => {
    const ascent = getSnapshotValorantScouting("CLOUD9", "SEN", "Ascent");
    const veto = createVetoState("SEN", DEMO_SNAPSHOT.valorantMaps);
    const { rerender } = render(
      <ValorantScoutingView
        data={ascent}
        loading={true}
        selectedMap="Bind"
        onMapChange={() => {}}
        vetoState={veto}
        vetoMapStats={[]}
        onApplyVetoMap={() => {}}
        onAiVetoStep={() => {}}
        onUndoVeto={() => {}}
        onResetVeto={() => {}}
      />,
    );
    expect(screen.getByLabelText("Loading Bind scouting data")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText(/Cloud9 Anti-Strat Playbook/i)).not.toBeInTheDocument();

    rerender(
      <ValorantScoutingView
        data={ascent}
        loading={false}
        selectedMap="Bind"
        onMapChange={() => {}}
        vetoState={veto}
        vetoMapStats={ascent.mapStats}
        onApplyVetoMap={() => {}}
        onAiVetoStep={() => {}}
        onUndoVeto={() => {}}
        onResetVeto={() => {}}
      />,
    );
    expect(screen.getByText(/Cloud9 Anti-Strat Playbook · SEN on Ascent/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Operator sightline heatmap on Ascent")).toBeInTheDocument();
  });

  it("cancels a recommendation request once the draft has moved on", async () => {
    const signals: AbortSignal[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (url.includes("/draft/recommend") && init?.signal) signals.push(init.signal);
        return new Promise(() => {});
      }),
    );
    retryLiveApi();
    renderApp();
    await waitFor(() => expect(signals).toHaveLength(1));
    act(() => useDraftStore.getState().applyAction("Rumble"));
    await waitFor(() => expect(signals).toHaveLength(2));
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
  });

  it("keys cached recommendations by Fearless lockout identities after Reset", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>,
    );

    const fillGame1 = (picks: string[]) => {
      act(() => {
        for (const cid of picks) {
          useDraftStore.getState().applyAction(cid);
        }
        useDraftStore.getState().completeGame("CLOUD9");
      });
    };

    const g1A = [
      "KSante", "Rumble", "Vi", "Sejuani", "Orianna", "Ahri",
      "Renekton", "JarvanIV", "Rell", "Jhin", "Lulu", "Azir",
      "Hwei", "Braum", "Nautilus", "Alistar",
      "Varus", "Kalista", "Ashe", "Ezreal",
    ];
    fillGame1(g1A);
    let cachedG2: string | undefined;
    await waitFor(() => {
      expect(screen.getByText(/Game 2 of 5/i)).toBeInTheDocument();
      expect(screen.getByText("Snapshot Mode")).toBeInTheDocument();
      const g2Entry = client
        .getQueriesData<{ data: { recommendations: { championId: string }[] } }>({
          queryKey: ["recommendations", "live-c9-tl", 1],
        })
        .find(([, val]) => Boolean(val?.data.recommendations[0]?.championId));
      cachedG2 = g2Entry?.[1]?.data.recommendations[0]?.championId;
      expect(cachedG2).toBeDefined();
    });

    act(() => {
      useDraftStore.getState().resetSeries("TL");
    });
    const pickIndices = new Set([6, 7, 8, 9, 10, 11, 16, 17, 18, 19]);
    const swapTarget = cachedG2!;
    const g1B = g1A.map((cid) => (cid === "Azir" ? "Syndra" : cid));
    const existingIdx = g1B.indexOf(swapTarget);
    const g1WithLockedTop =
      existingIdx >= 0 && pickIndices.has(existingIdx)
        ? g1B
        : g1B.map((cid, idx) => {
            if (idx === existingIdx) return "Gnar";
            if (idx === 19) return swapTarget;
            return cid;
          });
    fillGame1(g1WithLockedTop);
    expect(
      useDraftStore.getState().series.fearlessLockouts.some((e) => e.championId === swapTarget),
    ).toBe(true);

    await waitFor(() => {
      expect(screen.getByText(/Game 2 of 5/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /AI Step/i }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(useDraftStore.getState().series.games[1]?.actions.length).toBe(1);
    expect(screen.getByText(/Step 2 \/ 20/i)).toBeInTheDocument();
  });

  it("provides skip link, polite announcements, Home/End tab keys, ARIA disclosure, and progressbars", async () => {
    renderApp();

    const skip = screen.getByRole("link", { name: "Skip to main workspace" });
    expect(skip).toHaveAttribute("href", "#main-workspace");
    expect(document.getElementById("main-workspace")).toBeInTheDocument();

    const lolTab = screen.getByRole("tab", { name: "League of Legends" });
    fireEvent.keyDown(lolTab, { key: "End" });
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "VALORANT" })).toHaveFocus();
    });
    const valTab = screen.getByRole("tab", { name: "VALORANT" });
    fireEvent.keyDown(valTab, { key: "Home" });
    await waitFor(() => {
      expect(lolTab).toHaveFocus();
    });

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^Evidence$/i }).length).toBeGreaterThan(0);
    });
    const evidenceBtn = screen.getAllByRole("button", { name: /^Evidence$/i })[0]!;
    expect(evidenceBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(evidenceBtn);
    expect(evidenceBtn).toHaveAttribute("aria-expanded", "true");
    const controlsId = evidenceBtn.getAttribute("aria-controls");
    expect(controlsId && document.getElementById(controlsId)).toBeTruthy();

    const midBtn = screen.getByRole("button", { name: "MID" });
    fireEvent.click(midBtn);
    expect(midBtn).toHaveAttribute("aria-pressed", "true");

    const blueSideBtn = screen.getByRole("button", { name: "BLUE Side" });
    fireEvent.click(blueSideBtn);
    expect(blueSideBtn).toHaveAttribute("aria-pressed", "true");

    expect(screen.getAllByRole("progressbar").length).toBe(5);

    fireEvent.click(screen.getByRole("button", { name: /AI Step/i }));
    await waitFor(() => {
      const statuses = screen.getAllByRole("status");
      expect(statuses.some((el) => /Step 2 of 20/i.test(el.textContent ?? ""))).toBe(true);
    });
  });

  it("supports 2-step armed Reset, 1-click Undo recovery for Reset and Auto-Fill, Display settings, and export retry", async () => {
    renderApp();

    fireEvent.click(screen.getByRole("button", { name: /Launch Instant Demo/i }));
    expect(screen.getByText(/Game 3 of 5/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Auto-Fill Game/i }));
    expect(screen.getByText(/Game 3 draft complete/i)).toBeInTheDocument();
    const undoAutoFill = screen.getByRole("button", { name: /Undo Auto-Fill Game/i });
    fireEvent.click(undoAutoFill);
    expect(screen.getByText(/Step 3 \/ 20/i)).toBeInTheDocument();

    const resetBtn = screen.getByRole("button", { name: /Reset to Game 1/i });
    fireEvent.click(resetBtn);
    const confirmResetBtn = screen.getByRole("button", { name: /Confirm reset to Game 1/i });
    expect(confirmResetBtn).toBeInTheDocument();
    fireEvent.click(confirmResetBtn);
    expect(screen.getByText(/Game 1 of 5/i)).toBeInTheDocument();

    const undoResetBtn = screen.getByRole("button", { name: /Undo Series reset/i });
    fireEvent.click(undoResetBtn);
    expect(screen.getByText(/Game 3 of 5/i)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "?" });
    expect(
      screen.getByRole("region", { name: "Display settings and keyboard shortcuts" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stage Light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    fireEvent.click(screen.getByRole("button", { name: "High Contrast" }));
    expect(document.documentElement.dataset.theme).toBe("high-contrast");
    fireEvent.click(screen.getByRole("button", { name: /compact/i }));
    expect(document.documentElement.dataset.density).toBe("compact");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("region", { name: "Display settings and keyboard shortcuts" }),
    ).not.toBeInTheDocument();

    const exportSpy = vi
      .spyOn(apiClient, "exportCoachBrief")
      .mockRejectedValueOnce(new Error("disk unavailable"));
    fireEvent.click(screen.getByRole("button", { name: /Export Brief/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("disk unavailable");
    });
    expect(screen.getByRole("button", { name: /Retry Export/i })).toBeInTheDocument();
    exportSpy.mockRestore();

    fireEvent.click(screen.getByRole("button", { name: /AI Step/i }));
    fireEvent.click(screen.getByRole("button", { name: /Launch Instant Demo/i }));
    const undoDemo = screen.getByRole("button", { name: /Undo Instant Demo/i });
    fireEvent.click(undoDemo);
    expect(screen.getByText(/Step 4 \/ 20/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Launch Instant Demo/i }));
    expect(screen.getByRole("button", { name: /Undo Instant Demo/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /AI Step/i }));
    expect(screen.queryByRole("button", { name: /Undo Instant Demo/i })).not.toBeInTheDocument();

    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    fireEvent.click(screen.getByRole("button", { name: /Export Brief/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Copy Markdown/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Copy Markdown/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/Clipboard API is unavailable/i);
    });
    expect(screen.queryByRole("button", { name: /^Copied$/i })).not.toBeInTheDocument();
  });

  it("saves recovery state on empty Game 1 side swap, bumps repeated announcements, and reveals Pool on /", async () => {
    renderApp();

    fireEvent.click(screen.getByRole("button", { name: /Swap Sides/i }));
    fireEvent.click(screen.getByRole("button", { name: /Reset to Game 1/i }));
    const undoReset = screen.getByRole("button", { name: /Undo Series reset/i });
    fireEvent.click(undoReset);
    expect(useDraftStore.getState().series.games[0]?.blueTeamId).toBe("TL");

    const seqBefore = useDraftStore.getState().announcementSeq;
    act(() => {
      useDraftStore.getState().announce("Retrying live API connection.");
      useDraftStore.getState().announce("Retrying live API connection.");
    });
    expect(useDraftStore.getState().announcementSeq).toBe(seqBefore + 2);

    fireEvent.click(screen.getByRole("button", { name: "Vault" }));
    expect(useUiStore.getState().mobilePane).toBe("vault");
    fireEvent.keyDown(window, { key: "/" });
    expect(useUiStore.getState().mobilePane).toBe("pool");
  });

  it("re-ranks for the opponent when Red picks first and locks the choice once drafting starts", async () => {
    renderApp();
    const recs = screen.getByRole("region", { name: /Evidence-first recommendations/i });
    await waitFor(() => expect(recs).toHaveTextContent("BLUE · G1"));

    const toggle = screen.getByRole("button", { name: "Red Picks First" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    expect(buildSnapshotBrief(useDraftStore.getState().series, "CLOUD9", "14.22-14.24").markdown).toContain(
      "Red, Red picks first",
    );
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    const board = screen.getByRole("region", { name: /draft board/i });
    expect(board).toHaveTextContent("RED · BAN 1");
    await waitFor(() => expect(recs).toHaveTextContent("RED · G1"));

    fireEvent.click(screen.getByRole("button", { name: /AI Step/i }));
    expect(board).toHaveTextContent("BLUE · BAN 1");
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute("aria-pressed", "true");
  });

  it("saves, loads with undo recovery, and deletes draft sessions offline with Local Browser fallback", async () => {
    window.localStorage.removeItem("c9-dn-saved-sessions");
    renderApp();

    fireEvent.click(screen.getByRole("button", { name: /Launch Instant Demo/i }));
    await waitFor(() => {
      expect(screen.getByText("Local Browser")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Draft session title"), {
      target: { value: "Scrim Block vs TL" },
    });
    fireEvent.change(screen.getByLabelText(/Coach notes/i), {
      target: { value: "Game 3 mid-jungle draft note" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Save Draft$/i }));

    await waitFor(() => {
      expect(screen.getByText("Scrim Block vs TL")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Reset to Game 1/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm reset to Game 1/i }));
    expect(screen.getByText(/Game 1 of 5/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /AI Step/i }));
    expect(screen.getByText(/Step 2 \/ 20/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Load Scrim Block vs TL (G3, 1-1)" }));
    await waitFor(() => {
      expect(screen.getByText(/Game 3 of 5/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Undo Loaded saved draft/i }));
    expect(screen.getByText(/Game 1 of 5/i)).toBeInTheDocument();
    expect(screen.getByText(/Step 2 \/ 20/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete Scrim Block vs TL (G3, 1-1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete Scrim Block vs TL (G3, 1-1)" }));
    await waitFor(() => {
      expect(screen.queryByText("Scrim Block vs TL")).not.toBeInTheDocument();
    });
  });

  it("surfaces Unavailable on HTTP 500, protects read-only demo seed, preserves form inputs on failed save, and guards load races", async () => {
    const demoState = DEMO_SNAPSHOT.instantDemoState;
    const demoId = "00000000-0000-4000-8000-00000000c901";
    const sessionAId = "00000000-0000-4000-8000-0000000000a1";
    const sessionBId = "00000000-0000-4000-8000-0000000000b2";
    const now = new Date().toISOString();

    const jsonRes = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });

    let resolveSlowA: ((value: Response) => void) | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/api/sessions") && method === "GET") {
        return jsonRes({
          storage: "neon_postgres",
          sessions: [
            {
              id: demoId,
              title: "Showcase Demo",
              opponentId: "TL",
              patchWindow: "14.22-14.24",
              coachNotes: "",
              gameNumber: 3,
              teamAWins: 1,
              teamBWins: 1,
              fearlessLockoutCount: 20,
              seriesCompleted: false,
              readOnly: true,
              createdAt: now,
              updatedAt: now,
            },
            {
              id: sessionAId,
              title: "Slow Session A",
              opponentId: "TL",
              patchWindow: "14.22-14.24",
              coachNotes: "",
              gameNumber: 3,
              teamAWins: 1,
              teamBWins: 1,
              fearlessLockoutCount: 20,
              seriesCompleted: false,
              readOnly: false,
              createdAt: now,
              updatedAt: now,
            },
            {
              id: sessionBId,
              title: "Fast Session B",
              opponentId: "FLY",
              patchWindow: "14.22-14.24",
              coachNotes: "",
              gameNumber: 1,
              teamAWins: 0,
              teamBWins: 0,
              fearlessLockoutCount: 0,
              seriesCompleted: false,
              readOnly: false,
              createdAt: now,
              updatedAt: now,
            },
          ],
        });
      }
      if (url.endsWith("/api/sessions") && method === "POST") {
        return jsonRes({ detail: { message: "Workspace session limit reached (50 max)." } }, 429);
      }
      if (url.endsWith(`/api/sessions/${sessionAId}`) && method === "GET") {
        return new Promise<Response>((resolve) => {
          resolveSlowA = resolve;
        });
      }
      return jsonRes({ detail: { message: "Draft session not found." } }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      await expect(getDraftSession("missing-id")).rejects.toThrow("Draft session not found.");
      await expect(deleteDraftSession("missing-id")).rejects.toThrow("Draft session not found.");

      renderApp();
      await waitFor(() => {
        expect(screen.getByText("Neon Postgres")).toBeInTheDocument();
      });
      expect(screen.getByText("Demo")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Delete Showcase Demo/i })).not.toBeInTheDocument();

      fireEvent.change(screen.getByLabelText("Draft session title"), {
        target: { value: "Keep My Title" },
      });
      fireEvent.change(screen.getByLabelText(/Coach notes/i), {
        target: { value: "Keep My Notes" },
      });
      fireEvent.click(screen.getByRole("button", { name: /^Save Draft$/i }));
      await waitFor(() => {
        expect(screen.getByText(/Workspace session limit reached/i)).toBeInTheDocument();
      });
      expect(screen.getByLabelText("Draft session title")).toHaveValue("Keep My Title");
      expect(screen.getByLabelText(/Coach notes/i)).toHaveValue("Keep My Notes");

      fireEvent.click(screen.getByRole("button", { name: "Load Slow Session A (G3, 1-1)" }));
      await waitFor(() => {
        expect(resolveSlowA).not.toBeNull();
      });
      expect(screen.getByRole("button", { name: "Load Fast Session B (G1, 0-0)" })).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: /AI Step/i }));
      await act(async () => {
        resolveSlowA?.(
          jsonRes({
            id: sessionAId,
            title: "Slow Session A",
            opponentId: "TL",
            patchWindow: "14.22-14.24",
            coachNotes: "",
            gameNumber: 3,
            teamAWins: 1,
            teamBWins: 1,
            fearlessLockoutCount: 20,
            seriesCompleted: false,
            readOnly: false,
            createdAt: now,
            updatedAt: now,
            state: demoState,
          }),
        );
      });
      await waitFor(() => {
        expect(
          screen.getByText(/Load cancelled because the active draft changed while loading/i),
        ).toBeInTheDocument();
      });
      expect(screen.getByText(/Game 1 of 5/i)).toBeInTheDocument();

      fetchMock.mockImplementationOnce(async () =>
        jsonRes({ detail: { message: "Database query failed." } }, 500),
      );
      fireEvent.click(screen.getByRole("button", { name: "Refresh saved drafts" }));
      await waitFor(() => {
        expect(screen.getByText("Unavailable")).toBeInTheDocument();
      });
      expect(screen.getByText("Database query failed.")).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps browser-only drafts reachable after Neon reconnects and rejects saves past the 25-item local cap", async () => {
    window.localStorage.removeItem("c9-dn-saved-sessions");
    const demoState = DEMO_SNAPSHOT.instantDemoState;
    const offlineFetch = vi.fn<() => Promise<Response>>(async () => {
      throw new TypeError("offline");
    });
    vi.stubGlobal("fetch", offlineFetch);
    try {
      const saved = await saveDraftSession({
        title: "Offline Draft 1",
        coachNotes: "Must survive reconnect",
        patchWindow: "14.22-14.24",
        state: demoState,
      });
      expect(saved.storage).toBe("local_browser");
      expect(saved.session.source).toBe("local_browser");

      const callsBeforeReconnect = offlineFetch.mock.calls.length;
      offlineFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            storage: "neon_postgres",
            sessions: [
              {
                id: "00000000-0000-4000-8000-00000000c901",
                title: "Neon Demo",
                opponentId: "TL",
                patchWindow: "14.22-14.24",
                coachNotes: "",
                gameNumber: 3,
                teamAWins: 1,
                teamBWins: 1,
                fearlessLockoutCount: 20,
                seriesCompleted: false,
                readOnly: true,
                createdAt: new Date().toISOString(),
                updatedAt: new Date(0).toISOString(),
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
      const merged = await listDraftSessions();
      expect(merged.storage).toBe("neon_postgres");
      expect(merged.sessions).toHaveLength(2);
      expect(merged.sessions.some((s) => s.id === saved.session.id && s.source === "local_browser")).toBe(true);

      const loadedLocal = await getDraftSession(saved.session.id, "local_browser");
      expect(loadedLocal.storage).toBe("local_browser");
      expect(offlineFetch.mock.calls.length).toBe(callsBeforeReconnect + 1);

      const deletedLocal = await deleteDraftSession(saved.session.id, "local_browser");
      expect(deletedLocal.deleted).toBe(true);
      expect(offlineFetch.mock.calls.length).toBe(callsBeforeReconnect + 1);

      for (let i = 0; i < 25; i += 1) {
        await saveDraftSession({
          title: `Local Cap ${i}`,
          coachNotes: "",
          patchWindow: "14.22-14.24",
          state: demoState,
        });
      }
      await expect(
        saveDraftSession({
          title: "Overflow 26",
          coachNotes: "",
          patchWindow: "14.22-14.24",
          state: demoState,
        }),
      ).rejects.toThrow("Local browser draft limit reached (25 max)");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("supports Bo5 game history tabs, What-If previews, Comfort Pinch actions, VALORANT Bo3 veto export, Print/PDF, and ?session deep-link", async () => {
    const demoId = "00000000-0000-4000-8000-00000000c901";
    const now = new Date().toISOString();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith(`/api/sessions/${demoId}`)) {
        return new Response(
          JSON.stringify({
            id: demoId,
            title: "Shared Showcase Demo",
            opponentId: "TL",
            patchWindow: "14.22-14.24",
            coachNotes: "Deep-link verified",
            gameNumber: 3,
            teamAWins: 1,
            teamBWins: 1,
            fearlessLockoutCount: 20,
            seriesCompleted: false,
            readOnly: true,
            source: "neon_postgres",
            createdAt: now,
            updatedAt: now,
            state: DEMO_SNAPSHOT.instantDemoState,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith("/api/sessions")) {
        return new Response(
          JSON.stringify({
            storage: "neon_postgres",
            sessions: [
              {
                id: demoId,
                title: "Shared Showcase Demo",
                opponentId: "TL",
                patchWindow: "14.22-14.24",
                coachNotes: "Deep-link verified",
                gameNumber: 3,
                teamAWins: 1,
                teamBWins: 1,
                fearlessLockoutCount: 20,
                seriesCompleted: false,
                readOnly: true,
                createdAt: now,
                updatedAt: now,
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const originalUrl = window.location.href;
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});

    try {
      window.history.replaceState({}, "", `/?session=${demoId}`);
      renderApp();

      await waitFor(() => {
        expect(screen.getByText(/Loaded saved draft: Shared Showcase Demo/i)).toBeInTheDocument();
      });
      expect(screen.getByText(/Game 3 of 5/i)).toBeInTheDocument();
      expect(screen.getAllByText(/What-if:/i).length).toBeGreaterThan(0);

      fireEvent.click(screen.getByRole("button", { name: "G1 · CLOUD9 W" }));
      expect(screen.getByText(/Game 1 Winner: CLOUD9/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /AI Step/i })).toBeDisabled();
      expect(screen.getAllByRole("button", { name: /^Ban /i })[0]).toBeDisabled();
      const beforeActions = useDraftStore.getState().series.games[2]?.actions.length;
      fireEvent.keyDown(window, { key: "z", ctrlKey: true });
      expect(useDraftStore.getState().series.games[2]?.actions.length).toBe(beforeActions);
      fireEvent.click(screen.getByRole("button", { name: "Return to Live Game 3" }));
      expect(screen.getByText(/Game 3 of 5/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /AI Step/i })).not.toBeDisabled();

      expect(screen.getByText("Fearless Comfort Pinch")).toBeInTheDocument();
      expect(screen.getByRole("columnheader", { name: "Action" })).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Copy share link for Shared Showcase Demo/i }));
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledWith(expect.stringContaining(`/?session=${demoId}`));
      });

      fireEvent.click(screen.getByRole("tab", { name: "VALORANT" }));
      await waitFor(() => {
        expect(screen.getByRole("region", { name: "VALORANT Bo3 map veto simulator" })).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole("button", { name: /AI Veto Step/i }));
      fireEvent.click(screen.getByRole("button", { name: /AI Veto Step/i }));
      expect(screen.getByText(/Step 3 \/ 7/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Undo Veto/i }));
      expect(screen.getByText(/Step 2 \/ 7/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Export Brief/i }));
      await waitFor(() => {
        expect(screen.getByText(/## Bo3 Map Veto Sequence/i)).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole("button", { name: /Print \/ PDF/i }));
      expect(printSpy).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: /Reset Veto/i }));
      expect(screen.getByText(/Step 1 \/ 7/i)).toBeInTheDocument();
    } finally {
      window.history.replaceState({}, "", originalUrl);
      if (originalClipboard) {
        Object.defineProperty(navigator, "clipboard", originalClipboard);
      } else {
        delete (navigator as unknown as { clipboard?: unknown }).clipboard;
      }
      printSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

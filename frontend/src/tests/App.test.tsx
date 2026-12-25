import { applyDraftAction, createSeries, type DraftResult } from "@c9/draft-engine";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as apiClient from "../api/client.ts";
import {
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

  it("scores snapshot ban counters against ally picks and omits logistic cvBrierScore", () => {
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
    expect(redDiveRecs.winProb.cvBrierScore).toBeNull();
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
    expect(completeRecs.winProb.cvBrierScore).toBeNull();
  });

  it("never labels retained Ascent scouting data as Bind", () => {
    const ascent = getSnapshotValorantScouting("CLOUD9", "SEN", "Ascent");
    const { rerender } = render(
      <ValorantScoutingView
        data={ascent}
        loading={true}
        selectedMap="Bind"
        onMapChange={() => {}}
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
      />,
    );
    expect(screen.getByText(/Cloud9 Anti-Strat Playbook · SEN on Ascent/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Operator sightline heatmap on Ascent")).toBeInTheDocument();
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
});

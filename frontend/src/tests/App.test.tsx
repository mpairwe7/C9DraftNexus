import { applyDraftAction, createSeries, type DraftResult } from "@c9/draft-engine";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeSnapshotRecommendations,
  DEMO_SNAPSHOT,
  getSnapshotValorantScouting,
} from "../api/demoSnapshot.ts";
import { App } from "../App.tsx";
import { ValorantScoutingView } from "../components/ValorantScoutingView.tsx";
import { useDraftStore } from "../store/draftStore.ts";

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
    });
    useDraftStore.getState().setActiveTitle("LOL");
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
});

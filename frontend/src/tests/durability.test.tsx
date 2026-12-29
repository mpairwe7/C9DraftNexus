import { applyDraftAction, type DraftSeriesState } from "@c9/draft-engine";
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
import { retryLiveApi } from "../api/client.ts";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";
import { createQueryClient } from "../api/queryClient.ts";
import type { DraftSessionDetail } from "../api/types.ts";
import { ErrorBoundary } from "../components/ErrorBoundary.tsx";
import { clearDraftAndPreferences } from "../store/browserStorage.ts";
import { useDraftStore } from "../store/draftStore.ts";

const LIVE_DRAFT_KEY = "c9-dn-live-draft";

/** Re-evaluates the store module, which is what a page reload does. */
async function reloadStore() {
  vi.resetModules();
  return (await import("../store/draftStore.ts")).useDraftStore;
}

function renderApp() {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <App />
    </QueryClientProvider>,
  );
}

const LINKED_ID = "00000000-0000-4000-8000-00000000c901";

type Store = ReturnType<typeof useDraftStore.getState>;

function linkedDraft(): DraftSessionDetail {
  const state = DEMO_SNAPSHOT.instantDemoState;
  const now = "2026-12-01T00:00:00.000Z";
  return {
    id: LINKED_ID,
    title: "Linked draft",
    opponentId: "TL",
    patchWindow: "14.24",
    coachNotes: "",
    gameNumber: 3,
    teamAWins: 1,
    teamBWins: 1,
    fearlessLockoutCount: 20,
    seriesCompleted: false,
    readOnly: true,
    createdAt: now,
    updatedAt: now,
    state,
  };
}

function linkedDraftResponse(): Response {
  return new Response(JSON.stringify(linkedDraft()), {
    headers: { "content-type": "application/json" },
  });
}

function currentActions(series: DraftSeriesState): string[] {
  return series.games[series.currentGameIndex]?.actions.map((a) => a.championId) ?? [];
}

describe("live draft survives a page reload", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
    vi.restoreAllMocks();
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
  });

  it("restores the draft, opponent and patch after a reload", async () => {
    const before = await reloadStore();
    before.getState().setOpponent("T1");
    before.getState().setPatchWindow("14.23");
    before.getState().applyAction("Rumble");
    before.getState().applyAction("Aurora");

    const after = (await reloadStore()).getState();
    expect(currentActions(after.series)).toEqual(["Rumble", "Aurora"]);
    expect(after.opponentId).toBe("T1");
    expect(after.patchWindow).toBe("14.23");
    expect(after.demoBanner).toMatch(/restored/i);
  });

  it("keeps Red picking first after a reload", async () => {
    const before = await reloadStore();
    before.getState().setFirstPick("RED");
    before.getState().applyAction("Rumble");

    const game = (await reloadStore()).getState().series.games[0];
    expect(game).toMatchObject({ firstPickSide: "RED", redBans: ["Rumble"], blueBans: [] });
  });

  it("starts fresh without a restore notice when nothing was drafted", async () => {
    (await reloadStore()).getState().announce("hello");
    expect((await reloadStore()).getState().demoBanner).toBeNull();
  });

  it.each([
    ["corrupt JSON", () => "{not json"],
    [
      "a state that breaks Fearless rules",
      () => {
        const demo = DEMO_SNAPSHOT.instantDemoState;
        const series = { ...demo, fearlessLockouts: demo.fearlessLockouts.slice(1) };
        return JSON.stringify({ series, opponentId: "TL", patchWindow: "14.24" });
      },
    ],
    [
      "an opponent that is no longer in the catalog",
      () => {
        const text = JSON.stringify(DEMO_SNAPSHOT.instantDemoState).replaceAll('"TL"', '"GONE"');
        return `{"series":${text},"opponentId":"GONE","patchWindow":"14.24"}`;
      },
    ],
  ])("ignores %s in storage and starts a playable draft", async (_name, stored) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    window.localStorage.setItem(LIVE_DRAFT_KEY, stored());
    const store = await reloadStore();
    expect(store.getState().series.currentGameIndex).toBe(0);
    store.getState().applyAction("Rumble");
    expect(currentActions(store.getState().series)).toEqual(["Rumble"]);
  });

  it("restores this tab's draft even after another tab drafted something else", async () => {
    (await reloadStore()).getState().applyAction("Rumble");
    const thisTab = window.sessionStorage.getItem(LIVE_DRAFT_KEY);
    window.sessionStorage.clear();
    const otherTab = await reloadStore();
    otherTab.getState().resetSeries("T1");
    otherTab.getState().applyAction("Aurora");

    window.sessionStorage.setItem(LIVE_DRAFT_KEY, thisTab ?? "");
    expect(currentActions((await reloadStore()).getState().series)).toEqual(["Rumble"]);
  });

  it.each(["restored an older draft", "never drafted"])(
    "keeps the newest draft for a new tab when an idle tab that %s only updates its status",
    async (idleTab) => {
      if (idleTab === "restored an older draft") {
        (await reloadStore()).getState().applyAction("Rumble");
        window.sessionStorage.clear();
      }
      const idle = await reloadStore();
      window.sessionStorage.clear();
      const active = await reloadStore();
      active.getState().resetSeries("T1");
      active.getState().applyAction("Aurora");

      window.sessionStorage.clear();
      idle.getState().setTelemetry("live", 12);
      idle.getState().setActiveTitle("VALORANT");

      window.sessionStorage.clear();
      expect(currentActions((await reloadStore()).getState().series)).toEqual(["Aurora"]);
    },
  );

  it.each([
    ["opens the demo", (s: Store) => s.loadInstantDemo()],
    ["opens and resets the demo", (s: Store) => { s.loadInstantDemo(); s.resetSeries(); }],
    ["opens a saved draft", (s: Store) => { s.loadSavedSession(linkedDraft()); }],
    ["picks another opponent", (s: Store) => s.setOpponent("GENG")],
    ["changes the patch filter", (s: Store) => s.setPatchWindow("14.23")],
  ])("keeps the newest draft for a new tab when a tab without its own work only %s", async (_name, act) => {
    const blankTab = await reloadStore();
    window.sessionStorage.clear();
    (await reloadStore()).getState().applyAction("Aurora");
    window.sessionStorage.clear();
    act(blankTab.getState());
    window.sessionStorage.clear();
    expect(currentActions((await reloadStore()).getState().series)).toEqual(["Aurora"]);
  });

  it.each([
    ["the demo", (s: Store) => s.loadInstantDemo()],
    ["a saved draft", (s: Store) => { s.loadSavedSession(linkedDraft()); }],
    ["a reset", (s: Store) => s.resetSeries()],
    ["an opponent switch", (s: Store) => s.setOpponent("GENG")],
    ["the demo and then a reset", (s: Store) => { s.loadInstantDemo(); s.resetSeries(); }],
    ["a reset and then the demo", (s: Store) => { s.resetSeries(); s.loadInstantDemo(); }],
    ["an opponent switch and then a saved draft", (s: Store) => { s.setOpponent("GENG"); s.loadSavedSession(linkedDraft()); }],
  ])("can still get the coach's draft back after %s and a reload, in this tab and in a new one", async (_name, replaceDraft) => {
    const before = await reloadStore();
    before.getState().setOpponent("T1");
    before.getState().applyAction("Rumble");
    replaceDraft(before.getState());
    const saved = window.localStorage.getItem(LIVE_DRAFT_KEY) ?? "";

    for (const newTab of [false, true]) {
      if (newTab) {
        window.sessionStorage.clear();
        window.localStorage.setItem(LIVE_DRAFT_KEY, saved);
      }
      const after = await reloadStore();
      after.getState().restoreRecoverySnapshot();
      expect(after.getState().opponentId).toBe("T1");
      expect(currentActions(after.getState().series)).toEqual(["Rumble"]);
    }
  });

  it.each([
    ["the demo", (s: Store) => s.loadInstantDemo()],
    ["a saved draft", (s: Store) => { s.loadSavedSession(linkedDraft()); }],
  ])("starts a new tab from the coach's draft after another tab only opened %s", async (_name, open) => {
    (await reloadStore()).getState().applyAction("Aurora");
    window.sessionStorage.clear();
    open((await reloadStore()).getState());
    window.sessionStorage.clear();
    expect(currentActions((await reloadStore()).getState().series)).toEqual(["Aurora"]);
  });

  it("still undoes to the coach's draft when a demo is opened, reloaded, and then reset", async () => {
    const before = await reloadStore();
    before.getState().applyAction("Rumble");
    before.getState().loadInstantDemo();
    const after = await reloadStore();
    after.getState().resetSeries();
    after.getState().restoreRecoverySnapshot();
    expect(currentActions(after.getState().series)).toEqual(["Rumble"]);
  });

  it.each([
    ["an open demo", (s: Store) => s.loadInstantDemo()],
    ["a demo that was reset", (s: Store) => { s.loadInstantDemo(); s.resetSeries(); }],
  ])("does not mistake %s for the coach's work after a reload", async (_name, openDemo) => {
    openDemo((await reloadStore()).getState());
    const demoTab = await reloadStore();
    window.sessionStorage.clear();
    (await reloadStore()).getState().applyAction("Aurora");
    window.sessionStorage.clear();
    demoTab.getState().setOpponent("GENG");
    window.sessionStorage.clear();
    expect(currentActions((await reloadStore()).getState().series)).toEqual(["Aurora"]);
  });

  it("keeps an untouched tab on its own board after another tab starts a draft", async () => {
    await reloadStore();
    const untouchedTab = { ...window.sessionStorage };
    window.sessionStorage.clear();
    const activeTab = (await reloadStore()).getState();
    activeTab.setOpponent("T1");
    activeTab.applyAction("Aurora");
    window.sessionStorage.clear();
    for (const [key, value] of Object.entries(untouchedTab)) window.sessionStorage.setItem(key, value);
    expect((await reloadStore()).getState().opponentId).toBe("TL");
  });

  it("keeps the newest draft when a tab with an older copy only changes the patch filter", async () => {
    const olderTab = await reloadStore();
    olderTab.getState().applyAction("Rumble");
    window.sessionStorage.clear();
    (await reloadStore()).getState().applyAction("Aurora");
    olderTab.getState().setPatchWindow("14.23");
    window.sessionStorage.clear();
    expect(currentActions((await reloadStore()).getState().series)).toEqual(["Rumble", "Aurora"]);
  });

  it("restores the draft but drops an undo copy that breaks Fearless rules", async () => {
    const store = await reloadStore();
    store.getState().applyAction("Rumble");
    store.getState().resetSeries();
    store.getState().applyAction("Aurora");
    const stored = JSON.parse(window.sessionStorage.getItem(LIVE_DRAFT_KEY) ?? "{}");
    const demo = DEMO_SNAPSHOT.instantDemoState;
    stored.recoverySnapshot = {
      label: "Series reset",
      series: { ...demo, fearlessLockouts: [] },
      opponentId: "TL",
      patchWindow: "14.24",
    };
    window.sessionStorage.setItem(LIVE_DRAFT_KEY, JSON.stringify(stored));
    const after = (await reloadStore()).getState();
    expect(currentActions(after.series)).toEqual(["Aurora"]);
    expect(after.recoverySnapshot).toBeNull();
  });

  it("keeps a restored draft in its tab after another tab moves on", async () => {
    (await reloadStore()).getState().applyAction("Rumble");
    window.sessionStorage.clear();
    await reloadStore();
    const restoredTab = window.sessionStorage.getItem(LIVE_DRAFT_KEY);
    window.sessionStorage.clear();
    (await reloadStore()).getState().applyAction("Aurora");

    window.sessionStorage.setItem(LIVE_DRAFT_KEY, restoredTab ?? "");
    expect(currentActions((await reloadStore()).getState().series)).toEqual(["Rumble"]);
  });

  it("keeps drafting when browser storage rejects writes", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const store = await reloadStore();
    store.getState().applyAction("Rumble");
    expect(currentActions(store.getState().series)).toEqual(["Rumble"]);
  });

  it("undoes a mis-clicked game winner", async () => {
    const store = await reloadStore();
    let series = store.getState().series;
    for (const id of series.championPool.slice(0, 20)) {
      const next = applyDraftAction(series, id);
      if (!next.ok) throw new Error(next.error.message);
      series = next.value;
    }
    store.getState().applySeriesBatch(series, "Auto-Fill Game");
    store.getState().completeGame("TL");
    expect(store.getState().series.teamBWins).toBe(1);

    expect(store.getState().recoverySnapshot?.label).toBe("Game 1 result");
    store.getState().swapSides();
    store.getState().setFirstPick("RED");
    store.getState().restoreRecoverySnapshot();
    expect(store.getState().series).toMatchObject({ teamAWins: 0, teamBWins: 0, currentGameIndex: 0 });
    expect(currentActions(store.getState().series)).toHaveLength(20);
  });

  describe("opened from a link", () => {
    beforeEach(() => act(() => useDraftStore.getState().resetSeries("TL")));

    const draftedAfterReload = async () => {
      expect(window.location.search).toBe("");
      return currentActions((await reloadStore()).getState().series);
    };

    it("keeps progress made after a demo link", async () => {
      window.history.replaceState({}, "", "/?demo=1");
      const { unmount } = renderApp();
      expect(screen.getByText(/Step 3 \/ 20/)).toBeInTheDocument();
      act(() => useDraftStore.getState().applyAction("Gnar"));
      unmount();
      expect(await draftedAfterReload()).toEqual(["Sylas", "Lucian", "Gnar"]);
    });

    it("keeps a draft started while the linked draft was still loading", async () => {
      let respond = (_res: Response) => {};
      vi.stubGlobal(
        "fetch",
        vi.fn((url: string) =>
          url.includes(LINKED_ID)
            ? new Promise<Response>((resolve) => {
                respond = resolve;
              })
            : Promise.reject(new Error("offline")),
        ),
      );
      window.history.replaceState({}, "", `/?session=${LINKED_ID}`);
      const { unmount } = renderApp();
      act(() => useDraftStore.getState().applyAction("Rumble"));
      await act(async () => respond(linkedDraftResponse()));
      expect(await screen.findByText(/Load cancelled/)).toBeInTheDocument();
      unmount();
      expect(await draftedAfterReload()).toEqual(["Rumble"]);
    });

    it("retries a link that failed to load, until the coach starts drafting", async () => {
      window.history.replaceState({}, "", `/?session=${LINKED_ID}`);
      const { unmount } = renderApp();
      expect(await screen.findByText(/was not found/)).toBeInTheDocument();
      expect(window.location.search).toContain(LINKED_ID);
      act(() => useDraftStore.getState().applyAction("Rumble"));
      unmount();
      expect(await draftedAfterReload()).toEqual(["Rumble"]);
    });
  });

  it("announces a restored draft to screen readers", async () => {
    act(() => useDraftStore.setState({ demoBanner: "Restored your draft in progress: Game 1 vs TL." }));
    renderApp();
    await waitFor(() =>
      expect(screen.getAllByRole("status").map((el) => el.textContent).join()).toContain("Restored your draft"),
    );
  });
});

describe("browser without a network connection", () => {
  afterEach(() => act(() => onlineManager.setOnline(true)));

  it("still updates recommendations and saves drafts in the browser", async () => {
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    act(() => {
      useDraftStore.getState().resetSeries("TL");
      onlineManager.setOnline(false);
    });
    renderApp();
    const recs = screen.getByRole("region", { name: /Evidence-first recommendations/i });
    await waitFor(() => expect(recs).toHaveTextContent("BLUE · G1"));
    act(() => useDraftStore.getState().applyAction("Rumble"));
    await waitFor(() => expect(recs).toHaveTextContent("RED · G1"));

    fireEvent.change(screen.getByRole("textbox", { name: /title/i }), { target: { value: "Offline prep" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Draft" }));
    await waitFor(() => expect(window.localStorage.getItem("c9-dn-saved-sessions")).toContain("Offline prep"));
  });
});

describe("browser that reconnects", () => {
  afterEach(() => act(() => onlineManager.setOnline(true)));

  it("asks the live API again instead of waiting for the next draft step", async () => {
    const recommendCalls = () =>
      vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("/draft/recommend")).length;
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    act(() => {
      useDraftStore.getState().resetSeries("TL");
      onlineManager.setOnline(false);
    });
    retryLiveApi();
    renderApp();
    await waitFor(() => expect(useDraftStore.getState().lastLatencyMs).not.toBeNull());
    act(() => useDraftStore.getState().applyAction("Rumble"));
    await waitFor(() =>
      expect(screen.getByRole("region", { name: /Evidence-first/i })).toHaveTextContent("RED · G1"),
    );
    const callsWhileOffline = recommendCalls();
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(recommendCalls()).toBeGreaterThan(callsWhileOffline), { timeout: 3000 });
  });
});

describe("VALORANT view that cannot be downloaded", () => {
  it("keeps the rest of the app usable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    vi.resetModules();
    vi.doMock("../components/ValorantScoutingView.tsx", () => {
      throw new Error("Failed to fetch dynamically imported module");
    });
    const { App: FreshApp } = await import("../App.tsx");
    const { QueryClientProvider: Provider } = await import("@tanstack/react-query");
    const { createQueryClient: freshClient } = await import("../api/queryClient.ts");
    render(
      <Provider client={freshClient()}>
        <FreshApp />
      </Provider>,
    );
    fireEvent.click(screen.getByRole("tab", { name: /VALORANT/i }));
    expect(await screen.findByText(/VALORANT view could not be loaded/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /League of Legends/i }));
    expect(screen.getByRole("region", { name: /draft board/i })).toBeInTheDocument();
    vi.doUnmock("../components/ValorantScoutingView.tsx");
  });
});

describe("error recovery screen", () => {
  it("clears the crashing draft but keeps saved drafts and the workspace key", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const kept = { "c9-dn-saved-sessions": "[1]", "c9-dn-workspace-id": "workspace-alpha-01" };
    const cleared = { "c9-dn-theme": "light", [LIVE_DRAFT_KEY]: "{}" };
    for (const [k, v] of Object.entries({ ...kept, ...cleared })) window.localStorage.setItem(k, v);
    function Boom(): never {
      throw new Error("render failed");
    }
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole("button", { name: /clear/i }));
    for (const [k, v] of Object.entries(kept)) expect(window.localStorage.getItem(k)).toBe(v);
    for (const k of Object.keys(cleared)) expect(window.localStorage.getItem(k)).toBeNull();
  });

  it("clears the shared draft when the browser blocks session storage", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    window.localStorage.setItem(LIVE_DRAFT_KEY, "{}");
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    clearDraftAndPreferences();
    expect(window.localStorage.getItem(LIVE_DRAFT_KEY)).toBeNull();
  });
});

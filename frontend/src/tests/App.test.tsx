import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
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
    useDraftStore.getState().resetSeries("TL");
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
});

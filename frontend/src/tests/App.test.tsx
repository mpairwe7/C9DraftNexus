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
    useDraftStore.getState().resetSeries("TL");
    useDraftStore.getState().setActiveTitle("LOL");
    // Simulate unreachable backend to verify seamless Snapshot Mode fallback.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("offline"))),
    );
  });

  it("falls back to Snapshot Mode, loads Instant Demo, rejects Fearless-locked click, switches to VALORANT, and exports brief", async () => {
    renderApp();

    await waitFor(() => {
      expect(screen.getByText("Snapshot Mode")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Launch Instant Demo/i }));
    expect(screen.getByText(/Game 3 of 5/i)).toBeInTheDocument();
    expect(screen.getByText(/20 \/ 60 locked/i)).toBeInTheDocument();

    // Clicking Fearless-locked Azir in the champion pool must surface an inline typed error alert.
    const azirBtn = screen.getByRole("button", { name: /^Azir\s+MID/i });
    fireEvent.click(azirBtn);
    expect(screen.getByRole("alert")).toHaveTextContent("CHAMPION_FEARLESS_LOCKED");

    // Apply a recommendation from the evidence-first list.
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^Ban$/i }).length).toBeGreaterThan(0);
    });
    const banButtons = screen.getAllByRole("button", { name: /^Ban$/i });
    const firstBan = banButtons[0];
    if (firstBan) fireEvent.click(firstBan);
    expect(screen.getByText(/Step 4 \/ 20/i)).toBeInTheDocument();

    // Export coach brief inline.
    fireEvent.click(screen.getByRole("button", { name: /Export Brief/i }));
    await waitFor(() => {
      expect(screen.getByLabelText("Exported coach brief")).toBeInTheDocument();
    });

    // Switch to dual-title VALORANT tactical scouting view.
    fireEvent.click(screen.getByRole("tab", { name: "VALORANT" }));
    await waitFor(() => {
      expect(screen.getByLabelText("Operator tendencies")).toBeInTheDocument();
      expect(screen.getByLabelText("Utility efficiency")).toBeInTheDocument();
    });
  });
});

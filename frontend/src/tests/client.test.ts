import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_SNAPSHOT } from "../api/demoSnapshot.ts";
import { fetchRecommendations } from "../api/client.ts";

describe("API client static fallback handling", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("falls back to snapshot mode on 404, 405, and 500 responses", async () => {
    for (const status of [404, 405, 500]) {
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve(new Response("not found", { status }))),
      );
      const res = await fetchRecommendations(
        DEMO_SNAPSHOT.instantDemoState,
        "CLOUD9",
        "14.22-14.24",
      );
      expect(res.source).toBe("snapshot");
      expect(res.data.recommendations.length).toBeGreaterThan(0);
    }
  });

  it("falls back to snapshot mode when a 200 response returns HTML instead of JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response("<!doctype html><html></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
        ),
      ),
    );
    const res = await fetchRecommendations(
      DEMO_SNAPSHOT.instantDemoState,
      "CLOUD9",
      "14.22-14.24",
    );
    expect(res.source).toBe("snapshot");
  });

  it("propagates 400 and 422 validation errors without masking as snapshot mode", async () => {
    for (const status of [400, 422]) {
      vi.stubGlobal(
        "fetch",
        vi.fn(() =>
          Promise.resolve(
            new Response(JSON.stringify({ detail: "invalid" }), {
              status,
              headers: { "content-type": "application/json" },
            }),
          ),
        ),
      );
      await expect(
        fetchRecommendations(DEMO_SNAPSHOT.instantDemoState, "CLOUD9", "14.22-14.24"),
      ).rejects.toThrow(`HTTP ${status}`);
    }
  });
});

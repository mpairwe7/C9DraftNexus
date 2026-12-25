import { describe, expect, it } from "vitest";
import { THEME_PALETTES, type ThemeMode } from "../design/tokens.ts";
import { useUiStore } from "../store/uiStore.ts";

function luminance(hex: string): number {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(fg: string, bg: string): number {
  const la = luminance(fg);
  const lb = luminance(bg);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function blend(fg: string, bg: string, alpha: number): string {
  const f = fg.replace("#", "");
  const b = bg.replace("#", "");
  const channels = [0, 2, 4].map((offset) => {
    const fc = parseInt(f.slice(offset, offset + 2), 16);
    const bc = parseInt(b.slice(offset, offset + 2), 16);
    return Math.round(fc * alpha + bc * (1 - alpha))
      .toString(16)
      .padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

describe("Design system tokens & WCAG 2.2 AA compliance", () => {
  it("meets WCAG AA/AAA text and non-text contrast across all 3 themes", () => {
    const modes: ThemeMode[] = ["dark", "light", "high-contrast"];
    for (const mode of modes) {
      const p = THEME_PALETTES[mode];
      expect(contrastRatio(p.ink, p.canvas), `${mode} ink/canvas`).toBeGreaterThanOrEqual(7.0);
      expect(contrastRatio(p.ink, p.panel), `${mode} ink/panel`).toBeGreaterThanOrEqual(7.0);
      expect(contrastRatio(p.inkMuted, p.panel), `${mode} inkMuted/panel`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.inkMuted, p.elevated), `${mode} inkMuted/elevated`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.inkSubtle, p.panel), `${mode} inkSubtle/panel`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.inkSubtle, p.elevated), `${mode} inkSubtle/elevated`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.inkSubtle, p.canvas), `${mode} inkSubtle/canvas`).toBeGreaterThanOrEqual(4.5);

      expect(contrastRatio(p.c9, p.panel), `${mode} c9/panel`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.c9, p.elevated), `${mode} c9/elevated`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.c9, blend(p.c9, p.panel, 0.2)), `${mode} c9/20%`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.onC9, p.c9Action), `${mode} onC9/c9Action`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.onC9, p.c9ActionHover), `${mode} onC9/c9ActionHover`).toBeGreaterThanOrEqual(4.5);

      expect(contrastRatio(p.redSide, p.panel), `${mode} redSide/panel`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.redSide, p.elevated), `${mode} redSide/elevated`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.redSide, blend(p.redSide, p.panel, 0.2)), `${mode} redSide/20%`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.onRed, p.redAction), `${mode} onRed/redAction`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.onRed, p.redActionHover), `${mode} onRed/redActionHover`).toBeGreaterThanOrEqual(4.5);

      expect(contrastRatio(p.positive, p.panel), `${mode} positive/panel`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.positive, blend(p.positive, p.panel, 0.2)), `${mode} positive/20%`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.warn, p.panel), `${mode} warn/panel`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.warn, blend(p.warn, p.canvas, 0.25)), `${mode} warn/25%`).toBeGreaterThanOrEqual(4.5);

      expect(contrastRatio(p.lineStrong, p.panel), `${mode} lineStrong/panel`).toBeGreaterThanOrEqual(3.0);
      expect(contrastRatio(p.lineStrong, p.elevated), `${mode} lineStrong/elevated`).toBeGreaterThanOrEqual(3.0);
      expect(contrastRatio(p.chartAxis, p.panel), `${mode} chartAxis/panel`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.chartRef, p.panel), `${mode} chartRef/panel`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.mapLabel, p.mapSite), `${mode} mapLabel/mapSite`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("contains zero hardcoded hex color literals in UI TSX files", () => {
    const rawSources = import.meta.glob(["../App.tsx", "../components/**/*.tsx"], {
      query: "?raw",
      import: "default",
      eager: true,
    }) as Record<string, string>;
    const entries = Object.entries(rawSources);
    expect(entries.length).toBeGreaterThanOrEqual(12);
    const hexPattern = /#[0-9a-fA-F]{3,8}\b/g;
    const violations: string[] = [];
    for (const [file, content] of entries) {
      const matches = content.match(hexPattern);
      if (matches) {
        violations.push(`${file}: ${matches.join(", ")}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("updates document data-theme, data-density, and .dark class on uiStore transitions", () => {
    useUiStore.getState().setTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    useUiStore.getState().setTheme("high-contrast");
    expect(document.documentElement.dataset.theme).toBe("high-contrast");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    useUiStore.getState().setDensity("compact");
    expect(document.documentElement.dataset.density).toBe("compact");

    useUiStore.getState().setTheme("dark");
    useUiStore.getState().setDensity("comfortable");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.density).toBe("comfortable");
  });
});

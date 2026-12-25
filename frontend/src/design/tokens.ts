export type ThemeMode = "dark" | "light" | "high-contrast";
export type DensityMode = "comfortable" | "compact";
export type MobilePane = "all" | "draft" | "pool" | "scouting" | "vault";

export interface ThemePalette {
  canvas: string;
  panel: string;
  elevated: string;
  line: string;
  lineStrong: string;
  ink: string;
  inkMuted: string;
  inkSubtle: string;
  c9: string;
  c9Action: string;
  c9ActionHover: string;
  onC9: string;
  redSide: string;
  redAction: string;
  redActionHover: string;
  onRed: string;
  positive: string;
  warn: string;
  chartGrid: string;
  chartAxis: string;
  chartRef: string;
  mapBg: string;
  mapSite: string;
  mapConnector: string;
  mapLabel: string;
}

export const THEME_PALETTES: Record<ThemeMode, ThemePalette> = {
  dark: {
    canvas: "#0b0f17",
    panel: "#111827",
    elevated: "#182234",
    line: "#24324a",
    lineStrong: "#5a7299",
    ink: "#eef3fa",
    inkMuted: "#a8b8cf",
    inkSubtle: "#8ea0ba",
    c9: "#38bdf8",
    c9Action: "#00aeef",
    c9ActionHover: "#38bdf8",
    onC9: "#04131d",
    redSide: "#fb7185",
    redAction: "#d41944",
    redActionHover: "#be123c",
    onRed: "#ffffff",
    positive: "#34d399",
    warn: "#fbbf24",
    chartGrid: "#24324a",
    chartAxis: "#a8b8cf",
    chartRef: "#8ea0ba",
    mapBg: "#080c14",
    mapSite: "#131c2b",
    mapConnector: "#475569",
    mapLabel: "#a8b8cf",
  },
  light: {
    canvas: "#f3f6fb",
    panel: "#ffffff",
    elevated: "#e8eef7",
    line: "#cbd5e1",
    lineStrong: "#6a7d99",
    ink: "#0f172a",
    inkMuted: "#334155",
    inkSubtle: "#475569",
    c9: "#075985",
    c9Action: "#0369a1",
    c9ActionHover: "#075985",
    onC9: "#ffffff",
    redSide: "#9f1239",
    redAction: "#be123c",
    redActionHover: "#9f1239",
    onRed: "#ffffff",
    positive: "#065f46",
    warn: "#713f12",
    chartGrid: "#cbd5e1",
    chartAxis: "#334155",
    chartRef: "#475569",
    mapBg: "#e8eef7",
    mapSite: "#ffffff",
    mapConnector: "#7c8ea8",
    mapLabel: "#334155",
  },
  "high-contrast": {
    canvas: "#05070b",
    panel: "#0c111b",
    elevated: "#151f30",
    line: "#51688d",
    lineStrong: "#6b85ab",
    ink: "#ffffff",
    inkMuted: "#d5e0f0",
    inkSubtle: "#b8c7dc",
    c9: "#5cd4ff",
    c9Action: "#38bdf8",
    c9ActionHover: "#7dd3fc",
    onC9: "#000000",
    redSide: "#ff8da1",
    redAction: "#dc143c",
    redActionHover: "#b91c1c",
    onRed: "#ffffff",
    positive: "#4ade80",
    warn: "#fde047",
    chartGrid: "#51688d",
    chartAxis: "#d5e0f0",
    chartRef: "#8ea0ba",
    mapBg: "#05070b",
    mapSite: "#151f30",
    mapConnector: "#8ea0ba",
    mapLabel: "#d5e0f0",
  },
};

export const THEME_LABELS: Record<ThemeMode, string> = {
  dark: "Tactical Dark",
  light: "Stage Light",
  "high-contrast": "High Contrast",
};

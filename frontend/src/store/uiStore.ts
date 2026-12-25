import { create } from "zustand";
import {
  THEME_PALETTES,
  type DensityMode,
  type MobilePane,
  type ThemeMode,
  type ThemePalette,
} from "../design/tokens.ts";

const THEME_STORAGE_KEY = "c9-dn-theme";
const DENSITY_STORAGE_KEY = "c9-dn-density";

function isThemeMode(value: string | null): value is ThemeMode {
  return value === "dark" || value === "light" || value === "high-contrast";
}

function isDensityMode(value: string | null): value is DensityMode {
  return value === "comfortable" || value === "compact";
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch (err) {
    console.warn(`Unable to read ${key} from localStorage:`, err);
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch (err) {
    console.warn(`Unable to persist ${key} to localStorage:`, err);
  }
}

function detectInitialTheme(): ThemeMode {
  const stored = readStorage(THEME_STORAGE_KEY);
  if (isThemeMode(stored)) return stored;
  try {
    if (window.matchMedia?.("(prefers-contrast: more)").matches) {
      return "high-contrast";
    }
    if (window.matchMedia?.("(prefers-color-scheme: light)").matches) {
      return "light";
    }
  } catch (err) {
    console.warn("Unable to inspect media color preferences:", err);
  }
  return "dark";
}

function detectInitialDensity(): DensityMode {
  const stored = readStorage(DENSITY_STORAGE_KEY);
  return isDensityMode(stored) ? stored : "comfortable";
}

export function applyDocumentTheme(theme: ThemeMode, density: DensityMode): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.density = density;
  root.classList.toggle("dark", theme !== "light");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", THEME_PALETTES[theme].canvas);
  }
}

export interface UiStore {
  theme: ThemeMode;
  density: DensityMode;
  mobilePane: MobilePane;
  shortcutsOpen: boolean;
  setTheme: (theme: ThemeMode) => void;
  setDensity: (density: DensityMode) => void;
  setMobilePane: (pane: MobilePane) => void;
  setShortcutsOpen: (open: boolean) => void;
  toggleShortcuts: () => void;
}

const initialTheme = typeof window !== "undefined" ? detectInitialTheme() : "dark";
const initialDensity = typeof window !== "undefined" ? detectInitialDensity() : "comfortable";
applyDocumentTheme(initialTheme, initialDensity);

export const useUiStore = create<UiStore>((set, get) => ({
  theme: initialTheme,
  density: initialDensity,
  mobilePane: "all",
  shortcutsOpen: false,

  setTheme: (theme) => {
    writeStorage(THEME_STORAGE_KEY, theme);
    applyDocumentTheme(theme, get().density);
    set({ theme });
  },

  setDensity: (density) => {
    writeStorage(DENSITY_STORAGE_KEY, density);
    applyDocumentTheme(get().theme, density);
    set({ density });
  },

  setMobilePane: (mobilePane) => set({ mobilePane }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  toggleShortcuts: () => set((s) => ({ shortcutsOpen: !s.shortcutsOpen })),
}));

export function useThemePalette(): ThemePalette {
  const theme = useUiStore((s) => s.theme);
  return THEME_PALETTES[theme];
}

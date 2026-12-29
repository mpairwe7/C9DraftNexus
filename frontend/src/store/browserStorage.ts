export const THEME_STORAGE_KEY = "c9-dn-theme";
export const DENSITY_STORAGE_KEY = "c9-dn-density";
export const LIVE_DRAFT_STORAGE_KEY = "c9-dn-live-draft";

export function readStorage(key: string, area: "localStorage" | "sessionStorage" = "localStorage"): string | null {
  try {
    return window[area].getItem(key);
  } catch (err) {
    console.warn(`Unable to read ${key} from ${area}:`, err);
    return null;
  }
}

export function writeStorage(
  key: string,
  value: string,
  area: "localStorage" | "sessionStorage" = "localStorage",
): void {
  try {
    window[area].setItem(key, value);
  } catch (err) {
    console.warn(`Unable to persist ${key} to ${area}:`, err);
  }
}

function removeStorage(key: string): void {
  for (const area of ["sessionStorage", "localStorage"] as const) {
    try {
      window[area].removeItem(key);
    } catch (err) {
      console.warn(`Unable to clear ${key} from ${area}:`, err);
    }
  }
}

/**
 * Reloading a tab restores that tab's own draft, so two tabs scouting different opponents do not
 * overwrite each other. A new tab or a reopened browser starts from the most recently edited draft.
 */
export function readLiveDraft(): unknown {
  const text = readStorage(LIVE_DRAFT_STORAGE_KEY, "sessionStorage") ?? readStorage(LIVE_DRAFT_STORAGE_KEY);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch (err) {
    console.warn("Ignoring an unreadable live draft:", err);
    return null;
  }
}

export function writeLiveDraft(draft: unknown, shareWithNewTabs: boolean): void {
  const text = JSON.stringify(draft);
  writeStorage(LIVE_DRAFT_STORAGE_KEY, text, "sessionStorage");
  if (shareWithNewTabs) writeStorage(LIVE_DRAFT_STORAGE_KEY, text);
}

/** Saved drafts and the workspace key that unlocks them on the server are deliberately kept. */
export function clearDraftAndPreferences(): void {
  for (const key of [THEME_STORAGE_KEY, DENSITY_STORAGE_KEY, LIVE_DRAFT_STORAGE_KEY]) {
    removeStorage(key);
  }
}

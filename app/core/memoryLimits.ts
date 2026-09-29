import type { GrowthData } from "./growth.js";

/** Oldest auto-learned facts leave first; dictated preferences are kept. */
export function capFacts(d: GrowthData, max: number): GrowthData {
  const prefs = [...d.preferences];
  while (prefs.length > max) {
    const i = prefs.findIndex((p) => p.origine === "auto");
    if (i < 0) break;
    prefs.splice(i, 1);
  }
  return prefs.length === d.preferences.length ? d : { ...d, preferences: prefs };
}


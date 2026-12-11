import type { GrowthData } from "./growth.js";

/** Keep up to `max` auto-learned facts; dictated preferences do not consume those slots. */
export function capFacts(d: GrowthData, max: number): GrowthData {
  const automatic = d.preferences.filter((p) => p.origine === "auto");
  const keepAutomatic = new Set(automatic.slice(-Math.max(0, Math.floor(max))));
  const prefs = d.preferences.filter((p) => p.origine !== "auto" || keepAutomatic.has(p));
  return prefs.length === d.preferences.length ? d : { ...d, preferences: prefs };
}


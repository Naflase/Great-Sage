import { type Ability, CATALOGUE, type ThemeId } from "./catalogue.js";

/** The look every Sage has; the birth themes add to it, they never replace it. */
export const DEFAULT_THEME = "defaut";
export type ThemeSetting = ThemeId | typeof DEFAULT_THEME;

/** Themes unlocked by the owned skills (obtention.ts owned()), in catalogue order. */
export function activeThemes(owned: ReadonlySet<string>): ThemeId[] {
  return CATALOGUE.flatMap((s) => (s.effet.theme && owned.has(s.id) ? [s.effet.theme] : []));
}

/** A requested theme setting, or null when it is unknown or not unlocked (the caller keeps the current one). */
export function checkTheme(value: unknown, owned: ReadonlySet<string>): ThemeSetting | null {
  if (value === DEFAULT_THEME) return DEFAULT_THEME;
  return typeof value === "string" && (activeThemes(owned) as string[]).includes(value) ? (value as ThemeId) : null;
}

/** Aptitudes and activations switched on by the owned skills (voice settings in the menu, the user's name in announcements). */
export function abilities(owned: ReadonlySet<string>): Set<Ability> {
  return new Set(CATALOGUE.flatMap((s) => (s.effet.capacite && owned.has(s.id) ? [s.effet.capacite] : [])));
}

/** How long a subtitle without voice stays on screen; `factor` is the `sousTitres` bonus (Contemplation 1.3). */
export const captionMs = (fr: string, factor = 1): number => Math.round(Math.max(2500, fr.length * 60) * factor);

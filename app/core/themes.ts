import { t } from "./i18n.js";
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

/** Names of the looks, as the menu shows them. */
export const THEME_LABELS: Record<ThemeSetting, string> = {
  get defaut() { return t("themes.default"); }, get aube() { return t("themes.dawn"); }, get "plein-jour"() { return t("themes.day"); }, get crepuscule() { return t("themes.dusk"); }, get nuit() { return t("themes.night"); },
};

/** Colours of each birth theme (mirrored by `#sage[data-theme-skin]` in ui/sage.css and the miniature orb): accent, panel background, subtitle text. */
export const THEME_PALETTES: Record<ThemeId, { accent: string; bg: string; text: string }> = {
  aube: { accent: "#ffb59a", bg: "#2b1b2a", text: "#ffe3d8" },
  "plein-jour": { accent: "#8ff6ff", bg: "#021018", text: "#ffffff" },
  crepuscule: { accent: "#ff9a5a", bg: "#1c1038", text: "#ffd9bf" },
  nuit: { accent: "#6f7c8a", bg: "#010203", text: "#9aa6b2" },
};

/** The nuit theme switches on by itself from this hour (local) until NIGHT_END. */
export const NIGHT_START = 21;
export const NIGHT_END = 7;

/** settings.json app.theme and app.themeAuto, as loaded. */
export interface ThemeSettings { theme: string; themeAuto: boolean }

/** The look to show now: the chosen theme if it is unlocked, « nuit » at night when it is unlocked and automatic, else the default. */
export function themeFor(now: Date, settings: ThemeSettings, owned: ReadonlySet<string>): ThemeSetting {
  const hour = now.getHours();
  const night = hour >= NIGHT_START || hour < NIGHT_END;
  if (settings.themeAuto && night && (activeThemes(owned) as string[]).includes("nuit")) return "nuit";
  return checkTheme(settings.theme, owned) ?? DEFAULT_THEME;
}

/** The next look in the menu cycle: « défaut », then the unlocked themes in catalogue order. */
export function nextTheme(current: ThemeSetting, owned: ReadonlySet<string>): ThemeSetting {
  const cycle: ThemeSetting[] = [DEFAULT_THEME, ...activeThemes(owned)];
  const i = cycle.indexOf(current);
  return cycle[(i + 1) % cycle.length]!;
}

const channel = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};
/** WCAG contrast ratio of two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

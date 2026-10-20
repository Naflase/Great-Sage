import type { CleanFront } from "./untrusted.js";

export type Category = "video" | "jeu" | "code" | "autre";

export const isCategory = (v: unknown): v is Category =>
  v === "video" || v === "jeu" || v === "code" || v === "autre";

export interface ContextRules {
  applications: Record<string, Category>;
  titres: Record<string, Category>;
}

export const DEFAULT_RULES: ContextRules = {
  applications: {
    iina: "video",
    vlc: "video",
    "quicktime player": "video",
    tv: "video",
    netflix: "video",
    "league of legends": "jeu",
    "league client": "jeu",
    "riot client": "jeu",
    steam: "jeu",
    "visual studio code": "code",
    code: "code",
    cursor: "code",
    terminal: "code",
    iterm2: "code",
    iterm: "code",
    xcode: "code",
  },
  titres: {
    youtube: "video",
    netflix: "video",
    "prime video": "video",
    "disney+": "video",
    twitch: "video",
    crunchyroll: "video",
  },
};

export type BrowserKind = "safari" | "chromium";

export const BROWSERS: Readonly<Record<string, BrowserKind>> = {
  safari: "safari",
  "google chrome": "chromium",
  "brave browser": "chromium",
  arc: "chromium",
  "microsoft edge": "chromium",
};

export function mergeRules(user: Partial<ContextRules>): ContextRules {
  return {
    applications: { ...DEFAULT_RULES.applications, ...user.applications },
    titres: { ...DEFAULT_RULES.titres, ...user.titres },
  };
}

export function classifyFront(front: CleanFront | null, rules: ContextRules): Category {
  if (front === null) return "autre";
  const name = front.name.toLowerCase();
  if (Object.hasOwn(rules.applications, name)) return rules.applications[name];
  if (front.steamGame) return "jeu";
  if (Object.hasOwn(BROWSERS, name) && front.title !== null) {
    const title = front.title.toLowerCase();
    for (const motif of Object.keys(rules.titres)) {
      if (Object.hasOwn(rules.titres, motif) && title.includes(motif)) return rules.titres[motif];
    }
  }
  return "autre";
}

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../catalogue.js";
import { menuKey } from "../menu.js";
import { THEME_PALETTES, contrast, nextTheme, themeFor } from "../themes.js";

const has = (...themes: string[]) => new Set(CATALOGUE.filter((s) => s.effet.theme && themes.includes(s.effet.theme)).map((s) => s.id));
const at = (h: number, m = 0) => new Date(2026, 9, 11, h, m);
const auto = { theme: "defaut", themeAuto: true };

describe("themeFor", () => {
  it("switches to nuit between 21:00 and 07:00 local, boundaries included", () => {
    const owned = has("nuit");
    expect(themeFor(at(20, 59), auto, owned)).toBe("defaut");
    expect(themeFor(at(21, 0), auto, owned)).toBe("nuit");
    expect(themeFor(at(6, 59), auto, owned)).toBe("nuit");
    expect(themeFor(at(7, 0), auto, owned)).toBe("defaut");
  });

  it("never auto-switches without nuit unlocked or without themeAuto", () => {
    expect(themeFor(at(23), auto, has("aube"))).toBe("defaut");
    expect(themeFor(at(23), { theme: "defaut", themeAuto: false }, has("nuit"))).toBe("defaut");
  });

  it("keeps the chosen unlocked theme by day, and refuses a locked one", () => {
    expect(themeFor(at(12), { theme: "aube", themeAuto: true }, has("aube", "nuit"))).toBe("aube");
    expect(themeFor(at(12), { theme: "crepuscule", themeAuto: false }, has("aube"))).toBe("defaut");
    expect(themeFor(at(12), { theme: "nope", themeAuto: false }, has("aube"))).toBe("defaut");
  });

  it("the menu cycle is défaut then the unlocked themes only", () => {
    const owned = has("nuit", "aube");
    expect(nextTheme("defaut", owned)).toBe("aube");
    expect(nextTheme("aube", owned)).toBe("nuit");
    expect(nextTheme("nuit", owned)).toBe("defaut");
    expect(nextTheme("defaut", has())).toBe("defaut");
  });

  it("the voice finds the menu entry", () => {
    expect(menuKey("main", "thème")).toBe("theme");
  });
});

describe("theme palettes", () => {
  it("subtitle text and accent keep WCAG AA (4.5) on the panel background", () => {
    for (const [id, p] of Object.entries(THEME_PALETTES)) {
      expect(contrast(p.text, p.bg), `${id} text`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.accent, p.bg), `${id} accent`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the stylesheet mirrors the palettes and keeps raphael out of reach", () => {
    const css = readFileSync(join(import.meta.dirname, "../../ui/sage.css"), "utf8");
    for (const [id, p] of Object.entries(THEME_PALETTES)) {
      const line = css.split("\n").find((l) => l.includes(`[data-theme-skin="${id}"] {`))!;
      expect(line, id).toContain(`--sk-accent: ${p.accent}`);
      expect(line, id).toContain(`--sk-bg: ${p.bg}`);
      expect(line, id).toContain(`--sk-text: ${p.text}`);
      expect(line, id).toContain(':not([data-theme="raphael"])');
    }
  });
});

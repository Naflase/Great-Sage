import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../catalogue.js";
import { menuKey } from "../menu.js";
import { THEME_PALETTES, abilities, contrast, nextTheme, themeFor } from "../themes.js";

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

  it("the voice finds « exporter mes données »", () => {
    for (const w of ["exporter mes données", "exporter", "export", "Export"]) expect(menuKey("main", w), w).toBe("export");
    expect(menuKey("main", "rejouer l'intro")).toBe("intro");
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

/** Specificity [ids, classes+attributes+pseudo-classes, elements] of one selector; :not()/:is() count their most specific argument. */
function specificity(sel: string): [number, number, number] {
  let ids = 0, cls = 0, el = 0;
  const pseudo = /:(not|is)\(((?:[^()]|\([^()]*\))*)\)/g;
  let rest = sel;
  for (let m = pseudo.exec(sel); m; m = pseudo.exec(sel)) {
    const best = m[2]!.split(",").map((a) => specificity(a.trim())).sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0]!;
    ids += best[0]; cls += best[1]; el += best[2];
    rest = rest.replace(m[0], "");
  }
  ids += (rest.match(/#[\w-]+/g) ?? []).length;
  cls += (rest.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? []).length;
  el += (rest.replace(/#[\w-]+|\.[\w-]+|\[[^\]]*\]|::?[\w-]+/g, " ").match(/[a-z][\w-]*/gi) ?? []).length;
  return [ids, cls, el];
}
const atLeast = (a: number[], b: number[]): boolean => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return true;
};

describe("a failure stays red under every skin", () => {
  const css = readFileSync(join(import.meta.dirname, "../../ui/sage.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap((m, order) =>
    m[1]!.split(/,(?![^(]*\))/).map((sel) => ({ sel: sel.trim(), body: m[2]!, order })));
  // the failure rules that restyle what the skins also restyle
  const targets = [
    { tail: ".core .halo", prop: "background" },
    { tail: ".core .ring", prop: "border-color" },
    { tail: "#sub-fr", prop: "color" },
  ];
  for (const { tail, prop } of targets) {
    it(`${tail}: the failure rule is at least as specific as the skin rule and declared after it`, () => {
      const skins = rules.filter((r) => r.sel.includes("data-theme-skin") && r.sel.endsWith(tail) && r.body.includes(prop));
      const fails = rules.filter((r) => r.sel.includes('[data-result="failure"]') && r.sel.endsWith(tail) && r.body.includes(prop));
      expect(skins.length, "skin rule").toBeGreaterThan(0);
      expect(fails.length, "failure rule").toBeGreaterThan(0);
      for (const sk of skins) {
        const wins = fails.some((f) => atLeast(specificity(f.sel), specificity(sk.sel)) && f.order > sk.order);
        expect(wins, `${tail} under ${sk.sel.slice(0, 60)}`).toBe(true);
      }
    });
  }
});


it("each ritual skill switches its ability on", () => {
  for (const [id, ability] of [["aurore", "bonjour-matin"], ["maitre-nuit", "pause-nuit"], ["aube-crepuscule", "matin-soir"], ["lignes-force", "reprise-projet"]] as const) {
    expect(abilities(new Set([id])), id).toEqual(new Set([ability]));
  }
  expect(abilities(new Set())).toEqual(new Set());
});

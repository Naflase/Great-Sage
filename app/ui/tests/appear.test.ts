// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { render } from "../render.js";
import { labelled } from "../../core/lines.js";
import type { View } from "../../core/types.js";

const body = readFileSync(join(import.meta.dirname, "../index.html"), "utf8").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const css = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");
const base: View = { phase: "veille", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
  voiceOnline: true, micOnline: true, celebration: null, growth: null };
const $ = (id: string) => document.getElementById(id)!;
const section = () => css.slice(css.indexOf("/* ---- appearances ---- */"), css.indexOf("/* ---- end appearances ---- */"));

describe("appearances", () => {
  beforeEach(() => { document.body.innerHTML = body; });

  it("wake A: the eye opens around the orb when listening starts", () => {
    expect($("wake").querySelector(".core")).not.toBeNull();
    expect(section()).toMatch(/#sage\[data-phase="ecoute"\] #wake\s*\{[^}]*animation/);
  });

  it("panel C: a beam, the panel unfolds, 解析 or 実行 prints for a moment — once per task", () => {
    render(document, { ...base, phase: "travail", mode: "analyse" });
    expect($("panel-flash").textContent).toBe("解析");
    render(document, { ...base, phase: "travail", mode: "execution" });
    expect($("panel-flash").textContent).toBe("実行");
    // the same animation value in travail and confirmation: going to a confirmation does not replay it
    const t = /#sage\[data-phase="travail"\] #panel\s*\{[^}]*animation:\s*([^;]+);/.exec(section())?.[1];
    const c = /#sage\[data-phase="confirmation"\] #panel\s*\{[^}]*animation:\s*([^;]+);/.exec(section())?.[1];
    expect(t).toBeTruthy();
    expect(c).toBe(t);
  });

  it("the end of a task shows the 告 Notice card (it replaces « Rapport »); the old red/cyan glitch is gone", () => {
    expect($("report").querySelector(".diamond")).not.toBeNull();
    expect($("report").querySelector(".kanji")!.textContent).toBe("告");
    expect($("report").querySelector(".top")!.textContent).toBe("Notice.");
    expect($("report").querySelector(".bottom")!.textContent).toBe("Notice");
    expect(css).not.toMatch(/animation:\s*report-in/);
  });

  it("the subtitle opens with « Notice : » when the Sage says 告", () => {
    expect(labelled({ jp: "告。成功しました。", fr: "3 tests corrigés." }).fr).toBe("Notice : 3 tests corrigés.");
  });

  it("announcements combo 2: kanji and colour by kind, the name as text", () => {
    render(document, { ...base, phase: "annonce", celebration: { kind: "skill", nom: "解析者 · Analyste" } });
    expect($("herald").dataset.kind).toBe("skill");
    expect($("herald").querySelector(".kl")!.textContent).toBe("獲");
    expect($("herald").querySelector(".kr")!.textContent).toBe("得");
    expect($("herald").querySelector(".t")!.textContent).toBe("解析者 · Analyste");
    render(document, { ...base, phase: "annonce", celebration: { kind: "croissance" } });
    expect($("herald").querySelector(".kl")!.textContent).toBe("成");
    render(document, { ...base, phase: "confirmation", confirm: { id: "sugg:s1", kind: "suggestion", detail: "<b>x</b>", reason: "" } });
    expect($("herald").dataset.kind).toBe("suggestion");
    expect($("herald").querySelector(".kl")!.textContent).toBe("提");
    expect($("herald").querySelector(".t")!.textContent).toBe("<b>x</b>");
    render(document, base);
    expect($("herald").dataset.kind).toBe("");
  });

  it("is comfortable: no white flash in the appearances", () => {
    expect(section().length).toBeGreaterThan(200);
    expect(section()).not.toMatch(/background:\s*#fff\b/);
    expect(section()).toMatch(/prefers-reduced-motion/);
  });

  it("the card follows what the Sage says: 告 Notice, 解 Answer; the old labels stay hidden", () => {
    render(document, { ...base, phase: "annonce", subtitle: { jp: "解。四十二件です。", fr: "x" } });
    expect($("report").querySelector(".kanji")!.textContent).toBe("解");
    expect($("report").querySelector(".bottom")!.textContent).toBe("Answer");
    expect($("report").querySelector(".top")!.textContent).toBe("Answer.");
    render(document, { ...base, phase: "annonce", subtitle: { jp: "告。成功しました。", fr: "x" } });
    expect($("report").querySelector(".kanji")!.textContent).toBe("告");
    expect($("report").querySelector(".bottom")!.textContent).toBe("Notice");
    expect(css).toMatch(/#report-jp, #report-fr \{ display: none !important; \}/);
  });

  it("I2: the app's « Réduire les animations » stills the appearances too", () => {
    expect(section()).toMatch(/#sage\[data-still="on"\] :is\([^)]*#panel[^)]*#report[^)]*#herald[^)]*\)\s*\{[^}]*animation: none !important/);
  });

  it("a long suggestion title wraps inside the screen", () => {
    const rule = /#herald \.t \{([^}]*)\}/.exec(section())?.[1] ?? "";
    expect(rule).not.toMatch(/nowrap/);
    expect(rule).toMatch(/max-width:\s*\d+vw/);
  });
});

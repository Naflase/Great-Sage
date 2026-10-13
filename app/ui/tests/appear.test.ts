// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { heraldMs } from "../../core/ranks.js";
import { render } from "../render.js";
import { heraldTimings } from "../heraldMotion.js";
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

  it("keeps one effective base wake rule", () => {
    const rules = [...css.matchAll(/^#wake\s*\{([^}]*)\}/gm)];
    expect(rules).toHaveLength(1);
    expect(rules[0][1]).toMatch(/right:\s*28px/);
    expect(rules[0][1]).toMatch(/display:\s*none/);
  });

  it("hides the bordered side panel and its beam throughout Failed", () => {
    const rule = /#sage:has\(#retry\[data-stage="failed"\]\) :is\(#panel, #beam\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toMatch(/display:\s*none/);
  });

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
    expect(document.getElementById("report-jp")).toBeNull(); // the old labels are gone, not just hidden
    expect(css).not.toMatch(/report-open|#emblem/);
  });

  it("I2: the app's « Réduire les animations » stills the appearances too (the herald is not animated at all, its final state is CSS)", () => {
    expect(section()).toMatch(/#sage\[data-still="on"\] :is\([^)]*#panel[^)]*#report[^)]*\)\s*\{[^}]*animation: none !important/);
    expect(section()).toMatch(/#sage\[data-still="on"\] :is\(#panel-flash, #herald \.raysA[^)]*\)\s*\{[^}]*display: none/);
  });

  it("reduced motion shows only the name: no rays, no diamond, no side kanji, in both the media query and data-still", () => {
    const hidden = (sel: string): string => /display: none/.test(sel) ? sel : "";
    const media = /@media \(prefers-reduced-motion: reduce\) \{([^@]*?)\n\}/.exec(section())?.[1] ?? "";
    const still = section().split("\n").filter((l) => l.startsWith('#sage[data-still="on"]'));
    for (const rules of [media, still.join("\n")]) {
      const list = (rules.split("\n").filter((l) => /herald/.test(l) && /display: none/.test(l)).join(" "));
      for (const c of ["raysA", "raysB", "dm", "kl", "kr"]) expect(list, c).toMatch(new RegExp(`#herald \\.${c}\\b|\\.${c}\\b`));
      expect(hidden(list)).toBeTruthy();
      expect(rules).not.toMatch(/#herald[^{]*\.(raysB|raysA|dm)[^{]*\{[^}]*opacity: 1/);
      expect(rules).toMatch(/#herald[^{]*\.t\b[^{]*\{[^}]*opacity: 1/);
    }
    expect(css).toMatch(/#herald\[data-done="on"\]\s*\{\s*display: none/);
  });

  it("reduced motion: the herald is cleared when the normal scene would have faded, and reset with the announcement", async () => {
    vi.useFakeTimers();
    try {
      render(document, { ...base, animations: "reduit", phase: "annonce", celebration: { kind: "skill", nom: "高速解析 · Analyse rapide" } });
      const h = $("herald");
      expect(h.dataset.kind).toBe("skill");
      expect(h.dataset.done).toBeUndefined();
      await vi.advanceTimersByTimeAsync(heraldTimings("skill", { totalMs: heraldMs(undefined, 1) }).totalMs + 10);
      expect(h.dataset.done).toBe("on");
      render(document, { ...base, animations: "reduit", phase: "veille" });
      expect(h.dataset.kind).toBe("");
      expect(h.dataset.done).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });

  it("a long suggestion title wraps inside the screen", () => {
    const rule = /#herald \.t \{([^}]*)\}/.exec(section())?.[1] ?? "";
    expect(rule).not.toMatch(/nowrap/);
    expect(rule).toMatch(/width:\s*max-content/);
    expect(rule).toMatch(/max-width:\s*70vw/);
  });
  it("announces by rank: kanji of what happened, colour of the rank, longer for an Ultime or the Origine", () => {
    const skill = (over: object) => render(document, { ...base, phase: "annonce", celebration: { kind: "skill", nom: "高速解析 · Analyse rapide", ...over } });
    const seen = () => [$("herald").querySelector(".kl")!.textContent, $("herald").querySelector(".kr")!.textContent, $("herald").dataset.rank, $("herald").dataset.long];
    skill({ rang: "extraordinaire", motif: "evolution" });
    expect(seen()).toEqual(["進", "化", "extraordinaire", "off"]);
    skill({ rang: "unique", motif: "fusion" });
    expect(seen()).toEqual(["統", "合", "unique", "off"]);
    skill({ rang: "ultime", motif: "fusion" });
    expect(seen()).toEqual(["究", "極", "ultime", "on"]);
    skill({ rang: "origine", motif: "fusion" });
    expect(seen()).toEqual(["起", "源", "origine", "on"]);
    skill({ rang: "resistance", motif: "resistance" });
    expect(seen()).toEqual(["耐", "性", "resistance", "off"]);
    skill({ rang: "resistance", motif: "annulation" });
    expect(seen()).toEqual(["無", "効", "resistance", "off"]);
    skill({});
    expect(seen()).toEqual(["獲", "得", "courante", "off"]); // an older announcement without a rank
    render(document, base);
    expect($("herald").dataset.rank).toBe("");
  });

  it("says when a skill is emergent and when its effect comes later, as text", () => {
    render(document, { ...base, phase: "annonce", celebration: { kind: "skill", nom: "開拓 · <b>Éclaireur</b>", rang: "courante", motif: "acquisition", emergente: true } });
    expect($("herald").querySelector(".mid")!.textContent).toBe("Compétence acquise · émergente");
    expect($("herald").querySelector(".t")!.textContent).toBe("開拓 · <b>Éclaireur</b>");
    expect($("herald").querySelector("b")).toBeNull();
    render(document, { ...base, phase: "annonce", celebration: { kind: "skill", nom: "並列思考 · Pensée parallèle", rang: "unique", motif: "fusion", aVenir: true } });
    expect($("herald").querySelector(".t")!.textContent).toBe("並列思考 · Pensée parallèle — effet à venir");
  });

  it("each rank has its colour; the herald lasts exactly as long as the Sage holds the announcement (Task 5)", () => {
    const colours = [["intrinseque", "#5ff5e6"], ["courante", "#6dffa0"], ["extraordinaire", "#6aa8ff"], ["unique", "#b98cff"],
      ["ultime", "#ffd36b"], ["origine", "#e9e1f2"], ["resistance", "#c8d2dc"]];
    for (const [rank, colour] of colours) expect(section()).toContain(`#herald[data-rank="${rank}"] { --e: ${colour}; }`);
    const d = (sel: string) => Number(new RegExp(`${sel} \\{[^}]*--d: ([\\d.]+)s`).exec(section())![1]) * 1000;
    expect([d("#herald"), d('#herald\\[data-long="on"\\]')]).toEqual([heraldMs("courante"), heraldMs("ultime")]);
    expect(section()).not.toMatch(/#herald[^{]*\{[^}]*animation:/); // played by ui/heraldMotion.ts, no CSS animation
  });

  it("no fast bright burst: pale ranks and the long announcement rise over at least 1 s, the others over 0.6 s to half strength", () => {
    for (const ms of [3000, 2250, 6400]) {
      const soft = heraldTimings("skill", { totalMs: ms, soft: true });
      expect(soft.raysMs, `rays A at ${ms} ms`).toBeGreaterThanOrEqual(1000);
      expect(soft.raysBMs, `rays B at ${ms} ms`).toBeGreaterThanOrEqual(1000);
      expect(soft.nameVisibleMs, `name at ${ms} ms`).toBeLessThanOrEqual(2200);
    }
    const plain = heraldTimings("skill", { totalMs: heraldMs("courante") });
    expect(plain.raysBMs).toBeGreaterThanOrEqual(600); // the old burst took 0.34 s to reach ×1.5 at full strength
  });
});

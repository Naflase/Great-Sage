// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { View } from "../../core/types.js";
import { render } from "../render.js";
import { bodyMarkup } from "./htmlBody.js";
const CSS = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");

const HTML = readFileSync(join(import.meta.dirname, "../index.html"), "utf8");
const base: View = { affichage: "scene", phase: "veille", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null, voiceOnline: true, micOnline: true, celebration: null, growth: null };
const $ = (id: string) => document.getElementById(id)!;
const SUMMARY = { status: "success" as const, jp: "解。", fr: "Fait.", chips: ["2 fichiers", "0 modification"] };

describe("render", () => {
  beforeEach(() => {
    document.body.innerHTML = bodyMarkup(HTML);
  });

  it("the mute mark shows only in writing mode", () => {
    render(document, base);
    expect(($("mute-mark") as HTMLElement).hidden).toBe(true);
    render(document, { ...base, output: "ecrit" });
    expect(($("mute-mark") as HTMLElement).hidden).toBe(false);
    expect($("mute-mark").getAttribute("aria-label")).toBe("Muet");
    expect($("sage").dataset.output).toBe("ecrit");
    render(document, { ...base, output: "voix" });
    expect(($("mute-mark") as HTMLElement).hidden).toBe(true);
    expect($("sage").dataset.output).toBe("voix");
    render(document, { ...base, output: "silence", manualMute: true });
    expect(($("mute-mark") as HTMLElement).hidden).toBe(false);
  });

  it("says how much there is to read, for the plate of the big scene", () => {
    for (const [n, size] of [[10, "court"], [131, "moyen"], [421, "long"], [1201, "immense"]] as const) {
      render(document, { ...base, phase: "annonce", subtitle: { jp: "解。", fr: "a".repeat(n) } });
      expect($("sage").dataset.texte).toBe(size);
    }
  });

  it("shows the inner state on the root, at rest by default", () => {
    render(document, base);
    expect($("sage").dataset.mood).toBe("repos");
    render(document, { ...base, mood: "curieux" });
    expect($("sage").dataset.mood).toBe("curieux");
  });

  it("sets the colour skin from the view, defaut otherwise; raphael's data-theme is separate", () => {
    render(document, base);
    expect($("sage").dataset.themeSkin).toBe("defaut");
    render(document, { ...base, skin: "crepuscule" });
    expect($("sage").dataset.themeSkin).toBe("crepuscule");
    expect($("sage").dataset.theme).toBe("sage");
  });

  it("the herald duration (--d) follows the annonce factor only when it is set", () => {
    const skill = { kind: "skill" as const, nom: "解析者 · Analyste", rang: "courante" as const, motif: "acquisition" as const };
    const v: View = { ...base, phase: "annonce", celebration: skill };
    render(document, v);
    expect($("herald").style.getPropertyValue("--d")).toBe("");
    render(document, { ...v, heraldFactor: 0.75 });
    expect($("herald").style.getPropertyValue("--d")).toBe("2.25s");
    render(document, { ...v, heraldFactor: 0.75, celebration: { ...skill, rang: "ultime" } });
    expect($("herald").style.getPropertyValue("--d")).toBe("4.8s");
    render(document, { ...v, heraldFactor: undefined });
    expect($("herald").style.getPropertyValue("--d")).toBe("");
  });

  it("draws the miniature of the current theme, once per theme", () => {
    render(document, base);
    const mini = $("mini");
    expect(mini.dataset.theme).toBe("sage");
    expect(mini.querySelector("svg")).not.toBeNull();
    const first = mini.firstElementChild;
    render(document, { ...base, phase: "ecoute" });
    expect(mini.firstElementChild).toBe(first); // not rebuilt on every view
    render(document, { ...base, growth: { code: null, points: 1, objectif: 1, ratio: 1, stage: 4, evolved: true, available: false, rangs: [], preferences: [], journal: [] } as View["growth"] });
    expect(mini.dataset.theme).toBe("raphael");
    render(document, { ...base, growth: { code: null, points: 1, objectif: 1, ratio: 1, stage: 4, evolved: true, available: false, rangs: [], preferences: [], journal: [] } as View["growth"], animations: "reduit" });
    expect(mini.dataset.still).toBe("on");
  });

  it("applies the night palette to the miniature and rebuilds it when the skin changes", () => {
    render(document, { ...base, skin: "nuit" });
    const mini = $("mini");
    expect(mini.dataset.skin).toBe("nuit");
    expect(mini.innerHTML).toContain("#6f7c8a");
    render(document, { ...base, skin: "defaut" });
    expect(mini.dataset.skin).toBe("defaut");
    expect(mini.innerHTML).not.toContain("#6f7c8a");
  });

  it("hides the retry overlay immediately when a confirmation arrives", () => {
    render(document, {
      ...base,
      phase: "confirmation",
      confirm: { id: "c1", kind: "action", detail: "Edit file.ts", reason: "modification" },
      retry: { stage: "retrying", attempt: 2, max: 3 },
    });
    expect($("retry").getAttribute("data-stage")).toBe("");
  });

  it("reflects phase, mode and voice status on the root", () => {
    render(document, { ...base, phase: "travail", mode: "execution", voiceOnline: false });
    expect($("sage").dataset).toMatchObject({ phase: "travail", mode: "execution", voice: "off", confirm: "off" });
    expect($("panel-title").textContent).toBe("実行中 · EXÉCUTION");
    expect($("badge").textContent).toBe("MODIFICATION AUTORISÉE");
    expect($("notice-jp").textContent).toBe("実行");
    render(document, { ...base, micOnline: false });
    expect($("sage").dataset.mic).toBe("off");
  });

  it("marks a request that continues the previous conversation", () => {
    render(document, { ...base, phase: "travail", mode: "analyse", continued: true });
    expect($("sage").dataset.continued).toBe("on");
    expect($("continued").textContent).toBe("続 · suite");
    render(document, { ...base, phase: "travail", mode: "analyse" });
    expect($("sage").dataset.continued).toBe("off");
  });

  it("lists tools as text, denied ones marked", () => {
    render(document, { ...base, phase: "travail", mode: "analyse", command: "analyse",
      tools: [{ detail: "Read a.ts", denied: false }, { detail: '<img src=x onerror="alert(1)">', denied: true }] });
    const items = [...$("tools").querySelectorAll("li")];
    expect(items.map((li) => li.textContent)).toEqual(["Read a.ts", '<img src=x onerror="alert(1)">']);
    expect(items[1].classList.contains("denied")).toBe(true);
    expect($("tools").querySelector("img")).toBeNull();
    expect($("badge").textContent).toBe("LECTURE SEULE");
    expect($("command").textContent).toBe("« analyse »");
  });

  it("shows the confirmation question", () => {
    render(document, { ...base, phase: "confirmation", mode: "execution",
      confirm: { id: "c1", kind: "action", detail: "Bash git push", reason: "opération git irréversible" } });
    expect($("sage").dataset.confirm).toBe("on");
    expect($("confirm-text").textContent).toBe("opération git irréversible — Bash git push");
    render(document, { ...base, phase: "confirmation", confirm: { id: "c2", kind: "continue", detail: "", reason: "" } });
    expect($("confirm-text").textContent).toBe("Continuer la tâche ?");
  });

  it("offers « Tout accepter » only for a task's actions", () => {
    const all = () => (document.getElementById("all") as HTMLButtonElement).hidden;
    render(document, { ...base, phase: "confirmation", confirm: { id: "c1", kind: "action", detail: "Edit a.ts", reason: "modification de fichier" } });
    expect(all()).toBe(false);
    render(document, { ...base, phase: "confirmation", confirm: { id: "c2", kind: "continue", detail: "", reason: "" } });
    expect(all()).toBe(true);
    render(document, { ...base, phase: "confirmation", confirm: { id: "sugg:s1", kind: "suggestion", detail: "x", reason: "" } });
    expect(all()).toBe(true);
    render(document, { ...base, phase: "confirmation", confirm: { id: "site:x", kind: "action", detail: "x", reason: "" } });
    expect(all()).toBe(true);
  });

  it("announces success per mode, failure and stop", () => {
    render(document, { ...base, phase: "annonce", mode: "analyse", outcome: { type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 } });
    expect($("result-title").textContent).toBe("解析完了。");
    expect($("result-sub").textContent).toBe("Analysis complete.");
    expect([...$("chips").children].map((c) => c.textContent)).toEqual(["2 fichiers", "0 modification"]);
    expect($("result").dataset.status).toBe("success");
    render(document, { ...base, phase: "annonce", mode: "execution", outcome: { type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 } });
    expect($("result-title").textContent).toBe("成功しました。");
    render(document, { ...base, phase: "annonce", outcome: { type: "failed", reason: "x" } });
    expect($("result-title").textContent).toBe("失敗");
    expect($("result-sub").textContent).toBe("Failure");
    expect($("result").dataset.status).toBe("failure");
    render(document, { ...base, phase: "annonce", outcome: { type: "stopped" } });
    expect($("result-title").textContent).toBe("停止");
  });

  it("a task Claude reports as failed is announced as a failure, not a success", () => {
    const failed = { ...SUMMARY, status: "failure" as const, chips: ["Discord ouvert", "Message non envoyé"] };
    render(document, { ...base, phase: "annonce", mode: "execution", outcome: { type: "done", mode: "execution", summary: failed, estimatedCostUsd: 0 } });
    expect($("result-title").textContent).toBe("失敗");
    expect($("result-sub").textContent).toBe("Failure");
    expect($("result").dataset.status).toBe("failure");
    expect([...$("chips").children].map((c) => c.textContent)).toEqual(["Discord ouvert", "Message non envoyé"]);
  });

  it("turns the whole announcement red on failure, not on success or stop", () => {
    const failed = { ...SUMMARY, status: "failure" as const };
    render(document, { ...base, phase: "annonce", mode: "execution", outcome: { type: "done", mode: "execution", summary: failed, estimatedCostUsd: 0 } });
    expect($("sage").dataset.result).toBe("failure");
    render(document, { ...base, phase: "annonce", outcome: { type: "failed", reason: "x" } });
    expect($("sage").dataset.result).toBe("failure");
    render(document, { ...base, phase: "annonce", mode: "analyse", outcome: { type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 } });
    expect($("sage").dataset.result).toBe("success");
    render(document, { ...base, phase: "annonce", outcome: { type: "stopped" } });
    expect($("sage").dataset.result).toBe("stopped");
    render(document, base);
    expect($("sage").dataset.result).toBe("");
  });

  it("marks a quick command's acknowledgement (no outcome) so the stage stays hidden", () => {
    render(document, { ...base, phase: "annonce", subtitle: { jp: "了。", fr: "Compris." } });
    expect($("sage").dataset.outcome).toBe("none");
    render(document, { ...base, phase: "annonce", outcome: { type: "stopped" } });
    expect($("sage").dataset.outcome).toBe("stopped");
  });

  it("opens every report with a 報告 · RAPPORT card, and answers with 解答 · RÉPONSE", () => {
    render(document, { ...base, phase: "annonce", subtitle: { jp: "告。成功しました。", fr: "Notice : fait." } });
    expect($("sage").dataset.report).toBe("rapport");
    render(document, { ...base, phase: "annonce", subtitle: { jp: "解。二つです。", fr: "Réponse : deux." } });
    expect($("sage").dataset.report).toBe("reponse");
  });

  it("the growth announcement has no Notice card behind the panel", () => {
    render(document, { ...base, phase: "annonce", celebration: { kind: "croissance" }, subtitle: { jp: "告。成長率は0パーセントです。", fr: "Notice : Croissance." } });
    expect($("sage").dataset.report).toBe("");
  });

  it("no card outside announcements, nor for a plain acknowledgement", () => {
    render(document, { ...base, phase: "confirmation", subtitle: { jp: "問。よろしいですか？", fr: "Question : ok ?" } });
    expect($("sage").dataset.report).toBe("");
    render(document, { ...base, phase: "annonce", subtitle: { jp: "了。起動します。", fr: "Compris." } });
    expect($("sage").dataset.report).toBe("");
  });

  it("shows subtitles and warnings, and clears them", () => {
    render(document, { ...base, phase: "reflexion", subtitle: { jp: "了。", fr: "Compris." }, warning: "Attention" });
    expect($("sub-jp").textContent).toBe("了。");
    expect($("sub-fr").textContent).toBe("Compris.");
    expect($("warning").textContent).toBe("Attention");
    render(document, base);
    expect($("sub-jp").textContent).toBe("");
    expect($("warning").textContent).toBe("");
  });
});


describe("growth screen", () => {
  const SHEET = { n: null, effet: null, designe: null, aVenir: false, obtention: "", progression: null, demo: null };
  const g = {
    code: null, points: 12480, objectif: 100000, ratio: 0.1248, stage: 0 as const, evolved: false, available: false,
    rangs: [
      { rang: "unique" as const, titre: "Uniques", skills: [{ id: "em:3", kanji: "統合", nom: "<b>Routine</b>", effet: "raccourci vocal « grande routine »",
        date: "2026-09-27T12:00:00.000Z", emergente: true, aVenir: false, fiche: SHEET }] },
      { rang: "courante" as const, titre: "Courantes", skills: [{ id: "analyste", kanji: "解析者", nom: "Analyste", effet: "Titre",
        date: "2026-09-26T12:00:00.000Z", emergente: false, aVenir: false, fiche: SHEET }] },
    ],
    preferences: ["je travaille en <b>TypeScript</b>"], journal: [{ date: "2026-09-26T12:00:00.000Z", source: "analyse", points: 10 }],
  };


  it("shows time per language, level and hides stale code time", () => {
    const code = { semaine: 12000, total: 151200, langages: [
      { cle: "typescript", label: "TypeScript", semaine: 12000, total: 151200, niveau: 4, agentsTotal: 0, agents: [] },
      { cle: "python", label: "Python", semaine: 0, total: 2700, niveau: null, agentsTotal: 0, agents: [] },
    ] };
    render(document, { ...base, growth: { ...g, code } });
    expect($("code-time").hidden).toBe(false);
    expect([...$("code-time-list").children].map(x=>x.textContent)).toEqual([
      "TypeScriptniv. 442 h · sem. 3 h 20",
      "Pythonsans niveau45 min · sem. 0 min",
    ]);
    expect($("code-total").textContent).toBe("Total 42 h · cette semaine 3 h 20");
    expect($("code-empty").hidden).toBe(true);
    expect($("code-time-list").querySelector('[data-lang="typescript"]')).not.toBeNull();
    render(document, { ...base, growth: { ...g, code: null } });
    expect($("code-time").hidden).toBe(true);
    expect($("code-time-list").children).toHaveLength(0);
  });
  it("renders language labels as text", () => {
    render(document, { ...base, growth: { ...g, code: { total: 60, semaine: 60,
      langages: [{ cle: "x", label: "<b>x</b>", total: 60, semaine: 60, niveau: null, agentsTotal: 0, agents: [] }] } } });
    expect($("code-time-list").textContent).toContain("<b>x</b>");
    expect($("code-time-list").querySelector("b")).toBeNull();
  });

  it("shows the theme, stage and name of the Sage", () => {
    render(document, { ...base, growth: { ...g, stage: 2 } });
    expect($("sage").dataset).toMatchObject({ theme: "sage", stage: "2" });
    expect($("speaker").textContent).toBe("大賢者 · GREAT SAGE");
    render(document, { ...base, growth: { ...g, stage: 4, evolved: true } });
    expect($("sage").dataset.theme).toBe("raphael");
    expect($("speaker").textContent).toBe("智慧之王 · RAPHAEL");
  });

  const SKILL_LINES = {
    acquisition: { celebration: { kind: "skill" as const, nom: "解析者 · Analyste", rang: "courante" as const, motif: "acquisition" as const }, jp: "獲得。解析者。", fr: "Compétence acquise : Analyste." },
    emergente: { celebration: { kind: "skill" as const, nom: "解析者 · Analyste", rang: "courante" as const, motif: "acquisition" as const, emergente: true }, jp: "獲得。解析者。", fr: "Compétence acquise : Analyste. (émergente)" },
    evolution: { celebration: { kind: "skill" as const, nom: "解析者 · Analyste", rang: "extraordinaire" as const, motif: "evolution" as const }, jp: "進化。解析者。", fr: "Évolution : Analyste." },
    resistance: { celebration: { kind: "skill" as const, nom: "物理耐性 · Résistance", rang: "resistance" as const, motif: "resistance" as const }, jp: "耐性獲得。物理耐性。", fr: "Résistance acquise : Physique." },
    annulation: { celebration: { kind: "skill" as const, nom: "物理無効 · Annulation", rang: "resistance" as const, motif: "annulation" as const }, jp: "無効獲得。物理無効。", fr: "Annulation acquise : Physique." },
    naissance: { celebration: { kind: "skill" as const, nom: "固有 · Naissance", rang: "intrinseque" as const, motif: "acquisition" as const }, jp: "固有。大賢者。", fr: "Compétence acquise : Grand Sage." },
    // defensive: even a 告 line of a skill must not open the Notice card over its herald
    notice: { celebration: { kind: "skill" as const, nom: "解析者 · Analyste", rang: "courante" as const }, jp: "告。解析者。", fr: "Notice : Analyste." },
  };
  for (const [name, c] of Object.entries(SKILL_LINES)) {
    it(`skill announcement (${name}): the herald carries the news once, no subtitle printed, no emblem, no Notice card`, () => {
      render(document, { ...base, phase: "annonce", celebration: c.celebration, subtitle: { jp: c.jp, fr: c.fr } });
      expect($("sage").dataset.celebration).toBe("skill");
      expect($("herald").dataset.kind).toBe("skill");
      expect($("herald").querySelector(".mid")!.textContent).toBeTruthy();
      expect($("herald").querySelector(".t")!.textContent).toBe(c.celebration.nom);
      expect($("sage").dataset.report).toBe(""); // no Notice card in parallel
      expect(document.getElementById("emblem")).toBeNull();
      // the line stays in the DOM (spoken, in the journal) but the stylesheet hides it while the herald plays
      expect($("sub-fr").textContent).toBe(c.fr);
      expect(CSS).toMatch(/#sage\[data-phase="annonce"\]\[data-celebration="skill"\] #subtitle \{ display: none; \}/);
    });
  }

  it("fills the growth screen as text (details in growthPanel.test.ts)", () => {
    render(document, { ...base, phase: "annonce", celebration: { kind: "croissance" }, growth: g });
    expect($("gauge-text").textContent).toBe("12 480 / 100 000 · 12 %");
    expect(document.getElementById("next-skills")).toBeNull(); // no « Prochaines »: the screen never shows what is coming
    const first = $("skills").querySelector("li")!;
    expect(first.className).toBe("acquise emergente");
    expect(first.querySelector(".nom")!.textContent).toBe("<b>Routine</b>"); // names are shown as text
    expect($("skills").querySelector("b")).toBeNull();
    expect($("prefs").textContent).toBe("01je travaille en <b>TypeScript</b>");
    expect($("prefs").querySelector("b")).toBeNull();
    expect($("journal").textContent).toContain("analyse+10");
  });

  it("works without growth data", () => {
    render(document, base);
    const d = $("sage").dataset; // checked one by one: toMatchObject misses empty-valued keys on happy-dom's dataset
    expect([d.theme, d.stage, d.celebration]).toEqual(["sage", "0", ""]);
  });
});

describe("inner state vs listening", () => {
  it("mood rules apply only at rest, so listening keeps its own animation", () => {
    const css = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");
    const moodRules = css.split("\n").filter((l) => l.includes("[data-mood=") && l.includes("#mini") && l.includes("animation"));
    expect(moodRules.length).toBeGreaterThan(0);
    for (const rule of moodRules) expect(rule).toContain('[data-phase="veille"]');
  });

  it("the growth panel says when the evolution is available", () => {
    const g = { code: null, points: 12, objectif: 10, ratio: 1, stage: 3 as const, evolved: false, available: true, rangs: [], preferences: [], journal: [] };
    render(document, { ...base, phase: "annonce", celebration: { kind: "croissance" }, growth: g });
    expect($("gauge-text").textContent).toContain("Évolution disponible — dis « évolue »");
  });
});

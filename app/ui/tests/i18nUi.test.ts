// @vitest-environment happy-dom
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MESSAGES, setLanguage, t, type MessageKey } from "../../core/i18n.js";
import { BIRTH_SKILLS, type BirthSkillId } from "../../core/onboarding.js";
import type { View } from "../../core/types.js";
import { applyDom, initWindowLanguage, langFromSearch, useLanguage } from "../i18nDom.js";
import { renderImprovement } from "../ameliorationView.js";
import { renderMemory } from "../memoireView.js";
import { FIN_ENTRIES, FIN_LABELS, countLabel, effectsLabel } from "../onboardingFinText.js";
import { ONBOARDING_TEXT as T } from "../onboardingText.js";
import { answerText, introFor } from "../recuperation.js";
import { render } from "../render.js";
import { renderSuggestions } from "../suggestionsView.js";
import { addEntry } from "../voicelogView.js";

const dir = join(import.meta.dirname, "..");
const body = (file: string) => readFileSync(join(dir, file), "utf8").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const $ = (id: string) => document.getElementById(id)!;
const base: View = { phase: "veille", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null, voiceOnline: true, micOnline: true, celebration: null, growth: null };

afterEach(() => { setLanguage("fr"); });

describe("ui dictionaries", () => {
  it("every ui key has a non-empty value in both languages and the same parameters", () => {
    const keys = Object.keys(MESSAGES.fr).filter((k) => k.startsWith("ui.")) as MessageKey[];
    expect(keys.length).toBeGreaterThan(150);
    const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    for (const k of keys) {
      expect(MESSAGES.en[k], k).toBeTruthy();
      expect(params(MESSAGES.en[k]), k).toBe(params(MESSAGES.fr[k]));
    }
  });

  it("every data-i18n key used by a window exists", () => {
    const files = readdirSync(dir).filter((f) => f.endsWith(".html"));
    let used = 0;
    for (const f of files) {
      for (const m of readFileSync(join(dir, f), "utf8").matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) {
        used++;
        expect(Object.hasOwn(MESSAGES.fr, m[1]), `${f}: ${m[1]}`).toBe(true);
      }
    }
    expect(used).toBeGreaterThan(30);
  });
});

describe("static windows follow the language", () => {
  it("applyDom fills text and attributes; the French HTML already equals the French dictionary", () => {
    for (const f of ["index.html", "memoire.html", "suggestions.html", "amelioration.html", "voicelog.html", "recuperation.html"]) {
      document.body.innerHTML = body(f);
      const before = document.body.innerHTML;
      applyDom(document);
      expect(document.body.innerHTML, f).toBe(before);
    }
    document.body.innerHTML = body("index.html");
    setLanguage("en");
    applyDom(document);
    expect($("yes").textContent).toBe("Yes");
    expect($("all").textContent).toBe("Accept all");
    expect($("mini").getAttribute("aria-label")).toBe("Write to the Great Sage");
    expect($("typed-input").getAttribute("placeholder")).toBe("Type your request…");
  });

  it("a secondary window reads ?lang= (English), ignores anything else", () => {
    expect(langFromSearch("?cas=x&lang=en")).toBe("en");
    expect(langFromSearch("?lang=de")).toBeNull();
    document.body.innerHTML = body("memoire.html");
    initWindowLanguage(document, "?lang=en");
    expect(document.documentElement.lang).toBe("en");
    expect(document.querySelector("h1")!.textContent).toBe("記憶 · MEMORY");
    expect(useLanguage(document, "klingon")).toBe(false);
  });
});

describe("onboarding texts in English", () => {
  it("the table follows the active language", () => {
    expect(T.voice.skip).toBe("PASSER");
    setLanguage("en");
    expect(T.voice.skip).toBe("SKIP");
    expect(T.intro.cardSub).toBe("Unique skill “Great Sage” acquired.");
    expect(T.voice.hintSuffix).toBe(", then click Refresh.");
    expect(T.name.readingHint).toBe("e.g. ナフラセ");
    expect(T.name.seal).toBe("名");
  });

  it("the final sequence has an English entry for every birth skill, and plural labels", () => {
    setLanguage("en");
    for (const id of Object.keys(BIRTH_SKILLS) as BirthSkillId[]) {
      const e = FIN_ENTRIES[id];
      for (const text of [e.effet, e.description, e.moment]) expect(text, id).not.toMatch(/^ui\.fin\.|[éèàç]/);
    }
    expect(FIN_ENTRIES.aube.effet).toBe("Dawn theme unlocked");
    expect(FIN_LABELS.reussite).toBe("SUCCESS");
    expect(FIN_LABELS.init).toBe("INITIALIZING THE GREAT SAGE");
    expect(FIN_LABELS.demoLabels["theme-jour"]).toBe("THEME · FULL DAY");
    expect([countLabel(1), countLabel(3), effectsLabel(1), effectsLabel(2)]).toEqual(["1 SKILL", "3 SKILLS", "1 EFFECT UNLOCKED", "2 EFFECTS UNLOCKED"]);
    setLanguage("fr");
    expect([countLabel(1), countLabel(3), effectsLabel(0), effectsLabel(2)]).toEqual(["1 COMPÉTENCE", "3 COMPÉTENCES", "0 EFFET DÉBLOQUÉ", "2 EFFETS DÉBLOQUÉS"]);
  });
});

describe("main overlay in English", () => {
  beforeEach(() => { document.body.innerHTML = body("index.html"); });

  it("labels, confirmation, herald and gauge are English", () => {
    setLanguage("en");
    const v: View = { ...base, phase: "confirmation", mode: "execution", continued: true, confirm: { kind: "continue", id: "c" } as never };
    render(document, v);
    expect($("panel-title").textContent).toBe("実行中 · EXECUTING");
    expect($("badge").textContent).toBe("CHANGES ALLOWED");
    expect($("continued").textContent).toBe("続 · continued");
    expect($("confirm-text").textContent).toBe("Continue the task?");
    render(document, { ...base, mode: "analyse" });
    expect($("badge").textContent).toBe("READ-ONLY");
    render(document, { ...base, phase: "annonce", celebration: { kind: "croissance" } as never });
    expect(document.querySelector("#herald .mid")!.textContent).toBe("Growth");
    const growth = { points: 12500, objectif: 20000, ratio: 0.625, available: true, rangs: [], journal: [], preferences: [], stage: 1, evolved: false, code: null };
    render(document, { ...base, growth: growth as never });
    expect($("gauge-text").textContent).toBe("12,500 / 20,000 · 62% · Evolution available — say “evolve” to request it");
  });
});

describe("secondary windows in English", () => {
  it("memory", () => {
    document.body.innerHTML = body("memoire.html");
    setLanguage("en");
    renderMemory(document, { faits: [], projets: [], lecons: [], habitudes: [{ id: "h", libelle: "Tests", fois: 1 }, { id: "i", libelle: "Build", fois: 3 }], etat: "curious" } as never,
      { forget: () => {}, forgetAll: () => {} });
    expect($("etat").textContent).toBe("State: curious");
    expect($("faits").textContent).toBe("Nothing yet.");
    expect([...$("habitudes").querySelectorAll(".texte")].map((e) => e.textContent)).toEqual(["Tests — 1 time", "Build — 3 times"]);
    expect($("habitudes").querySelector("button")!.textContent).toBe("Forget");
    $("tout").click();
    expect($("tout").textContent).toBe("Confirm: forget everything?");
  });

  it("suggestions and improvement", () => {
    setLanguage("en");
    document.body.innerHTML = body("suggestions.html");
    renderSuggestions(document, [{ id: "1", titre: "T", detail: "D", etat: "nouvelle" }, { id: "2", titre: "U", detail: "E", etat: "echouee" }] as never,
      { accept: () => {}, refuse: () => {} });
    expect([...document.querySelectorAll(".etat")].map((e) => e.textContent)).toEqual(["new", "failed"]);
    expect([...document.querySelectorAll(".actions button")].map((b) => b.textContent)).toEqual(["Accept", "Refuse"]);
    renderSuggestions(document, [], { accept: () => {}, refuse: () => {} });
    expect($("liste").textContent).toBe("No suggestions yet.");
    document.body.innerHTML = body("amelioration.html");
    renderImprovement(document, { id: "x", titre: "t", resume: "r", diff: "" } as never, { accept() {}, refuse() {}, publish() {}, finish() {} }, "publie");
    expect($("statut").textContent).toBe("Published on GitHub.");
  });

  it("voice log keeps the ignored mark in either language", () => {
    document.body.innerHTML = body("voicelog.html");
    setLanguage("en");
    addEntry(document, { at: 0, text: "hello", understood: "x", outcome: "ignored" } as never);
    addEntry(document, { at: 0, text: "bonjour", understood: "x", outcome: "ignoré" } as never);
    const rows = document.querySelectorAll("#log li");
    expect(rows[0].classList.contains("ignored")).toBe(true);
    expect(rows[1].classList.contains("ignored")).toBe(true);
    expect(rows[0].querySelector(".text")!.textContent).toBe("“hello”");
  });

  it("recovery answers and intro", () => {
    setLanguage("en");
    expect(answerText({ ok: true })).toBe("Key recovered. The Great Sage is restarting…");
    expect(answerText({ ok: false, reason: "phrase", left: 1 })).toBe("Incorrect phrase. 1 more try before a pause.");
    expect(answerText({ ok: false, reason: "phrase", left: 2 })).toBe("Incorrect phrase. 2 more tries before a pause.");
    expect(answerText({ ok: false, reason: "attente", seconds: 30 })).toBe("Too many tries. Try again in 30 s.");
    expect(introFor("?cas=differente")?.title).toBe("Different data key");
    setLanguage("fr");
    expect(answerText({ ok: false, reason: "phrase", left: 1 })).toBe("Phrase incorrecte. Encore 1 essai avant une pause.");
    expect(t("app.name")).toBe("Grand Sage");
  });
});

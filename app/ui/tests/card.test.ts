// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Note } from "../../core/notes.js";
import type { View } from "../../core/types.js";
import { discreet, mountCard, readMs, stepWords } from "../card.js";
import { render } from "../render.js";
import { sceneViewOf } from "../scene/engine.js";
import { bodyMarkup } from "./htmlBody.js";

const HTML = readFileSync(join(import.meta.dirname, "../index.html"), "utf8");
const base: View = { phase: "veille", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
  voiceOnline: true, micOnline: true, celebration: null, growth: null };
const $ = (id: string) => document.getElementById(id)!;
const text = (id: string) => $(id).textContent;
const closedNotes: string[] = [];
let inUse = false;
let card: ReturnType<typeof mountCard>;
const show = (v: View, notes: Note[] = []) => { render(document, v); return card.update(v, notes); };
const done = (fr: string, over: Partial<View> = {}): View => ({ ...base, phase: "annonce", command: "analyse", mode: "analyse", lineId: "s9",
  outcome: { type: "done", mode: "analyse", estimatedCostUsd: 0, summary: { status: "success", jp: "解。", fr, chips: ["42 fichiers", "À revoir : x"] } },
  subtitle: { jp: "解。", fr: `Réponse : ${fr}` }, ...over });
const note = (id: string, fr: string, over: Partial<Note> = {}): Note => ({ id, jp: "x", fr, important: false, at: 0, ...over });

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = bodyMarkup(HTML);
  closedNotes.length = 0;
  inUse = false;
  card = mountCard(document, { stop: () => {}, closeNote: (id) => closedNotes.push(id), changed: () => {}, inUse: () => inUse });
});
afterEach(() => { vi.useRealTimers(); });

describe("which views are discreet", () => {
  it("every request view by default; never the menu, a celebration or the evolution, nor with the big scene chosen", () => {
    for (const phase of ["reflexion", "travail", "confirmation", "annonce", "veille", "ecoute"] as const) expect(discreet({ ...base, phase })).toBe(true);
    expect(discreet({ ...base, phase: "menu" })).toBe(false);
    expect(discreet({ ...base, phase: "annonce", celebration: { kind: "skill", nom: "x" } })).toBe(false);
    expect(discreet({ ...base, phase: "confirmation", confirm: { id: "evolution", kind: "evolution", detail: "", reason: "" } })).toBe(false);
    expect(discreet({ ...base, affichage: "scene" })).toBe(false);
  });
  it("paints no scene, no retry panel and no suggestion herald", () => {
    expect(sceneViewOf({ ...base, phase: "travail" }, false).phase).toBe("veille");
    expect(sceneViewOf(done("42"), false)).toMatchObject({ phase: "veille", announce: false });
    show({ ...base, phase: "travail", command: "x", retry: { attempt: 2, max: 3, stage: "failed" } });
    expect($("retry").dataset.stage).toBe("");
    expect(text("card-step")).toBe("Nouvel essai 2 sur 3");
    show({ ...base, phase: "confirmation", confirm: { id: "sugg:1", kind: "suggestion", detail: "x", reason: "" } });
    expect($("herald").dataset.kind).toBe("");
    expect(text("confirm-text")).toBe("Suggestion : x");
  });
});

describe("the card", () => {
  it("is absent at rest, shows the request and the step in plain words while working", () => {
    show(base);
    expect($("sage").dataset.card).toBe("off");
    show({ ...base, phase: "reflexion", command: "analyse ce projet" });
    expect([text("panel-title"), text("command"), text("card-step")]).toEqual(["考 · Réflexion", "« analyse ce projet »", "Je réfléchis à ta demande…"]);
    show({ ...base, phase: "travail", mode: "analyse", command: "analyse", subtitle: { jp: "了。", fr: "Analyse lancée." }, tools: [{ detail: "Read src/app.ts", denied: false }] });
    expect(text("card-step")).toBe("Je lis src/app.ts");
  });
  it.each([["Bash npm test", "Je lance une commande : npm test"], ['Grep "date"', 'Je cherche "date" dans les fichiers'], ["Glob **/*", "Je parcours les fichiers"],
    ["Edit a.ts", "Je modifie a.ts"], ["TodoWrite", "Je travaille…"], ["toString x", "Je travaille…"]])("says %s as « %s »", (detail, words) => {
    expect(stepWords({ detail, denied: false })).toBe(words);
  });
  it("shows the whole answer as text, with its labels, and keeps it after the phrase for the time to read it", () => {
    const long = "<b>mot</b> ".repeat(200);
    show(done(long));
    show(base);
    expect(text("card-answer")).toBe(long);
    expect($("card-answer").children).toHaveLength(0);
    expect(text("card-chips")).toBe("42 fichiers · À revoir : x");
    expect(text("command")).toBe("« analyse »");
    vi.advanceTimersByTime(readMs(long) - 100);
    expect($("sage").dataset.card).toBe("on");
    vi.advanceTimersByTime(200);
    expect($("sage").dataset.card).toBe("off");
  });
  it("a follow-up phrase or question joins the answer, a new request replaces it at once", () => {
    show(done("42"));
    show({ ...base, phase: "annonce", lineId: "s10", subtitle: { jp: "告。", fr: "Notice : sauvegarde faite." } });
    expect([text("card-answer"), text("card-line")]).toEqual(["42", "sauvegarde faite."]);
    show({ ...base, phase: "confirmation", lineId: "s11", confirm: { id: "sugg:1", kind: "suggestion", detail: "suite", reason: "" } });
    expect([text("card-answer"), text("panel-title")]).toEqual(["42", "問 · Question"]);
    show({ ...base, phase: "reflexion", command: "autre", lineId: "s11" });
    expect([text("card-answer"), text("command")]).toEqual(["", "« autre »"]);
  });
  it("does not go away while in use; closed, the same phrase does not come back", () => {
    show(done("42"));
    show(base);
    inUse = true;
    vi.advanceTimersByTime(120_000);
    expect($("sage").dataset.card).toBe("on");
    inUse = false;
    vi.advanceTimersByTime(3_000);
    expect($("sage").dataset.card).toBe("off");
    show(done("43", { lineId: "s12" }));
    vi.advanceTimersByTime(1000);
    $("card-close").click();
    show(done("43", { lineId: "s12" }));
    expect($("sage").dataset.card).toBe("off");
  });
  it("comes back after a celebration with the full time to read", () => {
    show(done("42"));
    show({ ...base, phase: "annonce", celebration: { kind: "skill", nom: "x" } });
    expect([$("sage").dataset.card, $("sage").dataset.discret]).toEqual(["off", "off"]);
    vi.advanceTimersByTime(60_000);
    show(base);
    expect([$("sage").dataset.card, text("card-answer")]).toEqual(["on", "42"]);
  });
  it("the big scene keeps its buttons on and its own panel", () => {
    show({ ...base, phase: "confirmation", confirm: { id: "q", kind: "action", detail: "d", reason: "r" } });
    show({ ...base, affichage: "scene", phase: "confirmation", confirm: { id: "q", kind: "action", detail: "d", reason: "r" } });
    expect(($("yes") as HTMLButtonElement).disabled).toBe(false);
    expect($("sage").dataset.discret).toBe("off");
  });
});

describe("muted", () => {
  const muted = { output: "ecrit" as const, subtitle: null };
  it("shows the question once: on the card, not in a note", () => {
    const q: View = { ...base, ...muted, phase: "confirmation", command: "corrige", confirm: { id: "c1", kind: "action", detail: "Edit a.ts", reason: "modification" } };
    const left = show(q, [note("c1", "…", { important: true, confirm: { kind: "action", allowAll: true } }), note("n5", "autre")]);
    expect(left.map((n) => n.id)).toEqual(["n5"]);
    expect(text("confirm-text")).toBe("modification — Edit a.ts");
    // the evolution has no card: its note stays
    expect(show({ ...q, confirm: { id: "evolution", kind: "evolution", detail: "", reason: "" } }, [note("evolution", "…", { confirm: { kind: "evolution", allowAll: false } })])).toHaveLength(1);
  });
  it("takes the answer from its note, and a failure waits for the user", () => {
    const left = show(done("42", muted), [note("s9", "Réussi à la 2e tentative. 42")]);
    expect([left, closedNotes, text("card-answer")]).toEqual([[], ["s9"], "Réussi à la 2e tentative. 42"]);
    show(done("42", muted)); // the note is gone, its text stays
    expect(text("card-answer")).toBe("Réussi à la 2e tentative. 42");
    show(done("", { ...muted, lineId: "s20", outcome: { type: "failed", reason: "réseau coupé" } }));
    show({ ...base, output: "ecrit" });
    vi.advanceTimersByTime(3_600_000);
    expect([text("card-answer"), text("panel-title")]).toEqual(["réseau coupé", "失敗 · Échec"]);
  });
  it("independent messages stay notes: they pile up instead of replacing each other on the card", () => {
    const left = show({ ...base, ...muted, phase: "annonce", lineId: "s3" }, [note("s2", "un"), note("s3", "deux")]);
    expect([left.length, $("sage").dataset.card]).toEqual([2, "off"]);
    expect(closedNotes).toEqual([]);
  });
  it("a note that is not the phrase of this screen stays a note", () => {
    expect(show({ ...base, ...muted, phase: "travail", command: "x", lineId: "s1" }, [note("menu-video", "…")])).toHaveLength(1);
  });
});

describe("bold and code of an answer", () => {
  it("are drawn on the card and the subtitle, as text and never as HTML", () => {
    show(done("**Analyste** puis `npm test` <img src=x onerror=1>"));
    for (const id of ["card-answer", "sub-fr"]) {
      expect($(id).querySelector("strong")!.textContent).toBe("Analyste");
      expect($(id).querySelector("code")!.textContent).toBe("npm test");
      expect($(id).querySelector("img")).toBeNull();
      expect(text(id)).toContain("Analyste puis npm test <img src=x onerror=1>");
    }
  });
  it("a refresh keeps the same nodes (selection)", () => {
    show(done("**Analyste**"));
    const node = $("card-answer").firstChild;
    show(done("**Analyste**"));
    expect($("card-answer").firstChild).toBe(node);
  });
  it("a question shows its command exactly as it is", () => {
    const command = "rm **a** `b`";
    show({ ...base, phase: "confirmation", command: "x", confirm: { id: "c1", kind: "action", detail: command, reason: "" }, subtitle: { jp: "問。", fr: command } });
    expect(text("confirm-text")).toBe(command);
    expect(text("sub-fr")).toBe(command);
  });
});

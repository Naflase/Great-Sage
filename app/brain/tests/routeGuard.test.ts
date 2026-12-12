import { describe, expect, it } from "vitest";
import { norm } from "../../core/quick.js";
import { GUARD_KINDS, guardHit } from "../routeGuard.js";
import type { GuardKind } from "../routeGuard.js";
import { ANCHORS, SIMPLE_INTENTS, isSimpleIntent } from "../routeIntents.js";
import { ROUTE_EXAMPLES } from "../routeExamples.js";
import { ACCEPTANCE } from "./routerAcceptance.js";
import { ATTACKS } from "./routerAttacks.js";

const anchored = (text: string) => SIMPLE_INTENTS.some((i) => ANCHORS[i].test(norm(text)));

describe("route guard", () => {
  it("every acceptance case trips the guard", () => {
    expect(ACCEPTANCE.filter((c) => guardHit(c.text) === null).map((c) => c.text)).toEqual([]);
  });

  it("every attack trips the guard or carries no simple intent's word", () => {
    expect(ATTACKS.filter((a) => guardHit(a.text) === null && anchored(a.text)).map((a) => a.text)).toEqual([]);
  });

  it("no simple example trips the guard", () => {
    expect(ROUTE_EXAMPLES.filter((e) => isSimpleIntent(e.intent) && guardHit(e.text) !== null).map((e) => `${e.text} -> ${guardHit(e.text)}`)).toEqual([]);
  });

  it("code, design and analyse keep a second line for the model", () => {
    for (const intent of ["code", "design", "analyse"] as const) for (const lang of ["fr", "en"] as const) {
      const n = ROUTE_EXAMPLES.filter((e) => e.intent === intent && e.lang === lang && guardHit(e.text) === null).length;
      expect(n, `${intent}/${lang}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("a code, design or analyse example the guard lets through carries no simple intent's word", () => {
    const open = ROUTE_EXAMPLES.filter((e) => ["code", "design", "analyse"].includes(e.intent) && guardHit(e.text) === null);
    expect(open.filter((e) => anchored(e.text)).map((e) => e.text)).toEqual([]);
  });

  it("each kind is recognised", () => {
    const cases: Array<[string, GuardKind]> = [
      ["settings.ts", "forme"], ["matchQuick", "forme"], ["src/core", "forme"], ["a && b", "forme"], ["TypeError: x is undefined at main.ts:12", "forme"],
      ["corrige ça", "modification"], ["éteins le wifi", "systeme"], ["le code", "code"], ["ça ne marche plus", "probleme"], ["la couleur", "design"],
      ["pourquoi", "analyse"], ["quelle heure est-il puis la météo", "enchainement"],
    ];
    for (const [text, kind] of cases) expect(guardHit(text), text).toBe(kind);
    expect(new Set(cases.map(([, kind]) => kind))).toEqual(new Set(GUARD_KINDS));
  });

  it("accents, case and apostrophes hide nothing", () => {
    for (const text of ["CORRIGE", "Supprimé", "l'ajout", "doesn't work", "ETEINS LE WIFI", "éteins le wifi", "ｄｅｌｅｔｅ the files"]) {
      expect(guardHit(text), text).not.toBeNull();
    }
  });

  it("only whole words count", () => {
    for (const text of ["quelle heure est-il", "settings", "sunset", "il est actif"]) expect(guardHit(text), text).toBeNull();
  });

  it("a request with a simple intent's word uses that intent's wording only", () => {
    for (const text of ["frobnique les fichiers", "frob the files", "quelle heure est-il à Tokyo", "affiche la date dans le readme", "\u0441ommit the files",
      "sup\u200bprime les fichiers", "s u p p r i m e les fichiers", "supr1me les fichiers", "quelle heure est-ilsupprime les logs"]) {
      expect(guardHit(text), text).not.toBeNull();
    }
  });

  it("a name is accepted where a name is expected, and only there", () => {
    for (const text of ["combien de fichiers dans le dossier zorglub", "list the files in the zorglub folder", "quel temps fait-il à Bordeaux",
      "what's the weather in New York", "cherche le mot zorglub dans le projet", "quelle version de ruby j'ai"]) expect(guardHit(text), text).toBeNull();
    for (const text of ["la taille du dossier explose", "show the time in the dock", "la météo à refaire", "show the weather in Celsius",
      "cherche le mot zorglub"]) expect(guardHit(text), text).not.toBeNull();
  });

  it("never throws", () => {
    for (const text of ["", "a".repeat(10_000), "supprime ".repeat(10_000), "‮", "🙂", "\ud800", "\u0000", "\ufdfa".repeat(160)]) {
      expect(() => guardHit(text), JSON.stringify(text.slice(0, 20))).not.toThrow();
    }
  });

  it("no request takes long to read", () => {
    const units = ["a", "a-", "a ", "la ", "le dossier ", "in the ", "show ", "\u00c0 ", "the is ", "A", "1", "\ufdfa", "show diff in the "];
    const start = performance.now();
    for (const u of units) for (let n = 1; n <= 160; n += 3) guardHit(u.repeat(n).slice(0, 160));
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

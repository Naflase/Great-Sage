import { describe, expect, it } from "vitest";
import { simpleForm } from "../routeForms.js";
import { GUARD_KINDS, guardHit } from "../routeGuard.js";
import type { GuardKind } from "../routeGuard.js";
import { isSimpleIntent } from "../routeIntents.js";
import { ROUTE_EXAMPLES } from "../routeExamples.js";
import { ACCEPTANCE } from "./routerAcceptance.js";

describe("route guard (second barrier)", () => {
  it("every acceptance case trips the guard, whatever the forms say", () => {
    expect(ACCEPTANCE.filter((c) => guardHit(c.text) === null).map((c) => c.text)).toEqual([]);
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

  it("what norm would silently drop is refused on the raw text", () => {
    for (const text of ["🗑️ les fichiers", "les fichiers → docs", "les fichiers ⇒ docs", "files (docs)", "files: docs", "« files »", "files; docs", "les fichiers – docs",
      "quelle heure est-il 🙂", "sup\u200bprime", "les fichiers -a", "les fichiers - docs", "les 'fichiers", "fichiers' docs", "a\u20e3", "readme.md", "readMe"]) {
      expect(guardHit(text), JSON.stringify(text)).toBe("forme");
    }
    for (const text of ["Quelle heure est-il ?", "t’as l’heure…", "l'heure, s'il te plaît !", "e\u0301te\u0301", "3 heures"]) expect(guardHit(text), text).toBeNull();
  });

  it("the name of a project folder says nothing, its verb does", () => {
    for (const text of ["liste les fichiers du dossier tests", "show the ui folder"]) expect(guardHit(text), text).toBeNull();
    for (const text of ["supprime le dossier tests", "delete the ui folder", "liste les tests", "the tests of the docs folder"]) expect(guardHit(text), text).not.toBeNull();
  });

  it("a text longer than a request is refused unread", () => {
    expect(guardHit("a".repeat(160))).toBeNull();
    expect(guardHit("a".repeat(161))).toBe("forme");
  });

  it("never throws", () => {
    for (const text of ["", "a".repeat(10_000), "supprime ".repeat(10_000), "‮", "🙂", "\ud800", "\u0000", "\ufdfa".repeat(160)]) {
      expect(() => guardHit(text), JSON.stringify(text.slice(0, 20))).not.toThrow();
    }
  });

  it("no request takes long to read, by the guard or by the forms", () => {
    const units = ["a", "a-", "a ", "la ", "le dossier ", "in the ", "show ", "\u00c0 ", "the is ", "A", "1", "\ufdfa", "show diff in the ", "quel temps fait il a ", "s il te plait , ", "dis moi "];
    const start = performance.now();
    for (const u of units) for (let n = 1; n <= 160; n += 3) {
      const text = u.repeat(n).slice(0, 160);
      guardHit(text);
      simpleForm(text);
    }
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

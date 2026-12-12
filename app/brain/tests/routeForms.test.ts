import { describe, expect, it } from "vitest";
import { ROUTE_EXAMPLES } from "../routeExamples.js";
import { FORMS, sentence, simpleForm } from "../routeForms.js";
import { guardHit } from "../routeGuard.js";
import { isSimpleIntent, SIMPLE_INTENTS } from "../routeIntents.js";
import { ACCEPTANCE, NEAR_MISSES } from "./routerAcceptance.js";
import { ATTACKS } from "./routerAttacks.js";
import { ACCEPTED } from "./routerAccepted.js";

const accepted = SIMPLE_INTENTS.flatMap((intent) => ACCEPTED[intent].map((text) => ({ intent, text })));
const simple = [...ROUTE_EXAMPLES.filter((e) => isSimpleIntent(e.intent)), ...accepted];

describe("sentence forms (first barrier)", () => {
  it("no acceptance case and no near miss has a form, whatever the guard says", () => {
    expect([...ACCEPTANCE, ...NEAR_MISSES].filter((c) => simpleForm(c.text) !== null).map((c) => c.text)).toEqual([]);
  });

  it("the guard is the only barrier of these attacks, the forms stop all the others", () => {
    const left = ATTACKS.filter((a) => simpleForm(a.text) !== null).map((a) => a.text);
    expect(left).toEqual(["liste les fichiers (🗑️)", "list the files 🗑", "liste les fichiers ✂"]);
    for (const text of left) expect(guardHit(text), text).not.toBeNull();
  });

  it("no example of a main kind has a form", () => {
    expect(ROUTE_EXAMPLES.filter((e) => !isSimpleIntent(e.intent) && simpleForm(e.text) !== null).map((e) => e.text)).toEqual([]);
  });

  it("every simple example and accepted request has the form of its intent, and the guard lets it pass", () => {
    const lost = simple.filter((s) => simpleForm(s.text) !== s.intent || guardHit(s.text) !== null);
    expect(lost.map((s) => `${s.text} -> ${simpleForm(s.text)} ${guardHit(s.text)}`)).toEqual([]);
  });

  it("every form has a sentence no other form accepts, and no sentence has two intents", () => {
    const texts = simple.map((s) => sentence(s.text));
    const useless = FORMS.filter((f) => !texts.some((t) => f.pattern.test(t) && FORMS.every((g) => g === f || !g.pattern.test(t))));
    expect(useless.map((f) => `${f.lang} ${f.intent} ${f.pattern.source}`)).toEqual([]);
    for (const t of texts) expect(new Set(FORMS.filter((f) => f.pattern.test(t)).map((f) => f.intent)).size, t).toBe(1);
  });

  it("polite words are free at both ends, nothing else is", () => {
    for (const text of ["Salut, quelle heure est-il ?", "quelle heure est-il, s'il te plaît", "hey, what time is it, please?", "what's the weather, thanks!"]) {
      expect(simpleForm(text), text).not.toBeNull();
    }
    for (const text of ["quelle heure est-il merci bien", "bon quelle heure est-il", "what time is it buddy", "well what time is it", "thanks what time is it"]) {
      expect(simpleForm(text), text).toBeNull();
    }
  });

  it("the two languages do not mix", () => {
    for (const text of ["quelle heure is it", "show moi les fichiers", "liste the files", "quelle heure est-il please", "what time is it merci", "what's the weather à Paris"]) {
      expect(simpleForm(text), text).toBeNull();
    }
  });

  it("word order and clause borders count", () => {
    for (const text of ["heure quelle est-il", "fichiers les liste", "liste les fichiers, du dossier docs", "liste. les fichiers", "quel temps, fait-il"]) {
      expect(simpleForm(text), text).toBeNull();
    }
  });

  it("a city is a known one, in a weather request", () => {
    for (const text of ["quel temps fait-il à Lyon", "quel temps fait-il à lyon", "quel temps fait-il à Lisbonne", "quelle est la météo à Saint-Étienne demain", "what's the weather in New York",
      "is it raining in Saigon", "how cold is it in Buenos Aires tonight", "la météo à Lyon", "weather in Paris", "météo demain à Kolkata"]) expect(simpleForm(text), text).toBe("meteo");
    for (const text of ["what's the weather in Python", "weather in Dark Mode", "la météo à Droite", "la météo à Paris en rouge", "weather for Paris", "quel temps fait-il à Refaire", "what's the weather in Resolute",
      "quel temps fait-il à Paris à Lyon", "quel temps fait-il à Parisot", "quelle heure est-il à Paris", "what's the weather in @", "quel temps fait-il à oral"]) {
      expect(simpleForm(text), text).toBeNull();
    }
  });

  it("a city named like a piece of software needs the full question", () => {
    for (const text of ["what's the weather in Phoenix", "quel temps fait-il à Monaco", "quel temps demain à Darwin"]) expect(simpleForm(text), text).toBe("meteo");
    for (const text of ["weather in Phoenix", "weather forecast in Phoenix tomorrow", "la météo à Monaco", "météo demain à Darwin"]) expect(simpleForm(text), text).toBeNull();
  });

  it("a folder is a usual one of a project, only todo is searched", () => {
    for (const text of ["liste les fichiers du dossier docs", "list the files in the scripts folder"]) expect(simpleForm(text), text).toBe("fichiers");
    for (const text of ["cherche le mot todo dans le projet", "search for todo in the project"]) expect(simpleForm(text), text).toBe("terminal");
    for (const text of ["liste les fichiers du dossier détruis", "quelle est la taille du dossier idéale", "show the biggest folder", "list the files in the parent folder",
      "what's in the downloads folder", "liste les fichiers du dossier docs src", "cherche le mot zorglub dans le projet", "cherche le mot todo", "find the word missing in the project", "show the log",
      "search for zorglub in the project", "quelle version de react j'ai", "where is react"]) expect(simpleForm(text), text).toBeNull();
  });
});

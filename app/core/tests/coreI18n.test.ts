import { afterEach, describe, expect, it } from "vitest";
import { formatCount, setLanguage, t, type MessageKey } from "../i18n.js";
import { progressLine, MEMORISED, ALREADY_KNOWN } from "../growthLines.js";
import { REPEAT, timeLine, outcomeLine, labelled } from "../lines.js";
import { duree } from "../languages.js";
import { commandText, describeEntry, forgetInJournal, EMPTY_JOURNAL, localSummary, type JournalEntry } from "../journal.js";
import { EMPTY_GROWTH, growthView } from "../growth.js";
import { INITIAL, reduce, toView } from "../state.js";
import { detectFailures } from "../detectors.js";
import { BIRTH_SKILLS } from "../onboarding.js";
import { CONFIRMATION_LABELS, MENU_QUESTION } from "../menu.js";
import { THEME_LABELS } from "../themes.js";
import { SPEED_CHOICES } from "../voiceFeel.js";
import { EVOLUTION_STEPS } from "../evolutionSteps.js";
import { MOOD_LABELS } from "../persona.js";
import { skillById } from "../catalogue.js";
import { howToObtain } from "../skillKnowledge.js";
import { acquisitionLine } from "../growthLines.js";
import { codeFallback } from "../languageSkills.js";
import { remarkLine } from "../remarks.js";

afterEach(() => setLanguage("fr"));
const areas: Record<string, Array<[MessageKey, Record<string, string | number>, string]>> = {
  detectors: [["detectors.variantTitle", { variante: "wise one" }, "Add “wise one” as a variant of my name"], ["detectors.failures", { count: 3, days: 2 }, "Failed 3 times over 2 days."]],
  voiceLog: [["voiceLog.wake", {}, "wake ✓"], ["voiceLog.command", { command: "open" }, "command: open"]],
  skillKnowledge: [["skillKnowledge.owned", { name: "Analysis" }, "I already own Analysis."], ["skillKnowledge.unknown", {}, "I don't know any skill by that name."]],
  onboarding: [["onboarding.birth.flashName", {}, "Lightning Awakening"], ["onboarding.birth.voiceName", {}, "Chosen Voice"]],
  menu: [["menu.voiceQuestion", {}, "Which voice setting?"], ["menu.confirmAlways", {}, "Always ask"]],
  nameCall: [["nameCall.wake", { name: "Aki" }, "I'm listening, Aki."]],
  themes: [["themes.default", {}, "Default"], ["themes.dusk", {}, "Dusk"]],
  journalStore: [["journalStore.locked", { file: "data.json" }, "Journal locked: data.json cannot be decrypted (incorrect key or modified file); it will be left as is and nothing will be saved to it."], ["journalStore.setAside", { file: "old.json" }, "Unreadable journal, set aside in old.json."]],
  memoryStore: [["memoryStore.locked", { file: "data.json" }, "Memory locked: data.json cannot be decrypted (incorrect key or modified file); it will be left as is and nothing will be saved to it."], ["memoryStore.setAside", { file: "old.json" }, "Unreadable memory, set aside in old.json."]],
  suggestionsStore: [["suggestionsStore.locked", { file: "data.json" }, "Suggestions locked: data.json cannot be decrypted (incorrect key or modified file); it will be left as is and nothing will be saved to it."], ["suggestionsStore.setAside", { file: "old.json" }, "Unreadable suggestions, set aside in old.json."]],
  workStore: [["workStore.locked", { file: "data.json" }, "Work time locked: data.json cannot be decrypted (incorrect key or modified file); it will be left as is and nothing will be saved to it."], ["workStore.setAside", { file: "old.json" }, "Unreadable work time, set aside in old.json."]],
  identityStore: [["identityStore.locked", { file: "data.json" }, "Identity locked: data.json cannot be decrypted (incorrect key or modified file); it will be left as is and nothing will be saved to it."], ["identityStore.setAside", { file: "old.json" }, "Unreadable identity, set aside in old.json."]],
  growthStore: [["growthStore.setAside", { file: "old.json" }, "Unreadable progress, set aside in old.json."]],
  onboardingStore: [["onboardingStore.setAside", { file: "old.json" }, "Unreadable intro, set aside in old.json."]],
  dataKey: [["dataKey.wrongPhrase", {}, "incorrect recovery phrase"], ["dataKey.keyLength", {}, "the data key must be 32 bytes"]],
  secureFile: [["secureFile.missingKey", { name: "data.json" }, "data.json is encrypted, but the data key is unavailable"], ["secureFile.refused", { name: "data.json" }, "data.json cannot be decrypted: incorrect key or modified file"]],
  journal: [["journal.nothingNotable", { period: "today" }, "I haven't experienced anything notable today."], ["journal.describe", { time: "9:05 AM", what: "task", text: "open" }, "9:05 AM task: “open”"]],
  orchestrator: [["orchestrator.noImprovement", {}, "Nothing to improve: all items are checked off."], ["orchestrator.themeChanged", { theme: "Dawn" }, "Theme: Dawn."]],
  state: [["state.reloadReason", { name: "Great Sage" }, "Reload Great Sage"], ["state.apiKeyWarning", {}, "Warning: Claude Code uses a paid API key, not your subscription."]],
  evolutionSteps: [["evolutionSteps.question", { name: "Great Sage" }, "I can evolve. Would you like me to request Great Sage's evolution?"], ["evolutionSteps.failed", {}, "Failure."]],
  voiceFeel: [["voiceFeel.slow", {}, "Slow"], ["voiceFeel.normal", {}, "Normal"]],
  persona: [["persona.concerned", {}, "concerned"], ["persona.rest", {}, "at rest"]],
  emergent: [["emergent.zoneName", { folder: "core" }, "Specialist in core"], ["emergent.resistanceAdvice", { tool: "tsc" }, "Errors from tsc keep recurring here: I check with tsc before saying I'm done."]],
  growthView: [["growth.futureEffect", { text: "Bonus" }, "Bonus — effect coming soon"], ["growth.codeEffect", { reminder: "", level: 2 }, "targeted memory · level 2"]],
  languageSkills: [["languageSkills.practice", { language: "Python" }, "Practice in Python"], ["languageSkills.master", { language: "Python" }, "Master of Python"]],
  ranks: [["ranks.resistances", {}, "Resistances and Nullifications"], ["ranks.heraldSkill", {}, "Skill acquired"]],
  habits: [["habits.morning", {}, "in the morning"], ["habits.weekdays", {}, "on weekdays"]],
  quick: [["quick.open", { name: "YouTube" }, "Understood. Opening YouTube."]],
  privateFiles: [["privateFiles.refuse", {}, "private app file: the Sage neither reads nor writes it"], ["privateFiles.narrowSearch", {}, "this search would scan a private app file: restrict it to a subfolder or file type"]],
  retry: [["retry.line", { attempt: 2, max: 3 }, "Failure — retry (2/3)"]],
  beatSignals: [["beatSignals.work", { folder: "core", period: "in the morning" }, "work in core/ in the morning"]],
  growth: [["growth.line.progress", { points: 12000, objectif: 20000, pct: 60 }, "Growth: 12,000 / 20,000 (60%)."],
    ["growth.line.memorised", { texte: "tea" }, "Understood. I'll remember: “tea”."]],
  lines: [["lines.repeat", {}, "Could you repeat that?"], ["lines.confirmSuggestion", { detail: "test" }, "Suggestion: test"]],
  remarks: [["remarks.failuresCold", { n: 3 }, "This request has failed 3 times."],
    ["remarks.returnCold", { n: 4 }, "First task in 4 days."]],
};
for (const [area, rows] of Object.entries(areas)) describe(`${area} English messages`, () => {
  it.each(rows)("%s", (key, params, expected) => {
    setLanguage("en");
    expect(t(key, params)).toBe(expected);
  });
});
it("subtitles and imported constants follow language changes, preserving Japanese", () => {
  expect(ALREADY_KNOWN.fr).toBe("Je le savais déjà.");
  setLanguage("en");
  expect(ALREADY_KNOWN.fr).toBe("I already knew that.");
  expect(REPEAT.fr).toBe("Could you repeat that?");
  expect(REPEAT.jp).toBe("問。もう一度お願いします。");
  expect(MEMORISED("tea").fr).toBe("Understood. I'll remember: “tea”.");
  expect(progressLine({ points: 12000, objectif: 20000, ratio: 0.6 }).fr).toBe("Growth: 12,000 / 20,000 (60%).");
  expect(remarkLine("echecs", "froid", 3).fr).toBe("This request has failed 3 times.");
  expect(timeLine(new Date(2026, 9, 11, 9, 5)).fr).toBe("It is 9:05 AM.");
  setLanguage("fr");
  expect(REPEAT.fr).toBe("Pouvez-vous répéter ?");
});

it.each([
  ["fr", 1200, "1200"], ["en", 1200, "1,200"],
] as const)("formats legacy counts in %s without changing French spacing", (lang, count, expected) => {
  setLanguage(lang);
  expect(formatCount(count)).toBe(expected);
});
it.each([
  ["fr", 12000, "3 h 20"], ["en", 12000, "3 hr 20 min"],
  ["fr", 37200, "10 h"], ["en", 37200, "10 hr 20 min"],
  ["fr", 59, "0 min"], ["en", 59, "0 min"],
] as const)("formats code durations in %s", (lang, seconds, expected) => {
  setLanguage(lang);
  expect(duree(seconds)).toBe(expected);
});
it("keeps legacy French milestones and uses English count separators", () => {
  expect(remarkLine("cap", "froid", 1000).fr).toBe("1000ᵉ tâche accomplie.");
  setLanguage("en");
  expect(remarkLine("cap", "froid", 1000).fr).toBe("Task number 1,000 completed.");
});
it.each([[0, "0 tasks"], [1, "1 task"], [2, "2 tasks"]] as const)("narrates %s tasks with English plurals", (count, expected) => {
  setLanguage("en");
  const entries: JournalEntry[] = Array.from({ length: count }, () => ({ date: "2026-10-11T09:05:00Z", type: "tache", texte: "work", issue: "reussie" }));
  entries.push({ date: "2026-10-11T09:05:00Z", type: "appris", texte: "tea" });
  expect(localSummary(entries, "aujourdhui").fr).toBe(`Today: ${expected}, I've learned 1 thing.`);
});
it.each([[1, "Stopped. 1 action already performed."], [2, "Stopped. 2 actions already performed."]] as const)("announces %s stopped actions with English plurals", (actions, expected) => {
  setLanguage("en");
  expect(outcomeLine({ type: "stopped" }, actions).fr).toBe(expected);
});

it("labels an English subtitle once", () => {
  setLanguage("en");
  const line = labelled(REPEAT);
  expect(line.fr).toBe("Question: Could you repeat that?");
  expect(labelled(line)).toEqual(line);
});
it("keeps journal redaction markers stable and translates them when displayed", () => {
  setLanguage("en");
  expect(commandText("password 12345678")).toBe("(commande masquée)");
  const journal = forgetInJournal({ ...EMPTY_JOURNAL, entries: [{ date: "2026-10-11T09:05:00Z", type: "appris", texte: "tea" }] }, "tout");
  expect(journal.entries[0].texte).toBe("(oublié)");
  expect(describeEntry(journal.entries[0])).toContain("(forgotten)");
  const entries: JournalEntry[] = ["2026-10-10T09:05:00Z", "2026-10-10T10:05:00Z", "2026-10-11T09:05:00Z"].map(date => ({ date, type: "tache", texte: "(commande masquée)", issue: "echouee" }));
  expect(detectFailures({ ...EMPTY_JOURNAL, entries }, new Date("2026-10-11T12:00:00Z"))).toEqual([]);
});
it("translates displayed growth sources without changing stored event names", () => {
  const journal = ["préférence", "leçon", "temps de code", "compétence Unknown"].map(source => ({ source, points: 20, date: "2026-10-11" }));
  const data = { ...EMPTY_GROWTH, journal };
  expect(growthView(data, 10000).journal.map(j => j.source)).toEqual(journal.map(j => j.source).reverse());
  setLanguage("en");
  expect(growthView(data, 10000).journal.map(j => j.source)).toEqual(["skill Unknown", "code time", "lesson", "preference"]);
  expect(data.journal).toEqual(journal);
});

it("refreshes an existing credential warning after a language switch", () => {
  const { state } = reduce(INITIAL, { type: "brain", event: { type: "session", apiKeySource: "ANTHROPIC_API_KEY" } });
  expect(toView(state, null, true, true).warning).toBe("Attention : Claude Code utilise une clé API (facturée), pas ton abonnement.");
  setLanguage("en");
  expect(toView(state, null, true, true).warning).toBe("Warning: Claude Code uses a paid API key, not your subscription.");
});

it("reads menu, birth skill, theme, mood and evolution constants in the active language", () => {
  setLanguage("en");
  expect(MENU_QUESTION.fr).toBe("What would you like to open?");
  expect(CONFIRMATION_LABELS.toujours).toBe("Always ask");
  expect(BIRTH_SKILLS.aube.nom).toBe("Born at Dawn");
  expect(BIRTH_SKILLS.aube.kanji).toBe("暁生");
  expect(THEME_LABELS.crepuscule).toBe("Dusk");
  expect(SPEED_CHOICES[0].label).toBe("Slow");
  expect(MOOD_LABELS.preoccupe).toBe("concerned");
  expect(MOOD_LABELS.curieux).toBe("curious");
  expect(MOOD_LABELS.satisfait).toBe("satisfied");
  expect(EVOLUTION_STEPS.at(-1)?.line?.fr).toContain("“Great Sage”");
  setLanguage("fr");
  expect(MENU_QUESTION.fr).toBe("Que veux-tu ouvrir ?");
  expect(BIRTH_SKILLS.aube.nom).toBe("Né de l'aube");
  expect(THEME_LABELS.crepuscule).toBe("Crépuscule");
  expect(SPEED_CHOICES[0].label).toBe("Lente");
});
it("uses the localized product name in growth cards and skill answers", () => {
  setLanguage("en");
  const data = { ...EMPTY_GROWTH, competences: [{ id: "grand-sage", date: "2026-10-11" }] };
  expect(growthView(data, 10000).rangs.flatMap(r => r.skills).find(s => s.id === "grand-sage")?.nom).toBe("Great Sage");
  expect(howToObtain(skillById.get("grand-sage")!, data).fr).toBe("I already own Great Sage.");
  expect(acquisitionLine({ id: "grand-sage", nom: "大賢者 · Grand Sage", rang: "unique", motif: "acquisition", aVenir: false }).fr).toBe("Skill acquired: Great Sage.");
});

it("translates partially forgotten journal entries only at display time", () => {
  const journal = forgetInJournal({ ...EMPTY_JOURNAL, entries: [{ date: "2026-10-11T09:05:00Z", type: "appris", texte: "tea ; coffee" }] }, ["tea"]);
  expect(journal.entries[0].texte).toBe("(oublié) ; coffee");
  expect(describeEntry(journal.entries[0])).toContain("(oublié) ; coffee");
  setLanguage("en");
  expect(describeEntry(journal.entries[0])).toContain("(forgotten) ; coffee");
  expect(journal.entries[0].texte).toBe("(oublié) ; coffee");
});
it("translates the missing language fallback", () => {
  const request = { kind: "code-evolution", id: "missing", niveau: 1, lignes: [], consigne: "" } as const;
  expect(codeFallback({ ...request, lignes: [] }, EMPTY_GROWTH).nom).toBe("Maître en langage");
  setLanguage("en");
  expect(codeFallback({ ...request, lignes: [] }, EMPTY_GROWTH).nom).toBe("Master of language");
});

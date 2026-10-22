import { afterEach, describe, expect, it } from "vitest";
import {
  createT, formatDate, formatDuration, formatNumber, getLanguage, interpolate, isLanguage, isLanguageSetting, languageOf,
  localeOf, MESSAGES, plural, setLanguage, t, translate,
} from "../i18n.js";
import { en } from "../locales/en.js";
import { fr } from "../locales/fr.js";
import { fmt } from "../numbers.js";

afterEach(() => { setLanguage("fr"); });

const paramsOf = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("dictionaries", () => {
  it("en has exactly the keys of fr", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
  });

  it("every message names the same {params} in both languages", () => {
    for (const key of Object.keys(fr) as Array<keyof typeof fr>) {
      expect(paramsOf(en[key]), key).toEqual(paramsOf(fr[key]));
    }
  });

  it("no message is empty, and keys are stable dotted names", () => {
    for (const dict of [fr, en]) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value.trim(), key).not.toBe("");
        expect(key).toMatch(/^[a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9]+)+$/);
      }
    }
  });

  it("the character's name follows the language: Grand Sage / Great Sage", () => {
    expect(fr["app.name"]).toBe("Grand Sage");
    expect(en["app.name"]).toBe("Great Sage");
    // the English naming rule: never « Grand Sage » in an English message
    for (const [key, value] of Object.entries(en)) expect(value, key).not.toMatch(/Grand Sage/);
  });

  it("MESSAGES maps each language to its dictionary", () => {
    expect(MESSAGES.fr).toBe(fr);
    expect(MESSAGES.en).toBe(en);
  });
});

describe("languageOf", () => {
  it.each([
    ["auto", "en-US", "en"], ["auto", "en", "en"], ["auto", "en_GB", "en"], ["auto", "EN-au", "en"],
    ["auto", "fr-FR", "fr"], ["auto", "fr", "fr"], ["auto", "de-DE", "fr"], ["auto", "ja", "fr"],
    ["auto", "eng", "en"], ["auto", "", "fr"], ["auto", undefined, "fr"],
    ["fr", "en-US", "fr"], ["en", "fr-FR", "en"], ["en", undefined, "en"], ["fr", undefined, "fr"],
  ] as const)("%s with a %s system → %s", (setting, locale, expected) => {
    expect(languageOf(setting, locale)).toBe(expected);
  });

  it("an unknown setting counts as auto", () => {
    expect(languageOf("de" as never, "en-US")).toBe("en");
    expect(languageOf(undefined as never, "fr-FR")).toBe("fr");
  });

  it("type guards", () => {
    expect(isLanguage("fr")).toBe(true);
    expect(isLanguage("en")).toBe(true);
    expect(isLanguage("auto")).toBe(false);
    expect(isLanguage("EN")).toBe(false);
    expect(isLanguage(1)).toBe(false);
    expect(isLanguageSetting("auto")).toBe(true);
    expect(isLanguageSetting("fr")).toBe(true);
    expect(isLanguageSetting("de")).toBe(false);
    expect(isLanguageSetting(null)).toBe(false);
  });
});

describe("t / translate", () => {
  it("French by default, English once chosen", () => {
    expect(getLanguage()).toBe("fr");
    expect(t("app.name")).toBe("Grand Sage");
    setLanguage("en");
    expect(getLanguage()).toBe("en");
    expect(t("app.name")).toBe("Great Sage");
    expect(t("menu.language")).toBe("Language");
  });

  it("setLanguage ignores anything but fr / en", () => {
    setLanguage("en");
    setLanguage("de" as never);
    expect(getLanguage()).toBe("en");
  });

  it("translate reads one language whatever the active one", () => {
    expect(translate("en", "menu.language")).toBe("Language");
    expect(translate("fr", "menu.language")).toBe("Langue");
  });

  it("an unknown key falls back to the key itself", () => {
    expect(t("nope.missing" as never)).toBe("nope.missing");
  });

  it("createT binds a dictionary", () => {
    const tt = createT({ "a.b": "Bonjour {nom}", "a.c": "x" });
    expect(tt("a.b", { nom: "Aki" })).toBe("Bonjour Aki");
    expect(tt("a.c")).toBe("x");
  });
});

describe("interpolate", () => {
  it("replaces named params, keeps unknown ones visible", () => {
    expect(interpolate("{a} et {b}", { a: "1", b: "deux" })).toBe("1 et deux");
    expect(interpolate("{a} et {b}", { a: "1" })).toBe("1 et {b}");
    expect(interpolate("rien", { a: "1" })).toBe("rien");
  });

  it("formats numbers with the active locale, never re-reads a param as a template", () => {
    expect(interpolate("{n} points", { n: 12500 })).toBe("12 500 points");
    expect(interpolate("{n} points", { n: 12500 }, "en")).toBe("12,500 points");
    expect(interpolate("{a}{b}", { a: "{b}", b: "x" })).toBe("{b}x");
  });
});

describe("plural", () => {
  const forms = { one: "{n} échec", other: "{n} échecs" };
  it("French: 0 and 1 are singular", () => {
    expect(plural(0, forms)).toBe("0 échec");
    expect(plural(1, forms)).toBe("1 échec");
    expect(plural(2, forms)).toBe("2 échecs");
    expect(plural(1500, forms)).toBe("1 500 échecs");
  });

  it("English: only 1 is singular", () => {
    const enForms = { one: "{n} failure", other: "{n} failures" };
    expect(plural(0, enForms, "en")).toBe("0 failures");
    expect(plural(1, enForms, "en")).toBe("1 failure");
    expect(plural(3, enForms, "en")).toBe("3 failures");
    setLanguage("en");
    expect(plural(1500, enForms)).toBe("1,500 failures");
  });
});

describe("Intl formatting", () => {
  it("locales", () => {
    expect(localeOf("fr")).toBe("fr-FR");
    expect(localeOf("en")).toBe("en-US");
  });

  it("numbers: French with plain spaces, English with commas", () => {
    expect(formatNumber(12500)).toBe("12 500");
    expect(formatNumber(1234567.5)).toBe("1 234 567,5");
    expect(formatNumber(12500, "en")).toBe("12,500");
    expect(formatNumber(-3)).toBe("-3");
  });

  it("numbers.ts keeps its API and follows the active language", () => {
    expect(fmt(100000)).toBe("100 000");
    setLanguage("en");
    expect(fmt(100000)).toBe("100,000");
  });

  it("durations", () => {
    expect(formatDuration(0)).toBe("0 min");
    expect(formatDuration(45_000)).toBe("45 s");
    expect(formatDuration(5 * 60_000)).toBe("5 min");
    expect(formatDuration(2 * 3_600_000)).toBe("2 h");
    expect(formatDuration(2 * 3_600_000 + 5 * 60_000)).toBe("2 h 5 min");
    expect(formatDuration(2 * 3_600_000 + 5 * 60_000, "en")).toBe("2 hr 5 min");
    expect(formatDuration(45_000, "en")).toBe("45 sec");
    expect(formatDuration(-5)).toBe("0 min");
    expect(formatDuration(Number.NaN)).toBe("0 min");
  });

  it("dates", () => {
    const d = new Date(2026, 9, 11, 9, 5);
    const opts = { day: "numeric", month: "long", year: "numeric" } as const;
    expect(formatDate(d, opts)).toBe("11 octobre 2026");
    expect(formatDate(d, opts, "en")).toBe("October 11, 2026");
    setLanguage("en");
    expect(formatDate(d, opts)).toBe("October 11, 2026");
  });
});

it("keeps ritual subtitles in locales and Japanese speech in line builders", () => {
  for (const dict of [fr, en]) {
    const messages: Record<string, string> = dict;
    for (const [kind, count] of [["bonjour", 4], ["rebonjour", 3], ["nuit", 3]] as const) {
      for (let i = 1; i <= count; i++) expect(messages[`ritual.${kind}.${i}`]).toBeTruthy();
    }
    expect(Object.keys(dict).filter((key) => key.startsWith("ritual.") && key.endsWith(".jp"))).toEqual([]);
    for (const key of ["brain.ritual.role", "brain.ritual.data", "brain.ritual.fence", "brain.ritual.search",
      ...["bonjour", "aurore", "aube", "rebonjour", "soir", "reprise"].map((kind) => `brain.ritual.kind.${kind}`),
      "menu.projets.title", "menu.projets.empty", "ritual.pref.what.meteo", "ritual.pref.what.actus", "ritual.pref.what.soir"]) {
      expect(messages[key], key).toBeTruthy();
    }
    expect(messages["skill.archiviste.effet"]).toBeUndefined();
    expect(messages["skill.roiArchives.effet"]).toBeUndefined();
  }
});

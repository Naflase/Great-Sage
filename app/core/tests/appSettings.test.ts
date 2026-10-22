import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadAppSettings, saveAgents, saveMuet, saveAideCode, saveTitresNavigateur } from "../appSettings.js";
import { classifyFront, mergeRules } from "../activity.js";

function settingsPath(data?: unknown): string {
  const p = join(mkdtempSync(join(tmpdir(), "sage-settings-")), "settings.json");
  if (data !== undefined) writeFileSync(p, JSON.stringify(data));
  return p;
}

it("defaults: not muted, direct help, no context rules, titles never asked", () => {
  expect(loadAppSettings(settingsPath())).toMatchObject({ muet: false, aideCode: "direct", contexte: {}, titresNavigateur: null });
});

it("reads muet, aideCode and valid context rules", () => {
  const p = settingsPath({ app: { muet: true, aideCode: "apprendre" }, contexte: {
    applications: { " VLC ": "jeu" }, titres: { " My Site ": "code" }, titresNavigateur: "oui",
  } });
  expect(loadAppSettings(p)).toMatchObject({ muet: true, aideCode: "apprendre", contexte: {
    applications: { vlc: "jeu" }, titres: { "my site": "code" },
  }, titresNavigateur: "oui" });
});

it("hostile context rules are dropped: bad categories, regex-like keys, __proto__, more than 100", () => {
  const hostile = JSON.parse('{"__proto__":"video",".*":"jeu","vlc":"film","constructor":"code"}');
  const entries = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`app${i}`, "code"]));
  const s = loadAppSettings(settingsPath({ contexte: { applications: { ...hostile, ...entries }, titres: { ...hostile, ...entries } } }));
  expect(s.contexte.applications).toEqual(Object.fromEntries(Object.entries(entries).slice(0, 100)));
  expect(s.contexte.titres).toEqual(s.contexte.applications);
});

it("drops empty and invalid keys before mergeRules so unrelated tabs never match", () => {
  const s = loadAppSettings(settingsPath({ contexte: { titres: { "": "video", "   ": "jeu", "[abc]": "code" } } }));
  expect(s.contexte.titres).toEqual({});
  expect(classifyFront({ name: "Safari", title: "Unrelated page", steamGame: false }, mergeRules(s.contexte))).toBe("autre");
});

it("ignores malformed context containers and invalid setting values", () => {
  for (const contexte of [null, [], "bad", { applications: [], titres: 42, titresNavigateur: true }]) {
    expect(loadAppSettings(settingsPath({ app: { muet: "true", aideCode: "unknown" }, contexte }))).toMatchObject({
      muet: false, aideCode: "direct", contexte: {}, titresNavigateur: null,
    });
  }
});

it("saveMuet / saveAideCode / saveTitresNavigateur change only their key", () => {
  const data = { app: { theme: "nuit", muet: false, aideCode: "direct" }, contexte: { titres: { youtube: "video" }, titresNavigateur: "oui" }, other: { keep: 1 } };
  const p = settingsPath(data);
  saveMuet(true, p);
  expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ ...data, app: { ...data.app, muet: true } });
  saveAideCode("apprendre", p);
  expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ ...data, app: { ...data.app, muet: true, aideCode: "apprendre" } });
  saveTitresNavigateur("non", p);
  expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ ...data, app: { ...data.app, muet: true, aideCode: "apprendre" }, contexte: { ...data.contexte, titresNavigateur: "non" } });
  expect(loadAppSettings(p).titresNavigateur).toBe("non");
});

it("saveAideCode refuses an unknown value and writes nothing", () => {
  const p = settingsPath({ keep: true });
  const before = readFileSync(p, "utf8");
  expect(() => saveAideCode("unknown" as never, p)).toThrow(RangeError);
  expect(readFileSync(p, "utf8")).toBe(before);
});

it("new saves create missing sections and leave invalid JSON untouched", () => {
  const p = settingsPath();
  saveMuet(false, p);
  saveAideCode("direct", p);
  saveTitresNavigateur("oui", p);
  expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ app: { muet: false, aideCode: "direct" }, contexte: { titresNavigateur: "oui" } });
  writeFileSync(p, "{broken");
  for (const save of [() => saveMuet(true, p), () => saveAideCode("apprendre", p), () => saveTitresNavigateur("non", p)]) {
    expect(save).toThrow();
    expect(readFileSync(p, "utf8")).toBe("{broken");
  }
});

it("app.agents: off by default, keeps safe projects only, saves without touching other keys", () => {
  const p = join(mkdtempSync(join(tmpdir(), "sage-settings-")), "settings.json");
  writeFileSync(p, JSON.stringify({ app: { theme: "nuit", agents: { pause: true, surveillance: ["/Users/u/proj", "relatif", "/Users/u/.ssh/x"] } } }));
  expect(loadAppSettings(p)).toMatchObject({ agentsPause: true, surveillance: ["/Users/u/proj"] });
  saveAgents({ pause: false }, p);
  expect(JSON.parse(readFileSync(p, "utf8")).app).toEqual({ theme: "nuit", agents: { pause: false, surveillance: ["/Users/u/proj", "relatif", "/Users/u/.ssh/x"] } });
  expect(() => saveAgents({ surveillance: ["relatif"] }, p)).toThrow(RangeError);
  expect(loadAppSettings(join(p, "..", "absent.json"))).toMatchObject({ agentsPause: false, surveillance: [] });
});

it("never spreads an array or string section, and bounds the raw rules read", () => {
  const p = settingsPath({ app: ["a", "b"], contexte: "xyz" });
  saveMuet(true, p);
  saveTitresNavigateur("oui", p);
  expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ app: { muet: true }, contexte: { titresNavigateur: "oui" } });
  const junk = Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`!${i}`, "code"]));
  const q = settingsPath({ contexte: { applications: { ...junk, ...{ zed: "code" } } } });
  expect(loadAppSettings(q).contexte.applications).toEqual({});
});

it("strict reading throws on a damaged or refused settings.json instead of falling back to the defaults", () => {
  const p = settingsPath();
  expect(loadAppSettings(p, { strict: true }).contexte).toEqual({}); // absent: defaults
  writeFileSync(p, "{ broken");
  expect(loadAppSettings(p).contexte).toEqual({}); // the loose read still never throws
  expect(() => loadAppSettings(p, { strict: true })).toThrow();
  for (const text of ["null", "[]", "3"]) {
    writeFileSync(p, text);
    expect(() => loadAppSettings(p, { strict: true }), text).toThrow();
  }
});

it("reads rituels.soir and excluded projects, drops relative paths", () => {
  expect(loadAppSettings(settingsPath()).rituels).toEqual({ soir: true, exclus: [] });
  const many = Array.from({ length: 40 }, (_, i) => `/Users/u/p${i}`);
  const s = loadAppSettings(settingsPath({ rituels: { soir: false, projetsExclus: ["/Users/u/a", "rel/b", "../c", 5, "/Users/u/d\u0000x", ...many] } }));
  expect(s.rituels.soir).toBe(false);
  expect(s.rituels.exclus.slice(0, 2)).toEqual(["/Users/u/a", "/Users/u/p0"]);
  expect(s.rituels.exclus).toHaveLength(30);
  expect(loadAppSettings(settingsPath({ rituels: "oui" })).rituels).toEqual({ soir: true, exclus: [] });
});

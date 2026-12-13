import { AFFICHAGES } from "../outputMode.js";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadAppSettings, saveAgents, saveMuet, saveAffichage, saveAideCode, saveOrbe, saveTitresNavigateur, saveTestsAuto, saveProvider, saveGrant } from "../appSettings.js";
import { classifyFront, mergeRules } from "../activity.js";

function settingsPath(data?: unknown): string {
  const p = join(mkdtempSync(join(tmpdir(), "sage-settings-")), "settings.json");
  if (data !== undefined) writeFileSync(p, JSON.stringify(data));
  return p;
}

it("defaults: not muted, direct help, no context rules, titles never asked", () => {
  expect(loadAppSettings(settingsPath())).toMatchObject({ muet: false, aideCode: "direct", contexte: {}, titresNavigateur: null });
});

it("a null root falls back to defaults while strict mode rejects it", () => {
  const p = settingsPath(null);
  expect(loadAppSettings(p)).toMatchObject({ muet: false, aideCode: "direct", contexte: {} });
  expect(() => loadAppSettings(p, { strict: true })).toThrow();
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

it("saveProvider changes only brain.provider and preserves the rest of the file", () => {
  const data = { brain: { confirmation: "risque", projectDir: "prototypes" }, app: { theme: "nuit" }, other: { keep: 1 } };
  const p = settingsPath(data);
  saveProvider(p, "codex");
  expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ ...data, brain: { ...data.brain, provider: "codex" } });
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


it("tests run automatically for no project by default; fichiersFeuille is empty by default", () => {
  expect(loadAppSettings(settingsPath()).apprentissage).toEqual({ auto: true, niveau: "debutant", testsAuto: [], fichiersFeuille: [] });
});

it("reads apprentissage settings, drops relative test paths and unsafe patterns", () => {
  const s = loadAppSettings(settingsPath({ apprentissage: { auto: false, niveau: "intermediaire",
    testsAuto: ["relative", "/", "/tmp/.ssh/projet", "/tmp/site", 42],
    fichiersFeuille: ["src/*.ts", "README.md", "../x", "/abs", ".env", "src/**/x", "src/[a].ts", "secret.txt"],
  } }));
  expect(s.apprentissage).toEqual({ auto: false, niveau: "intermediaire", testsAuto: ["/tmp/site"], fichiersFeuille: ["src/*.ts", "README.md", "src/**/x"] });
});

it("bounds learning lists and ignores corrupt non-array settings", () => {
  const projects = Array.from({ length: 35 }, (_, i) => `/tmp/site${i}`);
  const patterns = Array.from({ length: 8 }, (_, i) => `src/file${i}.ts`);
  expect(loadAppSettings(settingsPath({ apprentissage: { testsAuto: projects, fichiersFeuille: patterns } })).apprentissage)
    .toMatchObject({ testsAuto: projects.slice(0, 30), fichiersFeuille: patterns.slice(0, 5) });
  for (const value of [null, 42, "bad", {}, []]) {
    expect(loadAppSettings(settingsPath({ apprentissage: { auto: value, niveau: value, testsAuto: value, fichiersFeuille: value } })).apprentissage)
      .toEqual({ auto: true, niveau: "debutant", testsAuto: [], fichiersFeuille: [] });
  }
});

it("saveTestsAuto changes only the safe project's permission, without duplicates or more than 30 projects", () => {
  const data = { other: { keep: 1 }, apprentissage: { auto: false, niveau: "intermediaire", fichiersFeuille: ["README.md"], testsAuto: "broken" } };
  const p = settingsPath(data);
  saveTestsAuto("/tmp/site", true, p);
  saveTestsAuto("/tmp/site", true, p);
  expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ ...data, apprentissage: { ...data.apprentissage, testsAuto: ["/tmp/site"] } });
  saveTestsAuto("/tmp/site", false, p);
  expect(loadAppSettings(p).apprentissage.testsAuto).toEqual([]);
  const before = readFileSync(p, "utf8");
  for (const bad of ["relative", "/tmp/.ssh/p", "/tmp/../p"]) expect(() => saveTestsAuto(bad, true, p)).toThrow(RangeError);
  expect(readFileSync(p, "utf8")).toBe(before);
  const full = settingsPath({ apprentissage: { testsAuto: Array.from({ length: 30 }, (_, i) => `/tmp/site${i}`) } });
  expect(() => saveTestsAuto("/tmp/extra", true, full)).toThrow(RangeError);
  expect(loadAppSettings(full).apprentissage.testsAuto).toHaveLength(30);
  writeFileSync(p, "{broken");
  expect(() => saveTestsAuto("/tmp/site", true, p)).toThrow();
  expect(readFileSync(p, "utf8")).toBe("{broken");
});

it("saveGrant changes only one brain.grants switch, atomically, and keeps the rest of the file", () => {
  const p = join(mkdtempSync(join(tmpdir(), "sage-grant-")), "settings.json");
  writeFileSync(p, JSON.stringify({ brain: { confirmation: "risque", grants: { webFetch: true } }, app: { muet: true } }));
  saveGrant("webSearch", true, p);
  expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ brain: { confirmation: "risque", grants: { webFetch: true, webSearch: true } }, app: { muet: true } });
  saveGrant("webFetch", false, p);
  expect(JSON.parse(readFileSync(p, "utf8")).brain.grants).toEqual({ webFetch: false, webSearch: true });
  writeFileSync(p, "{ cassé");
  expect(() => saveGrant("subagents", true, p)).toThrow();
  expect(readFileSync(p, "utf8")).toBe("{ cassé");
});

it("the coach section is off by default and read through readCoach", () => {
  expect(loadAppSettings(settingsPath()).coach.actif).toBe(false);
  expect(loadAppSettings(settingsPath({ coach: { actif: true, personnel: true } })).coach).toMatchObject({ actif: true, personnel: false });
});

it("app.affichage and app.orbe: discreet in the corner by default, anything corrupt falls back, saves touch only their key", () => {
  expect(loadAppSettings(settingsPath({}))).toMatchObject({ affichage: "discret", orbe: null });
  for (const orbe of [{ x: -0.1, y: 0 }, { x: 0 }, { x: null, y: 1 }, "0,0", 3, [0.1, 0.2]]) {
    expect(loadAppSettings(settingsPath({ app: { affichage: "immense", orbe } }))).toMatchObject({ affichage: "discret", orbe: null });
  }
  const p = settingsPath({ app: { theme: "nuit" }, other: 1 });
  saveAffichage("scene", p);
  saveOrbe({ x: 0, y: 0.25 }, p);
  expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ app: { theme: "nuit", affichage: "scene", orbe: { x: 0, y: 0.25 } }, other: 1 });
  expect(loadAppSettings(p)).toMatchObject({ affichage: "scene", orbe: { x: 0, y: 0.25 } });
  const before = readFileSync(p, "utf8");
  expect(() => saveOrbe({ x: 4, y: 0 }, p)).toThrow(RangeError);
  expect(() => saveAffichage("x" as never, p)).toThrow(RangeError);
  for (const style of AFFICHAGES) { const q = settingsPath({}); saveAffichage(style, q); expect(loadAppSettings(q).affichage).toBe(style); }
  expect(readFileSync(p, "utf8")).toBe(before);
  saveOrbe(null, p);
  expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ app: { theme: "nuit", affichage: "scene" }, other: 1 });
});

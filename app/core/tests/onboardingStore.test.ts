import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { finishOnboarding, loadOnboarding, replayOnboarding, saveName, shouldOpenOnboarding, startOnboarding } from "../onboardingStore.js";

const dir = () => mkdtempSync(join(tmpdir(), "onboarding-"));
const NOW = new Date("2026-10-11T10:00:00.000Z");
const LATER = new Date("2026-10-12T10:00:00.000Z");

describe("onboarding store", () => {
  it("first launch: not done, nothing written", () => {
    const d = dir();
    const r = loadOnboarding(join(d, "onboarding.json"), NOW);
    expect(r).toEqual({ data: { version: 1, done: false, finishedAt: null, params: null, skills: [] }, warning: null });
    expect(existsSync(join(d, "onboarding.json"))).toBe(false);
  });

  it.each(["croissance.json", "memoire.json", "journal.json"])("existing user with %s: marked done and written", (marker) => {
    const d = dir();
    writeFileSync(join(d, marker), "{}");
    const p = join(d, "onboarding.json");
    const r = loadOnboarding(p, NOW);
    expect(r.data).toEqual({ version: 1, done: true, finishedAt: NOW.toISOString(), params: null, skills: [] });
    expect(JSON.parse(readFileSync(p, "utf8"))).toEqual(r.data);
    expect(loadOnboarding(p, LATER).data.finishedAt).toBe(NOW.toISOString());
  });

  it("sets a damaged file aside and treats it as absent", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    writeFileSync(p, "{ pas du json");
    const r = loadOnboarding(p, NOW);
    expect(r.data.done).toBe(false);
    expect(r.warning).toMatch(/corrompu-2026-10-11T10-00-00-000Z/);
    expect(existsSync(p)).toBe(false);
    expect(readdirSync(d).some(f => f.startsWith("onboarding.json.corrompu-"))).toBe(true);
  });

  it("sets a wrong shape aside, and a damaged file next to a save still counts as existing user", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    writeFileSync(p, JSON.stringify({ version: 2, done: "yes" }));
    writeFileSync(join(d, "journal.json"), "[]");
    const r = loadOnboarding(p, NOW);
    expect(r.warning).not.toBeNull();
    expect(r.data.done).toBe(true);
  });

  it("drops unknown fields, keeps only string skills (max 20) and flat params", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    const skills = [...Array.from({ length: 30 }, (_, i) => `s${i}`), 5, null];
    writeFileSync(p, JSON.stringify({ version: 1, done: true, finishedAt: NOW.toISOString(), extra: 1, skills,
      params: { tranche: "soir", refreshes: 2, nested: { a: 1 }, list: [1] } }));
    const r = loadOnboarding(p, LATER).data;
    expect(r).toEqual({ version: 1, done: true, finishedAt: NOW.toISOString(), params: { tranche: "soir", refreshes: 2 },
      skills: skills.slice(0, 20) });
  });

  it("finish writes atomically and is idempotent", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    const start = loadOnboarding(p, NOW).data;
    const a = finishOnboarding(p, start, { nameGiven: true }, ["horloge", "voix"], NOW);
    expect(a).toEqual({ version: 1, done: true, finishedAt: NOW.toISOString(), params: { nameGiven: true }, skills: ["horloge", "voix"] });
    expect(existsSync(`${p}.tmp`)).toBe(false);
    expect(readdirSync(d)).toEqual(["onboarding.json"]);
    const b = finishOnboarding(p, a, { nameGiven: false }, ["autre"], LATER);
    expect(b).toEqual(a);
    expect(JSON.parse(readFileSync(p, "utf8"))).toEqual(a);
  });

  it("replay flips done in memory only and finishing again keeps the first awards", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    const a = finishOnboarding(p, loadOnboarding(p, NOW).data, null, ["horloge"], NOW);
    const before = readFileSync(p, "utf8");
    const r = replayOnboarding(a);
    expect(r).toEqual({ ...a, done: false });
    expect(readFileSync(p, "utf8")).toBe(before);
    const again = finishOnboarding(p, r, null, ["nouveau"], LATER);
    expect(again.skills).toEqual(["horloge"]);
    expect(again.finishedAt).toBe(NOW.toISOString());
    expect(again.done).toBe(true);
  });
  it("name and sayName: optional, validated on load, kept by finish", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    const named = saveName(p, loadOnboarding(p, NOW).data, "Aki", true);
    expect(named).toMatchObject({ done: false, name: "Aki", sayName: true });
    expect(loadOnboarding(p, NOW).data).toEqual(named);
    expect(finishOnboarding(p, named, null, ["x"], NOW)).toMatchObject({ name: "Aki", sayName: true, done: true });
    writeFileSync(p, JSON.stringify({ version: 1, done: true, finishedAt: null, name: "\u202e" + "b".repeat(80), sayName: "yes" }));
    const r = loadOnboarding(p, NOW).data;
    expect(r.name).toBe("b".repeat(40));
    expect(r.sayName).toBe(false);
    writeFileSync(p, JSON.stringify({ version: 1, done: true, finishedAt: null, name: 42 }));
    expect(loadOnboarding(p, NOW).data).toMatchObject({ name: null, sayName: false });
  });

  it("startOnboarding: fake mode is untouched unless forced; forced reads the file once it exists", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    writeFileSync(join(d, "croissance.json"), "{}"); // another fake save does not make the user « existing »
    expect(shouldOpenOnboarding(startOnboarding(p, { fake: true, force: false }, NOW))).toBe(false);
    expect(existsSync(p)).toBe(false);
    expect(shouldOpenOnboarding(startOnboarding(p, { fake: true, force: true }, NOW))).toBe(true);
    finishOnboarding(p, loadOnboarding(p, NOW).data, null, ["aube"], NOW);
    expect(shouldOpenOnboarding(startOnboarding(p, { fake: true, force: true }, NOW))).toBe(false);
  });

  it("startOnboarding: real mode follows the stored decision and the existing-user rule", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    writeFileSync(join(d, "memoire.json"), "{}");
    expect(shouldOpenOnboarding(startOnboarding(p, { fake: false, force: false }, NOW))).toBe(false);
    expect(shouldOpenOnboarding(replayOnboarding(startOnboarding(p, { fake: false, force: false }, NOW)))).toBe(true);
    expect(shouldOpenOnboarding(startOnboarding(join(dir(), "onboarding.json"), { fake: false, force: false }, NOW))).toBe(true);
  });

  it("a new user is written as not done with startedAt at once, and stays new after the window is closed", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    const first = startOnboarding(p, { fake: false, force: false }, NOW);
    expect(first).toMatchObject({ done: false, finishedAt: null, startedAt: NOW.toISOString() });
    expect(JSON.parse(readFileSync(p, "utf8"))).toMatchObject({ version: 1, done: false, startedAt: NOW.toISOString() });
    // the window is closed with X, then a task writes a save next to the file
    writeFileSync(join(d, "croissance.json"), "{}");
    writeFileSync(join(d, "journal.json"), "[]");
    const next = startOnboarding(p, { fake: false, force: false }, LATER);
    expect(shouldOpenOnboarding(next)).toBe(true);
    expect(next.finishedAt).toBeNull();
    expect(next.startedAt).toBe(NOW.toISOString());
  });

  it("an existing user is never given a startedAt file as a new one", () => {
    const d = dir();
    writeFileSync(join(d, "croissance.json"), "{}");
    const p = join(d, "onboarding.json");
    const r = startOnboarding(p, { fake: false, force: false }, NOW);
    expect(r.done).toBe(true);
    expect(r.startedAt).toBeUndefined();
  });

  it("saveName during a replay never persists done:false", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    const done = finishOnboarding(p, loadOnboarding(p, NOW).data, null, ["aube"], NOW);
    const replay = replayOnboarding(done);
    const after = saveName(p, replay, "Aki", true);
    expect(JSON.parse(readFileSync(p, "utf8"))).toMatchObject({ done: true, finishedAt: NOW.toISOString(), name: "Aki", sayName: true });
    expect(after.done).toBe(false); // the replay itself goes on in memory
    expect(loadOnboarding(p, LATER).data.done).toBe(true);
  });
});

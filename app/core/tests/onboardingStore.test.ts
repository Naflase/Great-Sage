import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadIdentity, migrateLegacy, saveIdentity } from "../identityStore.js";
import { finishOnboarding, loadOnboarding, markProviderAsked, replayOnboarding, shouldOfferProvider, shouldOpenOnboarding, startOnboarding } from "../onboardingStore.js";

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
    expect(a).toEqual({ version: 1, done: true, providerAsked: true, finishedAt: NOW.toISOString(), params: { nameGiven: true }, skills: ["horloge", "voix"] });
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
  it("never writes a name: finish keeps only the awards", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    finishOnboarding(p, loadOnboarding(p, NOW).data, null, ["x"], NOW);
    const written = JSON.parse(readFileSync(p, "utf8"));
    expect(written).not.toHaveProperty("name");
    expect(written).not.toHaveProperty("sayName");
  });

  it("migrates a name left in an old onboarding.json to the identity file, once, and rewrites the file without it", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    const id = join(dir(), "identite.json");
    writeFileSync(p, JSON.stringify({ version: 1, done: true, finishedAt: NOW.toISOString(), params: null, skills: ["x"], name: "Aki", sayName: true }));
    const r = loadOnboarding(p, NOW, migrateLegacy(id));
    expect(r.data).toEqual({ version: 1, done: true, finishedAt: NOW.toISOString(), params: null, skills: ["x"] });
    expect(loadIdentity(id, NOW).identity).toEqual({ name: "Aki", sayName: true });
    expect(readFileSync(p, "utf8")).not.toMatch(/Aki|sayName|"name"/);
  });

  it("an existing identity wins over the legacy name, and the legacy copy is still dropped", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    const id = join(dir(), "identite.json");
    saveIdentity(id, { name: "Bo", sayName: false });
    writeFileSync(p, JSON.stringify({ version: 1, done: true, finishedAt: null, name: "Aki", sayName: true }));
    loadOnboarding(p, NOW, migrateLegacy(id));
    expect(loadIdentity(id, NOW).identity).toEqual({ name: "Bo", sayName: false });
    expect(readFileSync(p, "utf8")).not.toMatch(/Aki/);
  });

  it("a failed move keeps the legacy name in the file so nothing is lost", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    const blocker = join(dir(), "fichier");
    writeFileSync(blocker, "x");
    writeFileSync(p, JSON.stringify({ version: 1, done: true, finishedAt: null, name: "Aki", sayName: true }));
    loadOnboarding(p, NOW, migrateLegacy(join(blocker, "identite.json")));
    expect(readFileSync(p, "utf8")).toContain("Aki");
  });

  it("startOnboarding migrates too (real and forced fake starts)", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    const id = join(dir(), "identite.json");
    writeFileSync(p, JSON.stringify({ version: 1, done: true, finishedAt: NOW.toISOString(), name: "Aki", sayName: false }));
    startOnboarding(p, { fake: true, force: true, migrate: migrateLegacy(id) }, NOW);
    expect(loadIdentity(id, NOW).identity.name).toBe("Aki");
    expect(readFileSync(p, "utf8")).not.toContain("Aki");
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

  it("startOnboarding: a fake provider offer (SAGE_PROVIDER_OFFER) keeps the stored providerAsked, so it is offered once", () => {
    const d = dir();
    const p = join(d, "onboarding.json");
    const first = startOnboarding(p, { fake: true, force: false, providerOffer: true }, NOW);
    expect(shouldOfferProvider(first, { fake: true, force: false, quiet: true, providerOffer: true })).toBe(true);
    markProviderAsked(p, first);
    const again = startOnboarding(p, { fake: true, force: false, providerOffer: true }, NOW);
    expect(shouldOpenOnboarding(again)).toBe(false);
    expect(shouldOfferProvider(again, { fake: true, force: false, quiet: true, providerOffer: true })).toBe(false);
    expect(startOnboarding(p, { fake: true, force: false }, NOW).providerAsked).toBeUndefined(); // without the offer: untouched fake state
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

  describe("provider offer to existing installs", () => {
    const real = { fake: false, force: false, quiet: false };
    it("an old done file without providerAsked is offered once, and done/finishedAt are never touched", () => {
      const d = dir();
      const p = join(d, "onboarding.json");
      writeFileSync(p, JSON.stringify({ version: 1, done: true, finishedAt: NOW.toISOString(), params: null, skills: ["a"] }));
      const data = startOnboarding(p, { fake: false, force: false }, LATER);
      expect(shouldOfferProvider(data, real)).toBe(true);
      const asked = markProviderAsked(p, data);
      expect(asked).toMatchObject({ done: true, finishedAt: NOW.toISOString(), providerAsked: true, skills: ["a"] });
      expect(JSON.parse(readFileSync(p, "utf8"))).toMatchObject({ done: true, finishedAt: NOW.toISOString(), providerAsked: true });
      const again = startOnboarding(p, { fake: false, force: false }, LATER);
      expect(again.providerAsked).toBe(true);
      expect(shouldOfferProvider(again, real)).toBe(false);
    });
    it("an install detected by its saves is offered too", () => {
      const d = dir();
      writeFileSync(join(d, "memoire.json"), "{}");
      expect(shouldOfferProvider(startOnboarding(join(d, "onboarding.json"), { fake: false, force: false }, NOW), real)).toBe(true);
    });
    it("a new install gets no second provider-only window", () => {
      const d = dir();
      const data = startOnboarding(join(d, "onboarding.json"), { fake: false, force: false }, NOW);
      expect(shouldOpenOnboarding(data)).toBe(true);
      expect(shouldOfferProvider(data, real)).toBe(false);
    });
    it("finishing the full onboarding marks the provider as asked", () => {
      const d = dir();
      const p = join(d, "onboarding.json");
      const data = finishOnboarding(p, loadOnboarding(p, NOW).data, {}, [], NOW);
      expect(data.providerAsked).toBe(true);
      expect(shouldOfferProvider(data, real)).toBe(false);
    });
    it("a corrupted file is set aside as before and shows no extra screen", () => {
      const d = dir();
      const p = join(d, "onboarding.json");
      writeFileSync(p, "{ nope");
      const data = startOnboarding(p, { fake: false, force: false }, NOW);
      expect(readdirSync(d).some(f => f.startsWith("onboarding.json.corrompu-"))).toBe(true);
      expect(shouldOfferProvider(data, real)).toBe(false);
    });
    it("a replay keeps providerAsked and finishing it writes it", () => {
      const d = dir();
      const p = join(d, "onboarding.json");
      writeFileSync(p, JSON.stringify({ version: 1, done: true, finishedAt: NOW.toISOString(), params: null, skills: [] }));
      const replayed = replayOnboarding(loadOnboarding(p, LATER).data);
      expect(shouldOpenOnboarding(replayed)).toBe(true);
      expect(shouldOfferProvider(replayed, real)).toBe(false);
      const fin = finishOnboarding(p, replayed, null, null, LATER);
      expect(fin).toMatchObject({ finishedAt: NOW.toISOString(), providerAsked: true });
    });
    it("is never offered in fake mode without force, nor in quiet e2e runs", () => {
      const data = { version: 1 as const, done: true, finishedAt: NOW.toISOString(), params: null, skills: [] };
      expect(shouldOfferProvider(data, { fake: true, force: false, quiet: false })).toBe(false);
      expect(shouldOfferProvider(data, { fake: true, force: true, quiet: true })).toBe(false);
      expect(shouldOfferProvider(data, { fake: true, force: true, quiet: false })).toBe(true);
      expect(shouldOfferProvider(data, { fake: true, force: false, quiet: true, providerOffer: true })).toBe(true);
      expect(shouldOfferProvider({ ...data, providerAsked: true }, { fake: true, force: false, quiet: true, providerOffer: true })).toBe(false);
    });
  });
});

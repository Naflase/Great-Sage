import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EMPTY_RITUALS, RECENT_GREETINGS, RitualStore, type RitualData } from "../ritualStore.js";
import { PLAIN_CODEC, dataCodec, isEncrypted, makeCodec, setDataCodec } from "../secureFile.js";

const dirs: string[] = [];
const file = () => {
  const dir = mkdtempSync(join(tmpdir(), "sage-ritual-"));
  dirs.push(dir);
  return join(dir, "rituels.json");
};
const task = { id: "write tests", texte: "Write tests", source: "dictee" as const };
const strike = { id: task.id, commit: "abc123", at: "2026-10-22T10:00:00.000Z", auto: true };
const project = () => ({ dictees: [task], rayees: [strike], refusees: [`${task.id}|abc123`] });
const sample = (): RitualData => ({
  ...structuredClone(EMPTY_RITUALS),
  prefs: { meteo: true, meteoSoir: true, actus: ["jeux vidéo"], ville: "Saint-Étienne", soir: false },
  asked: ["meteo", "actus"],
  stamps: { bonjour: "2026-10-22", rebonjour: 123, soir: null, nuit: 456, question: "2026-10-22", reprise: { "/project": "2026-10-22" } },
  bonjours: ["Hello"], taches: { "/project": project() },
});
afterEach(() => { setDataCodec(PLAIN_CODEC); dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })); });

describe("RitualStore", () => {
  it("round trips encrypted data with mode 0600 and no plaintext city", () => {
    const p = file();
    const key = randomBytes(32);
    const store = new RitualStore(p, key);
    const data = sample();
    store.save(data);
    expect(isEncrypted(readFileSync(p, "utf8"))).toBe(true);
    expect(readFileSync(p, "utf8")).not.toContain(data.prefs.ville);
    expect(statSync(p).mode & 0o777).toBe(0o600);
    expect(new RitualStore(p, key).load()).toEqual(data);
    expect(dataCodec()).toBe(PLAIN_CODEC);
  });

  it("uses the shared codec when no key is passed", () => {
    const p = file();
    setDataCodec(makeCodec(randomBytes(32)));
    const store = new RitualStore(p);
    store.save(sample());
    expect(isEncrypted(readFileSync(p, "utf8"))).toBe(true);
    expect(store.load()).toEqual(sample());
  });

  it("preserves a locked envelope even when saving before loading", () => {
    const p = file();
    new RitualStore(p, randomBytes(32)).save(sample());
    const before = readFileSync(p);
    const locked = new RitualStore(p, randomBytes(32));
    expect(locked.save(sample())).toBe(false);
    expect(locked.load()).toEqual(EMPTY_RITUALS);
    locked.save(sample());
    expect(readFileSync(p)).toEqual(before);
    expect(readdirSync(join(p, ".."))).toEqual(["rituels.json"]);
  });

  it.each(["{broken", '{"version":2}', "null", "[]"])("sets damaged JSON or schema aside: %s", (text) => {
    const p = file();
    writeFileSync(p, text);
    expect(new RitualStore(p).load()).toEqual(EMPTY_RITUALS);
    expect(existsSync(p)).toBe(false);
    const aside = readdirSync(join(p, "..")).find((name) => name.startsWith("rituels.json.corrompu-"))!;
    expect(readFileSync(join(p, "..", aside), "utf8")).toBe(text);
  });

  it("defaults fields of the wrong type without throwing", () => {
    const p = file();
    writeFileSync(p, JSON.stringify({ version: 1, prefs: { meteo: 1, actus: {}, ville: {}, soir: "yes" }, asked: ["bad", null],
      stamps: { bonjour: "bad", rebonjour: -1, soir: 12, nuit: "3", question: "2026-99-99", reprise: { p: false } }, bonjours: {}, taches: [] }));
    expect(new RitualStore(p).load()).toEqual(EMPTY_RITUALS);
  });

  it.each(["<script>", "x".repeat(500), "Paris\u0000"])("rejects a hostile city in a hand-edited file: %s", (ville) => {
    const p = file();
    writeFileSync(p, JSON.stringify({ ...sample(), prefs: { ...sample().prefs, ville } }));
    expect(new RitualStore(p).load().prefs.ville).toBeNull();
  });

  it("keeps the last 30 projects, 5 greetings, 50 dictated tasks and 200 strikes", () => {
    const p = file();
    const data = sample();
    data.taches = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`/project-${i}`, {
      dictees: Array.from({ length: 60 }, (_, n) => ({ ...task, id: `task ${n}` })),
      rayees: Array.from({ length: 210 }, (_, n) => ({ ...strike, id: `task ${n}` })), refusees: [],
    }]));
    data.bonjours = ["a", "b", "c", "d", "e", "f"];
    writeFileSync(p, JSON.stringify(data));
    const loaded = new RitualStore(p).load();
    expect(RECENT_GREETINGS).toBe(5);
    expect(Object.keys(loaded.taches)).toEqual(Array.from({ length: 30 }, (_, i) => `/project-${i + 10}`));
    expect(loaded.bonjours).toEqual(["b", "c", "d", "e", "f"]);
    expect(loaded.taches["/project-39"].dictees).toHaveLength(50);
    expect(loaded.taches["/project-39"].rayees).toHaveLength(200);
  });

  it("cleans and bounds nested untrusted data and drops invalid entries", () => {
    const p = file();
    writeFileSync(p, JSON.stringify({ ...sample(), prefs: { ...sample().prefs, actus: ["<script>", "science", "jeux vidéo", "sports", "fourth"] },
      asked: ["meteo", "meteo", "bad", "soir"], bonjours: [null, "Hi\u202E"],
      taches: { "/project": { dictees: [null, { ...task, texte: "Write\u0000 tests\u202E" }, { ...task, source: "bad" }],
        rayees: [null, strike, { ...strike, at: "bad" }, { ...strike, auto: 1 }], refusees: [null, "bad", `${task.id}|abc123`] },
        constructor: project(), "/bad\u0000": project(), "/null": null },
    }));
    const loaded = new RitualStore(p).load();
    expect(loaded.prefs.actus).toEqual(["science", "jeux vidéo", "sports"]);
    expect(loaded.asked).toEqual(["meteo", "soir"]);
    expect(loaded.bonjours).toEqual(["Hi"]);
    expect(loaded.taches).toEqual({ "/project": project() });
    expect(Object.prototype).not.toHaveProperty("dictees");
  });

  it("returns independent defaults and clear removes the file", () => {
    const p = file();
    const store = new RitualStore(p);
    const first = store.load();
    first.asked.push("meteo");
    first.stamps.reprise.p = "2026-10-22";
    expect(store.load()).toEqual(EMPTY_RITUALS);
    store.clear();
    store.save(sample());
    store.clear();
    expect(existsSync(p)).toBe(false);
    expect(store.load()).toEqual(EMPTY_RITUALS);
  });

  it("forget empties the file and removes every set-aside copy", () => {
    const p = file();
    const key = randomBytes(32);
    const store = new RitualStore(p, key);
    store.save(sample());
    writeFileSync(`${p}.corrompu-x`, "secret Saint-Étienne");
    writeFileSync(`${p}.corrompu-y`, "secret");
    expect(store.forget()).toBe(true);
    expect(existsSync(`${p}.corrompu-x`)).toBe(false);
    expect(existsSync(`${p}.corrompu-y`)).toBe(false);
    expect(new RitualStore(p, key).load()).toEqual(EMPTY_RITUALS);
    expect(readFileSync(p, "utf8")).not.toContain("Saint");
  });

  it("forget over a locked file reports false and touches nothing", () => {
    const p = file();
    new RitualStore(p, randomBytes(32)).save(sample());
    writeFileSync(`${p}.corrompu-x`, "copy");
    const before = readFileSync(p);
    expect(new RitualStore(p, randomBytes(32)).forget()).toBe(false);
    expect(readFileSync(p).equals(before)).toBe(true);
    expect(existsSync(`${p}.corrompu-x`)).toBe(true);
  });

  describe("planifiees", () => {
    const good = { id: "a1", jours: [1, 3], heure: 9, minute: 30, commande: "ouvre mon mail", execution: false, derniere: null };
    const write = (planifiees?: unknown) => {
      const f = file();
      const raw: Record<string, unknown> = { ...structuredClone(EMPTY_RITUALS) };
      delete raw.planifiees;
      if (planifiees !== undefined) raw.planifiees = planifiees;
      writeFileSync(f, JSON.stringify(raw));
      return new RitualStore(f).load();
    };
    it("loads an old file without planifiees as []", () => { expect(write().planifiees).toEqual([]); });
    it("keeps valid entries and round-trips", () => {
      expect(write([good]).planifiees).toEqual([good]);
      const f = file(), store = new RitualStore(f);
      store.save({ ...sample(), planifiees: [{ ...good, derniere: "2026-11-09T08:30:00.000Z" }] });
      expect(store.load().planifiees[0].derniere).toBe("2026-11-09T08:30:00.000Z");
    });
    it("drops invalid entries and caps at 10", () => {
      const bad = [{ ...good, jours: [7] }, { ...good, jours: [1, 1] }, { ...good, heure: 24 }, { ...good, minute: 60 },
        { ...good, commande: "" }, { ...good, commande: "a".repeat(121) }, { ...good, execution: "yes" }, { ...good, derniere: "nope" },
        { ...good, derniere: undefined }, { ...good, id: "bad id" }, "x", null];
      expect(write([...bad, good]).planifiees).toEqual([good]);
      const many = Array.from({ length: 15 }, (_, i) => ({ ...good, id: `r${i}` }));
      expect(write(many).planifiees).toHaveLength(10);
      expect(write("nope").planifiees).toEqual([]);
    });
  });
});

// The user's Riot key: kept in the Keychain through a fake `security` runner (never the real Keychain), held in memory.
import type { MenuItemConstructorOptions } from "electron";
import { beforeEach, describe, expect, it } from "vitest";
import type { Runner } from "../../core/dataKey.js";
import { setLanguage, t } from "../../core/i18n.js";
import { COACH_DEFAULTS } from "../../core/coach/settings.js";
import { RIOT_KEY_SHAPE } from "../../core/coach/riotWebData.js";
import { createRiotKeyStore, keyFromClipboard, RIOT_KEY_ACCOUNT, RIOT_KEY_SERVICE } from "../coach/riotKey.js";
import { createRiotWeb } from "../coach/riotWeb.js";
import { coachMenuItem } from "../coachWiring.js";

/** A marker key: if it shows anywhere it must not be, the test sees it. */
const KEY = "RGAPI-0badc0de-7e57-4a11-9e1d-5ec12e7deadb";
const KEY2 = "RGAPI-11111111-2222-4333-8444-555555555555";

type Item = MenuItemConstructorOptions;
const sub = (i: Item): Item[] => i.submenu as Item[];
const MENU_ACTS = { setActif: () => {}, setFunction: () => {}, setPersonnel: () => {}, move: () => {} };
beforeEach(() => setLanguage("fr"));

function runner(answers: Array<{ code: number; out: string } | Error>) {
  const calls: Array<[string, string[]]> = [];
  const run: Runner = async (cmd, args) => {
    calls.push([cmd, [...args]]);
    const a = answers.shift() ?? { code: 0, out: "" };
    if (a instanceof Error) throw a;
    return a;
  };
  return { run, calls };
}

describe("the Riot key store in the Keychain", () => {
  it("uses its own Keychain item, not the data key's", () => {
    expect(RIOT_KEY_SERVICE).toBe("Grand Sage — Riot");
    expect(RIOT_KEY_ACCOUNT).toBe("cle-riot");
    expect(RIOT_KEY_SHAPE.test(KEY)).toBe(true);
  });

  it("set of a malformed key runs nothing and answers false", async () => {
    const r = runner([]);
    const store = createRiotKeyStore({ run: r.run });
    for (const bad of ["", "RGAPI-abc", KEY.toUpperCase(), ` ${KEY}`, `${KEY}\n-w`, "sk-ant-123", 42 as unknown as string]) {
      expect(await store.set(bad)).toBe(false);
    }
    expect(r.calls).toEqual([]);
    expect(store.known()).toBe(false);
  });

  it("set of a good key runs add-generic-password -U, then get runs nothing more", async () => {
    const r = runner([{ code: 0, out: "" }]);
    const store = createRiotKeyStore({ run: r.run });
    expect(await store.set(KEY)).toBe(true);
    expect(r.calls).toEqual([["security", ["add-generic-password", "-U", "-s", "Grand Sage — Riot", "-a", "cle-riot", "-w", KEY]]]);
    expect(store.known()).toBe(true);
    expect(await store.get()).toBe(KEY);
    expect(r.calls).toHaveLength(1);
  });

  it("set that the Keychain refuses: false, nothing kept", async () => {
    for (const answer of [{ code: 1, out: KEY }, new Error(`security failed for ${KEY}`)]) {
      const r = runner([answer, { code: 44, out: "" }]);
      const store = createRiotKeyStore({ run: r.run });
      expect(await store.set(KEY)).toBe(false);
      expect(store.known()).toBe(false);
      expect(await store.get()).toBeNull();
    }
  });

  it("get reads the Keychain once, trims and keeps a good key", async () => {
    const r = runner([{ code: 0, out: `${KEY}\n` }]);
    const store = createRiotKeyStore({ run: r.run });
    expect(store.known()).toBe(false);
    expect(await store.get()).toBe(KEY);
    expect(r.calls).toEqual([["security", ["find-generic-password", "-s", "Grand Sage — Riot", "-a", "cle-riot", "-w"]]]);
    expect(store.known()).toBe(true);
    expect(await store.get()).toBe(KEY);
    expect(r.calls).toHaveLength(1);
  });

  it("get with exit 44 (not found) → null", async () => {
    const r = runner([{ code: 44, out: "" }]);
    const store = createRiotKeyStore({ run: r.run });
    expect(await store.get()).toBeNull();
    expect(store.known()).toBe(false);
  });

  it("get with an output that is not a key → null, and nothing of it comes back", async () => {
    for (const out of ["password123\n", `${KEY}x`, KEY.toUpperCase(), ""]) {
      const r = runner([{ code: 0, out }]);
      const store = createRiotKeyStore({ run: r.run });
      expect(await store.get()).toBeNull();
      expect(store.known()).toBe(false);
    }
  });

  it("get when the Keychain fails or security is missing → null, never a throw", async () => {
    for (const answer of [{ code: 51, out: KEY }, new Error("spawn security ENOENT")]) {
      const store = createRiotKeyStore({ run: runner([answer]).run });
      await expect(store.get()).resolves.toBeNull();
      expect(store.known()).toBe(false);
    }
  });

  it("clear runs delete-generic-password and forgets the memory copy", async () => {
    const r = runner([{ code: 0, out: "" }, { code: 0, out: "" }, { code: 44, out: "" }]);
    const store = createRiotKeyStore({ run: r.run });
    await store.set(KEY);
    expect(await store.clear()).toBe(true);
    expect(r.calls[1]).toEqual(["security", ["delete-generic-password", "-s", "Grand Sage — Riot", "-a", "cle-riot"]]);
    expect(store.known()).toBe(false);
    expect(await store.get()).toBeNull();
    expect(r.calls[2][1][0]).toBe("find-generic-password");
  });

  it("clear of a key already gone (exit 44) is a success; another failure is not", async () => {
    expect(await createRiotKeyStore({ run: runner([{ code: 44, out: "" }]).run }).clear()).toBe(true);
    expect(await createRiotKeyStore({ run: runner([{ code: 1, out: "" }]).run }).clear()).toBe(false);
    expect(await createRiotKeyStore({ run: runner([new Error("no security")]).run }).clear()).toBe(false);
  });

  it("a refused clear: false, the key is no longer sent, and the delete action is still offered; a second clear ends it", async () => {
    // set, refused delete, then the item is still in the Keychain: a read would find the key again
    const r = runner([{ code: 0, out: "" }, { code: 1, out: "" }, { code: 0, out: KEY }, { code: 0, out: "" }, { code: 44, out: "" }]);
    const store = createRiotKeyStore({ run: r.run });
    await store.set(KEY);
    expect(store.stored()).toBe(true);
    expect(await store.clear()).toBe(false);
    expect(store.known()).toBe(false);
    expect(store.stored()).toBe(true);
    expect(await store.get()).toBeNull();   // the user asked for it gone: the Keychain is not read back
    expect(r.calls.map((c) => c[1][0])).toEqual(["add-generic-password", "delete-generic-password"]);
    const sent: string[] = [];
    const web = createRiotWeb({ key: () => store.get(), http: { get: async (u, h) => { sent.push(u, ...Object.values(h)); return { status: 200, body: "{}" }; } }, limiter: { wait: async () => {} }, log: () => {} });
    expect(await web.get("euw1", "/lol/league/v4/entries/by-puuid/abc")).toEqual({ kind: "down" });   // withheld: nothing sent, not « refused by Riot »
    expect(sent).toEqual([]);
    const deleteItem = () => sub(sub(coachMenuItem({ ...COACH_DEFAULTS, actif: true }, MENU_ACTS, undefined,
      { deletable: store.stored(), paste: () => {}, clear: () => {} })).find((i) => i.label === t("tray.coach.riotKey"))!)
      .find((i) => i.label === t("tray.coach.riotKey.delete"))!;
    expect(deleteItem().enabled).toBe(true);
    // the second clear succeeds: nothing left to delete
    r.calls.length = 0;
    expect(await store.clear()).toBe(true);
    expect(r.calls).toEqual([["security", ["delete-generic-password", "-s", "Grand Sage — Riot", "-a", "cle-riot"]]]);
    expect(store.stored()).toBe(false);
    expect(deleteItem().enabled).toBe(false);
  });

  it("a refused clear by a security that cannot run: the same", async () => {
    const r = runner([{ code: 0, out: KEY }, new Error("spawn security ENOENT")]);
    const store = createRiotKeyStore({ run: r.run });
    expect(await store.get()).toBe(KEY);
    expect(await store.clear()).toBe(false);
    expect(store.stored()).toBe(true);
    expect(await store.get()).toBeNull();
  });

  it("a new key saved after a refused clear is used again", async () => {
    const r = runner([{ code: 0, out: "" }, { code: 1, out: "" }, { code: 0, out: "" }]);
    const store = createRiotKeyStore({ run: r.run });
    await store.set(KEY);
    await store.clear();
    expect(await store.set(KEY2)).toBe(true);
    expect(await store.get()).toBe(KEY2);
    expect(store.known()).toBe(true);
    expect(store.stored()).toBe(true);
  });

  it("stored follows a read and a save; nothing found, nothing stored", async () => {
    expect(createRiotKeyStore({ run: runner([]).run }).stored()).toBe(false);
    const found = createRiotKeyStore({ run: runner([{ code: 0, out: KEY }]).run });
    await found.get();
    expect(found.stored()).toBe(true);
    const none = createRiotKeyStore({ run: runner([{ code: 44, out: "" }]).run });
    await none.get();
    expect(none.stored()).toBe(false);
  });

  it("a get still in flight when the key is cleared does not bring it back", async () => {
    let release!: (v: { code: number; out: string }) => void;
    const calls: string[] = [];
    const run: Runner = (_cmd, args) => {
      calls.push(args[0]);
      if (args[0] === "find-generic-password") return new Promise((res) => { release = res; });
      return Promise.resolve({ code: 0, out: "" });
    };
    const store = createRiotKeyStore({ run });
    const pending = store.get();
    await Promise.resolve();
    expect(await store.clear()).toBe(true);
    release({ code: 0, out: KEY });
    expect(await pending).toBeNull();
    expect(store.known()).toBe(false);
  });

  it("the store holds the key in no property: serialising it shows nothing", async () => {
    const store = createRiotKeyStore({ run: runner([{ code: 0, out: "" }]).run });
    await store.set(KEY);
    expect(JSON.stringify(store)).not.toContain("RGAPI");
    expect(Object.values(store).every((v) => typeof v === "function")).toBe(true);
  });
});

describe("the Riot key store in memory (fake mode and tests)", () => {
  it("memory mode never runs anything", async () => {
    const store = createRiotKeyStore({ memory: true });
    // a runner that throws if called is not even reachable: memory mode has none
    expect(store.known()).toBe(false);
    expect(await store.get()).toBeNull();
    expect(await store.set("RGAPI-nope")).toBe(false);
    expect(await store.set(KEY)).toBe(true);
    expect(store.known()).toBe(true);
    expect(store.stored()).toBe(true);
    expect(await store.get()).toBe(KEY);
    expect(await store.clear()).toBe(true);
    expect(store.known()).toBe(false);
    expect(store.stored()).toBe(false);
    expect(await store.get()).toBeNull();
  });

  it("memory mode wins over a runner handed beside it", async () => {
    const run: Runner = () => { throw new Error("memory mode ran security"); };
    const store = createRiotKeyStore({ memory: true, run } as unknown as { memory: true });
    expect(await store.set(KEY)).toBe(true);
    expect(await store.get()).toBe(KEY);
    expect(await store.clear()).toBe(true);
  });
});

describe("keyFromClipboard", () => {
  it("trims a pasted key", () => {
    expect(keyFromClipboard(`  ${KEY}  `)).toBe(KEY);
    expect(keyFromClipboard(`${KEY}\n`)).toBe(KEY);
  });

  it("refuses what is not a key", () => {
    expect(keyFromClipboard(KEY.replace("RGAPI", "rgapi"))).toBeNull();
    expect(keyFromClipboard(`RGAPI-${"a".repeat(74)}`)).toBeNull();          // 80 characters
    expect(keyFromClipboard(`${" ".repeat(12)}${KEY}${" ".repeat(12)}`)).toBeNull();   // 66 characters: more than a key
    expect(keyFromClipboard(12345)).toBeNull();
    expect(keyFromClipboard(null)).toBeNull();
    expect(keyFromClipboard(`my key is ${KEY}`)).toBeNull();
    expect(keyFromClipboard("")).toBeNull();
  });
});

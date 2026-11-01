import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BirthSkillId } from "../../core/onboarding.js";
import { loadIdentity, saveIdentity, type Identity } from "../../core/identityStore.js";
import { loadOnboarding, type OnboardingData } from "../../core/onboardingStore.js";
import { installOnboardingIpc, MeasureSession, rvcFolder } from "../onboardingIpc.js";

type Event = { sender: unknown; senderFrame: unknown };
const CHANNELS = ["onboarding:state", "onboarding:rescan", "onboarding:openFolder", "onboarding:setName", "onboarding:finish", "onboarding:done", "onboarding:setLanguage", "onboarding:providers", "onboarding:setProvider"];
const NAME = "Zéphyrine-Secrète";

type Lang = "fr" | "en";
function setup(opts: { rvcDir?: string; data?: OnboardingData; rvc?: boolean; reduced?: boolean; identityFails?: boolean;
  only?: "provider";
  provider?: { detect?: () => Promise<unknown>; save?: (p: string) => void } | null;
  language?: { ask?: boolean; current?: Lang; system?: Lang; save?: (lang: Lang) => boolean } | null } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "sage-onb-")));
  const storePath = join(root, "data", "onboarding.json");
  const identityPath = join(root, "userData", "identite.json"); // outside data/, as in main
  const saved: Identity[] = [];
  const handlers = new Map<string, (event: Event, ...args: unknown[]) => unknown>();
  let destroyed = false;
  let clock = new Date(2026, 9, 11, 9, 0, 0).getTime(); // local 09:00 → matin
  let data: OnboardingData = opts.data ?? loadOnboarding(storePath).data;
  const status = { connected: true, voicevox: true, rvc: opts.rvc ?? false, listening: false };
  const rescans: Array<(s: typeof status) => void> = [];
  const voice = {
    get status() { return status; },
    rescan: vi.fn(() => new Promise<typeof status>((res) => { rescans.push(res); })),
  };
  const grants: Array<[BirthSkillId[], string]> = [];
  const opened: string[] = [];
  const done = vi.fn();
  const langSaved: Lang[] = [];
  const lo = opts.language === null ? undefined : opts.language ?? {};
  const language = lo && {
    ask: lo.ask ?? true, current: () => lo.current ?? "fr", system: () => lo.system ?? "en",
    save: (lang: Lang) => { const ok = lo.save ? lo.save(lang) : true; if (ok) langSaved.push(lang); return ok; },
  };
  const providersSaved: string[] = [];
  const po = opts.provider === null ? undefined : opts.provider ?? {};
  const providerDeps = po && {
    detect: po.detect ?? (() => Promise.resolve({ claude: "connecte", codex: "installe" })),
    save: (p: string) => { po.save?.(p); providersSaved.push(p); },
  };
  const win = { isDestroyed: () => destroyed, webContents: { mainFrame: {} } };
  installOnboardingIpc({ handle: (name, cb) => { handlers.set(name, cb); } }, win, {
    root, rvcDir: opts.rvcDir,
    store: { path: storePath, get: () => data, set: (d) => { data = d; } },
    saveIdentity: (id) => { if (opts.identityFails) return false; saved.push(id); return saveIdentity(identityPath, id); },
    voice,
    grant: (ids, now) => { grants.push([[...ids], now]); },
    openPath: async (p) => { opened.push(p); return ""; },
    onDone: done,
    reduced: opts.reduced === undefined ? undefined : () => opts.reduced === true,
    now: () => new Date(clock),
    ...(language ? { language } : {}),
    ...(providerDeps ? { provider: providerDeps as never } : {}),
    ...(opts.only ? { only: opts.only } : {}),
  });
  const event: Event = { sender: win.webContents, senderFrame: win.webContents.mainFrame };
  const call = (name: string, ...args: unknown[]) => Promise.resolve(handlers.get(name)!(event, ...args));
  const callFrom = (from: Event, name: string, ...args: unknown[]) => Promise.resolve(handlers.get(name)!(from, ...args));
  return {
    root, storePath, identityPath, saved, langSaved, providersSaved, handlers, event, call, callFrom, grants, opened, done, voice, status, rescans,
    data: () => data, tick: (ms: number) => { clock += ms; }, destroy: () => { destroyed = true; },
    answer: (s: Partial<typeof status> = {}) => { Object.assign(status, s); rescans.shift()!({ ...status }); },
  };
}

afterEach(() => { vi.restoreAllMocks(); });

describe("onboarding IPC: reduced motion", () => {
  it("state() carries reduced from the main-side setting, false by default", async () => {
    expect(await setup({ reduced: true }).call("onboarding:state")).toMatchObject({ reduced: true });
    expect(await setup({ reduced: false }).call("onboarding:state")).toMatchObject({ reduced: false });
    expect(await setup().call("onboarding:state")).toMatchObject({ reduced: false });
  });

  it("a foreign sender learns nothing about it", async () => {
    const s = setup({ reduced: true });
    const r = await s.callFrom({ ...s.event, sender: {} }, "onboarding:state");
    expect(r).toMatchObject({ reduced: false });
  });
});

describe("onboarding IPC: sender checks", () => {
  it("registers exactly the nine channels with handle", () => {
    const s = setup();
    expect([...s.handlers.keys()].sort()).toEqual([...CHANNELS].sort());
  });

  const foreign = (s: ReturnType<typeof setup>) => [
    { ...s.event, sender: {} },
    { ...s.event, senderFrame: {} },
    { ...s.event, senderFrame: null },
  ];

  it.each(CHANNELS)("refuses a foreign sender or frame on %s, with no side effect", async (channel) => {
    const s = setup();
    await s.call("onboarding:state"); // a real session exists, so refusals are not just "not started"
    for (const from of foreign(s)) {
      const r = await s.callFrom(from, channel, NAME, true);
      expect(JSON.stringify(r ?? null)).not.toContain(NAME);
    }
    expect(s.voice.rescan).not.toHaveBeenCalled();
    expect(s.opened).toEqual([]);
    expect(s.grants).toEqual([]);
    expect(s.done).not.toHaveBeenCalled();
    expect(s.saved).toEqual([]);
    expect(s.langSaved).toEqual([]);
    expect(s.providersSaved).toEqual([]);
    expect(existsSync(s.storePath)).toBe(false);
  });

  it.each(CHANNELS)("refuses %s once the window is destroyed", async (channel) => {
    const s = setup();
    await s.call("onboarding:state");
    s.destroy();
    await s.call(channel, channel === "onboarding:setLanguage" ? "en" : NAME, true);
    expect(s.langSaved).toEqual([]);
    expect(s.voice.rescan).not.toHaveBeenCalled();
    expect(s.opened).toEqual([]);
    expect(s.grants).toEqual([]);
    expect(s.done).not.toHaveBeenCalled();
    expect(existsSync(s.storePath)).toBe(false);
  });

  it("never throws to the renderer, even when a dependency fails", async () => {
    const s = setup();
    s.voice.rescan.mockImplementationOnce(() => Promise.reject(new Error("/Users/secret/path")));
    await s.call("onboarding:state");
    await expect(s.call("onboarding:rescan")).resolves.toEqual({ voicevox: true, rvc: false });
  });
});

describe("onboarding IPC: state and rescan", () => {
  it("state gives the voice status and a folder relative to the project, never an absolute path", async () => {
    const s = setup();
    expect(await s.call("onboarding:state")).toEqual({ voice: { voicevox: true, rvc: false }, folder: "voices/rvc", reduced: false,
      lang: "fr", systemLang: "en", askLanguage: true });
  });

  it("state identifies provider-only mode", async () => {
    expect(await setup({ only: "provider" }).call("onboarding:state")).toMatchObject({ only: "provider" });
  });

  it("rescan returns the service status; one in flight, at least 500 ms apart", async () => {
    const s = setup();
    await s.call("onboarding:state");
    const first = s.call("onboarding:rescan");
    const flood = await Promise.all(Array.from({ length: 50 }, () => s.call("onboarding:rescan")));
    expect(s.voice.rescan).toHaveBeenCalledTimes(1);
    expect(flood.every((r) => JSON.stringify(r) === JSON.stringify({ voicevox: true, rvc: false }))).toBe(true);
    s.answer({ rvc: true });
    expect(await first).toEqual({ voicevox: true, rvc: true });
    s.tick(100);
    await s.call("onboarding:rescan");
    expect(s.voice.rescan).toHaveBeenCalledTimes(1); // too soon after the previous one
    s.tick(500);
    const second = s.call("onboarding:rescan");
    expect(s.voice.rescan).toHaveBeenCalledTimes(2);
    s.answer();
    await second;
  });
});

describe("onboarding IPC: name", () => {
  it("cleans the name and writes it only to the identity file, never to onboarding.json", async () => {
    const s = setup();
    expect(await s.call("onboarding:setName", "  Aki‮\u0007  ", true)).toEqual({ ok: true, name: "Aki" });
    expect(s.saved).toEqual([{ name: "Aki", sayName: true }]);
    expect(loadIdentity(s.identityPath).identity).toEqual({ name: "Aki", sayName: true });
    expect(s.data()).toMatchObject({ done: false });
    expect(s.data()).not.toHaveProperty("name");
    expect(existsSync(s.storePath)).toBe(false); // nothing of the name went to data/
    expect(s.identityPath.startsWith(join(s.root, "data"))).toBe(false);
  });

  it("saves a valid katakana reading with the name", async () => {
    const s = setup();
    expect(await s.call("onboarding:setName", "Naflase", true, "ナフラセ")).toEqual({ ok: true, name: "Naflase" });
    expect(s.saved).toEqual([{ name: "Naflase", sayName: true, reading: "ナフラセ" }]);
    expect(loadIdentity(s.identityPath).identity).toEqual({ name: "Naflase", sayName: true, reading: "ナフラセ" });
  });

  it.each([undefined, null, ""])("an absent reading (%j) is simply not saved", async (reading) => {
    const s = setup();
    expect(await s.call("onboarding:setName", "Aki", true, reading)).toEqual({ ok: true, name: "Aki" });
    expect(s.saved).toEqual([{ name: "Aki", sayName: true }]);
  });

  it.each([["Latin letters", "Naflase"], ["hiragana", "なふらせ"], ["25 characters", "ア".repeat(25)], ["blank", "   "], ["a number", 7],
    ["an object", { a: 1 }], ["a bidi mark", "ナ‮フ"]])("refuses the whole call for an invalid reading: %s", async (_l, reading) => {
    const s = setup();
    expect(await s.call("onboarding:setName", "Aki", true, reading)).toEqual({ ok: false, name: null });
    expect(s.saved).toEqual([]);
    expect(existsSync(s.identityPath)).toBe(false);
  });

  it("an identity that cannot be written is refused, and the intro does not count it as named", async () => {
    const s = setup({ identityFails: true });
    await s.call("onboarding:state");
    expect(await s.call("onboarding:setName", "Aki", true)).toEqual({ ok: false, name: null });
    await s.call("onboarding:finish", { introSkipped: false });
    expect(s.grants[0]![0]).not.toContain("nom-recu"); // nameGiven stayed false
  });

  it.each([
    ["a number", 42, true],
    ["an object", { toString: () => "x" }, true],
    ["only control and bidi characters", "‮\u0000⁦", true],
    ["10 000 characters", "a".repeat(10_000), true],
    ["a non-boolean say", "Aki", "true"],
    ["a missing say", "Aki", undefined],
  ])("refuses %s", async (_label, name, say) => {
    const s = setup();
    expect(await s.call("onboarding:setName", name, say)).toEqual({ ok: false, name: null });
    expect(existsSync(s.storePath)).toBe(false);
    expect(s.saved).toEqual([]);
    expect(existsSync(s.identityPath)).toBe(false);
  });

  it("never logs the name", async () => {
    const spies = (["log", "info", "warn", "error", "debug", "trace"] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    const s = setup();
    await s.call("onboarding:state");
    await s.call("onboarding:setName", NAME, true);
    await s.call("onboarding:setName", NAME, "oui");
    await s.call("onboarding:setName", NAME, true, "ナフラセ・秘密");
    await s.callFrom({ ...s.event, sender: {} }, "onboarding:setName", NAME, true);
    await s.call("onboarding:finish", { introSkipped: false });
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(NAME);
  });

  it("after finish the name is in the identity file and no name is left in data/onboarding.json", async () => {
    const s = setup();
    await s.call("onboarding:state");
    await s.call("onboarding:setName", NAME, false);
    await s.call("onboarding:finish", { introSkipped: true });
    const onDisk = readFileSync(s.storePath, "utf8");
    expect(onDisk).not.toContain(NAME);
    expect(onDisk).not.toMatch(/"name"|sayName/);
    expect(loadOnboarding(s.storePath).data).toMatchObject({ done: true });
    expect(loadIdentity(s.identityPath).identity).toEqual({ name: NAME, sayName: false });
    expect(readdirSync(dirname(s.storePath))).toEqual(["onboarding.json"]);
  });
});

describe("onboarding IPC: finish", () => {
  it("refuses finish before state", async () => {
    const s = setup();
    expect(await s.call("onboarding:finish", { introSkipped: false })).toEqual({ skills: [] });
    expect(s.grants).toEqual([]);
    expect(existsSync(s.storePath)).toBe(false);
  });

  it("derives skills from main-side measures only, whatever the renderer sends", async () => {
    const s = setup();
    await s.call("onboarding:state");
    s.tick(300_000);
    const r = await s.call("onboarding:finish", { introSkipped: false, skills: ["x"], durationMs: 1, nameGiven: true, voiceFound: true, refreshes: 9 });
    expect(r).toEqual({ skills: ["eveil-patient", "aube", "contemplation"] });
    expect(s.grants).toHaveLength(1);
    expect(s.grants[0][0]).toEqual(["eveil-patient", "aube", "contemplation"]);
    expect(s.data()).toMatchObject({ done: true, skills: ["eveil-patient", "aube", "contemplation"] });
    expect(s.data().params).toEqual({ durationMs: 300_000, tranche: "matin", voiceFound: false, nameGiven: false, refreshes: 0, introSkipped: false });
  });

  it("counts refreshes, voice found from the service and a given name", async () => {
    const s = setup();
    await s.call("onboarding:state");
    for (let i = 0; i < 2; i++) {
      const p = s.call("onboarding:rescan");
      s.answer({ rvc: i === 1 });
      await p;
      s.tick(600);
    }
    await s.call("onboarding:setName", "Aki", true);
    const r = await s.call("onboarding:finish", { introSkipped: true });
    expect(r).toEqual({ skills: ["eveil-eclair", "aube", "voix-choisie", "nom-recu", "perseverance"] });
  });

  it.each([null, "x", [], { introSkipped: "false" }, {}])("refuses a malformed finish payload %j", async (payload) => {
    const s = setup();
    await s.call("onboarding:state");
    expect(await s.call("onboarding:finish", payload)).toEqual({ skills: [] });
    expect(s.grants).toEqual([]);
  });

  it("is idempotent: a second finish returns the same skills and grants nothing", async () => {
    const s = setup();
    await s.call("onboarding:state");
    const a = await s.call("onboarding:finish", { introSkipped: false });
    s.tick(400_000);
    const b = await s.call("onboarding:finish", { introSkipped: true });
    expect(b).toEqual(a);
    expect(s.grants).toHaveLength(1);
  });

  it("a replayed intro grants nothing and keeps the first skills", async () => {
    const first: OnboardingData = { version: 1, done: false, finishedAt: "2026-01-01T00:00:00.000Z", params: null, skills: ["nuit"] };
    const s = setup({ data: first });
    await s.call("onboarding:state");
    expect(await s.call("onboarding:finish", { introSkipped: false })).toEqual({ skills: ["nuit"] });
    expect(s.grants).toEqual([]);
    expect(s.data()).toMatchObject({ done: true, finishedAt: "2026-01-01T00:00:00.000Z" });
  });

  it("done closes the window once", async () => {
    const s = setup();
    await s.call("onboarding:state");
    await s.call("onboarding:finish", { introSkipped: false });
    expect(await s.call("onboarding:done")).toBe(true);
    await s.call("onboarding:done");
    expect(s.done).toHaveBeenCalledTimes(1);
  });
});

describe("onboarding IPC: voice folder", () => {
  it("creates and opens the configured folder; the renderer path is ignored", async () => {
    const s = setup();
    await s.call("onboarding:openFolder", "/etc", "../../..");
    expect(s.opened).toEqual([join(s.root, "voices", "rvc")]);
    expect(existsSync(join(s.root, "voices", "rvc"))).toBe(true);
  });

  it("honours a relative rvc_dir inside the project", async () => {
    const s = setup({ rvcDir: "modeles/voix" });
    expect(await s.call("onboarding:state")).toMatchObject({ folder: "modeles/voix" });
    await s.call("onboarding:openFolder");
    expect(s.opened).toEqual([join(s.root, "modeles", "voix")]);
  });

  it.each(["../dehors", "/tmp/ailleurs"])("refuses an rvc_dir outside the project (%s) without creating it", async (rvcDir) => {
    const s = setup({ rvcDir });
    await s.call("onboarding:openFolder");
    expect(s.opened).toEqual([]);
    expect(existsSync(join(s.root, "..", "dehors"))).toBe(false);
  });

  it("refuses a symlink escape and creates nothing through it", async () => {
    const outside = realpathSync(mkdtempSync(join(tmpdir(), "sage-out-")));
    const s = setup();
    symlinkSync(outside, join(s.root, "voices"));
    await s.call("onboarding:openFolder");
    expect(s.opened).toEqual([]);
    expect(existsSync(join(outside, "rvc"))).toBe(false);
  });

  it("refuses a final folder that is itself a symlink", async () => {
    const outside = realpathSync(mkdtempSync(join(tmpdir(), "sage-out-")));
    const s = setup();
    mkdirSync(join(s.root, "voices"));
    symlinkSync(outside, join(s.root, "voices", "rvc"));
    await s.call("onboarding:openFolder");
    expect(s.opened).toEqual([]);
  });

  it("rvcFolder resolves the default and ignores a non-string setting", () => {
    expect(rvcFolder("/p", undefined)).toBe("/p/voices/rvc");
    expect(rvcFolder("/p", 42 as unknown as string)).toBe("/p/voices/rvc");
    expect(rvcFolder("/p", "x/y")).toBe("/p/x/y");
  });
});

describe("MeasureSession", () => {
  it("starts once, at the first state", () => {
    let t = new Date(2026, 9, 11, 22, 0, 0);
    const m = new MeasureSession(() => t);
    expect(m.params(false)).toBeNull();
    m.start();
    t = new Date(2026, 9, 11, 23, 0, 0);
    m.start();
    expect(m.params(true)).toMatchObject({ durationMs: 3_600_000, tranche: "soir", introSkipped: true });
  });
});

describe("the name never reaches Claude", () => {
  // T8 may show the name only in local subtitles when sayName is true; it never goes into a prompt.
  const app = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const sources = [
    ...readdirSync(join(app, "brain")).filter((n) => n.endsWith(".ts")).map((n) => join(app, "brain", n)),
    ...["persona.ts", "knowledge.ts", "memory.ts", "memoryStore.ts", "journal.ts", "journalStore.ts"].map((n) => join(app, "core", n)),
  ];
  it.each(sources.map((p) => [p.slice(app.length + 1), p]))("%s does not read the onboarding or identity store", (_name, path) => {
    expect(readFileSync(path, "utf8")).not.toMatch(/onboarding|identit[eé]|nameCall/i);
  });
});

describe("onboarding IPC: language", () => {
  it("state carries the language shown, the system's and whether to ask", async () => {
    expect(await setup({ language: { ask: true, current: "en", system: "en" } }).call("onboarding:state"))
      .toMatchObject({ lang: "en", systemLang: "en", askLanguage: true });
    expect(await setup({ language: { ask: false, current: "fr", system: "en" } }).call("onboarding:state"))
      .toMatchObject({ lang: "fr", systemLang: "en", askLanguage: false });
  });

  it("without language wiring: French, never asked", async () => {
    const s = setup({ language: null });
    expect(await s.call("onboarding:state")).toMatchObject({ lang: "fr", systemLang: "fr", askLanguage: false });
    expect(await s.call("onboarding:setLanguage", "en")).toEqual({ ok: false, lang: null });
  });

  it("a foreign sender learns the defaults only", async () => {
    const s = setup({ language: { current: "en", system: "en" } });
    expect(await s.callFrom({ ...s.event, sender: {} }, "onboarding:state")).toMatchObject({ lang: "fr", systemLang: "fr", askLanguage: false });
  });

  it.each(["fr", "en"] as const)("setLanguage(%s) saves it through main and answers ok", async (lang) => {
    const s = setup();
    await s.call("onboarding:state");
    expect(await s.call("onboarding:setLanguage", lang)).toEqual({ ok: true, lang });
    expect(s.langSaved).toEqual([lang]);
  });

  it.each([["auto"], ["de"], ["EN"], [""], [1], [null], [undefined], [{ toString: () => "en" }], [["en"]]])(
    "setLanguage refuses %j and saves nothing", async (bad) => {
      const s = setup();
      await s.call("onboarding:state");
      expect(await s.call("onboarding:setLanguage", bad)).toEqual({ ok: false, lang: null });
      expect(s.langSaved).toEqual([]);
    });

  it("setLanguage is refused for an existing user (no language step)", async () => {
    const s = setup({ language: { ask: false } });
    await s.call("onboarding:state");
    expect(await s.call("onboarding:setLanguage", "en")).toEqual({ ok: false, lang: null });
    expect(s.langSaved).toEqual([]);
  });

  it("setLanguage answers not ok when main could not save, or throws, without detail", async () => {
    const s = setup({ language: { save: () => false } });
    expect(await s.call("onboarding:setLanguage", "en")).toEqual({ ok: false, lang: null });
    const t = setup({ language: { save: () => { throw new Error("/Users/secret/settings.json"); } } });
    expect(await t.call("onboarding:setLanguage", "en")).toEqual({ ok: false, lang: null });
  });

  it("setLanguage is refused once the onboarding is finished", async () => {
    const s = setup({ rvc: true });
    await s.call("onboarding:state");
    await s.call("onboarding:finish", { introSkipped: true });
    expect(await s.call("onboarding:setLanguage", "en")).toEqual({ ok: false, lang: null });
    expect(s.langSaved).toEqual([]);
  });
});

describe("onboarding IPC: the provider choice", () => {
  it("providers() answers the report and the recommendation, nothing else", async () => {
    const s = setup({ provider: { detect: async () => ({ claude: "installe", codex: "connecte", email: "a@b.c", raw: "/Users/x" }) } });
    const r = await s.call("onboarding:providers");
    expect(r).toEqual({ report: { claude: "installe", codex: "connecte" }, recommended: "codex" });
    expect(JSON.stringify(r)).not.toMatch(/a@b\.c|\/Users/);
  });

  it("recommends Claude when it is connected", async () => {
    const r = await setup().call("onboarding:providers");
    expect(r).toEqual({ report: { claude: "connecte", codex: "installe" }, recommended: "claude" });
  });

  it("a failing or malformed detection gives a neutral answer, no throw, no detail", async () => {
    for (const detect of [() => Promise.reject(new Error("/Users/secret/bin")), async () => null, async () => ({ claude: "x", codex: 3 })]) {
      const r = await setup({ provider: { detect } }).call("onboarding:providers");
      expect(r).toEqual({ report: { claude: "absent", codex: "absent" }, recommended: "claude" });
    }
  });

  it("setProvider saves claude and codex only", async () => {
    const s = setup();
    expect(await s.call("onboarding:setProvider", "codex")).toBe(true);
    expect(await s.call("onboarding:setProvider", "claude")).toBe(true);
    expect(s.providersSaved).toEqual(["codex", "claude"]);
  });

  it.each(["local", "gpt", "", "CLAUDE", "__proto__", 3, null, undefined, {}, ["claude"]])("setProvider refuses %j", async (value) => {
    const s = setup();
    expect(await s.call("onboarding:setProvider", value)).toBe(false);
    expect(s.providersSaved).toEqual([]);
  });

  it("setProvider returns false, without throwing, when the save fails", async () => {
    const s = setup({ provider: { save: () => { throw new Error("/Users/secret/settings.json"); } } });
    expect(await s.call("onboarding:setProvider", "codex")).toBe(false);
  });

  it("is refused once the journey is finished, and without the dependency", async () => {
    expect(await setup({ provider: null }).call("onboarding:setProvider", "claude")).toBe(false);
    expect(await setup({ provider: null }).call("onboarding:providers")).toEqual({ report: { claude: "absent", codex: "absent" }, recommended: "claude" });
    const s = setup();
    await s.call("onboarding:state");
    await s.call("onboarding:finish", { introSkipped: false });
    expect(await s.call("onboarding:setProvider", "codex")).toBe(false);
    expect(s.providersSaved).toEqual([]);
  });
});

// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bodyMarkup } from "./htmlBody.js";

const HTML = readFileSync(join(import.meta.dirname, "../onboarding.html"), "utf8");
const flush = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

/** Boots the real entry point (ui/onboarding.ts) with a fake bridge and media query. */
interface BootOpts { reducedFromMain?: unknown; media?: boolean; stateFails?: boolean; language?: Record<string, unknown>;
  setLanguage?: (lang: unknown) => Promise<unknown>; providers?: () => Promise<unknown>; setProvider?: (p: unknown) => Promise<unknown>;
  onVoiceStatus?: (cb: (status: { voicevox: boolean; rvc: boolean }) => void) => () => void }
async function boot(opts: BootOpts): Promise<Record<string, ReturnType<typeof vi.fn>>> {
  document.body.innerHTML = bodyMarkup(HTML);
  vi.stubGlobal("matchMedia", () => ({ matches: opts.media === true }));
  const bridge = {
    state: vi.fn(() => opts.stateFails ? Promise.reject(new Error("x"))
      : Promise.resolve({ voice: { voicevox: false, rvc: false }, folder: "voices/rvc", reduced: opts.reducedFromMain, ...opts.language })),
    providers: vi.fn(opts.providers ?? (() => Promise.resolve({ report: { claude: "connecte", codex: "installe" }, recommended: "claude" }))),
    setProvider: vi.fn(opts.setProvider ?? (() => Promise.resolve(true))),
    rescan: vi.fn(), openFolder: vi.fn(), setName: vi.fn(), finish: vi.fn(), done: vi.fn(),
    onVoiceStatus: vi.fn(opts.onVoiceStatus ?? (() => () => {})),
    setLanguage: vi.fn(opts.setLanguage ?? ((lang: unknown) => Promise.resolve({ ok: true, lang }))),
  };
  (window as unknown as { onboarding: unknown }).onboarding = bridge;
  vi.resetModules();
  await import("../onboarding.js");
  await flush();
  return bridge;
}
const isReduced = (): boolean => document.getElementById("ob")!.classList.contains("reduced");

describe("onboarding entry: reduced motion", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("honours app.animations = reduit sent by main, with no auto-advance of the intro", async () => {
    await boot({ reducedFromMain: true });
    expect(isReduced()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(document.querySelector(".intro")!.classList.contains("seq")).toBe(false); // final state at once
  });

  it("honours the media query alone", async () => {
    await boot({ reducedFromMain: false, media: true });
    expect(isReduced()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stays animated when neither asks for reduced motion", async () => {
    await boot({ reducedFromMain: false });
    expect(isReduced()).toBe(false);
    expect(vi.getTimerCount()).toBe(0); // the intro is sequenced on the motion kit and never leaves by itself
    expect(document.querySelector(".intro")!.classList.contains("seq")).toBe(true);
    expect(document.querySelector(".intro .pass")).not.toBeNull(); // « Passer » from the first frame
  });

  it("falls back to the media query when main does not answer", async () => {
    await boot({ stateFails: true, media: true });
    expect(isReduced()).toBe(true);
  });
});

describe("onboarding entry: language step", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    (await import("../../core/i18n.js")).setLanguage("fr");
  });
  const step = () => document.getElementById("ob")!.dataset.step;
  const click = (lang: string) => document.querySelector<HTMLButtonElement>(`.langs .btn[lang="${lang}"]`)!.click();

  it("a first launch opens on it, the language main gives preselected, and the intro does not run by itself yet", async () => {
    await boot({ language: { askLanguage: true, lang: "en", systemLang: "en" } });
    expect(step()).toBe("lang");
    expect(document.querySelector(".langs .btn.sel")!.getAttribute("lang")).toBe("en");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("existing users (and a replayed intro) start on the intro", async () => {
    await boot({ language: { askLanguage: false, lang: "en", systemLang: "en" } });
    expect(step()).toBe("intro");
    expect(document.documentElement.lang).toBe("en");
  });

  it("preselects the system language even when the saved language differs", async () => {
    await boot({ language: { askLanguage: true, lang: "fr", systemLang: "en" } });
    expect(document.querySelector(".langs .btn.sel")!.getAttribute("lang")).toBe("en");
    expect(document.activeElement).toBe(document.querySelector(".langs .btn.sel"));
  });

  it("updates the title and touched onboarding titles after choosing English", async () => {
    await boot({ language: { askLanguage: true, lang: "fr", systemLang: "fr" } });
    click("en");
    await flush();
    expect(document.title).toBe("Birth — Great Sage");
    document.querySelector<HTMLButtonElement>(".intro .btn.yes")!.click();
    await flush();
    expect(document.querySelector("h1")!.textContent).toBe("Who should think for you?");
    document.querySelector<HTMLButtonElement>(".pfoot ~ .btn.skip")!.click();
    expect(document.querySelector("h1")!.textContent).toBe("Voice check");
  });

  it("an older main without the language fields starts on the intro, in French", async () => {
    await boot({});
    expect(step()).toBe("intro");
    expect(document.documentElement.lang).toBe("fr");
  });

  it("choosing sends it to main, then the intro starts in that language", async () => {
    const bridge = await boot({ language: { askLanguage: true, lang: "fr", systemLang: "fr" } });
    click("en");
    click("en"); // a double click sends it once
    await flush();
    expect(bridge.setLanguage).toHaveBeenCalledTimes(1);
    expect(bridge.setLanguage).toHaveBeenCalledWith("en");
    expect(step()).toBe("intro");
    expect(document.documentElement.lang).toBe("en");
    expect((await import("../../core/i18n.js")).getLanguage()).toBe("en");
    expect(vi.getTimerCount()).toBe(0); // now the intro plays (on the motion kit, no timer, no auto-advance)
    expect(document.querySelector(".intro")!.classList.contains("seq")).toBe(true);
  });

  it("a refusal (or a failed call) keeps the step with the error, and a retry works", async () => {
    let answer: Promise<unknown> = Promise.resolve({ ok: false, lang: null });
    const bridge = await boot({ language: { askLanguage: true, lang: "fr", systemLang: "fr" }, setLanguage: () => answer });
    click("fr");
    await flush();
    expect(step()).toBe("lang");
    expect(document.querySelector(".langwrap .err")!.textContent).not.toBe("");
    answer = Promise.reject(new Error("x"));
    click("fr");
    await flush();
    expect(step()).toBe("lang");
    answer = Promise.resolve({ ok: true, lang: "fr" });
    click("fr");
    await flush();
    expect(bridge.setLanguage).toHaveBeenCalledTimes(3);
    expect(step()).toBe("intro");
  });
});

describe("onboarding entry: provider step", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const step = () => document.getElementById("ob")!.dataset.step;
  const card = (id: string) => document.querySelector<HTMLButtonElement>(`.pcard[data-provider="${id}"]`)!;
  async function toProvider(opts: BootOpts = {}) {
    const bridge = await boot(opts);
    document.querySelector<HTMLButtonElement>(".intro .btn.yes")!.click();
    await flush();
    return bridge;
  }

  it("the intro leads to it; main's report fills the cards and the recommendation", async () => {
    const bridge = await toProvider();
    expect(step()).toBe("provider");
    expect(bridge.providers).toHaveBeenCalledTimes(1);
    expect(card("claude").classList.contains("rec")).toBe(true);
    expect(card("codex").querySelector(".pst")!.textContent).toBe("trouvé, non connecté");
  });

  it("choosing Codex saves it in main, then the voice step opens", async () => {
    const bridge = await toProvider();
    card("codex").click();
    card("codex").click(); // double click: sent once
    await flush();
    expect(bridge.setProvider).toHaveBeenCalledTimes(1);
    expect(bridge.setProvider).toHaveBeenCalledWith("codex");
    expect(step()).toBe("voice");
  });

  it("updates voice discovery when the service reports a model change", async () => {
    let notify!: (status: { voicevox: boolean; rvc: boolean }) => void;
    await toProvider({ onVoiceStatus: (cb) => { notify = cb; return () => {}; } });
    document.querySelector<HTMLButtonElement>(".pfoot ~ .btn.skip")!.click();
    await flush();
    expect(step()).toBe("voice");
    notify({ voicevox: true, rvc: true });
    await flush();
    expect([...document.querySelectorAll("button")].map((button) => button.textContent)).toContain("CONTINUER");
    expect(document.querySelector(".row")!.textContent).toContain("TROUVÉ");
  });

  it("a refused or failed save keeps the step with an error, and a retry works", async () => {
    let answer: Promise<unknown> = Promise.resolve(false);
    const bridge = await toProvider({ setProvider: () => answer });
    card("claude").click();
    await flush();
    expect(step()).toBe("provider");
    expect(document.querySelector(".wrap .err")!.textContent).not.toBe("");
    answer = Promise.reject(new Error("x"));
    card("claude").click();
    await flush();
    expect(step()).toBe("provider");
    answer = Promise.resolve(true);
    card("claude").click();
    await flush();
    expect(bridge.setProvider).toHaveBeenCalledTimes(3);
    expect(step()).toBe("voice");
  });

  it("ignoring the choice (PASSER; Escape is the same action, tested in the view) saves nothing and keeps Claude", async () => {
    const bridge = await toProvider();
    document.querySelector<HTMLButtonElement>(".pfoot ~ .btn.skip")!.click();
    await flush();
    expect(step()).toBe("voice");
    expect(bridge.setProvider).not.toHaveBeenCalled();
  });

  it("PASSER does nothing while a choice is being saved (no race with the in-flight save)", async () => {
    let resolve!: (v: unknown) => void;
    const bridge = await toProvider({ setProvider: () => new Promise((r) => { resolve = r; }) });
    card("codex").click();
    document.querySelector<HTMLButtonElement>(".pfoot ~ .btn.skip")!.click();
    await flush();
    expect(step()).toBe("provider");
    resolve(true);
    await flush();
    expect(step()).toBe("voice");
    expect(bridge.setProvider).toHaveBeenCalledWith("codex");
  });

  it("the greyed local card sends nothing", async () => {
    const bridge = await toProvider();
    card("local").click();
    await flush();
    expect(step()).toBe("provider");
    expect(bridge.setProvider).not.toHaveBeenCalled();
  });

  it("provider-only mode: Escape on the provider step saves nothing and closes the window", async () => {
    const bridge = await boot({ language: { only: "provider" } });
    bridge.finish.mockResolvedValue({ skills: [] });
    bridge.done.mockResolvedValue(undefined);
    expect(step()).toBe("provider");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flush();
    expect(bridge.setProvider).not.toHaveBeenCalled();
    expect(bridge.finish).toHaveBeenCalledTimes(1);
    expect(bridge.done).toHaveBeenCalledTimes(1);
  });

  it("when detection fails, Claude can still be chosen", async () => {
    const bridge = await toProvider({ providers: () => Promise.reject(new Error("x")) });
    expect(card("claude").querySelector(".pst")!.textContent).toBe("vérification…");
    card("claude").click();
    await flush();
    expect(bridge.setProvider).toHaveBeenCalledWith("claude");
    expect(step()).toBe("voice");
  });
});

// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const HTML = readFileSync(join(import.meta.dirname, "../onboarding.html"), "utf8");
const flush = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

/** Boots the real entry point (ui/onboarding.ts) with a fake bridge and media query. */
interface BootOpts { reducedFromMain?: unknown; media?: boolean; stateFails?: boolean; language?: Record<string, unknown>;
  setLanguage?: (lang: unknown) => Promise<unknown> }
async function boot(opts: BootOpts): Promise<Record<string, ReturnType<typeof vi.fn>>> {
  document.body.innerHTML = HTML.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
  vi.stubGlobal("matchMedia", () => ({ matches: opts.media === true }));
  const bridge = {
    state: vi.fn(() => opts.stateFails ? Promise.reject(new Error("x"))
      : Promise.resolve({ voice: { voicevox: false, rvc: false }, folder: "voices/rvc", reduced: opts.reducedFromMain, ...opts.language })),
    rescan: vi.fn(), openFolder: vi.fn(), setName: vi.fn(), finish: vi.fn(), done: vi.fn(),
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

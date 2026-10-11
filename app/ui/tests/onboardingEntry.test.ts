// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const HTML = readFileSync(join(import.meta.dirname, "../onboarding.html"), "utf8");
const flush = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

/** Boots the real entry point (ui/onboarding.ts) with a fake bridge and media query. */
async function boot(opts: { reducedFromMain?: unknown; media?: boolean; stateFails?: boolean }): Promise<void> {
  document.body.innerHTML = HTML.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
  vi.stubGlobal("matchMedia", () => ({ matches: opts.media === true }));
  (window as unknown as { onboarding: unknown }).onboarding = {
    state: vi.fn(() => opts.stateFails ? Promise.reject(new Error("x"))
      : Promise.resolve({ voice: { voicevox: false, rvc: false }, folder: "voices/rvc", reduced: opts.reducedFromMain })),
    rescan: vi.fn(), openFolder: vi.fn(), setName: vi.fn(), finish: vi.fn(), done: vi.fn(),
  };
  vi.resetModules();
  await import("../onboarding.js");
  await flush();
}
const isReduced = (): boolean => document.getElementById("ob")!.classList.contains("reduced");

describe("onboarding entry: reduced motion", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("honours app.animations = reduit sent by main, with no auto-advance of the intro", async () => {
    await boot({ reducedFromMain: true });
    expect(isReduced()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("honours the media query alone", async () => {
    await boot({ reducedFromMain: false, media: true });
    expect(isReduced()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stays animated when neither asks for reduced motion", async () => {
    await boot({ reducedFromMain: false });
    expect(isReduced()).toBe(false);
    expect(vi.getTimerCount()).toBe(1); // the intro runs by itself
  });

  it("falls back to the media query when main does not answer", async () => {
    await boot({ stateFails: true, media: true });
    expect(isReduced()).toBe(true);
  });
});

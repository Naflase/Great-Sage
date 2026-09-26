import { describe, expect, it } from "vitest";
import { openTarget } from "../open.js";

function deps(appWorks = true) {
  const calls: string[] = [];
  return {
    calls,
    d: {
      openUrl: async (url: string) => { calls.push(`url ${url}`); },
      openApp: async (name: string) => { calls.push(`app ${name}`); if (!appWorks) throw new Error("not found"); },
    },
  };
}

describe("openTarget", () => {
  it("opens https sites in the browser", async () => {
    const { calls, d } = deps();
    expect(await openTarget("https://www.youtube.com", d)).toBe(true);
    expect(calls).toEqual(["url https://www.youtube.com"]);
  });

  it("opens apps by name", async () => {
    const { calls, d } = deps();
    expect(await openTarget("app:Discord", d)).toBe(true);
    expect(calls).toEqual(["app Discord"]);
  });

  it("falls back to Discord's website when the app does not open", async () => {
    const { calls, d } = deps(false);
    expect(await openTarget("app:Discord", d)).toBe(true);
    expect(calls).toEqual(["app Discord", "url https://discord.com/app"]);
  });

  it("reports failure for an app with no fallback, and refuses anything else", async () => {
    const { calls, d } = deps(false);
    expect(await openTarget("app:Inconnu", d)).toBe(false);
    expect(await openTarget("javascript:alert(1)", d)).toBe(false);
    expect(await openTarget("file:///etc/passwd", d)).toBe(false);
    expect(calls).toEqual(["app Inconnu"]);
  });
});

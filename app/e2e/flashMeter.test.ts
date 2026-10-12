import { describe, expect, it } from "vitest";
import { Window } from "happy-dom";
import { launchMeterBrowser, measureFlashes } from "./flash/capture.js";
import { THRESHOLDS, verdict } from "./flash/analysis.js";

/**
 * Flash meter (needs a browser, never part of the default suite): RUN_FLASH=1 npx vitest run e2e/flashMeter.test.ts
 * It replays pages alone in headless Brave (FLASH_BROWSER=<path> to change it), animations slowed to 0.25 so the screenshots keep up,
 * and checks <= 3 strong changes / s on any 25 % zone and no 25 % zone above luminance 0.8.
 * For an app scene, trigger it on a Page then call measureFlashes(page, { durationMs, rate }) and verdict(...).
 */
const STROBE = `<style>html,body{margin:0;background:#000}div{position:fixed;inset:0;background:#fff;animation:s .2s linear infinite}@keyframes s{0%,49%{opacity:0}50%,100%{opacity:1}}</style><div></div>`;
const CALM = `<style>html,body{margin:0;background:#02060f}div{position:fixed;left:30%;top:30%;width:40%;height:40%;background:#3a7bd5;animation:b 2.4s ease-in-out infinite alternate}@keyframes b{from{opacity:.2}to{opacity:.6}}</style><div></div>`;
const SLAB = `<style>html,body{margin:0;background:#02060f}div{position:fixed;inset:0;background:#fff;opacity:0;animation:w .4s ease-out .3s forwards}@keyframes w{to{opacity:.95}}</style><div></div>`;
const VIEW = { width: 640, height: 360 };

describe.skipIf(!process.env.RUN_FLASH)("flash meter", () => {
  it("fails a 5 Hz full-screen strobe and a bright slab, passes a calm pulse", async () => {
    const browser = await launchMeterBrowser();
    try {
      const page = await browser.newPage({ viewport: VIEW });
      const run = async (html: string, ms: number) => { await page.setContent(html); return measureFlashes(page, { durationMs: ms, rate: 0.25 }); };
      const strobe = await run(STROBE, 2000);
      expect(strobe.chg, JSON.stringify(strobe)).toBeGreaterThan(THRESHOLDS.maxChangesPerSecond);
      expect(verdict(strobe).ok).toBe(false);
      const slab = await run(SLAB, 2000);
      expect(slab.lmax, JSON.stringify(slab)).toBeGreaterThan(THRESHOLDS.maxZoneLuminance);
      expect(verdict(slab).ok).toBe(false);
      const calm = await run(CALM, 3000);
      expect(verdict(calm).reasons, JSON.stringify(calm)).toEqual([]);
    } finally { await browser.close(); }
  }, 120_000);

  it("keeps real skill cards under the thresholds", async () => {
    const dom = new Window(); // skillCardSvg parses and serialises its schema with the DOM
    Object.assign(globalThis, { DOMParser: dom.DOMParser, XMLSerializer: dom.XMLSerializer });
    const { skillCardSvg } = await import("../ui/skillCard.js");
    const { SKILL_SCHEMAS } = await import("../ui/assets/skills/index.js");
    const browser = await launchMeterBrowser();
    try {
      const page = await browser.newPage({ viewport: { width: 960, height: 360 } });
      for (const id of ["grand-sage", "nuit", "eveil-eclair"]) {
        const svg = skillCardSvg({ id, kanji: "大賢者", nom: id.toUpperCase(), code: "ID 001", micro: ["ACQUISITION"], schema: SKILL_SCHEMAS[id]! });
        await page.setContent(`<style>html,body{margin:0;background:#02060f}svg{width:960px;height:360px;display:block}</style>${svg}`);
        const m = await measureFlashes(page, { durationMs: 8500, rate: 0.25 });
        const v = verdict(m);
        expect(v.reasons, `${id} ${JSON.stringify(m)}`).toEqual([]);
      }
    } finally { await browser.close(); }
  }, 300_000);
});

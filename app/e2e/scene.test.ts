import { it, type Resources } from "./resources.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("work scene (fake mode)", () => {
  async function launch(resources: Resources, evolved: boolean, demo = "analyse ce projet") {
    mkdirSync(OUT, { recursive: true });
    const growth = join(resources.tempDir("sage-scene-"), "croissance.json");
    writeFileSync(growth, JSON.stringify({ version: 1, points: evolved ? 100_000 : 0, evolution: evolved ? "2026-09-27T00:00:00.000Z" : null }));
    const app = await resources.launch({ args: [APP, `--user-data-dir=${resources.tempDir("sage-e2e-")}`],
      env: { ...process.env, SAGE_FAKE: "1", SAGE_DEMO: demo, SAGE_GROWTH_FILE: growth } });
    return { app, page: await app.firstWindow() };
  }

  for (const [name, evolved] of [["grand-sage", false], ["raphael", true]] as const) {
    it(`draws the ${name} scene while working, then stops at rest`, async ({ resources }) => {
      const { app, page } = await launch(resources, evolved);
      await page.waitForSelector('#sage[data-phase="travail"][data-anim="on"]', { timeout: 10_000 });
      await page.waitForTimeout(2500); // a few files lit up
      await page.screenshot({ path: join(OUT, `scene-${name}.png`) });
      await page.locator("#mini").screenshot({ path: join(OUT, `mini-${name}.png`) });
      const raw = await page.getAttribute("#sage", "data-frame-ms");
      expect(raw).not.toBeNull(); // a missing measure must not pass as 0 ms
      const frameMs = Number(raw);
      console.log(`[scene] ${name}: ${frameMs} ms par image`);
      expect(frameMs).toBeLessThan(16);
      await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 20_000 });
      await page.waitForTimeout(900); // settled behind the announcement
      expect(await page.getAttribute("#sage", "data-anim")).toBe("on");
      await page.screenshot({ path: join(OUT, `annonce-${name}.png`) });
      await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 20_000 });
      expect(await page.getAttribute("#sage", "data-anim")).toBe("off");
      await resources.close(app);
    }, 60_000);
  }

  it("a failed task is announced over a red scene", async ({ resources }) => {
    const { app, page } = await launch(resources, false, "vérifie que le projet échoue");
    await page.waitForSelector('#sage[data-phase="annonce"][data-result="failure"]', { timeout: 40_000 }); // after 3 attempts
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(OUT, "annonce-echec.png") });
    await resources.close(app);
  }, 90_000);
});

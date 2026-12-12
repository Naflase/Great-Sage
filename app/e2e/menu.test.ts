import { fakeEnv, it } from "./resources.js";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode: « Grand Sage, menu », then Confirmations ▸ Automatique by click. `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("ring menu (fake mode)", () => {
  it("opens the ring around the orb, goes to Confirmations and sets Automatique", async ({ resources }) => {
    mkdirSync(OUT, { recursive: true });
    const dir = resources.tempDir("sage-menu-e2e-");
    const settings = join(dir, "settings.json");
    const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: "menu" }) });
    const page = await app.firstWindow();
    await page.waitForSelector('#ring-menu[data-page="main"] .node[data-key="confirmations"]', { timeout: 15_000 });
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(OUT, "menu-1-principal.png") });
    expect(await page.locator("#ring-menu .node").count()).toBe(15); // includes the provider, League coach and display entries
    expect(await page.evaluate(() => { // really drawn: no card over another, nor outside the window
      const r = [...document.querySelectorAll("#ring-menu .node")].map((n) => n.getBoundingClientRect());
      return r.some((a, i) => a.left < 0 || a.top < 0 || a.right > innerWidth || a.bottom > innerHeight
        || r.slice(i + 1).some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
    })).toBe(false);
    await page.click('#ring-menu .node[data-key="confirmations"]');
    await page.waitForSelector('#ring-menu[data-page="confirmations"] .node[data-key="auto"]', { timeout: 15_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(OUT, "menu-2-confirmations.png") });
    await page.click('#ring-menu .node[data-key="auto"]');
    await page.waitForSelector('#ring-menu[data-page=""]', { state: "attached", timeout: 5_000 });
    await expect.poll(() => { try { return JSON.parse(readFileSync(settings, "utf8")).brain.confirmation; } catch { return undefined; } },
      { timeout: 15_000, interval: 100 }).toBe("auto");
    await page.waitForTimeout(500); // capture once the closing animation has settled
    await page.screenshot({ path: join(OUT, "menu-3-ferme.png") });
    await resources.close(app);
  }, 60_000);
});

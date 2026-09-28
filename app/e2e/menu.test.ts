import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode: « Grand Sage, menu », then Confirmations ▸ Automatique by click. `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("ring menu (fake mode)", () => {
  it("opens the ring around the orb, goes to Confirmations and sets Automatique", async () => {
    mkdirSync(OUT, { recursive: true });
    const dir = mkdtempSync(join(tmpdir(), "sage-menu-e2e-"));
    const settings = join(dir, "settings.json");
    const app = await electron.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: { ...process.env, SAGE_FAKE: "1", SAGE_DEMO: "menu",
      SAGE_SETTINGS_FILE: settings, SAGE_GROWTH_FILE: join(dir, "c.json"), SAGE_MEMORY_FILE: join(dir, "m.json"),
      SAGE_JOURNAL_FILE: join(dir, "j.json"), SAGE_SUGGESTIONS_FILE: join(dir, "s.json") } });
    const page = await app.firstWindow();
    await page.waitForSelector('#ring-menu[data-page="main"] .node[data-key="confirmations"]', { timeout: 15_000 });
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(OUT, "menu-1-principal.png") });
    expect(await page.locator("#ring-menu .node").count()).toBe(6);
    await page.click('#ring-menu .node[data-key="confirmations"]');
    await page.waitForSelector('#ring-menu[data-page="confirmations"] .node[data-key="auto"]', { timeout: 5_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(OUT, "menu-2-confirmations.png") });
    await page.click('#ring-menu .node[data-key="auto"]');
    await page.waitForSelector('#ring-menu[data-page=""]', { state: "attached", timeout: 5_000 });
    await page.waitForTimeout(500);
    expect(JSON.parse(readFileSync(settings, "utf8")).brain.confirmation).toBe("auto");
    await page.screenshot({ path: join(OUT, "menu-3-ferme.png") });
    await app.close();
  }, 60_000);
});

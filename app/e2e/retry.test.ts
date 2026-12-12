import { fakeEnv, it, writeAppSettings } from "./resources.js";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode: « réessaie … » fails once, then succeeds on the second attempt. `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("automatic retry (fake mode)", () => {
  it("shows Failed, then Repeating attempt 2/3, then reports the success of the second attempt", async ({ resources }) => {
    mkdirSync(OUT, { recursive: true });
    const dir = resources.tempDir("sage-retry-e2e-");
    writeAppSettings(dir, { affichage: "scene" }); // the big scene, now a setting
    const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: "réessaie d'analyser le build" }) });
    const page = await app.firstWindow();
    await page.waitForSelector('#retry[data-stage="failed"]', { timeout: 20_000 });
    await page.waitForTimeout(700); // capture the failed stage mid-animation (already reached)
    await page.screenshot({ path: join(OUT, "retry-1-failed.png") });
    await page.waitForSelector('#retry[data-stage="retrying"]', { timeout: 20_000 });
    expect(await page.textContent("#retry .retry-count")).toBe("2/3");
    await page.waitForTimeout(400); // capture the retrying stage mid-animation (already reached and asserted)
    await page.screenshot({ path: join(OUT, "retry-2-repeating.png") });
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 20_000 });
    expect(await page.textContent("#sub-fr")).toContain("Réussi à la 2ᵉ tentative.");
    await page.screenshot({ path: join(OUT, "retry-3-reussi.png") });
    await resources.close(app);
  }, 90_000);
});

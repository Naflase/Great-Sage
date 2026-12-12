import { fakeEnv, it, writeAppSettings } from "./resources.js";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

describe.skipIf(!process.env.RUN_E2E)("appearances (fake mode)", () => {
  it("panel C then report B", async ({ resources }) => {
    mkdirSync(OUT, { recursive: true });
    const dir = resources.tempDir("sage-appear-e2e-");
    writeAppSettings(dir, { affichage: "scene" });
    const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: "analyse ce projet" }) });
    const page = await app.firstWindow();
    await page.waitForSelector('#sage[data-phase="travail"]', { timeout: 20_000 });
    await page.waitForTimeout(450); // capture the panel mid-animation: the travail phase that starts it is already reached
    await page.screenshot({ path: join(OUT, "appear-panel.png") });
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 20_000 });
    await page.waitForTimeout(350); // capture the report mid-animation: the annonce phase that starts it is already reached
    await page.screenshot({ path: join(OUT, "appear-report.png") });
    await resources.close(app);
  }, 60_000);
});

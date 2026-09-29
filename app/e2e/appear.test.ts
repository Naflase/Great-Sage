import { it } from "./resources.js";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

describe.skipIf(!process.env.RUN_E2E)("appearances (fake mode)", () => {
  it("panel C then report B", async ({ resources }) => {
    mkdirSync(OUT, { recursive: true });
    const dir = resources.tempDir("sage-appear-e2e-");
    const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: { ...process.env, SAGE_FAKE: "1",
      SAGE_DEMO: "analyse ce projet", SAGE_GROWTH_FILE: join(dir, "c.json"), SAGE_MEMORY_FILE: join(dir, "m.json"),
      SAGE_JOURNAL_FILE: join(dir, "j.json"), SAGE_SUGGESTIONS_FILE: join(dir, "s.json") } });
    const page = await app.firstWindow();
    await page.waitForSelector('#sage[data-phase="travail"]', { timeout: 10_000 });
    await page.waitForTimeout(450);
    await page.screenshot({ path: join(OUT, "appear-panel.png") });
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 15_000 });
    await page.waitForTimeout(350);
    await page.screenshot({ path: join(OUT, "appear-report.png") });
    await resources.close(app);
  }, 60_000);
});

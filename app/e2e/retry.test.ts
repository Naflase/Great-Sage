import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode: « réessaie … » fails once, then succeeds on the second attempt. `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("automatic retry (fake mode)", () => {
  it("shows Failed, then Repeating attempt 2/3, then reports the success of the second attempt", async () => {
    mkdirSync(OUT, { recursive: true });
    const dir = mkdtempSync(join(tmpdir(), "sage-retry-e2e-"));
    const app = await electron.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: { ...process.env, SAGE_FAKE: "1",
      SAGE_DEMO: "réessaie d'analyser le build", SAGE_GROWTH_FILE: join(dir, "c.json"), SAGE_MEMORY_FILE: join(dir, "m.json"),
      SAGE_JOURNAL_FILE: join(dir, "j.json"), SAGE_SUGGESTIONS_FILE: join(dir, "s.json") } });
    const page = await app.firstWindow();
    await page.waitForSelector('#retry[data-stage="failed"]', { timeout: 15_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(OUT, "retry-1-failed.png") });
    await page.waitForSelector('#retry[data-stage="retrying"]', { timeout: 15_000 });
    expect(await page.textContent("#retry .retry-count")).toBe("2/3");
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(OUT, "retry-2-repeating.png") });
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 20_000 });
    expect(await page.textContent("#sub-fr")).toContain("Réussi à la 2ᵉ tentative.");
    await page.screenshot({ path: join(OUT, "retry-3-reussi.png") });
    await app.close();
  }, 90_000);
});

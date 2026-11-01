import { fakeEnv, it, readDataFile, type Resources } from "./resources.js";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";

const APP = join(import.meta.dirname, "..");

const onboardingPage = (app: ElectronApplication): Page | undefined => app.windows().find((w) => w.url().includes("onboarding.html"));
async function waitOnboarding(app: ElectronApplication): Promise<Page> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const page = onboardingPage(app);
    if (page) return page;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("the onboarding window never opened");
}
/** identite.json is encrypted at rest: read through the test key (plain files read as they are) */
const json = (path: string) => JSON.parse(readDataFile(path)) as Record<string, unknown>;

// Fake mode, one temp folder per test: SAGE_ONBOARDING=1 forces the first launch; a written onboarding.json is then respected.
describe.skipIf(!process.env.RUN_E2E)("Onboarding (fake mode)", () => {
  async function launch(resources: Resources, data: string, fake: string, extra: Record<string, string> = {}) {
    const env = fakeEnv(fake, { SAGE_ONBOARDING: "1", ...extra });
    return resources.launch({ args: [APP, `--user-data-dir=${data}`], env });
  }

  it("walks the whole intro, writes onboarding.json and the skills, and is not replayed", async ({ resources }) => {
    const data = resources.tempDir("sage-e2e-");
    const fake = resources.tempDir("sage-onb-");
    const app = await launch(resources, data, fake);
    const page = await waitOnboarding(app);
    await page.waitForSelector('#ob[data-step="lang"]');
    expect(await page.locator(".langs .btn.sel").evaluate((b) => document.activeElement === b)).toBe(true);
    await page.focus('.langs button[lang="fr"]');
    await page.keyboard.press("Enter");
    await page.waitForSelector('#ob[data-step="intro"]');
    expect(json(join(fake, "settings.json"))).toMatchObject({ app: { language: "fr" } });
    await page.keyboard.press("Escape"); // intro skipped
    await page.waitForSelector('#ob[data-step="provider"]');
    await page.keyboard.press("Escape"); // provider choice skipped: Claude stays
    await page.waitForSelector('#ob[data-step="voice"]');
    await page.click('button:has-text("RAFRAÎCHIR")'); // the fake voice finds the RVC model on the first rescan
    await page.click('button.yes:has-text("CONTINUER")');
    await page.waitForSelector('#ob[data-step="name"]');
    await page.fill("#nom", "Aki");
    const closed = page.waitForEvent("close", { timeout: 60_000 });
    await page.press("#nom", "Enter");
    await page.waitForSelector('#ob[data-step="fin"]');
    await page.waitForSelector("#fin-host");
    await page.keyboard.press("Escape"); // straight to the summary
    await closed; // « onboarding:done » closes the window, the desktop orb appears
    const onboarding = json(join(fake, "onboarding.json"));
    expect(onboarding.done).toBe(true);
    expect(typeof onboarding.finishedAt).toBe("string");
    const skills = onboarding.skills as string[];
    expect(skills.length).toBeGreaterThan(0);
    expect(onboarding).not.toHaveProperty("name"); // the name lives outside the project tree
    expect(json(join(fake, "identite.json"))).toMatchObject({ name: "Aki", sayName: false });
    const growth = json(join(fake, "croissance.json")) as { competences: Array<{ id: string }> };
    const owned = growth.competences.map((c) => c.id);
    for (const id of skills) expect(owned.some((o) => o.includes(id))).toBe(true);
    await resources.close(app);

    // second launch: same data, no window
    const again = await launch(resources, data, fake);
    const overlay = await again.firstWindow();
    await overlay.waitForSelector('#sage[data-phase="veille"]', { timeout: 20_000 });
    await new Promise((r) => setTimeout(r, 1500));
    expect(onboardingPage(again)).toBeUndefined();
    expect(json(join(fake, "onboarding.json")).finishedAt).toBe(onboarding.finishedAt);
    await resources.close(again);
  }, 120_000);

  it("fake mode without SAGE_ONBOARDING behaves as before: no onboarding window, no file", async ({ resources }) => {
    const fake = resources.tempDir("sage-onb-");
    const env = fakeEnv(fake);
    const app = await resources.launch({ args: [APP, `--user-data-dir=${resources.tempDir("sage-e2e-")}`], env });
    const overlay = await app.firstWindow();
    await overlay.waitForSelector('#sage[data-phase="veille"]', { timeout: 20_000 });
    expect(onboardingPage(app)).toBeUndefined();
    expect(existsSync(join(fake, "onboarding.json"))).toBe(false);
    await resources.close(app);
  }, 60_000);
});

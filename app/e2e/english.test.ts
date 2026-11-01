import { fakeEnv, it, type Resources } from "./resources.js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";

const APP = join(import.meta.dirname, "..");

// English smoke: settings.json app.language = "en" in fake mode. The overlay, the ring menu and the onboarding must speak American
// English, say « Great Sage » and never « Grand Sage ». `npm run build` first, then RUN_E2E=1.
describe.skipIf(!process.env.RUN_E2E)("English version (fake mode)", () => {
  async function launch(resources: Resources, extra: Record<string, string>) {
    const fake = resources.tempDir("sage-en-");
    writeFileSync(join(fake, "settings.json"), JSON.stringify({ app: { language: "en" } }));
    const env = fakeEnv(fake, extra);
    const app = await resources.launch({ args: [APP, `--user-data-dir=${join(fake, "ud")}`], env });
    return { app, fake };
  }
  const bodyText = (page: Page) => page.evaluate(() => document.body.innerText + " " + document.title);
  const noFrenchName = (text: string) => expect(text).not.toMatch(/Grand Sage/);

  it("shows the overlay in English", async ({ resources }) => {
    const { app } = await launch(resources, {});
    const page = await app.firstWindow();
    await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 20_000 });
    expect(await page.title()).toBe("Great Sage");
    expect(await page.getAttribute("#mini", "aria-label")).toBe("Write to the Great Sage");
    expect(await page.getAttribute("#typed-input", "placeholder")).toBe("Type your request…");
    const html = await page.content();
    expect(html).not.toMatch(/Grand Sage/);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("en");
    await resources.close(app);
  }, 60_000);

  it("shows the ring menu in English", async ({ resources }) => {
    const { app } = await launch(resources, { SAGE_DEMO: "menu" });
    const page = await app.firstWindow();
    await page.waitForSelector('#ring-menu[data-page="main"] .node[data-key="confirmations"]', { timeout: 15_000 });
    const text = await bodyText(page);
    expect(text).toContain("Growth");
    expect(text).not.toMatch(/Croissance|Mémoire/);
    noFrenchName(text);
    await resources.close(app);
  }, 60_000);

  it("shows the onboarding in English", async ({ resources }) => {
    const { app } = await launch(resources, { SAGE_ONBOARDING: "1" });
    const deadline = Date.now() + 20_000;
    let page: Page | undefined;
    const find = (a: ElectronApplication) => a.windows().find((w) => w.url().includes("onboarding.html"));
    while (!(page = find(app)) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    if (!page) throw new Error("the onboarding window never opened");
    await page.waitForSelector('#ob[data-step="lang"]');
    await page.focus('.langs button[lang="en"]');
    await page.keyboard.press("Enter");
    await page.waitForSelector('#ob[data-step="intro"]');
    expect(await page.title()).toBe("Birth — Great Sage");
    const text = await bodyText(page);
    expect(text).toContain("Great Sage");
    noFrenchName(text);
    await page.keyboard.press("Escape"); // intro skipped
    await page.waitForSelector('#ob[data-step="provider"]');
    await page.keyboard.press("Escape"); // provider choice skipped: Claude stays
    await page.waitForSelector('#ob[data-step="voice"]');
    const voice = await bodyText(page);
    expect(voice).not.toMatch(/CONTINUER|RAFRAÎCHIR/);
    noFrenchName(voice);
    await resources.close(app);
  }, 60_000);
});

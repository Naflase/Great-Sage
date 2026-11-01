import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import { fakeEnv, it, type Resources } from "./resources.js";

const APP = join(import.meta.dirname, "..");
const onboardingPage = (app: ElectronApplication): Page | undefined => app.windows().find((w) => w.url().includes("onboarding.html"));

async function waitOnboarding(app: ElectronApplication): Promise<Page> {
  await expect.poll(() => onboardingPage(app), { timeout: 20_000 }).toBeDefined();
  return onboardingPage(app)!;
}

async function hidden(app: ElectronApplication): Promise<void> {
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ visible: w.isVisible(), focused: w.isFocused() })));
  expect(windows.length).toBeGreaterThan(0);
  expect(windows.every((w) => !w.visible && !w.focused)).toBe(true);
}

async function launch(resources: Resources, dir: string, extra: Record<string, string> = {}) {
  const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: "", ...extra }) });
  await app.firstWindow(); // the overlay is held back while an onboarding is open, so its "veille" phase is not awaited here
  await hidden(app);
  return app;
}

const settings = (path: string): Record<string, unknown> => {
  try { return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>; }
  catch { return {}; }
};

describe.skipIf(!process.env.RUN_E2E)("choix du fournisseur (fake mode, fenêtres cachées)", () => {
  it("affiche le choix après l'intro, enregistre Codex et désactive l'IA locale", async ({ resources }) => {
    const dir = resources.tempDir("sage-fournisseur-e2e-");
    const app = await launch(resources, dir, { SAGE_ONBOARDING: "1" });
    const page = await waitOnboarding(app);
    await page.waitForSelector('#ob[data-step="lang"]');
    await page.click('.langs button[lang="fr"]');
    await page.waitForSelector('#ob[data-step="intro"]');
    await page.click(".intro-actions button.skip");
    await page.waitForSelector('#ob[data-step="provider"]');
    const local = page.locator('.pcard[data-provider="local"]');
    expect(await local.getAttribute("aria-disabled")).toBe("true");
    expect(await local.evaluate((el) => el.tagName)).toBe("DIV");
    const codex = page.locator('.pcard[data-provider="codex"]');
    await expect.poll(() => codex.isEnabled(), { timeout: 10_000 }).toBe(true);
    await codex.click();
    await expect.poll(() => (settings(join(dir, "settings.json")).brain as { provider?: string } | undefined)?.provider, { timeout: 5_000 }).toBe("codex");
    await hidden(app);
    await resources.close(app);
  }, 60_000);

  it("ignorer le choix conserve Claude sans écrire brain.provider", async ({ resources }) => {
    const dir = resources.tempDir("sage-fournisseur-escape-");
    const app = await launch(resources, dir, { SAGE_ONBOARDING: "1" });
    const page = await waitOnboarding(app);
    await page.waitForSelector('#ob[data-step="lang"]');
    await page.click('.langs button[lang="fr"]');
    await page.waitForSelector('#ob[data-step="intro"]');
    await page.keyboard.press("Escape");
    await page.waitForSelector('#ob[data-step="provider"]');
    expect((settings(join(dir, "settings.json")).brain as { provider?: string } | undefined)?.provider).toBeUndefined();
    await page.click(".providerwrap .bar button.skip");
    await expect.poll(() => (settings(join(dir, "settings.json")).brain as { provider?: string } | undefined)?.provider).toBeUndefined();
    await resources.close(app);
  }, 60_000);

  it("propose une seule fois le fournisseur aux installations existantes", async ({ resources }) => {
    const dir = resources.tempDir("sage-fournisseur-existing-");
    const onboardingFile = join(dir, "onboarding.json");
    writeFileSync(onboardingFile, JSON.stringify({ version: 1, done: true, finishedAt: "2026-10-31T12:00:00.000Z", params: null, skills: [] }));
    const app = await launch(resources, dir, { SAGE_PROVIDER_OFFER: "1" });
    const page = await waitOnboarding(app);
    await page.waitForSelector('#ob[data-step="provider"]');
    expect(await page.locator('#ob[data-step="provider"]').count()).toBe(1); // a provider-only launch never shows language or intro
    await page.click(".providerwrap .bar button.skip");
    await expect.poll(() => JSON.parse(readFileSync(onboardingFile, "utf8")).providerAsked).toBe(true);
    await resources.close(app);

    const again = await launch(resources, dir);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(onboardingPage(again)).toBeUndefined();
    expect(existsSync(onboardingFile)).toBe(true);
    await hidden(again);
    await resources.close(again);
  }, 60_000);
});

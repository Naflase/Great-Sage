import { fakeEnv, it, type Resources } from "./resources.js";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Real Electron window in fake mode (no voice, no Claude). Run `npm run build` first, then RUN_E2E=1.
describe.skipIf(!process.env.RUN_E2E)("Grand Sage app (fake mode)", () => {
  // Own data folder: the single-instance lock of an installed Grand Sage.app (or another test) does not interfere.
  async function launch(resources: Resources, demo: string) {
    mkdirSync(OUT, { recursive: true });
    const dataDir = `--user-data-dir=${resources.tempDir("sage-e2e-")}`;
    const app = await resources.launch({ args: [APP, dataDir], env: fakeEnv(resources.tempDir("sage-smoke-"), { SAGE_DEMO: demo }) });
    const page = await app.firstWindow();
    return { app, page, dataDir };
  }

  it("runs an analysis from wake word to announcement", async ({ resources }) => {
    const { app, page } = await launch(resources, "analyse ce projet");
    await page.waitForSelector('#sage[data-phase="travail"]', { timeout: 20_000 });
    await page.screenshot({ path: join(OUT, "1-travail.png") });
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 20_000 });
    expect(await page.textContent("#result-title")).toBe("解析完了。");
    await page.screenshot({ path: join(OUT, "2-annonce.png") });
    await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 });
    await resources.close(app);
  }, 60_000);

  it("types a request through the orb and reaches the announcement", async ({ resources }) => {
    const { app, page } = await launch(resources, "");
    await page.waitForSelector('#sage[data-phase="veille"]');
    await page.click("#mini");
    await page.waitForSelector("#typed-input:focus");
    await page.fill("#typed-input", "analyse ce projet");
    await page.press("#typed-input", "Enter");
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 20_000 });
    expect(await page.textContent("#result-title")).toBe("解析完了。");
    expect(await page.locator("#typed-box").isVisible()).toBe(false);
    await resources.close(app);
  }, 60_000);

  it("a second copy quits at once instead of running every command twice", async ({ resources }) => {
    const { app, dataDir } = await launch(resources, "analyse ce projet");
    const electronPath = (await import("electron")).default as unknown as string;
    const second = spawn(electronPath, [APP, dataDir], { env: fakeEnv(resources.tempDir("sage-smoke2-")), stdio: "ignore" });
    const code = await new Promise<number | null>((resolve, reject) => {
      const timer = setTimeout(() => { second.kill(); reject(new Error("second instance kept running")); }, 15_000);
      second.once("exit", (c) => { clearTimeout(timer); resolve(c); });
    });
    expect(code).toBe(0);
    await resources.close(app);
  }, 60_000);

  it("asks a confirmation and continues after Oui", async ({ resources }) => {
    const { app, page } = await launch(resources, "corrige les tests");
    await page.waitForSelector('#sage[data-phase="confirmation"]', { timeout: 20_000 });
    expect(await page.textContent("#confirm-text")).toBe("modification de fichier — Edit src/utils/date.ts");
    await page.screenshot({ path: join(OUT, "3-confirmation.png") });
    await page.click("#yes");
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 20_000 });
    expect(await page.textContent("#result-title")).toBe("成功しました。");
    await page.screenshot({ path: join(OUT, "4-succes.png") });
    await resources.close(app);
  }, 60_000);
});

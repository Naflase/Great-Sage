import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Real Electron window in fake mode (no voice, no Claude). Run `npm run build` first, then RUN_E2E=1.
describe.skipIf(!process.env.RUN_E2E)("Grand Sage app (fake mode)", () => {
  // Own data folder: the single-instance lock of an installed Grand Sage.app (or another test) does not interfere.
  async function launch(demo: string) {
    mkdirSync(OUT, { recursive: true });
    const dataDir = `--user-data-dir=${mkdtempSync(join(tmpdir(), "sage-e2e-"))}`;
    const app = await electron.launch({ args: [APP, dataDir], env: { ...process.env, SAGE_FAKE: "1", SAGE_DEMO: demo } });
    const page = await app.firstWindow();
    return { app, page, dataDir };
  }

  it("runs an analysis from wake word to announcement", async () => {
    const { app, page } = await launch("analyse ce projet");
    await page.waitForSelector('#sage[data-phase="travail"]', { timeout: 10_000 });
    await page.screenshot({ path: join(OUT, "1-travail.png") });
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 10_000 });
    expect(await page.textContent("#result-title")).toBe("解析完了。");
    await page.screenshot({ path: join(OUT, "2-annonce.png") });
    await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 });
    await app.close();
  }, 60_000);

  it("a second copy quits at once instead of running every command twice", async () => {
    const { app, dataDir } = await launch("analyse ce projet");
    const electronPath = (await import("electron")).default as unknown as string;
    const second = spawn(electronPath, [APP, dataDir], { env: { ...process.env, SAGE_FAKE: "1" }, stdio: "ignore" });
    const code = await new Promise<number | null>((resolve, reject) => {
      const timer = setTimeout(() => { second.kill(); reject(new Error("second instance kept running")); }, 15_000);
      second.once("exit", (c) => { clearTimeout(timer); resolve(c); });
    });
    expect(code).toBe(0);
    await app.close();
  }, 60_000);

  it("asks a confirmation and continues after Oui", async () => {
    const { app, page } = await launch("corrige les tests");
    await page.waitForSelector('#sage[data-phase="confirmation"]', { timeout: 10_000 });
    expect(await page.textContent("#confirm-text")).toBe("modification de fichier — Edit src/utils/date.ts");
    await page.screenshot({ path: join(OUT, "3-confirmation.png") });
    await page.click("#yes");
    await page.waitForSelector('#sage[data-phase="annonce"]', { timeout: 10_000 });
    expect(await page.textContent("#result-title")).toBe("成功しました。");
    await page.screenshot({ path: join(OUT, "4-succes.png") });
    await app.close();
  }, 60_000);
});

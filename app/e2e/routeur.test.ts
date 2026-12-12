import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import { fakeEnv, it, type Resources } from "./resources.js";

const APP = join(import.meta.dirname, "..");
const LOCAL = "IA locale (factice) : demande simple";
const MAIN = "Le projet contient 42 fichiers.";
const SIMPLE = "quel jour sommes-nous"; // « quelle heure est-il » is answered by the Sage himself, before any routing

// The real router with the hash embedder, in front of the scripted brain (fake mode). Run `npm run build` first, then RUN_E2E=1.
describe.skipIf(!process.env.RUN_E2E)("routeur sémantique (fake mode, fenêtres cachées)", () => {
  async function launch(resources: Resources, demo: string, env: Record<string, string>, brain?: Record<string, unknown>) {
    const dir = resources.tempDir("sage-routeur-e2e-");
    if (brain) writeFileSync(join(dir, "settings.json"), JSON.stringify({ brain }));
    const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: demo, SAGE_ROUTER_FAKE: "", ...env }) });
    return { app, page: await app.firstWindow() };
  }

  async function hidden(app: ElectronApplication): Promise<void> {
    const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ visible: w.isVisible(), focused: w.isFocused() })));
    expect(windows.length).toBeGreaterThan(0);
    expect(windows.every((w) => !w.visible && !w.focused)).toBe(true);
  }

  /** The greeting of the day may be on screen first: waits for the answer itself. */
  const answered = (page: Page, text: string) => expect.poll(() => page.textContent("#sub-fr"), { timeout: 20_000 }).toContain(text);

  it("a simple request is answered by the local AI, then the Sage is at rest", async ({ resources }) => {
    const { app, page } = await launch(resources, SIMPLE, { SAGE_ROUTER_FAKE: "1" });
    await answered(page, `${LOCAL} « heure »`);
    await hidden(app);
    await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 });
    await resources.close(app);
  }, 60_000);

  it("a change request goes to the main brain, which asks first", async ({ resources }) => {
    const { app, page } = await launch(resources, "corrige l'heure dans le header", { SAGE_ROUTER_FAKE: "1" });
    await page.waitForSelector('#sage[data-phase="confirmation"]', { timeout: 20_000 });
    await hidden(app);
    await resources.close(app);
  }, 60_000);

  it("without the fake router, the same simple request goes to the main brain", async ({ resources }) => {
    const { app, page } = await launch(resources, SIMPLE, {});
    await answered(page, MAIN);
    await hidden(app);
    await resources.close(app);
  }, 60_000);

  it("brain.localSimple false sends everything to the main brain", async ({ resources }) => {
    const { app, page } = await launch(resources, SIMPLE, { SAGE_ROUTER_FAKE: "1" }, { localSimple: false });
    await answered(page, MAIN);
    await hidden(app);
    await resources.close(app);
  }, 60_000);
});

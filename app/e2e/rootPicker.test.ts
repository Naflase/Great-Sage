import { fakeEnv, it, type Resources } from "./resources.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";

const APP = join(import.meta.dirname, "..");

async function pickerPage(app: ElectronApplication): Promise<Page> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const page = app.windows().find((w) => w.url().includes("rootPicker.html"));
    if (page) return page;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("the folder picker never opened");
}

// Public build, first launch (fake mode, hidden windows): SAGE_ROOT_PICKER=1 acts as an app with no project folder,
// SAGE_FAKE_PICK_FOLDER stands in for the native dialog. `npm run build` first, then RUN_E2E=1.
describe.skipIf(!process.env.RUN_E2E)("project folder picker (fake mode)", () => {
  async function launch(resources: Resources, ud: string, picked: string) {
    const env = fakeEnv(resources.tempDir("sage-root-fake-"), { SAGE_ROOT_PICKER: "1", SAGE_FAKE_PICK_FOLDER: picked });
    return resources.launch({ args: [APP, `--user-data-dir=${ud}`], env });
  }

  it("refuses a folder that is not Great-Sage, then stores a cloned one in userData and quits to relaunch", async ({ resources }) => {
    const ud = resources.tempDir("sage-root-ud-");
    const wrong = resources.tempDir("sage-root-wrong-");
    const app = await launch(resources, ud, wrong);
    const page = await pickerPage(app);
    expect(await page.textContent("h1")).toBe("Où est ton dossier Great-Sage ?");
    expect(app.windows().some((w) => w.url().includes("index.html"))).toBe(false); // no orb before the folder is known
    await page.click("#choose");
    await page.waitForSelector("#msg:has-text('voice/ et settings.json')");
    await resources.close(app);

    const clone = resources.tempDir("sage-root-clone-");
    mkdirSync(join(clone, "voice"));
    writeFileSync(join(clone, "settings.json"), "{}");
    const again = await launch(resources, ud, clone);
    const page2 = await pickerPage(again);
    const exited = new Promise<void>((r) => again.process().once("exit", () => r()));
    await page2.click("#choose");
    await page2.waitForSelector("#msg:has-text('Dossier trouvé')");
    await exited;
    expect(JSON.parse(readFileSync(join(ud, "project-root.json"), "utf8"))).toEqual({ root: clone });
  }, 60_000);
});

import { fakeEnv, it } from "./resources.js";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("Mémoire window (fake mode)", () => {
  it("shows what the Sage learned after a task, and forgets it", async ({ resources }) => {
    mkdirSync(OUT, { recursive: true });
    const dir = resources.tempDir("sage-mem-e2e-");
    const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_MEMOIRE: "1", SAGE_DEMO: "analyse ce projet" }) });
    await app.firstWindow();
    let win = app.windows().find((w) => w.url().split("?")[0]!.endsWith("memoire.html"));
    for (let i = 0; !win && i < 150; i++) {
      await new Promise((r) => setTimeout(r, 100));
      win = app.windows().find((w) => w.url().split("?")[0]!.endsWith("memoire.html"));
    }
    expect(win).toBeDefined();
    await win!.waitForSelector("#faits li.auto", { timeout: 30_000 });
    expect(await win!.textContent("#faits li.auto .texte")).toBe("tu travailles sur un projet TypeScript");
    expect(await win!.textContent("#projets li .texte")).toContain("tests avec npm test");
    await win!.screenshot({ path: join(OUT, "memoire.png") });
    await win!.click("#faits li.auto button");
    await win!.waitForSelector("#faits li.auto", { state: "detached", timeout: 15_000 });
    await resources.close(app);
  }, 60_000);
});

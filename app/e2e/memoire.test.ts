import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("Mémoire window (fake mode)", () => {
  it("shows what the Sage learned after a task, and forgets it", async () => {
    mkdirSync(OUT, { recursive: true });
    const dir = mkdtempSync(join(tmpdir(), "sage-mem-e2e-"));
    const app = await electron.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: { ...process.env, SAGE_FAKE: "1",
      SAGE_MEMOIRE: "1", SAGE_DEMO: "analyse ce projet", SAGE_GROWTH_FILE: join(dir, "croissance.json"), SAGE_MEMORY_FILE: join(dir, "memoire.json") } });
    await app.firstWindow();
    let win = app.windows().find((w) => w.url().endsWith("memoire.html"));
    for (let i = 0; !win && i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      win = app.windows().find((w) => w.url().endsWith("memoire.html"));
    }
    expect(win).toBeDefined();
    await win!.waitForSelector("#faits li.auto", { timeout: 20_000 });
    expect(await win!.textContent("#faits li.auto .texte")).toBe("tu travailles sur un projet TypeScript");
    expect(await win!.textContent("#projets li .texte")).toContain("tests avec npm test");
    await win!.screenshot({ path: join(OUT, "memoire.png") });
    await win!.click("#faits li.auto button");
    await win!.waitForSelector("#faits li.auto", { state: "detached", timeout: 5_000 });
    await app.close();
  }, 60_000);
});

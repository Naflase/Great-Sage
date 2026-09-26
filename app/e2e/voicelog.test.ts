import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("Debug ▸ Log voix (fake mode)", () => {
  it("shows each heard phrase with what the Sage did", async () => {
    mkdirSync(OUT, { recursive: true });
    const app = await electron.launch({ args: [APP, `--user-data-dir=${mkdtempSync(join(tmpdir(), "sage-e2e-"))}`], env: { ...process.env, SAGE_FAKE: "1", SAGE_VOICELOG: "1", SAGE_DEMO: "analyse ce projet" } });
    await app.firstWindow();
    let log = app.windows().find((w) => w.url().endsWith("voicelog.html"));
    for (let i = 0; !log && i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      log = app.windows().find((w) => w.url().endsWith("voicelog.html"));
    }
    expect(log).toBeDefined();
    await log!.waitForSelector("#log li", { timeout: 10_000 });
    expect(await log!.textContent("#log li .text")).toBe("« Grand Sage, analyse ce projet »");
    expect(await log!.textContent("#log li .understood")).toBe("éveil ✓ · commande : analyse ce projet");
    expect(await log!.textContent("#log li .outcome")).toBe("tâche lancée");
    await log!.screenshot({ path: join(OUT, "log-voix.png") });
    await app.close();
  }, 30_000);
});

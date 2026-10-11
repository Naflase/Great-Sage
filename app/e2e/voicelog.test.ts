import { fakeEnv, it } from "./resources.js";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("Debug ▸ Log voix (fake mode)", () => {
  it("shows each heard phrase with what the Sage did", async ({ resources }) => {
    mkdirSync(OUT, { recursive: true });
    const app = await resources.launch({ args: [APP, `--user-data-dir=${resources.tempDir("sage-e2e-")}`], env: fakeEnv(resources.tempDir("sage-voicelog-"), { SAGE_VOICELOG: "1", SAGE_DEMO: "analyse ce projet" }) });
    await app.firstWindow();
    let log = app.windows().find((w) => w.url().split("?")[0]!.endsWith("voicelog.html"));
    for (let i = 0; !log && i < 150; i++) {
      await new Promise((r) => setTimeout(r, 100));
      log = app.windows().find((w) => w.url().split("?")[0]!.endsWith("voicelog.html"));
    }
    expect(log).toBeDefined();
    await log!.waitForSelector("#log li", { timeout: 20_000 });
    expect(await log!.textContent("#log li .text")).toBe("« Grand Sage, analyse ce projet »");
    expect(await log!.textContent("#log li .understood")).toBe("éveil ✓ · commande : analyse ce projet");
    expect(await log!.textContent("#log li .outcome")).toBe("tâche lancée");
    await log!.screenshot({ path: join(OUT, "log-voix.png") });
    await resources.close(app);
  }, 30_000);
});

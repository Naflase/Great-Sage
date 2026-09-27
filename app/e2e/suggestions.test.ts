import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("Suggestions window (fake mode)", () => {
  it("lists a seeded suggestion and refuses it", async () => {
    mkdirSync(OUT, { recursive: true });
    const dir = mkdtempSync(join(tmpdir(), "sage-sugg-e2e-"));
    writeFileSync(join(dir, "suggestions.json"), JSON.stringify({ version: 1, voix: { derniere: null, derniereCode: null },
      observations: { variantes: {}, coupures: [], confirmations: [] },
      items: [{ id: "s1", cle: "confirmation:risque", famille: "reglage", titre: "Ne demander confirmation que pour les actions risquées",
        detail: "Tu as accepté 20 modifications.", etat: "nouvelle", date: new Date().toISOString(), maj: new Date().toISOString(),
        action: { type: "confirmation" } }] }));
    const app = await electron.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: { ...process.env, SAGE_FAKE: "1",
      SAGE_SUGGESTIONS: "1", SAGE_SUGGESTIONS_FILE: join(dir, "suggestions.json"), SAGE_GROWTH_FILE: join(dir, "c.json"),
      SAGE_MEMORY_FILE: join(dir, "m.json"), SAGE_JOURNAL_FILE: join(dir, "j.json") } });
    await app.firstWindow();
    let win = app.windows().find((w) => w.url().endsWith("suggestions.html"));
    for (let i = 0; !win && i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      win = app.windows().find((w) => w.url().endsWith("suggestions.html"));
    }
    expect(win).toBeDefined();
    await win!.waitForSelector("#liste li button.refuser", { timeout: 10_000 });
    await win!.screenshot({ path: join(OUT, "suggestions.png") });
    await win!.click("#liste li button.refuser");
    await win!.waitForFunction(() => document.querySelector("#liste li .etat")?.textContent === "refusée", undefined, { timeout: 5_000 });
    await app.close();
  }, 60_000);

  it("M9: accepting a setting in fake mode writes a temporary copy, never the real settings.json", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-sugg-e2e-"));
    const real = join(APP, "..", "settings.json");
    const before = readFileSync(real, "utf8");
    const copy = join(dir, "settings.json");
    const settings = JSON.parse(before);
    settings.brain.confirmation = "toujours";
    writeFileSync(copy, JSON.stringify(settings, null, 2));
    writeFileSync(join(dir, "suggestions.json"), JSON.stringify({ version: 1, voix: { derniere: null, derniereCode: null },
      observations: { variantes: {}, coupures: [], confirmations: [] },
      items: [{ id: "s2", cle: "confirmation:risque", famille: "reglage", titre: "Ne demander confirmation que pour les actions risquées",
        detail: "d", etat: "nouvelle", date: new Date().toISOString(), maj: new Date().toISOString(), action: { type: "confirmation" } }] }));
    const app = await electron.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: { ...process.env, SAGE_FAKE: "1",
      SAGE_SUGGESTIONS: "1", SAGE_SUGGESTIONS_FILE: join(dir, "suggestions.json"), SAGE_SETTINGS_FILE: copy,
      SAGE_GROWTH_FILE: join(dir, "c.json"), SAGE_MEMORY_FILE: join(dir, "m.json"), SAGE_JOURNAL_FILE: join(dir, "j.json") } });
    await app.firstWindow();
    let win = app.windows().find((w) => w.url().endsWith("suggestions.html"));
    for (let i = 0; !win && i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      win = app.windows().find((w) => w.url().endsWith("suggestions.html"));
    }
    await win!.waitForSelector("#liste li button.accepter", { timeout: 10_000 });
    await win!.click("#liste li button.accepter");
    await win!.waitForFunction(() => document.querySelector("#liste li .etat")?.textContent === "faite", undefined, { timeout: 5_000 });
    await app.close();
    expect(JSON.parse(readFileSync(copy, "utf8")).brain.confirmation).toBe("risque");
    expect(readFileSync(real, "utf8")).toBe(before);
  }, 60_000);
});

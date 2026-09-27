import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("consciousness (fake mode)", () => {
  async function launch(seed: object, demo = "") {
    mkdirSync(OUT, { recursive: true });
    const dir = mkdtempSync(join(tmpdir(), "sage-conscience-"));
    writeFileSync(join(dir, "journal.json"), JSON.stringify({ version: 1, remarques: { derniere: null, jour: "", types: [] }, ...seed }));
    const app = await electron.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: { ...process.env, SAGE_FAKE: "1",
      SAGE_DEMO: demo, SAGE_JOURNAL_FILE: join(dir, "journal.json"), SAGE_GROWTH_FILE: join(dir, "croissance.json"),
      SAGE_MEMORY_FILE: join(dir, "memoire.json") } });
    return { app, page: await app.firstWindow() };
  }
  const recent = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

  for (const [mood, entries] of [
    ["preoccupe", [{ date: recent(30), type: "tache", texte: "a", issue: "echouee" }, { date: recent(20), type: "tache", texte: "b", issue: "echouee" }]],
    ["curieux", [{ date: recent(10), type: "projet", texte: "/p" }]],
    ["satisfait", [0, 1, 2].map((i) => ({ date: recent(10 + i), type: "tache", texte: `t${i}`, issue: "reussie" }))],
  ] as const) {
    it(`the orb shows the ${mood} state`, async () => {
      const { app, page } = await launch({ entries });
      await page.waitForSelector(`#sage[data-mood="${mood}"]`, { timeout: 10_000 });
      await page.locator("#mini").screenshot({ path: join(OUT, `humeur-${mood}.png`) });
      await app.close();
    }, 30_000);
  }

  it("tells what it lived today", async () => {
    const { app, page } = await launch({ entries: [{ date: recent(5), type: "tache", texte: "analyse ce projet", issue: "reussie" }] },
      "qu'as-tu vécu aujourd'hui");
    await page.waitForFunction(() => document.getElementById("sub-fr")?.textContent?.includes("Aujourd'hui"), undefined, { timeout: 15_000 });
    expect(await page.textContent("#sub-jp")).toMatch(/^[告解]。/);
    await app.close();
  }, 30_000);
});

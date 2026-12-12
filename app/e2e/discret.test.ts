import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import { fakeEnv, it, writeAppSettings, type Resources } from "./resources.js";

const APP = join(import.meta.dirname, "..");

// The movable orb and the card of the discreet mode, hidden window, fake mode. `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("orb and discreet card (fake mode)", () => {
  async function launch(resources: Resources, demo = "", app: Record<string, unknown> = {}, dir = resources.tempDir("sage-discret-")) {
    if (Object.keys(app).length) writeAppSettings(dir, app);
    const a = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: demo }) });
    const page = await a.firstWindow();
    await page.waitForSelector("#sage[data-side]", { state: "attached" });
    return { app: a, page, dir };
  }
  const saved = (dir: string) => JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")).app.orbe;
  const box = async (page: Page, id: string) => (await page.locator(`#${id}`).boundingBox())!;
  const phase = (page: Page, p: string) => page.waitForSelector(`#sage[data-phase="${p}"]`, { timeout: 20_000 });
  const inside = async (page: Page, ids: string[]) => {
    const [w, h] = await page.evaluate(() => [innerWidth, innerHeight]);
    for (const id of ids) {
      const b = await box(page, id);
      expect([id, b.x >= 0, b.y >= 0, b.x + b.width <= w!, b.y + b.height <= h!]).toEqual([id, true, true, true, true]);
    }
  };
  const drag = async (page: Page, x: number, y: number) => {
    const b = await box(page, "mini");
    await page.mouse.move(b.x + 60, b.y + 60);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
  };
  const resize = (app: ElectronApplication, width: number, height: number) =>
    app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0]!.setBounds({ x: 0, y: 0, ...s }), { width, height });

  it("is dragged to the other corner, keeps its box beside it, survives a restart and a smaller screen", async ({ resources }) => {
    const first = await launch(resources);
    await phase(first.page, "veille");
    await drag(first.page, 0, 0);
    expect(await first.page.locator("#typed-box").isVisible()).toBe(false); // a drag is not a click
    expect(await box(first.page, "mini")).toMatchObject({ x: 16, y: 16 });
    await first.page.click("#mini");
    await first.page.waitForSelector("#typed-input:focus");
    expect((await box(first.page, "typed-box")).x).toBe(148);
    await inside(first.page, ["mini", "typed-box"]);
    await drag(first.page, 5000, 5000); // dropped far outside: stays whole
    await inside(first.page, ["mini", "typed-box"]);
    await first.page.keyboard.press("Escape");
    await drag(first.page, 900, 300);
    const at = await box(first.page, "mini");
    const place = saved(first.dir);
    expect(place).toEqual({ x: expect.any(Number), y: expect.any(Number) });
    await resources.close(first.app);

    const again = await launch(resources, "", {}, first.dir);
    await again.page.waitForTimeout(300); // the place comes right after the load
    const back = await box(again.page, "mini");
    expect(Math.abs(back.x - at.x) + Math.abs(back.y - at.y)).toBeLessThan(3);
    await resize(again.app, 700, 420);
    // innerWidth changes a few ms before the page hears « resize »
    await again.page.waitForFunction(() => innerWidth === 700 && document.getElementById("mini")!.getBoundingClientRect().right <= 700);
    await inside(again.page, ["mini"]);
    await again.page.focus("#mini");
    await again.page.keyboard.press("Home");
    expect(await box(again.page, "mini")).toMatchObject({ x: 700 - 148, y: 420 - 148 });
    await expect.poll(() => saved(first.dir)).toBeUndefined();
    await resources.close(again.app);
  }, 60_000);

  it("a corrupt place falls back to the corner", async ({ resources }) => {
    const { app, page } = await launch(resources, "", { orbe: { x: "left", y: 9 } });
    const b = await box(page, "mini");
    expect([b.x + 148, b.y + 148]).toEqual(await page.evaluate(() => [innerWidth, innerHeight]));
    await resources.close(app);
  }, 60_000);

  it("works beside the orb without a veil, asks once, and keeps the answer until it is closed", async ({ resources }) => {
    const { app, page } = await launch(resources, "corrige les tests");
    await phase(page, "travail");
    await page.waitForSelector("#card-stop:visible");
    for (const id of ["scene", "stage", "notice", "subtitle", "retry"]) expect(await page.locator(`#${id}`).isVisible(), id).toBe(false);
    expect(await page.locator("#mini").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    expect((await box(page, "panel")).width).toBe(360);
    await phase(page, "confirmation");
    expect(await page.locator("#yes").isDisabled()).toBe(true); // a click meant for the card before answers nothing
    expect(await page.textContent("#confirm-text")).toBe("modification de fichier — Edit src/utils/date.ts");
    await drag(page, 400, 200); // moving it away from what it hides answers nothing either
    expect(await page.getAttribute("#sage", "data-phase")).toBe("confirmation");
    await inside(page, ["mini", "panel"]);
    await page.click("#yes");
    await phase(page, "annonce");
    expect(await page.textContent("#card-answer")).toBe("3 tests corrigés, 14/14 réussis.");
    await phase(page, "veille");
    expect(await page.locator("#card-answer").isVisible()).toBe(true);
    await page.click("#card-close");
    expect(await page.locator("#panel").isVisible()).toBe(false);
    await resources.close(app);
  }, 60_000);

  it("Stop ends the task", async ({ resources }) => {
    const { app, page } = await launch(resources, "analyse ce projet");
    await phase(page, "travail");
    await page.click("#card-stop");
    await page.waitForSelector('#sage[data-outcome="stopped"]', { timeout: 5_000 });
    await resources.close(app);
  }, 60_000);

  it("muted: the question is on the card only", async ({ resources }) => {
    const { app, page } = await launch(resources, "corrige les tests", { muet: true });
    await phase(page, "confirmation");
    await page.waitForTimeout(300); // the note would have come by now
    expect(await page.locator("#confirm-text").isVisible()).toBe(true);
    const twice = async (what: string) => (await page.locator("#notes .fr").allTextContents()).filter((x) => x.includes(what));
    expect(await twice("date.ts")).toEqual([]); // a greeting may still be there, never the question
    expect(await page.locator("#notes button").count()).toBe(0);
    await page.click("#no");
    await page.waitForSelector("#card-answer:visible", { timeout: 20_000 });
    expect(await twice((await page.textContent("#card-answer"))!)).toEqual([]);
    await resources.close(app);
  }, 60_000);

  it("the menu switches to the big scene and the choice is saved", async ({ resources }) => {
    const { app, page, dir } = await launch(resources, "menu");
    await page.waitForTimeout(1500);
    await page.click('#ring-menu .node[data-key="affichage"]', { timeout: 20_000 });
    await page.waitForSelector('#sage[data-discret="off"]');
    expect(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")).app.affichage).toBe("scene");
    await resources.close(app);
  }, 60_000);
});

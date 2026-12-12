import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import { fakeEnv, it, type Resources } from "./resources.js";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");
const DIALOG = "#agent-confirm:not([hidden])";

// « Grand Sage, menu » ▸ Agents ▸ Codex, in a home of its own (never the real ~/.codex). `npm run build` first. Windows stay hidden.
describe.skipIf(!process.env.RUN_E2E)("agent confirmation dialog (fake mode)", () => {
  async function openAgents(resources: Resources): Promise<{ app: ElectronApplication; page: Page; hooks: string; home: string }> {
    mkdirSync(OUT, { recursive: true });
    const dir = resources.tempDir("sage-agent-confirm-");
    const home = join(dir, "home");
    mkdirSync(join(home, ".codex"), { recursive: true });
    mkdirSync(join(home, ".claude"), { recursive: true });
    const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: "menu", SAGE_AGENTS_HOME: home }) });
    const page = await app.firstWindow();
    // « connected » is a native message: recorded instead of shown on the screen. The overlay's mouse state is recorded too.
    await app.evaluate(({ dialog, BrowserWindow }) => {
      const seen = { informed: [] as string[], ignoring: [] as boolean[] };
      (globalThis as any).__seen = seen;
      (dialog as any).showMessageBox = async (...a: any[]) => { seen.informed.push(a.at(-1).message); return { response: 0 }; };
      const win = BrowserWindow.getAllWindows()[0];
      const real = win.setIgnoreMouseEvents.bind(win);
      win.setIgnoreMouseEvents = (on: boolean, o?: any) => { seen.ignoring.push(on); real(on, o); };
    });
    await page.waitForSelector('#ring-menu[data-page="main"] .node[data-key="agents"]', { timeout: 15_000 });
    await page.waitForTimeout(900); // the ring settles
    await page.click('#ring-menu .node[data-key="agents"]');
    await page.waitForSelector('#ring-menu[data-page="agents"] .node[data-key="agentCodex"]', { timeout: 15_000 });
    await page.waitForTimeout(900);
    return { app, page, hooks: join(home, ".codex", "hooks.json"), home };
  }
  const seen = (app: ElectronApplication) => app.evaluate(() => (globalThis as any).__seen as { informed: string[]; ignoring: boolean[] });
  const focused = (page: Page) => page.evaluate(() => document.activeElement?.id);

  it("opens over the menu with the whole change; Enter and Escape refuse; only Appliquer writes the file", async ({ resources }) => {
    const { app, page, hooks } = await openAgents(resources);
    await page.click('#ring-menu .node[data-key="agentCodex"]');
    await page.waitForSelector(DIALOG, { timeout: 5_000 });
    expect(await page.textContent("#agent-confirm-agent")).toBe("Codex");
    expect(await page.textContent("#agent-confirm-title")).toBe("Connecter Codex");
    expect(await page.textContent("#agent-confirm-message")).toContain(hooks);
    expect(await page.textContent("#agent-confirm-detail")).toContain("grand-sage-beat.cjs");
    await page.waitForTimeout(700); // the card settles
    // on top of everything, inside the window, and the detail scrolls to its end
    const layout = await page.evaluate(() => {
      const top = (id: string) => {
        const r = document.getElementById(id)!.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return hit?.id === id && r.top >= 0 && r.bottom <= innerHeight;
      };
      const d = document.getElementById("agent-confirm-detail")!;
      d.scrollTop = d.scrollHeight;
      const end = Math.abs(d.scrollHeight - d.clientHeight - d.scrollTop) < 2 && d.scrollWidth <= d.clientWidth;
      d.scrollTop = 0;
      return { ok: top("agent-confirm-ok"), cancel: top("agent-confirm-cancel"), title: top("agent-confirm-title"), end };
    });
    expect(layout).toEqual({ ok: true, cancel: true, title: true, end: true });
    expect((await seen(app)).ignoring.at(-1)).toBe(false); // the overlay takes the mouse
    await page.mouse.move(5, 5); // off the ring node, onto the veil: still clickable
    await page.waitForTimeout(200);
    expect((await seen(app)).ignoring.at(-1)).toBe(false);
    await page.screenshot({ path: join(OUT, "agent-confirm.png") });

    expect(await focused(page)).toBe("agent-confirm-cancel");
    await page.keyboard.press("Enter"); // a stray Enter
    await page.waitForSelector("#agent-confirm", { state: "hidden" });
    await page.waitForTimeout(300);
    expect(existsSync(hooks)).toBe(false);

    await page.click('#ring-menu .node[data-key="agentCodex"]'); // the question can be asked again: nothing hangs
    await page.waitForSelector(DIALOG, { timeout: 5_000 });
    const order = [];
    for (let i = 0; i < 4; i++) { await page.keyboard.press("Tab"); order.push(await focused(page)); }
    expect(order).toEqual(["agent-confirm-ok", "agent-confirm-detail", "agent-confirm-cancel", "agent-confirm-ok"]);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#agent-confirm", { state: "hidden" });
    await page.waitForTimeout(300);
    expect(existsSync(hooks)).toBe(false);
    expect((await seen(app)).informed).toEqual([]);

    await page.click('#ring-menu .node[data-key="agentCodex"]');
    await page.waitForSelector(DIALOG, { timeout: 5_000 });
    await page.click("#agent-confirm-ok");
    await expect.poll(() => existsSync(hooks) && readFileSync(hooks, "utf8").includes("grand-sage-beat.cjs"), { timeout: 5_000 }).toBe(true);
    await expect.poll(async () => (await seen(app)).informed.length, { timeout: 5_000 }).toBe(1);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isVisible()))).toBe(false);
    await resources.close(app);
  }, 60_000);

  it("a page that reloads, or crashes, with the dialog open refuses: nothing written, the mouse goes back, no hang", async ({ resources }) => {
    const { app, page, hooks } = await openAgents(resources);
    await page.click('#ring-menu .node[data-key="agentCodex"]');
    await page.waitForSelector(DIALOG, { timeout: 5_000 });
    expect((await seen(app)).ignoring.at(-1)).toBe(false);
    await page.reload(); // the pointer is still over the ring node: the old page must not keep the mouse in its last moments
    await page.waitForTimeout(500);
    await expect.poll(async () => (await seen(app)).ignoring.at(-1), { timeout: 5_000 }).toBe(true);
    expect(await page.isVisible("#agent-confirm")).toBe(false);
    expect(existsSync(hooks)).toBe(false);
    await page.evaluate(() => (window as any).sage.menuPick("agentCodex")); // the menu is still open in the main process
    await page.waitForSelector(DIALOG, { timeout: 5_000 }); // the first question ended: a new one can be asked
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer());
    await expect.poll(async () => (await seen(app)).ignoring.at(-1), { timeout: 5_000 }).toBe(true);
    expect(existsSync(hooks)).toBe(false);
    expect((await seen(app)).informed).toEqual([]);
    await resources.close(app);
  }, 60_000);
});

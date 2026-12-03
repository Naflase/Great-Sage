import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import { rawActive, rawEvents, rawGame, rawPlayer } from "../core/tests/coachFixture.js";
import { scripted, startFakeLive, type FakeLive } from "./fakeLiveServer.js";
import { fakeEnv, it, type Resources } from "./resources.js";

const APP = join(import.meta.dirname, "..");
const ROOT_SETTINGS = join(APP, "..", "settings.json");
const SHOTS = join(APP, "..", ".superpowers", "sdd", "2026-11-11-plan-21-coach-lol-socle", "shots");
const SHOTS_22 = join(APP, "..", ".superpowers", "sdd", "2026-11-20-plan-22-coach-lol-pourcentage", "shots");
const HOSTILE = "<img src=x onerror=1>";
// Baron spawns at 20:00: nothing at 18:50, the one-minute reminder at 19:01.
const BEFORE = 1130;
const REMINDER = 1141;
const ENDED = 1201;

interface CoachHook { lines: string[]; phase(): string; setPersonnel(on: boolean): Promise<boolean>; curve(): unknown }

async function hidden(app: ElectronApplication): Promise<void> {
  const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({ visible: w.isVisible(), focused: w.isFocused() })));
  for (const window of windows) expect(window).toEqual({ visible: false, focused: false });
}

/** A Rift game served by the fake Live API: `t` 0 at 18:50, `t` 1000 at 19:01, then the `extra` samples. */
async function game(resources: Resources, over: Parameters<typeof rawGame>[0] = {},
  extra: ReadonlyArray<{ t: number; raw: unknown }> = []): Promise<{ fake: FakeLive; dir: string }> {
  const dir = resources.tempDir("sage-coach-e2e-");
  const certs = resources.tempDir("sage-coach-certs-");
  const fake = await startFakeLive({ dir: certs, lines: scripted([
    { t: 0, raw: rawGame({ ...over, time: BEFORE }) },
    { t: 1000, raw: rawGame({ ...over, time: REMINDER }) },
    ...extra,
  ]) });
  return { fake, dir };
}

async function launch(resources: Resources, fake: FakeLive, dir: string,
  o: { coach?: Record<string, unknown>; env?: Record<string, string>; menu?: boolean } = {}) {
  const settings = join(dir, "settings.json");
  const base = JSON.parse(readFileSync(ROOT_SETTINGS, "utf8")) as Record<string, unknown>;
  delete base.coach; // a developer's own coach section never leaks in: « off by default » means no section at all
  writeFileSync(settings, JSON.stringify(o.coach ? { ...base, coach: o.coach } : base));
  const caFile = join(dir, "coach-ca.pem");
  writeFileSync(caFile, fake.ca);
  const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`],
    env: fakeEnv(dir, { SAGE_DEMO: o.menu ? "menu" : "", SAGE_COACH_PORT: String(fake.port), SAGE_COACH_CA_FILE: caFile, ...o.env }) });
  const page = await app.firstWindow();
  if (o.menu) {
    await page.waitForSelector('#ring-menu[data-page="main"] .node[data-key="coach"]', { timeout: 15_000 });
    return { app, settings, page };
  }
  await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 });
  await app.evaluate(() => (globalThis as unknown as { __sageFakeFront(c: string): void }).__sageFakeFront("jeu"));
  return { app, settings, page };
}

const coachLines = (app: ElectronApplication) => app.evaluate(() => [...(globalThis as unknown as { __sageCoach: CoachHook }).__sageCoach.lines]);
const phase = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { __sageCoach: CoachHook }).__sageCoach.phase());
const curveOf = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { __sageCoach: CoachHook }).__sageCoach.curve());
const coachPage = (app: ElectronApplication): Page | undefined => app.windows().find((w) => w.url().endsWith("/coach.html"));

async function reminderShown(app: ElectronApplication, fake: FakeLive): Promise<Page> {
  await expect.poll(() => phase(app), { timeout: 12_000, interval: 200 }).toBe("live");
  fake.setTime(1000);
  await expect.poll(() => coachLines(app), { timeout: 5_000, interval: 100 }).toHaveLength(1);
  const [line] = await coachLines(app);
  expect(line).toMatch(/^Baron 0:5\d$/);
  await expect.poll(() => coachPage(app) !== undefined, { timeout: 5_000 }).toBe(true);
  const page = coachPage(app)!;
  await expect.poll(() => page.textContent("#ligne"), { timeout: 5_000, interval: 100 }).toBe(line);
  expect(await page.locator("#pastille").isHidden()).toBe(true);
  return page;
}

describe.skipIf(!process.env.RUN_E2E)("League coach (fake Live API, hidden windows)", () => {
  it("coach off by default: the local API is never called", async ({ resources }) => {
    const { fake, dir } = await game(resources);
    try {
      const { app } = await launch(resources, fake, dir);
      await new Promise((r) => setTimeout(r, 7_000));
      expect(fake.hits).toBe(0);
      expect(coachPage(app)).toBeUndefined();
      await hidden(app);
      await resources.close(app);
    } finally { await fake.close(); }
  }, 40_000);

  it("a Baron reminder is shown then cleared", async ({ resources }) => {
    const { fake, dir } = await game(resources);
    try {
      const { app } = await launch(resources, fake, dir, { coach: { actif: true } });
      const page = await reminderShown(app, fake);
      await new Promise((r) => setTimeout(r, 5_000));
      expect(await page.textContent("#ligne")).toBe("");
      await hidden(app);
      await resources.close(app);
    } finally { await fake.close(); }
  }, 50_000);

  it("an ARAM game shows nothing", async ({ resources }) => {
    const { fake, dir } = await game(resources, { mode: "ARAM" });
    try {
      const { app } = await launch(resources, fake, dir, { coach: { actif: true } });
      await expect.poll(() => fake.hits, { timeout: 12_000, interval: 200 }).toBeGreaterThan(0);
      fake.setTime(1000);
      await new Promise((r) => setTimeout(r, 3_000));
      expect(await coachLines(app)).toEqual([]);
      expect(await phase(app)).toBe("idle");
      expect(coachPage(app)).toBeUndefined();
      await hidden(app);
      await resources.close(app);
    } finally { await fake.close(); }
  }, 40_000);

  it("a hostile Riot ID never reaches a window", async ({ resources }) => {
    const named = { riotId: HOSTILE, summonerName: HOSTILE, riotIdGameName: HOSTILE };
    const players = Array.from({ length: 10 }, (_, i) => rawPlayer(i, i === 0 ? named : {}));
    const { fake, dir } = await game(resources, { active: rawActive(named), players });
    try {
      const { app } = await launch(resources, fake, dir, { coach: { actif: true } });
      await reminderShown(app, fake);
      for (const w of app.windows()) expect(await w.content(), w.url()).not.toContain("onerror");
      await hidden(app);
      await resources.close(app);
    } finally { await fake.close(); }
  }, 50_000);

  it("the ring menu's « Coach League » page turns the coach on and stays open on its switches", async ({ resources }) => {
    const { fake, dir } = await game(resources);
    try {
      const { app, settings, page } = await launch(resources, fake, dir, { menu: true });
      await hidden(app);
      const value = () => page.textContent('#ring-menu .node[data-key="coach"] .v');
      expect(await value()).toBe("désactivé");
      await page.click('#ring-menu .node[data-key="coach"]');
      await page.waitForSelector('#ring-menu[data-page="coach"] .node[data-key="coachActif"]', { timeout: 15_000 });
      expect(await page.locator("#ring-menu .node").evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset.key)))
        .toEqual(["coachActif", "retour"]);
      await page.click('#ring-menu .node[data-key="coachActif"]');
      await expect.poll(() => { try { return JSON.parse(readFileSync(settings, "utf8")).coach?.actif; } catch { return undefined; } },
        { timeout: 15_000, interval: 100 }).toBe(true);
      // the page stays open, silent, and now lists the functions
      await page.waitForSelector('#ring-menu[data-page="coach"] .node[data-key="coachPersonnel"]', { timeout: 15_000 });
      expect(await page.locator("#ring-menu .node").evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset.key)))
        .toEqual(["coachActif", "coach:objectifs", "coach:duel", "coach:objets", "coach:bilans", "coach:plan", "coach:runes",
          "coach:apresPartie", "coachPersonnel", "retour"]);   // « profils » is withdrawn (WITHDRAWN): never listed
      expect(await page.textContent('#ring-menu .node[data-key="coachActif"] .v')).toBe("activé");
      await page.click('#ring-menu .node[data-key="retour"]');
      await page.waitForSelector('#ring-menu[data-page="main"] .node[data-key="coach"]', { timeout: 15_000 });
      expect(await page.locator("#ring-menu .legal").isVisible()).toBe(false); // the notice is for the coach page only
      await expect.poll(value, { timeout: 5_000, interval: 100 }).toBe("activé");
      await page.click('#ring-menu .node[data-key="coach"]');
      await page.waitForSelector('#ring-menu[data-page="coach"] .node[data-key="coachPersonnel"]', { timeout: 15_000 });
      await page.waitForTimeout(900); // the nodes' appearing animation
      mkdirSync(SHOTS, { recursive: true });
      // Riot's legal notice sits on this page only, small, under the hint
      const legal = page.locator("#ring-menu .legal");
      await expect.poll(() => legal.isVisible(), { timeout: 5_000, interval: 100 }).toBe(true);
      expect(await legal.textContent()).toMatch(/^Grand Sage isn't endorsed by Riot Games and doesn't reflect .* trademarks or registered trademarks of Riot Games, Inc\.$/);
      expect(await legal.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeLessThanOrEqual(12);
      await page.screenshot({ path: join(SHOTS, "ring-menu-coach.png") });
      mkdirSync(join(APP, "..", ".superpowers"), { recursive: true });
      await page.screenshot({ path: join(APP, "..", ".superpowers", "coach-page.png") });
      await hidden(app);
      await resources.close(app);
    } finally { await fake.close(); }
  }, 60_000);

  it("the chip shows the live percentage with the personal level on", async ({ resources }) => {
    const { fake, dir } = await game(resources);
    try {
      const { app } = await launch(resources, fake, dir, { coach: { actif: true, personnel: true, personnelAverti: true } });
      await expect.poll(() => phase(app), { timeout: 12_000, interval: 200 }).toBe("live");
      await expect.poll(() => coachPage(app) !== undefined, { timeout: 5_000 }).toBe(true);
      const page = coachPage(app)!;
      await expect.poll(() => page.locator("#pastille").isVisible(), { timeout: 5_000, interval: 100 }).toBe(true);
      expect(await page.textContent("#pastille")).toBe("58 %");
      fake.setTime(1000);
      await expect.poll(() => coachLines(app), { timeout: 5_000, interval: 100 }).toHaveLength(1);
      await expect.poll(() => page.textContent("#ligne"), { timeout: 5_000, interval: 100 }).toMatch(/^Baron 0:5\d$/);
      expect(await page.locator("#pastille").isVisible()).toBe(true);
      expect(await page.textContent("#pastille")).toBe("58 %");
      mkdirSync(SHOTS_22, { recursive: true });
      await page.screenshot({ path: join(SHOTS_22, "chip.png") });
      await hidden(app);
      await resources.close(app);
    } finally { await fake.close(); }
  }, 50_000);

  it("the curve of a won game", async ({ resources }) => {
    const won = rawGame({ time: ENDED, events: [...rawEvents(), { EventID: 9, EventName: "GameEnd", EventTime: ENDED, Result: "Win" }] });
    const { fake, dir } = await game(resources, {}, [{ t: 2000, raw: won }]);
    try {
      const { app } = await launch(resources, fake, dir, { coach: { actif: true } });
      await reminderShown(app, fake);
      expect(await curveOf(app)).toBeNull();
      fake.setTime(2000);
      await expect.poll(() => phase(app), { timeout: 5_000, interval: 100 }).toBe("idle");
      await expect.poll(() => curveOf(app), { timeout: 5_000, interval: 100 }).toEqual({
        points: [{ minute: 18, pct: 58 }, { minute: 19, pct: 58 }, { minute: 20, pct: 58 }], tips: [], result: "Win", joinedAt: 18,
      });
      await hidden(app);
      await resources.close(app);
    } finally { await fake.close(); }
  }, 50_000);

  it("the personal level needs the warning", async ({ resources }) => {
    const { fake, dir } = await game(resources);
    try {
      const refused = await launch(resources, fake, dir, { coach: { actif: true } });
      expect(await refused.app.evaluate(() => (globalThis as unknown as { __sageCoach: CoachHook }).__sageCoach.setPersonnel(true))).toBe(false);
      expect(JSON.parse(readFileSync(refused.settings, "utf8")).coach?.personnel).not.toBe(true);
      await hidden(refused.app);
      await resources.close(refused.app);

      const accepted = await launch(resources, fake, dir, { env: { SAGE_COACH_WARN: "accept" }, coach: { actif: true } });
      expect(await accepted.app.evaluate(() => (globalThis as unknown as { __sageCoach: CoachHook }).__sageCoach.setPersonnel(true))).toBe(true);
      const coach = JSON.parse(readFileSync(accepted.settings, "utf8")).coach;
      expect(coach.personnel).toBe(true);
      expect(coach.personnelAverti).toBe(true);
      await hidden(accepted.app);
      await resources.close(accepted.app);
    } finally { await fake.close(); }
  }, 50_000);
});

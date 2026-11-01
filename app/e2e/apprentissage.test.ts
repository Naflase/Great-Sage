import { request } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright";
import { describe, expect } from "vitest";
import { fakeEnv, it, type Resources } from "./resources.js";

const APP = join(import.meta.dirname, "..");
const PROJECT = "/tmp/sage-apprentissage-e2e";
const WINDOW = "0123456789abcdef";

type LearnHooks = {
  __sageLearn(body: unknown): void;
  __sageLearnOrders(): Promise<{ type: string; [key: string]: unknown }[]>;
  __sageLearnCall(route: string, body: unknown): Promise<unknown>;
  __sageFakeFront(category: string): boolean;
};

async function launch(resources: Resources, extra: Record<string, string> = {}) {
  const dir = resources.tempDir("sage-apprentissage-e2e-");
  const project = join(dir, "project");
  mkdirSync(project);
  writeFileSync(join(project, "README.md"), "# Example\n");
  const tokenFile = join(dir, "battements.json");
  const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`],
    env: fakeEnv(dir, { SAGE_DEMO: "", SAGE_PROJECT_DIR: PROJECT, SAGE_OBJECTIF: "100000000", SAGE_BEATS: "1",
      SAGE_BEAT_TOKEN_FILE: tokenFile, ...extra }) });
  const page = await app.firstWindow();
  await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 });
  return { app, page, dir, project, tokenFile };
}

// functions cannot cross the Playwright bridge: every hook is called inside the main process by name
const hooks = async (app: ElectronApplication): Promise<LearnHooks> => new Proxy({} as LearnHooks, {
  get: (_, name: string) => name === "then" ? undefined : (...args: unknown[]) => app.evaluate((_electron, [hook, params]) =>
    (globalThis as unknown as Record<string, (...a: unknown[]) => unknown>)[hook as string](...(params as unknown[])), [name, args] as [string, unknown[]]),
});
const openProject = (app: ElectronApplication, project: string) => app.evaluate((_, p) =>
  (globalThis as unknown as { __sageProject(value: { project: string; editor: string }): void })
    .__sageProject({ project: p, editor: "Visual Studio Code" }), project);

async function postEvent(tokenFile: string, body: unknown): Promise<number> {
  const token = JSON.parse(readFileSync(tokenFile, "utf8")) as { port: number; jeton: string };
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: token.port, path: "/apprendre/evenement", method: "POST",
      headers: { Host: `127.0.0.1:${token.port}`, Authorization: `Bearer ${token.jeton}`, "Content-Type": "application/json" } }, (res) => {
      res.resume(); res.on("end", () => resolve(res.statusCode ?? 0));
    });
    req.on("error", reject);
    req.end(JSON.stringify(body));
  });
}

// Nothing is announced or proposed unless the editor's learn client waits (alive): park a long wait, as the extension does.
// The wait is never read; it ends with the app.
function liveClient(runner: LearnHooks): void {
  void runner.__sageLearnCall("attente", { fenetre: WINDOW, projet: PROJECT }).catch(() => undefined);
}

async function typed(page: Page, phrase: string): Promise<void> {
  expect(await page.evaluate((value) => window.sage.typed(value), phrase)).toBe(true);
}

describe.skipIf(!process.env.RUN_E2E)("mode apprentissage (fake mode, fenêtres cachées)", () => {
  it("announces once, accepts editor entry names, refuses reading, then asks for the goal", async ({ resources }) => {
    const { app, page, tokenFile } = await launch(resources);
    const runner = await hooks(app);
    const waiting = runner.__sageLearnCall("attente", { fenetre: WINDOW, projet: PROJECT });
    await openProject(app, PROJECT);
    expect(await waiting).toMatchObject({ ordres: [{ type: "annonce" }] });
    await runner.__sageLearn({ type: "choixProjet", projet: PROJECT, choix: "apprendre" });
    await runner.__sageLearnOrders(); // discard the entry-file request to exercise the editor response below
    await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 15_000 }); // the question is only shown at rest, never over the spoken announce
    // a sensitive name makes the whole answer invalid: the route refuses it (400) and nothing is ever offered to read
    expect(await postEvent(tokenFile, { type: "entrees", projet: PROJECT, fichiers: [".env", "id_rsa", "README.md"] })).toBe(400);
    expect(await postEvent(tokenFile, { type: "entrees", projet: PROJECT, fichiers: ["README.md"] })).toBe(200);
    // spoken mode: the question is the confirmation panel (not a written note), only the names that are not sensitive are offered
    await expect.poll(() => page.locator("#confirm-text").textContent(), { timeout: 10_000, interval: 100 })
      .toContain("Je peux lire README.md pour construire ta feuille de route ? Oui, oui pour tout, ou non.");
    expect(await page.locator("#confirm-text").textContent()).not.toMatch(/\.env|id_rsa/);
    await page.click("#no");
    await expect.poll(async () => (await runner.__sageLearnOrders()).map(({ type }) => type), { timeout: 10_000, interval: 100 })
      .toContain("objectif"); // refused: nothing is read, the goal field of the panel is asked instead
    await resources.close(app);
  }, 45_000);

  it("offers a five-step roadmap and the fake explanation animation is cached", async ({ resources }) => {
    const { app } = await launch(resources);
    const runner = await hooks(app);
    liveClient(runner);
    await openProject(app, PROJECT);
    await runner.__sageLearn({ type: "choixProjet", projet: PROJECT, choix: "apprendre" });
    await runner.__sageLearn({ type: "entrees", projet: PROJECT, fichiers: [] });
    await runner.__sageLearn({ type: "objectif", projet: PROJECT, texte: "construire un exemple" });
    const orders = await runner.__sageLearnOrders();
    expect(orders.at(-1)).toMatchObject({ type: "montrerFeuille", feuille: { etapes: expect.arrayContaining([
      expect.objectContaining({ id: "step-1" }), expect.objectContaining({ id: "step-2" }),
      expect.objectContaining({ id: "step-3" }), expect.objectContaining({ id: "step-4" }),
      expect.objectContaining({ id: "step-5" }),
    ]) } });
    const extrait = { projet: PROJECT, fichier: "src/app.ts", langage: "typescript", cle: "src/app.ts#run", symbole: "run",
      empreinte: "0123456789abcdef", debut: 1, numeros: Array.from({ length: 12 }, (_, i) => i + 1),
      lignes: Array.from({ length: 12 }, (_, i) => `const value${i} = ${i};`), replieesAvant: 0, replieesApres: 0, appels: [] };
    runner.__sageLearn({ type: "proposition", projet: PROJECT, etape: "step-1", choix: "lancer" });
    const requestBody = { fenetre: WINDOW, extrait, niveau: 1, zoom: "lignes" };
    expect(await runner.__sageLearnCall("expliquer", requestBody)).toMatchObject({ raison: "nouveau", animation: { etapes: expect.arrayContaining([expect.anything(), expect.anything(), expect.anything()]) } });
    expect(await runner.__sageLearnCall("expliquer", requestBody)).toMatchObject({ raison: "cache" });
    runner.__sageLearn({ type: "choixProjet", projet: PROJECT, choix: "direct" });
    expect(await runner.__sageLearnOrders()).toContainEqual({ type: "arreter" });
    runner.__sageLearn({ type: "choixProjet", projet: PROJECT, choix: "apprendre" });
    // the entry files are asked once per session and the roadmap exists: nothing is asked again
    expect((await runner.__sageLearnOrders()).map(({ type }) => type)).not.toContain("entrees");
    await resources.close(app);
  }, 45_000);

  it("writes announcements when muted and gates project prompts on the frontmost mode", async ({ resources }) => {
    const dir = resources.tempDir("sage-apprentissage-muet-");
    writeFileSync(join(dir, "settings.json"), JSON.stringify({ app: { muet: true } }));
    const { app, page } = await launch(resources, { SAGE_SETTINGS_FILE: join(dir, "settings.json") });
    const runner = await hooks(app);
    liveClient(runner);
    runner.__sageFakeFront("video");
    await openProject(app, PROJECT);
    await page.waitForTimeout(500);
    expect((await page.locator("#notes .note .fr").allTextContents()).join(" ")).not.toContain("Nouveau projet");
    runner.__sageFakeFront("code");
    await expect.poll(() => page.locator("#notes .note .fr").allTextContents(), { timeout: 10_000, interval: 100 })
      .toContain(`Nouveau projet : ${PROJECT.split("/").at(-1)}. J'active le mode apprentissage. Je prépare ta feuille de route.`);
    await resources.close(app);
  }, 30_000);

  it("verifies a roadmap step and reopens it on request", async ({ resources }) => {
    const dir = resources.tempDir("sage-apprentissage-verif-");
    writeFileSync(join(dir, "settings.json"), JSON.stringify({ app: { muet: true }, apprentissage: { auto: true } })); // muted: every line is also a written note
    const { app, page } = await launch(resources, { SAGE_SETTINGS_FILE: join(dir, "settings.json") });
    const runner = await hooks(app);
    liveClient(runner);
    await openProject(app, PROJECT);
    await runner.__sageLearn({ type: "choixProjet", projet: PROJECT, choix: "apprendre" });
    await runner.__sageLearn({ type: "entrees", projet: PROJECT, fichiers: [] });
    await runner.__sageLearn({ type: "objectif", projet: PROJECT, texte: "construire un exemple" });
    // muted: no panel, the roadmap only shows as a written note (the stored roadmap holds the fake brain's five steps)
    await expect.poll(async () => (await page.locator("#notes .note .fr").allTextContents()).some((line) => line.startsWith("Feuille de route")),
      { timeout: 10_000, interval: 100 }).toBe(true);
    const extrait = { projet: PROJECT, fichier: "src/app.ts", langage: "typescript", cle: "src/app.ts#run", symbole: "run",
      empreinte: "fedcba9876543210", debut: 1, numeros: Array.from({ length: 12 }, (_, i) => i + 1),
      lignes: Array.from({ length: 12 }, (_, i) => `const item${i} = ${i};`), replieesAvant: 0, replieesApres: 0, appels: [] };
    expect(await runner.__sageLearnCall("verifier", { fenetre: WINDOW, projet: PROJECT, etape: "step-1", extrait }))
      .toEqual({ tient: true, raison: "" });
    await expect.poll(async () => (await page.locator("#notes .note .fr").allTextContents()).some((line) => line.startsWith("✔ Étape 1 validée.")),
      { timeout: 10_000, interval: 100 }).toBe(true);
    await typed(page, "pas finie");
    await expect.poll(async () => (await page.locator("#notes .note .fr").allTextContents()).some((line) => line.startsWith("Je remets la tâche en attente :")),
      { timeout: 10_000, interval: 100 }).toBe(true);
    await resources.close(app);
  }, 45_000);
});

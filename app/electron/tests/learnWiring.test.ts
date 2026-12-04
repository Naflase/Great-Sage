import { request } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyMemory, growthPort, setup } from "../../core/tests/orchestratorHarness.js";
import { PLAIN_CODEC, isEncrypted, makeCodec, setDataCodec } from "../../core/secureFile.js";
import { setLanguage } from "../../core/i18n.js";
import type { Extract } from "../../core/learnTypes.js";
import { startBeatServer, type BeatServer } from "../beatServer.js";
import * as main from "../main.js";
import * as learnBrain from "../../brain/learn.js";

// Import the real wiring functions without starting Electron, opening windows or reading user data.
vi.mock("electron", () => ({ app: { requestSingleInstanceLock: () => false, quit() {}, getPath: () => "/nonexistent/sage-userdata" } }));
vi.mock("../../brain/learn.js", () => ({
  planRoadmap: vi.fn(() => { throw new Error("network forbidden"); }),
  planTrajet: vi.fn(() => { throw new Error("network forbidden"); }),
  writeSteps: vi.fn(() => { throw new Error("network forbidden"); }),
  verifyStep: vi.fn(() => { throw new Error("network forbidden"); }),
  showCode: vi.fn(() => { throw new Error("network forbidden"); }),
}));
const PROJECT = "/tmp/learning-demo";
const WINDOW = "0123456789abcdef";
const extrait: Extract = { projet: PROJECT, fichier: "src/app.ts", langage: "typescript", cle: "src/app.ts#run", symbole: "run",
  empreinte: "0123456789abcdef", debut: 1, numeros: Array.from({ length: 12 }, (_, i) => i + 1),
  lignes: Array.from({ length: 12 }, (_, i) => `const n${i} = ${i};`), replieesAvant: 0, replieesApres: 0, appels: [] };
const servers: BeatServer[] = [];
const orchestrators: ReturnType<typeof setup>["orch"][] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.close();
  for (const o of orchestrators.splice(0)) o.dispose();
  setDataCodec(PLAIN_CODEC);
  setLanguage("fr");
});
function world(paused: () => unknown = () => false) {
  expect(main.createLearnPorts).toBeTypeOf("function");
  const dir = mkdtempSync(join(tmpdir(), "sage-learn-wiring-"));
  const learnFile = join(dir, "apprentissage.json"), explainFile = join(dir, "explications.json"), settingsFile = join(dir, "settings.json");
  writeFileSync(settingsFile, JSON.stringify({ apprentissage: { auto: false } }));
  setDataCodec(makeCodec(Buffer.alloc(32, 0x42)));
  const ports = main.createLearnPorts({ learnFile, explainFile, settingsFile, fake: true, paused });
  const { orch } = setup({ learn: ports, memory: emptyMemory(), growth: growthPort() });
  orchestrators.push(orch);
  return { dir, learnFile, explainFile, settingsFile, ports, orch, runner: orch.learnServer()! };
}
async function post(server: BeatServer, token: string, body: unknown): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: server.port, path: "/apprendre/expliquer", method: "POST",
      headers: { Host: `127.0.0.1:${server.port}`, Authorization: `Bearer ${token}`, "Content-Type": "application/json" } }, (res) => {
      res.resume(); res.on("end", () => resolve(res.statusCode!));
    });
    req.on("error", reject); req.end(JSON.stringify(body));
  });
}

describe("learning wiring in main", () => {
  it("the beat server gets the learn handlers only when the runner exists", async () => {
    const source = readFileSync(new URL("../main.ts", import.meta.url), "utf8");
    expect(source).toMatch(/const learnRunner = orch\.learnServer\(\);/);
    expect(source).toMatch(/learn: learnRunner \?\? undefined/);
    expect(source).toMatch(/paused: \(\) => orchRef === undefined \}/);
    expect(source.indexOf("const beatServer =")).toBeGreaterThan(source.indexOf("orchRef = orch"));
    const { runner } = world();
    expect(runner.context(PROJECT)).toEqual({ langue: "fr", mode: null });
    expect(runner.paused()).toBe(false); // auto:false is not a global pause
    setLanguage("en");
    runner.event({ type: "choixProjet", projet: PROJECT, choix: "direct" });
    expect(runner.context(PROJECT)).toEqual({ langue: "en", mode: "direct" });
    const absent = setup().orch;
    orchestrators.push(absent);
    expect(absent.learnServer()).toBeNull();
  });

  it("the server returns 404 without the runner", async () => {
    const { dir } = world();
    const absent = setup().orch;
    orchestrators.push(absent);
    const server = await startBeatServer({ tokenFile: join(dir, "token.json"), now: Date.now, onBeats() {}, onDependencies() {},
      learn: absent.learnServer() ?? undefined });
    servers.push(server);
    const token = JSON.parse(readFileSync(join(dir, "token.json"), "utf8")).jeton;
    expect(await post(server, token, {})).toBe(404);
  });

  it("normalises throwing, asynchronous and missing pause answers before they reach the server", () => {
    for (const paused of [() => { throw new Error("unavailable"); }, () => Promise.resolve(false), () => undefined]) {
      expect(world(paused).runner.paused()).toBe(true);
    }
    expect(world(() => false).runner.paused()).toBe(false);
    expect(world(() => true).runner.paused()).toBe(true);
  });

  it.each([
    ["throws", () => { throw new Error("unavailable"); }],
    ["promise", () => Promise.resolve(false)],
    ["undefined", () => undefined],
  ])("fails closed with 503 when global paused %s", async (_label, paused) => {
    const { runner, dir } = world(paused);
    expect(runner.paused()).toBe(true);
    const tokenFile = join(dir, "token.json");
    const server = await startBeatServer({ tokenFile, now: Date.now, onBeats() {}, onDependencies() {}, learn: runner });
    servers.push(server);
    const token = JSON.parse(readFileSync(tokenFile, "utf8")).jeton;
    expect(await post(server, token, { fenetre: WINDOW, extrait, niveau: 1, zoom: "lignes" })).toBe(503);
  });

  it("fake brain gives five roadmap steps, three animation steps, verification and two code lines without network", async () => {
    const { ports } = world();
    const roadmap = await ports.brain.planRoadmap({ projet: PROJECT, objectif: null, fichiers: [], niveau: "debutant", langue: "fr" });
    expect(roadmap?.etapes).toHaveLength(5);
    const plan = await ports.brain.planTrajet(extrait, "debutant");
    expect(plan?.etapes).toHaveLength(3);
    const animation = await ports.brain.writeSteps(extrait, plan!, "debutant", "fr");
    expect(animation?.etapes).toHaveLength(3);
    expect(animation).toMatchObject({ cle: extrait.cle, empreinte: extrait.empreinte, exemple: true });
    expect(await ports.brain.verifyStep(extrait, roadmap!.etapes[0], "fr")).toEqual({ tient: true, raison: "" });
    expect(await ports.brain.showCode(extrait, null, "fr")).toHaveLength(2);
    expect(JSON.stringify([roadmap, animation])).not.toContain(PROJECT);
  });

  it("fake hooks reach the runner and prove the encrypted cache with raison cache", async () => {
    const { runner, learnFile, explainFile, settingsFile } = world();
    expect(main.fakeLearnHooks).toBeTypeOf("function");
    const hooks = main.fakeLearnHooks(runner);
    const body = { fenetre: WINDOW, extrait, niveau: 1, zoom: "lignes" };
    expect(await hooks.__sageLearnCall("expliquer", body)).toMatchObject({ raison: "nouveau" });
    expect(await hooks.__sageLearnCall("expliquer", body)).toMatchObject({ raison: "cache" });
    runner.projectOpened({ project: PROJECT, editor: "vscode" });
    hooks.__sageLearn({ type: "choixProjet", projet: PROJECT, choix: "direct" });
    expect(await hooks.__sageLearnOrders()).toEqual([{ type: "arreter" }]);
    hooks.__sageLearn({ type: "choixProjet", projet: PROJECT, choix: "direct" });
    expect(await hooks.__sageLearnCall("attente", { fenetre: WINDOW, projet: PROJECT }))
      .toEqual({ ordres: [{ type: "arreter" }], langue: "fr", mode: "direct" });
    expect(await hooks.__sageLearnCall("evenement", { type: "choixProjet", projet: PROJECT, choix: "apprendre" })).toEqual({ ok: true });
    expect(runner.context(PROJECT).mode).toBe("apprendre");
    // neither goal nor file: no call, the goal is asked instead
    expect(await hooks.__sageLearnCall("feuille", { fenetre: WINDOW, projet: PROJECT, fichiers: [] })).toEqual({ feuille: null });
    // the editor was asked for its usual entry files (names only) when the learn mode was chosen, then the goal
    expect(await hooks.__sageLearnOrders()).toEqual([{ type: "entrees" }, { type: "objectif" }]);
    await hooks.__sageLearnCall("evenement", { type: "objectif", projet: PROJECT, texte: "construire un exemple" });
    let shown: import("../../core/learnTypes.js").Order[] = [];
    for (let i = 0; i < 20 && !shown.length; i++) { await new Promise((r) => setTimeout(r, 5)); shown = await hooks.__sageLearnOrders(); }
    const roadmap = shown[0] as { type: "montrerFeuille"; feuille: import("../../core/learnTypes.js").Roadmap };
    expect(roadmap.type).toBe("montrerFeuille");
    expect(roadmap.feuille.etapes).toHaveLength(5);
    writeFileSync(settingsFile, JSON.stringify({ apprentissage: { auto: true } })); // the runner checks steps only with auto on
    await hooks.__sageLearnCall("evenement", { type: "feuilleModif", projet: PROJECT, feuille: { ...roadmap.feuille, validee: true } });
    expect(await hooks.__sageLearnCall("verifier", { fenetre: WINDOW, projet: PROJECT, etape: "step-1", extrait }))
      .toEqual({ tient: true, raison: "" });
    for (const fn of Object.values(learnBrain)) expect(fn).not.toHaveBeenCalled();
    expect(isEncrypted(readFileSync(learnFile, "utf8"))).toBe(true);
    expect(isEncrypted(readFileSync(explainFile, "utf8"))).toBe(true);
    expect(await hooks.__sageLearnCall("expliquer", { invalid: true })).toBeNull();
  });

  it("reads settings live and persists only the permitted test project", () => {
    const { ports, settingsFile } = world();
    expect(ports.settings()).toMatchObject({ auto: false, testsAuto: [], fichiersFeuille: [] });
    ports.saveTestsAuto(PROJECT, true);
    expect(ports.settings().testsAuto).toEqual([PROJECT]);
    ports.saveTestsAuto(PROJECT, false);
    expect(ports.settings().testsAuto).toEqual([]);
    writeFileSync(settingsFile, JSON.stringify({ apprentissage: { niveau: "intermediaire", fichiersFeuille: ["src/*.ts", ".env"] } }));
    expect(ports.settings()).toMatchObject({ auto: true, niveau: "intermediaire", fichiersFeuille: ["src/*.ts"] });
    const real = main.createLearnPorts({ learnFile: "/unused/learn", explainFile: "/unused/explain", fake: false, paused: () => false });
    expect(real.brain).toBe(learnBrain);
  });

  it("a departing editor aborts a wait that was actually registered", async () => {
    const { runner, dir } = world();
    let started!: (signal: AbortSignal) => void;
    const registered = new Promise<AbortSignal>((resolve) => { started = resolve; });
    const wait = runner.wait.bind(runner);
    vi.spyOn(runner, "wait").mockImplementation((r, signal) => { started(signal); return wait(r, signal); });
    const tokenFile = join(dir, "token.json");
    const server = await startBeatServer({ tokenFile, now: Date.now, onBeats() {}, onDependencies() {}, learn: runner });
    servers.push(server);
    const token = JSON.parse(readFileSync(tokenFile, "utf8")).jeton;
    const req = request({ host: "127.0.0.1", port: server.port, path: "/apprendre/attente", method: "POST",
      headers: { Host: `127.0.0.1:${server.port}`, Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
    req.on("error", () => {});
    req.end(JSON.stringify({ fenetre: WINDOW, projet: PROJECT }));
    try {
      const signal = await registered;
      expect(runner.wait).toHaveBeenCalledTimes(1);
      expect(signal.aborted).toBe(false);
      req.destroy();
      await vi.waitFor(() => expect(signal.aborted).toBe(true));
    } finally { req.destroy(); }
  });

  it("tout oublier removes both learn files, corrupt copies and saved copies, and resets the runner", async () => {
    const { runner, orch, learnFile, explainFile, ports } = world();
    await runner.explain({ fenetre: WINDOW, extrait, niveau: 1, zoom: "lignes" });
    runner.event({ type: "choixProjet", projet: PROJECT, choix: "direct" });
    const aside = join(learnFile, "..", "avant-restauration-123");
    mkdirSync(aside);
    const saved = [join(aside, "apprentissage.json"), join(aside, "explications.json")];
    for (const p of saved) writeFileSync(p, "saved");
    const copies = [...saved, ...[learnFile, explainFile].flatMap((p) => [p, `${p}.corrompu-123`])];
    for (const p of copies.filter((p) => p.includes(".corrompu-"))) writeFileSync(p, "damaged");
    orch.forgetAllMemory();
    for (const p of copies) expect(existsSync(p)).toBe(false);
    expect(runner.context(PROJECT).mode).toBeNull();
    expect(ports.store.load().projets).toEqual({});
    expect(ports.cache.load().entrees).toEqual({});
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import type { LearnPorts as ServerLearnPorts } from "../../electron/beatServer.js";
import { t as tr } from "../i18n.js";
import type { LearnPorts } from "../learnRunner.js";
import { EMPTY_CACHE, EMPTY_LEARN, type ExplainCache, type LearnData, type LearnProject } from "../learnStore.js";
import type { Animation, Extract, Order, Roadmap } from "../learnTypes.js";
import type { OrchestratorOptions } from "../orchestrator.js";
import { EMPTY_RITUALS, type RitualData } from "../ritualStore.js";
import type { HeardLogEntry } from "../voiceLog.js";
import { emptyMemory, endSpeech, growthPort, say, setup, tick, type T } from "./orchestratorHarness.js";

const DIR = "/Users/alice/dev/demo";
const at = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m).getTime();
const LIGNES = Array.from({ length: 12 }, (_, i) => `const v${i} = ${i};`);
const EXTRACT: Extract = { projet: DIR, fichier: "src/app.ts", langage: "typescript", cle: "src/app.ts#total", empreinte: "abcdef0123456789",
  symbole: "total", debut: 1, numeros: LIGNES.map((_, i) => i + 1), lignes: LIGNES, replieesAvant: 0, replieesApres: 0, appels: [] };
const ANIM: Animation = { cle: EXTRACT.cle, empreinte: EXTRACT.empreinte, titre: "Total", recap: "", idee: "", surTonCode: "", notions: ["boucle-for"],
  exemple: true, etapes: [{ ligne: 1, texte: "On commence.", variables: [], appel: null }] };
const roadmap = (validee: boolean, faite = false): Roadmap => ({ objectif: "Un jeu", validee, maj: "2026-10-20T10:00:00.000Z",
  etapes: ["Afficher la grille", "Lire les touches", "Bouger", "Compter"].map((titre, i) => ({ id: `etape-${i + 1}`, titre, minutes: 10,
    fichiers: ["src/app.ts"], symbole: null, etat: i === 0 && faite ? "faite" as const : i === (faite ? 1 : 0) ? "en_cours" as const : "a_faire" as const })) });
const project = (over: Partial<LearnProject> = {}): LearnProject => ({ mode: "apprendre", annonce: "2026-10-01T10:00:00.000Z", plusTard: 0,
  dernierPlusTard: null, objectifDemande: null, niveau: null, feuille: null, notions: {}, rayures: [], refusees: [], ...over });

function learnPorts(data: LearnData = EMPTY_LEARN) {
  const calls = { brain: 0 };
  const store = { data: structuredClone(data), forgot: 0, locked: false };
  const cache = { data: structuredClone(EMPTY_CACHE) as ExplainCache };
  const ports: LearnPorts = {
    store: { load: () => structuredClone(store.data), save: (d) => { store.data = structuredClone(d); },
      forget: () => { store.forgot++; return !store.locked; } },
    cache: { load: () => structuredClone(cache.data), save: (c) => { cache.data = structuredClone(c); }, forget: () => true },
    brain: {
      planRoadmap: async () => { calls.brain++; return null; },
      planTrajet: async (e) => { calls.brain++; return { cle: e.cle, empreinte: e.empreinte, notions: ANIM.notions, etapes: [{ ligne: 1, variables: [], appel: null }] }; },
      writeSteps: async () => { calls.brain++; return ANIM; },
      verifyStep: async () => { calls.brain++; return null; },
      showCode: async () => { calls.brain++; return null; },
    },
    settings: () => ({ auto: true, niveau: "debutant", testsAuto: [], fichiersFeuille: [] }),
    saveTestsAuto: () => {},
    language: () => "fr",
  };
  return { ports, calls, store, cache };
}

function sage(l: ReturnType<typeof learnPorts>, clock: { now: number }, extra: Partial<OrchestratorOptions> = {}): T {
  return setup({ now: () => clock.now, learn: l.ports, ...extra });
}

const orders = async (t: T): Promise<Order[]> => {
  const ac = new AbortController();
  const p = t.orch.learnServer()!.wait({ fenetre: "fenetre-test-1", projet: DIR }, ac.signal);
  ac.abort();
  return p;
};
/** The editor's /projet, its learn client waiting (an already-aborted wait only marks it alive). */
const open = (t: T) => {
  const ac = new AbortController();
  ac.abort();
  void t.orch.learnServer()?.wait({ fenetre: "fenetre-live-0", projet: DIR }, ac.signal);
  t.orch.projectOpened({ project: DIR, editor: "code" });
};
const said = (t: T): string[] => t.views.map((v) => v.subtitle?.fr ?? "").filter(Boolean);

afterEach(() => vi.restoreAllMocks());

describe("learn mode in the orchestrator", () => {
  it("without the learn option nothing new happens", async () => {
    const t = setup({ now: () => at(22, 9) });
    expect(t.orch.learnServer()).toBeNull();
    open(t);
    await say(t, "compris");
    expect(t.task.runs).toBe(1); // an ordinary request, as before
  });

  it("the runner gives the beatServer every port it needs", () => {
    const t = sage(learnPorts(), { now: at(22, 9) });
    const server: ServerLearnPorts = t.orch.learnServer()!;
    expect(server.paused()).toBe(false);
    expect(server.context(DIR)).toEqual({ langue: "fr", mode: null });
    expect(server.allowedFiles(DIR)).toEqual([]);
  });

  it("opening a new project announces once, by voice and in the editor", async () => {
    const t = sage(learnPorts(), { now: at(22, 9) });
    open(t);
    await tick();
    expect(said(t).some((fr) => fr.endsWith(tr("learn.announce", { projet: "demo" })))).toBe(true); // « Notice : » may lead
    expect((await orders(t)).map((o) => o.type)).toEqual(["annonce"]);
    open(t);
    expect(await orders(t)).toEqual([]);
  });

  it("muted, the announce is a written note and no panel order", async () => {
    const t = sage(learnPorts(), { now: at(22, 9) });
    t.orch.setMode("mute");
    await tick();
    const spoken = t.spoken.length;
    open(t);
    await tick();
    expect(await orders(t)).toEqual([]);
    expect(t.notes.at(-1)?.map((n) => n.fr)).toContain(tr("learn.announce", { projet: "demo" }));
    expect(t.spoken.length).toBe(spoken);
  });

  it("a bare word is a learn command only in its moment", async () => {
    const l = learnPorts();
    const t = sage(l, { now: at(22, 9) });
    open(t);
    await orders(t);
    await say(t, "passe"); // nothing playing: an ordinary request
    expect(t.task.runs).toBe(1);
    t.task.emit({ type: "done", mode: "analyse", summary: { status: "success", jp: "解。", fr: "Ok.", chips: [] }, estimatedCostUsd: 0 });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    await t.orch.learnServer()!.explain({ fenetre: "fenetre-test-1", extrait: EXTRACT, niveau: 1, zoom: "lignes" });
    await say(t, "passe");
    expect(t.task.runs).toBe(1);
    expect(await orders(t)).toEqual([{ type: "controle", action: "passer" }]);
  });

  it("« c'est bon » validates a roadmap only while one awaits", async () => {
    const l = learnPorts({ ...EMPTY_LEARN, projets: { [DIR]: project({ feuille: roadmap(false) }) } });
    const t = sage(l, { now: at(22, 9) });
    open(t);
    await say(t, "c'est bon");
    expect(t.task.runs).toBe(0);
    expect(l.store.data.projets[DIR].feuille?.validee).toBe(true);
  });

  it("« c'est bon » without a roadmap waiting keeps its old path", async () => {
    const t = sage(learnPorts({ ...EMPTY_LEARN, projets: { [DIR]: project() } }), { now: at(22, 9) });
    open(t);
    await say(t, "c'est bon");
    expect(t.task.runs).toBe(1);
  });

  it("« mode direct » also sets the current project's mode", async () => {
    const l = learnPorts({ ...EMPTY_LEARN, projets: { [DIR]: project({ feuille: roadmap(true) }) } });
    const t = sage(l, { now: at(22, 9) });
    open(t);
    t.hear({ wake: true, command: "mode direct", mode: "direct" });
    await tick();
    expect(l.store.data.projets[DIR].mode).toBe("direct");
    expect((await orders(t)).map((o) => o.type)).toContain("arreter");
  });

  it("« ce n'est pas fini » restores the last validated step when it is newer than the last task strike", async () => {
    const step = { id: "etape-1", commit: "verif", at: "2026-10-22T08:00:00.000Z", auto: true };
    const l = learnPorts({ ...EMPTY_LEARN, projets: { [DIR]: project({ feuille: roadmap(true, true), rayures: [step] }) } });
    const ritual = (taskAt: string) => {
      const data: RitualData = { ...structuredClone(EMPTY_RITUALS), taches: { [DIR]: { dictees: [{ id: "lire", texte: "Lire", source: "dictee" }],
        rayees: [{ id: "lire", commit: "manuel", at: taskAt, auto: false }], refusees: [] } } };
      const store = { data, load: () => structuredClone(store.data), save: (d: RitualData) => { store.data = structuredClone(d); } };
      return { store, snapshot: async () => null, write: async () => null, search: async () => null, activity: () => [],
        settings: () => ({ soir: true, exclus: [] }), openProject: () => {} };
    };
    const older = ritual("2026-10-21T08:00:00.000Z");
    const t = sage(l, { now: at(22, 9) }, { rituals: older });
    open(t);
    await say(t, "pas finie");
    await tick();
    expect(l.store.data.projets[DIR].feuille?.etapes[0].etat).not.toBe("faite");
    expect(older.store.data.taches[DIR].rayees).toHaveLength(1); // the task stays struck
    expect(said(t).at(-1)).toContain("Afficher la grille");

    const l2 = learnPorts({ ...EMPTY_LEARN, projets: { [DIR]: project({ feuille: roadmap(true, true), rayures: [step] }) } });
    const newer = ritual("2026-10-22T08:30:00.000Z");
    const t2 = sage(l2, { now: at(22, 9) }, { rituals: newer });
    open(t2);
    await say(t2, "pas finie");
    await tick();
    expect(newer.store.data.taches[DIR].rayees).toEqual([]); // the ritual path took it
    expect(l2.store.data.projets[DIR].feuille?.etapes[0].etat).toBe("faite");
  });

  describe("asking before reading a file for the roadmap", () => {
    const opened = async (over: Partial<LearnProject> = {}) => {
      const l = learnPorts({ ...EMPTY_LEARN, projets: { [DIR]: project({ feuille: roadmap(true), ...over }) } });
      const t = sage(l, { now: at(22, 9) });
      open(t);
      await tick();
      const runner = t.orch.learnServer()!;
      return { l, t, runner };
    };

    it("the question offers « Oui pour tout » and remembers it for the project", async () => {
      const { l, t, runner } = await opened({ feuille: null });
      runner.event({ type: "entrees", projet: DIR, fichiers: ["README.md"] });
      await tick();
      expect(t.views.at(-1)?.confirm).toMatchObject({ id: "habit:learn-read", auto: true });
      expect(said(t).at(-1)).toContain(tr("learn.read.ask", { fichier: "README.md" }));
      t.orch.dispatch({ type: "click", id: "habit:learn-read", ok: true, all: true });
      await tick();
      expect(l.store.data.projets[DIR].lireTout).toBe(true);
      expect(t.task.runs).toBe(0);
    });

    it("« oui pour tout » said aloud counts too; « non » reads nothing", async () => {
      const { l, t, runner } = await opened({ feuille: null });
      runner.event({ type: "entrees", projet: DIR, fichiers: ["README.md"] });
      await tick();
      t.orch.speechDone(t.plays.at(-1)!.id);
      t.hear({ text: "oui pour tout", confirm: "all" });
      await tick();
      expect(l.store.data.projets[DIR].lireTout).toBe(true);

      const b = await opened({ feuille: null });
      b.runner.event({ type: "entrees", projet: DIR, fichiers: ["README.md"] });
      await tick();
      b.t.orch.dispatch({ type: "click", id: "habit:learn-read", ok: false });
      await tick();
      expect(b.l.store.data.projets[DIR].lireTout).toBeUndefined();
      expect(b.runner.allowedFiles(DIR)).toEqual([]);
      b.runner.event({ type: "entrees", projet: DIR, fichiers: ["README.md"] });
      await tick();
      expect(b.t.views.at(-1)?.confirm?.id).not.toBe("habit:learn-read"); // never offered again this session
    });

    it("an entry file found by the editor is offered by the read question, and read only after « Oui »", async () => {
      const { t, runner } = await opened({ feuille: null });
      runner.event({ type: "entrees", projet: DIR, fichiers: ["README.md"] });
      await tick();
      expect(t.views.at(-1)?.confirm).toMatchObject({ id: "habit:learn-read" });
      expect(said(t).at(-1)).toContain(tr("learn.read.ask", { fichier: "README.md" }));
      expect(runner.allowedFiles(DIR)).toEqual([]);
      t.orch.dispatch({ type: "click", id: "habit:learn-read", ok: true });
      await tick();
      expect(runner.allowedFiles(DIR)).toEqual(["README.md"]);
      expect(t.task.runs).toBe(0);
    });

    it("entry files found while the Sage speaks are offered once he is done", async () => {
      const { t, runner } = await opened({ feuille: null });
      t.orch.dispatch({ type: "announce", line: { jp: "告。", fr: "Une annonce." }, celebration: null });
      await tick();
      expect(t.views.at(-1)?.phase).toBe("annonce");
      runner.event({ type: "entrees", projet: DIR, fichiers: ["README.md", "package.json"] });
      await tick();
      expect(t.views.at(-1)?.confirm).toBeNull();
      await endSpeech(t);
      expect(t.views.at(-1)?.confirm).toMatchObject({ id: "habit:learn-read" });
      expect(said(t).at(-1)).toContain(tr("learn.read.ask", { fichier: "README.md" }));
      // the next file is asked once the « understood » after the answer is over
      t.orch.dispatch({ type: "click", id: "habit:learn-read", ok: true });
      await tick();
      await endSpeech(t);
      expect(t.views.at(-1)?.confirm).toMatchObject({ id: "habit:learn-read" });
      expect(said(t).at(-1)).toContain(tr("learn.read.ask", { fichier: "package.json" }));
    });

    it("Escape or no answer on the read question counts as « non » and moves on", async () => {
      const { t, runner } = await opened({ feuille: null });
      runner.event({ type: "entrees", projet: DIR, fichiers: ["README.md", "package.json"] });
      await tick();
      t.orch.dispatch({ type: "escape" });
      await tick();
      expect(runner.allowedFiles(DIR)).toEqual([]);
      expect(t.views.at(-1)?.confirm).toMatchObject({ id: "habit:learn-read" });
      expect(said(t).at(-1)).toContain(tr("learn.read.ask", { fichier: "package.json" }));

      const l = learnPorts({ ...EMPTY_LEARN, projets: { [DIR]: project() } });
      const t2 = sage(l, { now: at(22, 9) }, { suggestTimeoutMs: 5 });
      open(t2);
      await tick();
      const r2 = t2.orch.learnServer()!;
      r2.event({ type: "entrees", projet: DIR, fichiers: ["README.md"] });
      await tick();
      expect(t2.views.at(-1)?.confirm).toMatchObject({ id: "habit:learn-read" });
      await tick(20);
      expect(t2.views.at(-1)?.confirm?.id).not.toBe("habit:learn-read");
      r2.event({ type: "entrees", projet: DIR, fichiers: ["README.md"] });
      await tick();
      expect(t2.views.at(-1)?.confirm?.id).not.toBe("habit:learn-read"); // refused this session
    });

    it("the menu shows « Oui pour tout » while it holds and revokes it", async () => {
      const { l, t } = await opened({ lireTout: true });
      await say(t, "menu");
      expect(t.views.at(-1)!.menu!.items.find((i) => i.key === "lecture")).toMatchObject({ fr: tr("menu.lecture"), v: tr("menu.on") });
      t.orch.dispatch({ type: "menuPick", key: "lecture" });
      await tick();
      expect(l.store.data.projets[DIR].lireTout).toBeUndefined();
      expect(said(t).at(-1)).toContain(tr("learn.read.allOff"));
      await say(t, "menu");
      expect(t.views.at(-1)!.menu!.items.some((i) => i.key === "lecture")).toBe(false);
    });
  });

  /** The goal is asked at the project's opening; the question has been heard. */
  async function asked(goals: unknown[]) {
    const l = learnPorts({ ...EMPTY_LEARN, projets: { [DIR]: project() } });
    l.ports.brain.planRoadmap = async (i) => { goals.push(i.objectif); return roadmap(false); };
    const t = sage(l, { now: at(22, 9) });
    open(t);
    await tick();
    t.orch.learnServer()!.event({ type: "entrees", projet: DIR, fichiers: [] }); // the editor found no usual entry file
    await tick();
    expect(said(t).some((fr) => fr.endsWith(tr("learn.goal.ask")))).toBe(true);
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    return { l, t };
  }
  const confirmShown = (t: T) => t.views.at(-1)?.confirm?.id === "habit:learn-goal";

  it("a phrase heard after « Que veux-tu construire ? » is confirmed first; « oui » plans the roadmap once", async () => {
    const goals: unknown[] = [];
    const { t } = await asked(goals);
    await say(t, "un jeu de serpent");
    expect(confirmShown(t)).toBe(true);
    expect(said(t).some((fr) => fr.endsWith(tr("learn.goal.confirm", { objectif: "un jeu de serpent" })))).toBe(true);
    expect(goals).toEqual([]);
    t.orch.dispatch({ type: "click", id: "habit:learn-goal", ok: true });
    await tick();
    expect(goals).toEqual(["un jeu de serpent"]);
    expect(t.task.runs).toBe(0);
  });

  it("« non » hands the phrase to Claude unchanged", async () => {
    const goals: unknown[] = [];
    const { t } = await asked(goals);
    await say(t, "corrige le bug de login");
    t.orch.dispatch({ type: "click", id: "habit:learn-goal", ok: false });
    await tick();
    expect(goals).toEqual([]);
    expect(t.task.runs).toBe(1);
    expect(t.task.command).toBe("corrige le bug de login");
  });

  it("Escape on the confirmation hands the phrase to Claude too", async () => {
    const goals: unknown[] = [];
    const { t } = await asked(goals);
    await say(t, "corrige le bug de login");
    t.orch.dispatch({ type: "escape" });
    await tick();
    expect(goals).toEqual([]);
    expect(t.task.command).toBe("corrige le bug de login");
  });

  it("after « plus tard » a request goes straight to Claude", async () => {
    const goals: unknown[] = [];
    const { t } = await asked(goals);
    t.orch.learnServer()!.event({ type: "choixProjet", projet: DIR, choix: "plusTard" });
    await say(t, "corrige le bug de login");
    expect(confirmShown(t)).toBe(false);
    expect(t.task.runs).toBe(1);
    expect(t.task.command).toBe("corrige le bug de login");
  });

  it("forgetting everything erases the learn files and names a locked one", () => {
    const l = learnPorts();
    l.store.locked = true;
    const t = sage(l, { now: at(22, 9) }, { memory: emptyMemory(), growth: growthPort() });
    const warning = t.orch.forgetAllMemory();
    expect(l.store.forgot).toBe(1);
    expect(warning).toContain(tr("learn.file"));
  });

  it("no path or code in logs", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const heard: HeardLogEntry[] = [];
    const l = learnPorts();
    const t = sage(l, { now: at(22, 9) }, { onHeardLog: (e) => heard.push(e) });
    open(t);
    await orders(t);
    const server = t.orch.learnServer()!;
    await server.explain({ fenetre: "fenetre-test-1", extrait: EXTRACT, niveau: 1, zoom: "lignes" });
    server.event({ type: "question", cle: EXTRACT.cle, texte: "Pourquoi ?" });
    await tick();
    await say(t, "rejoue");
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    const text = JSON.stringify(heard) + JSON.stringify(said(t));
    expect(text).not.toContain("/Users");
    expect(text).not.toContain("const v");
    // the question goes on the conversation path, the extract framed as data in the prompt, the folder by its name only
    expect(t.task.command.startsWith(tr("brain.learn.fence"))).toBe(true);
    expect(t.task.command.endsWith("Pourquoi ?")).toBe(true);
    expect(t.task.command).not.toContain(DIR);
  });
});

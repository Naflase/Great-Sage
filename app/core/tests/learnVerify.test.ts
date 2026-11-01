import { describe, expect, it } from "vitest";
import { LearnRunner, type LearnHost, type LearnPorts } from "../learnRunner.js";
import { EMPTY_CACHE, EMPTY_LEARN, type LearnData, type LearnProject } from "../learnStore.js";
import { VERIFY_MIN_MS, type Extract, type Order, type Roadmap } from "../learnTypes.js";
import type { Line } from "../lines.js";
import type { Output } from "../outputMode.js";
import { t } from "../i18n.js";

// T18 (D14, D15): when the Sage asks the editor to check a step, and what a step that holds does.
const DIR = "/Users/alice/dev/demo";
const LIGNES = Array.from({ length: 12 }, (_, i) => `const v${i} = ${i};`);
const extract = (empreinte = "abcdef0123456789"): Extract => ({
  projet: DIR, fichier: "src/app.ts", langage: "typescript", cle: "src/app.ts#total", empreinte, symbole: "total",
  debut: 3, numeros: LIGNES.map((_, i) => i + 3), lignes: LIGNES, replieesAvant: 0, replieesApres: 0, appels: [],
});
const roadmap = (): Roadmap => ({ objectif: "Un jeu", validee: true, maj: "2026-10-20T10:00:00.000Z",
  etapes: [
    { id: "etape-1", titre: "Ajouter la route POST tasks", minutes: 10, fichiers: ["src/app.ts"], symbole: "total", etat: "en_cours" },
    { id: "etape-2", titre: "Lire les touches", minutes: 10, fichiers: ["src/keys.ts"], symbole: null, etat: "a_faire" },
    { id: "etape-3", titre: "Écrire les tests du score", minutes: 10, fichiers: ["test/score.test.ts"], symbole: null, etat: "a_faire" },
  ] });
const project = (over: Partial<LearnProject> = {}): LearnProject => ({ mode: "apprendre", annonce: "2026-10-01T10:00:00.000Z", plusTard: 0,
  dernierPlusTard: null, objectifDemande: null, niveau: null, feuille: roadmap(), notions: {}, rayures: [], refusees: [], ...over });
const withProject = (p: Partial<LearnProject> = {}): LearnData => ({ ...structuredClone(EMPTY_LEARN), projets: { [DIR]: project(p) } });

function harness(o: { data?: LearnData; testsAuto?: string[]; tient?: boolean } = {}) {
  const clock = { now: new Date(2026, 9, 22, 9).getTime() };
  const calls = { verifyStep: 0 };
  const store = { data: structuredClone(o.data ?? withProject()) };
  const out = { output: "voix" as Output };
  const said = { tell: [] as Line[], note: [] as Line[] };
  const ports: LearnPorts = {
    store: { load: () => structuredClone(store.data), save: (d) => { store.data = structuredClone(d); } },
    cache: { load: () => structuredClone(EMPTY_CACHE), save: () => {} },
    brain: {
      planRoadmap: async () => null, planTrajet: async () => null, writeSteps: async () => null, showCode: async () => null,
      verifyStep: async () => { calls.verifyStep++; return { tient: o.tient ?? true, raison: "la route manque" }; },
    },
    settings: () => ({ auto: true, niveau: "debutant", testsAuto: o.testsAuto ?? [], fichiersFeuille: [] }),
    saveTestsAuto: () => {},
    language: () => "fr",
  };
  const host: LearnHost = {
    now: () => clock.now, output: () => out.output,
    tell: (l) => said.tell.push(l), note: (l) => said.note.push(l), speak: () => {}, ask: () => {},
  };
  const runner = new LearnRunner(ports, host);
  const live = () => {
    const ac = new AbortController();
    ac.abort();
    void runner.wait({ fenetre: "fenetre-live-0", projet: DIR }, ac.signal);
  };
  const orders = async (): Promise<Order[]> => {
    const ac = new AbortController();
    const p = runner.wait({ fenetre: "fenetre-test-1", projet: DIR }, ac.signal);
    ac.abort();
    return p;
  };
  const save = (fichier = "src/app.ts") => runner.event({ type: "enregistre", projet: DIR, fichier });
  const verify = (empreinte?: string, etape = "etape-1") => runner.verify({ fenetre: "fenetre-test-1", projet: DIR, etape, extrait: extract(empreinte) });
  live();
  runner.projectOpened({ project: DIR, editor: "code" });
  return { runner, clock, calls, store, out, said, orders, save, verify, live };
}

const verifiers = (orders: Order[]) => orders.filter((o) => o.type === "verifier");

describe("learn verify: when a check is asked (D14)", () => {
  it("a save of a step file asks a read-only check", async () => {
    const h = harness();
    await h.orders();
    h.save();
    expect(verifiers(await h.orders())).toEqual([{ type: "verifier", etape: "etape-1", fichier: "src/app.ts", symbole: "total", tests: "non" }]);
  });

  it("a file of no step asks nothing", async () => {
    const h = harness();
    await h.orders();
    h.save("src/other.ts");
    expect(verifiers(await h.orders())).toEqual([]);
  });

  it("at most one check per step every VERIFY_MIN_MS", async () => {
    const h = harness();
    await h.orders();
    h.save();
    h.clock.now += 60_000;
    h.save();
    expect(verifiers(await h.orders())).toHaveLength(1);
    h.clock.now += VERIFY_MIN_MS;
    h.live(); // the editor still waits
    h.save();
    expect(verifiers(await h.orders())).toHaveLength(1);
  });

  it("tests are only offered for a step about tests, and confirmed unless the project is listed", async () => {
    const h = harness();
    await h.orders();
    h.save("test/score.test.ts");
    expect(verifiers(await h.orders())[0]).toMatchObject({ etape: "etape-3", tests: "confirmer" });
    const auto = harness({ testsAuto: [DIR] });
    await auto.orders();
    auto.save("test/score.test.ts");
    expect(verifiers(await auto.orders())[0]).toMatchObject({ tests: "auto" });
    auto.save("src/keys.ts");
    expect(verifiers(await auto.orders())[0]).toMatchObject({ etape: "etape-2", tests: "non" });
  });

  it("a project absent from testsAuto never runs tests automatically", async () => {
    const h = harness({ testsAuto: ["/Users/alice/dev/other"] });
    await h.orders();
    h.save("test/score.test.ts");
    expect(verifiers(await h.orders())[0].tests).toBe("confirmer");
  });

  it("no verification during a pause, in direct mode or during a video", async () => {
    const paused = harness();
    await paused.orders();
    paused.runner.command({ kind: "pauseHeure" });
    paused.save();
    expect(verifiers(await paused.orders())).toEqual([]);

    const direct = harness({ data: withProject({ mode: "direct" }) });
    direct.save();
    expect(verifiers(await direct.orders())).toEqual([]);
    expect(await direct.verify()).toBeNull();

    const video = harness();
    await video.orders();
    video.out.output = "silence";
    video.save();
    expect(verifiers(await video.orders())).toEqual([]);
    expect(await video.verify()).toBeNull();
    expect(video.calls.verifyStep).toBe(0);
  });

  it("the same fingerprint is never checked twice", async () => {
    const h = harness({ tient: false });
    await h.verify();
    await h.verify();
    expect(h.calls.verifyStep).toBe(1);
    await h.verify("0123456789abcdef");
    expect(h.calls.verifyStep).toBe(2);
  });
});

describe("learn verify: a step that holds (D15)", () => {
  it("a validated step is announced, the next one proposed, and reversible", async () => {
    const h = harness();
    await h.orders();
    expect((await h.verify())?.tient).toBe(true);
    expect(h.said.tell.at(-1)?.fr).toBe(t("learn.step.done", { n: 1, suivante: "Lire les touches" }));
    const proposed = (await h.orders()).find((o) => o.type === "proposer");
    expect(proposed?.type === "proposer" && proposed.proposition.etape.id).toBe("etape-2");
    expect(h.runner.undoLastStep()).not.toBeNull();
    expect(h.store.data.projets[DIR].feuille?.etapes[0].etat).toBe("en_cours");
  });

  it("a step that does not hold says why and offers an explanation", async () => {
    const h = harness({ tient: false });
    expect((await h.verify())?.tient).toBe(false);
    expect(h.said.tell.at(-1)?.fr).toBe(t("learn.step.notYet", { raison: "la route manque" }));
    expect(h.store.data.projets[DIR].feuille?.etapes[0].etat).toBe("en_cours");
  });

  it("a commit that matches a step validates it", () => {
    const h = harness();
    h.runner.commits(DIR, [{ hash: "a".repeat(40), sujet: "feat: ajouter la route post tasks" }]);
    const p = h.store.data.projets[DIR];
    expect(p.feuille?.etapes[0].etat).toBe("faite");
    expect(p.rayures.at(-1)).toMatchObject({ id: "etape-1", commit: "a".repeat(40), auto: true });
    expect(h.said.tell.at(-1)?.fr).toBe(t("learn.step.done", { n: 1, suivante: "Lire les touches" }));
  });

  it("commits that strike several steps announce every one of them, each reversible", () => {
    const h = harness();
    h.runner.commits(DIR, [{ hash: "a".repeat(40), sujet: "feat: ajouter la route post tasks" }, { hash: "d".repeat(40), sujet: "feat: lire les touches" }]);
    const p = h.store.data.projets[DIR];
    expect(p.feuille?.etapes.map((s) => s.etat)).toEqual(["faite", "faite", "en_cours"]);
    expect(h.said.tell).toHaveLength(1);
    expect(h.said.tell[0].fr).toBe(t("learn.step.doneMany", { liste: "1, 2", suivante: "Écrire les tests du score" }));
    expect(h.runner.undoLastStep()).not.toBeNull();
    expect(h.runner.undoLastStep()).not.toBeNull();
    expect(h.store.data.projets[DIR].feuille?.etapes.filter((s) => s.etat === "faite")).toEqual([]);
  });

  it("a vague commit validates nothing", () => {
    const h = harness();
    h.runner.commits(DIR, [{ hash: "b".repeat(40), sujet: "fix stuff" }]);
    expect(h.store.data.projets[DIR].feuille?.etapes[0].etat).toBe("en_cours");
    expect(h.said.tell).toEqual([]);
  });

  it("a refused commit never strikes the step again, nor does a commit in direct mode", () => {
    const h = harness();
    const commit = { hash: "c".repeat(40), sujet: "feat: ajouter la route post tasks" };
    h.runner.commits(DIR, [commit]);
    expect(h.runner.undoLastStep()).not.toBeNull();
    h.runner.commits(DIR, [commit]);
    expect(h.store.data.projets[DIR].feuille?.etapes[0].etat).toBe("en_cours");
    const direct = harness({ data: withProject({ mode: "direct" }) });
    direct.runner.commits(DIR, [commit]);
    expect(direct.store.data.projets[DIR].feuille?.etapes[0].etat).toBe("en_cours");
  });
});

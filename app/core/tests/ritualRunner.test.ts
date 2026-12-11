import { setLanguage } from "../i18n.js";
import { describe, expect, it } from "vitest";
import type { Ability } from "../catalogue.js";
import type { Line } from "../lines.js";
import { PENDING_MS, RitualRunner, type RitualHost, type RitualPorts } from "../ritualRunner.js";
import { EMPTY_RITUALS, type RitualData } from "../ritualStore.js";
import { matchRitualCommand, type RitualCommand } from "../ritualWords.js";
import type { Schedule } from "../schedules.js";
import type { Mode } from "../../brain/policy.js";
import type { RitualInput } from "../../brain/ritual.js";

const MONDAY_9 = new Date(2026, 10, 9, 9, 0).getTime();
const routine = (o: Partial<Schedule> = {}): Schedule =>
  ({ id: "r1", jours: [1], heure: 9, minute: 0, commande: "ouvre mon mail", execution: false, derniere: null, ...o });

function runner(skills: Ability[] = ["routines"], seed: Partial<RitualData> = {}, saveOk = true) {
  const store = { data: { ...structuredClone(EMPTY_RITUALS), ...seed } as RitualData };
  const searches: Array<{ ville: string | null; sujets: string[] }> = [];
  const written: RitualInput[] = [];
  const ports: RitualPorts = {
    store: { load: () => structuredClone(store.data), save: (d) => { if (saveOk) store.data = structuredClone(d); return saveOk; } },
    snapshot: async () => null, write: async (input) => { written.push(input); return null; },
    search: async (input) => { searches.push(input); return { meteo: "Soleil", infos: [] }; }, activity: () => [],
    settings: () => ({ soir: true, exclus: [] }), openProject: () => {},
  };
  const state = { now: MONDAY_9, free: true };
  const answers: Line[] = [];
  const asked: Array<{ key: string; line: Line }> = [];
  const runs: Array<{ command: string; mode: Mode }> = [];
  const host: RitualHost = {
    now: () => state.now, free: () => state.free, silent: () => !state.free, category: () => (state.free ? "autre" : "video"),
    abilities: () => new Set(skills), tell: (l) => answers.push(l), answer: (l) => answers.push(l), showProjects: () => {},
    yesterday: () => [], habits: () => [], tone: () => "", name: () => null, summaries: () => ({}), beatDirs: () => [],
    ask: (key, line) => { asked.push({ key, line }); }, run: (r) => { runs.push(r); },
  };
  return { r: new RitualRunner(ports, host), store, state, answers, asked, runs, ports, searches, written };
}

const cmd = (text: string): RitualCommand => matchRitualCommand(text)!;
const fr = (l: Line[]) => l.map((x) => x.fr);

describe("routines in the ritual runner", () => {
  it("does not announce a successful save when the protected ritual store refuses the write", () => {
    const x = runner(["routines"], {}, false);
    x.r.answer("meteo", true);
    expect(x.answers).toHaveLength(1);
    expect(x.answers[0].fr).toContain("verrouillés");
  });

  it("remembers evening weather separately and includes it in the evening report", async () => {
    const x = runner(["matin-soir"], { prefs: { ...EMPTY_RITUALS.prefs, ville: "Lyon" } });
    expect(await x.r.command(cmd("donne-moi la météo le soir"))).toBe(true);
    expect(x.store.data.prefs.meteoSoir).toBe(true);

    const now = new Date(MONDAY_9);
    now.setHours(20, 50, 0, 0);
    x.state.now = now.getTime();
    x.ports.activity = () => Array.from({ length: 5 }, (_, i) => {
      const active = new Date(now);
      active.setDate(active.getDate() - i);
      active.setHours(20, 45, 0, 0);
      return active.getTime();
    });
    x.r.tick(now.getTime());
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(x.searches).toEqual([{ ville: "Lyon", sujets: [] }]);
    expect(x.written[0]).toMatchObject({ kind: "soir", info: { meteo: "Soleil" } });
  });

  it("without « routines »: no phrase is handled and nothing runs", async () => {
    const x = runner([], { planifiees: [routine()] });
    for (const p of ["planifie chaque lundi à 9 h, ouvre mon mail", "liste mes routines", "supprime la routine 1", "la routine 1 peut modifier"]) {
      expect(await x.r.command(cmd(p))).toBe(false);
    }
    x.r.tick(MONDAY_9);
    expect(x.runs).toEqual([]);
    expect(x.asked).toEqual([]);
  });

  it("a routine is reformulated and saved only on « oui »", async () => {
    const x = runner();
    expect(await x.r.command(cmd("planifie chaque lundi et jeudi à 9 h 30, ouvre mon mail"))).toBe(true);
    expect(x.asked).toHaveLength(1);
    expect(x.asked[0].key).toBe("routine-save");
    expect(x.asked[0].line.fr).toBe("Routine : chaque lundi et jeudi à 9 h 30, « ouvre mon mail », en mode Analyse. Je l’enregistre ?");
    expect(x.store.data.planifiees).toEqual([]);
    x.r.answerRoutine("routine-save", true);
    expect(x.store.data.planifiees).toMatchObject([{ jours: [1, 4], heure: 9, minute: 30, commande: "ouvre mon mail", execution: false }]);
    expect(fr(x.answers).at(-1)).toBe("Routine enregistrée.");
    x.r.answerRoutine("routine-save", true); // a second « oui » saves nothing more
    expect(x.store.data.planifiees).toHaveLength(1);
  });

  it("« non » or no answer saves nothing; an unclear routine is said so", async () => {
    const x = runner();
    await x.r.command(cmd("planifie chaque lundi à 9 h, ouvre mon mail"));
    x.r.answerRoutine("routine-save", false);
    expect(x.store.data.planifiees).toEqual([]);
    await x.r.command(cmd("planifie chaque lundi à 9 h, ouvre mon mail"));
    x.r.dropRoutine("routine-save");
    x.r.answerRoutine("routine-save", true);
    expect(x.store.data.planifiees).toEqual([]);
    expect(await x.r.command(cmd("planifie un jour peut-être"))).toBe(true);
    expect(fr(x.answers).at(-1)).toMatch(/^Je n’ai pas compris la routine/);
  });

  it("lists, allows to edit and removes routines", async () => {
    const x = runner(["routines"], { planifiees: [routine(), routine({ id: "r2", jours: [0, 1, 2, 3, 4, 5, 6], heure: 18, minute: 5, commande: "lance Spotify" })] });
    await x.r.command(cmd("liste mes routines"));
    expect(fr(x.answers).at(-1)).toBe("Routines (2) : 1. chaque lundi à 9 h 00 : ouvre mon mail ; 2. tous les jours à 18 h 05 : lance Spotify.");
    await x.r.command(cmd("la routine 2 peut modifier"));
    expect(x.store.data.planifiees[1].execution).toBe(true);
    await x.r.command(cmd("la routine spotify reste en analyse"));
    expect(x.store.data.planifiees[1].execution).toBe(false);
    await x.r.command(cmd("supprime la routine mail"));
    expect(x.store.data.planifiees.map((s) => s.id)).toEqual(["r2"]);
    await x.r.command(cmd("supprime la routine 5"));
    expect(fr(x.answers).at(-1)).toBe("Je ne trouve pas cette routine.");
    await x.r.command(cmd("supprime la routine 1"));
    await x.r.command(cmd("liste mes routines"));
    expect(fr(x.answers).at(-1)).toBe("Aucune routine planifiée.");
  });

  it("a due routine runs in Analyse and its run is saved at once", () => {
    const x = runner(["routines"], { planifiees: [routine()] });
    x.r.tick(MONDAY_9 - 60_000);
    expect(x.runs).toEqual([]);
    x.r.tick(MONDAY_9);
    expect(x.runs).toEqual([{ command: "ouvre mon mail", mode: "analyse" }]);
    expect(x.store.data.planifiees[0].derniere).toBe(new Date(MONDAY_9).toISOString());
    x.r.tick(MONDAY_9 + 1_000); // the same minute again
    expect(x.runs).toHaveLength(1);
  });

  it("a routine due during a video waits for its end", () => {
    const x = runner(["routines"], { planifiees: [routine()] });
    x.state.free = false;
    x.r.tick(MONDAY_9);
    expect(x.runs).toEqual([]);
    x.state.now = MONDAY_9 + 5 * 60_000;
    x.state.free = true;
    x.r.categoryChanged("autre");
    expect(x.runs).toEqual([{ command: "ouvre mon mail", mode: "analyse" }]);
  });

  it("…and is dropped like a ritual when the video lasts too long", () => {
    const x = runner(["routines"], { planifiees: [routine()] });
    x.state.free = false;
    x.r.tick(MONDAY_9);
    x.state.now = MONDAY_9 + PENDING_MS + 60_000;
    x.r.tick(x.state.now);
    x.state.free = true;
    x.r.categoryChanged("autre");
    expect(x.runs).toEqual([]);
    expect(x.store.data.planifiees[0].derniere).toBeNull();
  });

  it("a routine allowed to edit asks at each run; « non » or no answer runs it in Analyse", () => {
    const x = runner(["routines"], { planifiees: [routine({ execution: true })] });
    x.r.tick(MONDAY_9);
    expect(x.asked.map((a) => [a.key, a.line.fr])).toEqual([["routine-exec", "Routine « ouvre mon mail » : lancer en exécution ?"]]);
    expect(x.runs).toEqual([]);
    x.r.answerRoutine("routine-exec", false);
    expect(x.runs).toEqual([{ command: "ouvre mon mail", mode: "analyse" }]);
    const y = runner(["routines"], { planifiees: [routine({ execution: true })] });
    y.r.tick(MONDAY_9);
    y.r.dropRoutine("routine-exec");
    expect(y.runs).toEqual([{ command: "ouvre mon mail", mode: "analyse" }]);
    const z = runner(["routines"], { planifiees: [routine({ execution: true })] });
    z.r.tick(MONDAY_9);
    z.r.answerRoutine("routine-exec", true);
    expect(z.runs).toEqual([{ command: "ouvre mon mail", mode: "execution" }]);
  });

  it("the Exécution question names the routine, with no angle bracket on screen, in English too (I-2)", () => {
    const x = runner(["routines"], { planifiees: [routine({ execution: true, commande: "ouvre <b>mon mail" })] });
    x.r.tick(MONDAY_9);
    expect(x.asked[0].line.fr).toBe("Routine « ouvre bmon mail » : lancer en exécution ?");
    expect(x.asked[0].line.jp).toBe("ルーティン：実行モードで始めますか。");
    setLanguage("en");
    try {
      const y = runner(["routines"], { planifiees: [routine({ execution: true, commande: "lance Spotify" })] });
      y.r.tick(MONDAY_9);
      expect(y.asked[0].line.fr).toBe("Routine “lance Spotify”: run in Execution mode?");
    } finally { setLanguage("fr"); }
  });

  it("« tout oublier » forgets the routine asked for Exécution: a late « oui » runs nothing", () => {
    const x = runner(["routines"], { planifiees: [routine({ execution: true })] });
    x.r.tick(MONDAY_9);
    expect(x.asked).toHaveLength(1);
    x.r.forgetAll();
    x.r.answerRoutine("routine-exec", true);
    expect(x.runs).toEqual([]);
    expect(x.r.routineAsked("routine-exec")).toBe(false);
  });

  it("a full list refuses a new routine", async () => {
    const x = runner(["routines"], { planifiees: Array.from({ length: 10 }, (_, i) => routine({ id: `r${i}` })) });
    await x.r.command(cmd("planifie chaque lundi à 9 h, ouvre mon mail"));
    expect(x.asked).toEqual([]);
    expect(fr(x.answers).at(-1)).toBe("Tu as déjà 10 routines : supprimes-en une d’abord.");
  });
});

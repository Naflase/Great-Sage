import { describe, expect, it } from "vitest";
import type { RitualInput, MorningInfo } from "../../brain/ritual.js";
import type { ProjectSnapshot } from "../../electron/projectState.js";
import { EMPTY_MEMORY, type MemoryData } from "../memoryStore.js";
import type { Moment } from "../moments.js";
import { EMPTY_RITUALS, type RitualData } from "../ritualStore.js";
import type { Line } from "../lines.js";
import type { OrchestratorOptions } from "../orchestrator.js";
import { endSpeech, finishTask, growthPort, say, selfPort, setup, tick, type T } from "./orchestratorHarness.js";
import type { HeardLogEntry } from "../voiceLog.js";

const at = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m).getTime();
const HASH = "a".repeat(40);
const LOCAL_GREETINGS = ["おはようございます。始めましょうか。", "おはようございます。あなたのペースで進めましょう。",
  "おはようございます。新しい一日が始まります。", "おはようございます。何から始めますか。"];

type Ports = NonNullable<OrchestratorOptions["rituals"]>;

function rituals(over: Partial<Ports> = {}, seed: Partial<RitualData> = {}, snap: ProjectSnapshot | null = null) {
  const calls = { write: [] as RitualInput[], search: [] as Array<{ ville: string | null; sujets: string[] }>,
    opened: [] as Array<[string, string | null]>, snapshots: [] as string[] };
  const store = { data: { ...structuredClone(EMPTY_RITUALS), ...seed } as RitualData,
    load: () => structuredClone(store.data), save: (d: RitualData) => { store.data = structuredClone(d); } };
  const ports: Ports = {
    store,
    snapshot: async (dir) => { calls.snapshots.push(dir); return snap; },
    write: async (i): Promise<Line | null> => { calls.write.push(i); return { jp: "告。おはよう。", fr: `[${i.kind}]` }; },
    search: async (p): Promise<MorningInfo | null> => { calls.search.push(p); return { meteo: "Soleil", infos: [] }; },
    activity: () => [],
    settings: () => ({ soir: true, exclus: [] }),
    openProject: (dir, editor) => { calls.opened.push([dir, editor]); },
    ...over,
  };
  return { ports, calls, store };
}

function sage(r: ReturnType<typeof rituals>, clock: { now: number }, skills: string[] = [], extra: Partial<OrchestratorOptions> = {}) {
  const growth = growthPort({ competences: skills.map((id) => ({ id, date: "2026-10-01T00:00:00.000Z" })) });
  return setup({ growth, now: () => clock.now, rituals: r.ports, ...extra });
}

const opening = (when: number): Moment => ({ kind: "ouverture", at: when, absentMs: null });
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };
const frSaid = (t: T): string[] => t.views.map((v) => v.subtitle?.fr ?? "").filter(Boolean);
const memoryWith = (projets: MemoryData["projets"]) => ({ load: () => ({ ...EMPTY_MEMORY, projets }), save: () => {}, warning: null, projectDir: "/p" });
const snapshot = (over: Partial<ProjectSnapshot> = {}): ProjectSnapshot => ({ fichier: [], todo: [], git: null, commits: [], ...over });
const task = (texte: string, source: "fichier" | "todo" = "fichier") => ({ id: texte.toLowerCase(), texte, source });

describe("rituals in the orchestrator", () => {
  it("the first opening of the day greets once", async () => {
    const clock = { now: at(22, 8) };
    const r = rituals({}, { asked: ["meteo", "actus", "soir"] }); // no habit question in the way
    const t = sage(r, clock);
    t.orch.moment(opening(clock.now));
    await settle();
    await endSpeech(t);
    clock.now = at(22, 8, 30);
    t.orch.moment({ kind: "retour", at: clock.now, absentMs: 20 * 60_000 });
    await settle();
    expect(t.spoken.filter((s) => LOCAL_GREETINGS.includes(s))).toHaveLength(1);
    expect(t.spoken.filter((s) => s.startsWith("お帰り") || s.startsWith("また") || s.startsWith("戻り"))).toEqual([]);
    expect(r.calls.write).toEqual([]);
    expect(r.store.data.stamps.bonjour).toBe("2026-10-22");
  });

  it("a return after two hours says « rebonjour » in Claude's words", async () => {
    const clock = { now: at(22, 8) };
    const r = rituals({}, { asked: ["meteo", "actus", "soir"] });
    const t = sage(r, clock);
    t.orch.moment(opening(clock.now));
    await settle();
    await endSpeech(t);
    clock.now = at(22, 10, 30);
    t.orch.moment({ kind: "retour", at: clock.now, absentMs: 30 * 60_000 });
    await settle();
    expect(r.calls.write.map((i) => i.kind)).toEqual(["rebonjour"]);
    expect(t.spoken.at(-1)).toBe("告。おはよう。");
  });

  it("a greeting given before the screen is ready waits for it, is shown, and ends", async () => {
    const clock = { now: at(22, 8) };
    const r = rituals({}, { asked: ["meteo", "actus", "soir"] });
    const t = sage(r, clock);
    let ready = false;
    t.ui.ready = () => ready;
    t.orch.moment(opening(clock.now)); // main.ts opens the moments before the page has loaded
    t.orch.tick();
    await settle();
    expect(t.plays).toEqual([]); // a phrase sent now would be lost and the announcement would never end
    expect(t.orch.phase).toBe("veille");
    ready = true;
    t.orch.flushAnnouncements(); // main.ts, did-finish-load
    await settle();
    expect(t.spoken.filter((s) => LOCAL_GREETINGS.includes(s))).toHaveLength(1);
    expect(t.orch.phase).toBe("annonce");
    await endSpeech(t);
    expect(t.orch.phase).toBe("veille");
  });

  it("a greeting held for the screen is not lost when the first flush offers the evolution", async () => {
    const clock = { now: at(22, 8) };
    const r = rituals({}, { asked: ["meteo", "actus", "soir"] });
    const growth = growthPort({ points: 100_000 });
    const t = setup({ growth, now: () => clock.now, rituals: r.ports, stepScale: 0 });
    let ready = false;
    t.ui.ready = () => ready;
    t.orch.moment(opening(clock.now));
    await settle();
    ready = true;
    t.orch.flushAnnouncements(); // the evolution is offered first
    await settle();
    expect(t.views.at(-1)!.confirm).toMatchObject({ id: "evolution" });
    t.orch.dispatch({ type: "click", id: "evolution", ok: false });
    await settle();
    await endSpeech(t);
    await settle();
    expect(t.spoken.filter((s) => LOCAL_GREETINGS.includes(s))).toHaveLength(1);
  });

  it("Aurore greets with the morning search only when asked", async () => {
    const clock = { now: at(22, 8) };
    const r = rituals({}, { prefs: { meteo: true, meteoSoir: null, actus: null, ville: "Lyon", soir: null } });
    const t = sage(r, clock, ["aurore"]);
    t.orch.moment(opening(clock.now));
    await settle();
    expect(r.calls.search).toEqual([{ ville: "Lyon", sujets: [] }]);
    expect(r.calls.write).toHaveLength(1);
    expect(r.calls.write[0]).toMatchObject({ kind: "aurore", info: { meteo: "Soleil", infos: [] } });
    expect(t.spoken).toContain("告。おはよう。");
    expect(r.store.data.bonjours).toContain("[aurore]");

    const r2 = rituals();
    const t2 = sage(r2, clock, ["aurore"]);
    t2.orch.moment(opening(clock.now));
    await settle();
    expect(r2.calls.search).toEqual([]);
    expect(r2.calls.write).toHaveLength(1);
  });

  it("an offline brain falls back to the local greeting", async () => {
    const clock = { now: at(22, 8) };
    const r = rituals({ write: async () => null, search: async () => null }, { prefs: { meteo: true, meteoSoir: null, actus: ["tech"], ville: "Lyon", soir: null } });
    const t = sage(r, clock, ["aube-crepuscule"]);
    t.orch.moment(opening(clock.now));
    await settle();
    expect(t.spoken.filter((s) => LOCAL_GREETINGS.includes(s))).toHaveLength(1);
    expect(frSaid(t).some((s) => s.startsWith("Bonjour"))).toBe(true);
  });

  it("a greeting during a video waits, then expires at noon", async () => {
    const clock = { now: at(22, 9) };
    const r = rituals();
    const t = sage(r, clock, ["aurore"]);
    t.orch.setCategory("video");
    t.orch.moment(opening(clock.now));
    t.orch.tick();
    await settle();
    expect(r.calls.write).toEqual([]);
    expect(t.spoken).toEqual([]);
    clock.now = at(22, 11);
    t.orch.setCategory("code");
    await settle();
    expect(r.calls.write).toHaveLength(1);
    expect(t.spoken).toContain("告。おはよう。");

    const r2 = rituals();
    const clock2 = { now: at(22, 9) };
    const t2 = sage(r2, clock2, ["aurore"]);
    t2.orch.setCategory("video");
    t2.orch.moment(opening(clock2.now));
    clock2.now = at(22, 12, 5);
    t2.orch.setCategory("code");
    t2.orch.tick();
    await settle();
    expect(r2.calls.write).toEqual([]);
    expect(t2.spoken).toEqual([]);
  });

  it("mute turns the greeting into a note", async () => {
    const clock = { now: at(22, 8) };
    const r = rituals();
    const t = sage(r, clock, [], { self: selfPort({ muet: () => true, setMuet: () => {} }) });
    t.orch.moment(opening(clock.now));
    await settle();
    expect(t.spoken).toEqual([]);
    expect(t.notes.flat().some((n) => n.fr.startsWith("Bonjour"))).toBe(true);
  });

  it("night reminder needs Night Master and repeats every 90 min", async () => {
    const clock = { now: at(23, 1) };
    const active = { activity: () => [clock.now - 60_000] };
    const r = rituals(active);
    const t = sage(r, clock, ["maitre-nuit"]);
    t.orch.tick();
    await settle();
    const nights = () => t.views.filter((v) => /tard|repos|pause/i.test(v.subtitle?.fr ?? "")).map((v) => v.subtitle!.fr);
    expect(new Set(nights()).size).toBe(1);
    await endSpeech(t);
    clock.now = at(23, 1, 30);
    t.orch.tick();
    await settle();
    expect(new Set(nights()).size).toBe(1);
    expect(t.plays).toHaveLength(1);
    clock.now = at(23, 2, 35);
    t.orch.tick();
    await settle();
    expect(t.plays).toHaveLength(2);

    const r2 = rituals(active);
    const t2 = sage(r2, clock);
    t2.orch.tick();
    await settle();
    expect(t2.plays).toEqual([]);
  });

  it("evening review never comes to someone who does not work evenings", async () => {
    const days = [15, 16, 17, 18, 19, 20, 21];
    const clock = { now: at(22, 20, 50) };
    const daytime = rituals({ activity: () => [...days.flatMap((d) => [at(d, 10), at(d, 17)]), clock.now - 60_000] });
    const t = sage(daytime, clock, ["aube-crepuscule"]);
    t.orch.tick();
    await settle();
    expect(daytime.calls.write).toEqual([]);
    expect(t.plays).toEqual([]);

    const evenings = rituals({ activity: () => [...days.flatMap((d) => [at(d, 10), at(d, 21)]), clock.now - 60_000] });
    const t2 = sage(evenings, clock, ["aube-crepuscule"]);
    t2.orch.tick();
    await settle();
    expect(evenings.calls.write.map((i) => i.kind)).toEqual(["soir"]);
    await endSpeech(t2);
    t2.orch.tick();
    await settle();
    expect(evenings.calls.write).toHaveLength(1); // once a day

    const off = rituals({ activity: evenings.ports.activity, settings: () => ({ soir: false, exclus: [] }) });
    const t3 = sage(off, clock, ["aube-crepuscule"]);
    t3.orch.tick();
    await settle();
    expect(off.calls.write).toEqual([]);
  });

  it("no evening review on a day the night reminder was given", async () => {
    const days = [15, 16, 17, 18, 19, 20, 21];
    const clock = { now: at(22, 20, 50) };
    const r = rituals({ activity: () => [...days.flatMap((d) => [at(d, 10), at(d, 21)]), clock.now - 60_000] },
      { stamps: { ...EMPTY_RITUALS.stamps, nuit: at(22, 6) } });
    const t = sage(r, clock, ["aube-crepuscule"]);
    t.orch.tick();
    await settle();
    expect(r.calls.write).toEqual([]);
  });

  it("Ley Lines without the editor's signal asks which project once the editor has been in front a while", async () => {
    const clock = { now: at(22, 14) };
    const r = rituals();
    const t = sage(r, clock, ["lignes-force"], { memory: memoryWith({ "/w/a": { resume: "a", maj: "2026-10-18" } }) });
    t.orch.setCategory("code");
    clock.now += 10_000;
    t.orch.tick();
    await settle();
    expect(t.views.at(-1)?.menu ?? null).toBeNull();
    clock.now += 30_000;
    t.orch.tick();
    await settle();
    expect(t.views.at(-1)!.menu).toMatchObject({ page: "projets", items: [{ key: "projet:0", fr: "a" }] });
    t.orch.dispatch({ type: "menuClose" });
    clock.now += 60_000;
    t.orch.tick();
    await settle();
    expect(t.views.at(-1)!.menu).toBeNull(); // once a day
  });

  it("Ley Lines resumes the open project once a day", async () => {
    const clock = { now: at(22, 14) };
    const snap = snapshot({ fichier: [task("écrire les tests")], git: { modifies: 2, dernier: { sujet: "fix login", quand: "2 hours ago" } } });
    const r = rituals({}, { stamps: { ...EMPTY_RITUALS.stamps, bonjour: "2026-10-22", rebonjour: clock.now } }, snap);
    const t = sage(r, clock, ["lignes-force"], { memory: memoryWith({ "/p": { resume: "API en cours", maj: "2026-10-21" } }) });
    t.orch.setCategory("code");
    t.orch.projectOpened({ project: "/p", editor: "Visual Studio Code" });
    t.orch.projectOpened({ project: "/p", editor: "Visual Studio Code" });
    await settle();
    expect(r.calls.write).toHaveLength(1);
    expect(r.calls.write[0]).toMatchObject({ kind: "reprise", projet: { nom: "p", resume: "API en cours", suivante: "écrire les tests" } });
    expect(r.calls.write[0].projet!.git).toContain("fix login");
    await endSpeech(t);
    t.orch.projectOpened({ project: "/p", editor: "Visual Studio Code" });
    await settle();
    expect(r.calls.write).toHaveLength(1);

    const local = rituals({ write: async () => null }, {}, snap);
    const t2 = sage(local, clock, ["lignes-force"], { memory: memoryWith({ "/p": { resume: "API en cours", maj: "2026-10-21" } }) });
    t2.orch.setCategory("code");
    t2.orch.projectOpened({ project: "/p", editor: "Visual Studio Code" });
    await settle();
    const said = frSaid(t2).join(" ");
    expect(said).toContain("API en cours");
    expect(said).toContain("fix login");
    expect(said).toContain("écrire les tests");

    const excluded = rituals({ settings: () => ({ soir: true, exclus: ["/p"] }) }, {}, snap);
    const t3 = sage(excluded, clock, ["lignes-force"]);
    t3.orch.setCategory("code");
    t3.orch.projectOpened({ project: "/p", editor: "Visual Studio Code" });
    await settle();
    expect(excluded.calls.snapshots).toEqual([]);
    expect(excluded.calls.write).toEqual([]);
    expect(t3.plays).toEqual([]);
  });

  it("no project open asks which one", async () => {
    const clock = { now: at(22, 14) };
    const r = rituals();
    const t = sage(r, clock, ["lignes-force"], { memory: memoryWith({
      "/w/a": { resume: "a", maj: "2026-10-18" }, "/w/b": { resume: "b", maj: "2026-10-21" },
      "/w/c": { resume: "c", maj: "2026-10-20" }, "/w/d": { resume: "d", maj: "2026-10-19" },
    }) });
    t.orch.setCategory("code");
    t.orch.projectOpened({ project: null, editor: "Cursor" });
    await settle();
    const menu = t.views.at(-1)!.menu!;
    expect(menu.page).toBe("projets");
    expect(menu.items.map((i) => i.fr)).toEqual(["b", "c", "d"]);
    expect(frSaid(t)).toContain("Tu veux commencer quel projet ?");
    t.orch.dispatch({ type: "menuPick", key: "projet:0" });
    expect(r.calls.opened).toEqual([["/w/b", "Cursor"]]);
    expect(t.views.at(-1)!.menu).toBeNull();
  });

  it("a commit strikes a task and « pas finie » restores it", async () => {
    const clock = { now: at(22, 14) };
    const snap = snapshot({ fichier: [task("corriger le login"), task("écrire la doc")], commits: [{ hash: HASH, sujet: "corriger le login" }] });
    const r = rituals({}, {}, snap);
    const t = sage(r, clock);
    t.orch.projectOpened({ project: "/p", editor: "Visual Studio Code" });
    await say(t, "mes tâches");
    await settle();
    let said = frSaid(t).join(" ");
    expect(said).toContain("Ce commit termine la tâche : corriger le login.");
    expect(said).toContain("Tâches en attente : 1.");
    expect(r.store.data.taches["/p"].rayees).toMatchObject([{ id: "corriger le login", commit: HASH, auto: true }]);
    await endSpeech(t);
    await say(t, "non, elle n'est pas finie");
    await settle();
    said = frSaid(t).join(" ");
    expect(said).toContain("Je remets la tâche en attente : corriger le login.");
    expect(r.store.data.taches["/p"].rayees).toEqual([]);
    expect(r.store.data.taches["/p"].refusees).toEqual([`corriger le login|${HASH}`]);
    await endSpeech(t);
    clock.now += 10 * 60_000; // a new check of the project: the refused commit strikes nothing again
    await say(t, "mes tâches");
    await settle();
    expect(frSaid(t).at(-1)).toContain("Tâches en attente : 2.");
  });

  it("one habit question a day, after the greeting", async () => {
    const clock = { now: at(22, 8) };
    const r = rituals();
    const t = sage(r, clock, ["aurore"]);
    t.orch.moment(opening(clock.now));
    await settle();
    expect(t.views.at(-1)!.confirm).toBeNull();
    await endSpeech(t);
    expect(t.views.at(-1)!.confirm).toMatchObject({ id: "habit:meteo", kind: "habitude" });
    expect(frSaid(t).at(-1)).toBe("Tu veux la météo le matin ?");
    await endSpeech(t);
    t.orch.dispatch({ type: "click", id: "habit:meteo", ok: true });
    await settle();
    expect(frSaid(t).at(-1)).toBe("Dis-moi « ma ville est … »");
    expect(r.store.data.prefs.meteo).toBe(true);
    expect(r.store.data.asked).toEqual(["meteo"]);
    await endSpeech(t);
    expect(t.views.at(-1)!.confirm).toBeNull(); // not a second question today
    await say(t, "ma ville est Lyon");
    await settle();
    expect(r.store.data.prefs.ville).toBe("Lyon");
    expect(frSaid(t).at(-1)).toContain("Lyon");
    await endSpeech(t);
    await say(t, "ma ville est <img src=x>");
    await settle();
    expect(r.store.data.prefs.ville).toBe("Lyon");
  });

  for (const category of ["jeu", "video"] as const) {
    it(`the habit question waits while ${category === "jeu" ? "a game" : "a video"} is in front`, async () => {
      const clock = { now: at(22, 8) };
      const r = rituals();
      const t = sage(r, clock, ["aurore"]);
      t.orch.moment(opening(clock.now));
      await settle();
      if (category === "jeu") {
        t.orch.setCategory("jeu");
        await endSpeech(t);
      } else {
        await endSpeech(t);
        expect(t.views.at(-1)!.confirm).toMatchObject({ id: "habit:meteo" }); // control: asked at rest
        const r2 = rituals();
        const t2 = sage(r2, clock, ["aurore"]);
        t2.orch.moment(opening(clock.now));
        await settle();
        t2.orch.setCategory("video"); // the greeting is cut and held: no question over the video
        await settle();
        expect(t2.views.at(-1)!.confirm).toBeNull();
        expect(r2.store.data.stamps.question).toBeNull();
        return;
      }
      expect(t.views.at(-1)!.confirm).toBeNull();
      expect(r.store.data.stamps.question).toBeNull();
    });
  }

  it("a habit question is asked only for a skill that uses the answer (R11)", async () => {
    const days = [15, 16, 17, 18, 19, 20, 21];
    const evenings = () => [...days.flatMap((d) => [at(d, 10), at(d, 21)])];
    const greetThenAsk = async (skills: string[], seed: Partial<RitualData> = {}) => {
      const clock = { now: at(22, 8) };
      const r = rituals({ activity: evenings }, seed);
      const t = sage(r, clock, skills);
      t.orch.moment(opening(clock.now));
      await settle();
      await endSpeech(t);
      return { confirm: t.views.at(-1)!.confirm, stamp: r.store.data.stamps.question };
    };
    expect(await greetThenAsk([])).toEqual({ confirm: null, stamp: null }); // no skill: nothing is asked
    expect((await greetThenAsk(["maitre-nuit", "lignes-force"])).confirm).toBeNull();
    expect((await greetThenAsk(["aurore"])).confirm).toMatchObject({ id: "habit:meteo" });
    // Aurore alone never asks for the evening review, even to someone who works evenings
    expect(await greetThenAsk(["aurore"], { asked: ["meteo", "actus"] })).toEqual({ confirm: null, stamp: null });
    expect((await greetThenAsk(["aube-crepuscule"], { asked: ["meteo", "actus"] })).confirm).toMatchObject({ id: "habit:soir" });
  });

  it("« pas finie » restores the latest strike, manual or automatic; only an automatic one is refused for its commit", async () => {
    const clock = { now: at(22, 14) };
    const snap = snapshot({ fichier: [task("corriger le login"), task("écrire la doc")], commits: [{ hash: HASH, sujet: "corriger le login" }] });
    const r = rituals({}, {}, snap);
    const t = sage(r, clock);
    t.orch.projectOpened({ project: "/p", editor: "Visual Studio Code" });
    await say(t, "mes tâches");
    await settle();
    await endSpeech(t);
    await say(t, "c'est fait");
    await settle();
    expect(frSaid(t).at(-1)).toBe("Tâche terminée : écrire la doc.");
    await endSpeech(t);
    await say(t, "non, elle n'est pas finie");
    await settle();
    expect(frSaid(t).at(-1)).toBe("Je remets la tâche en attente : écrire la doc.");
    expect(r.store.data.taches["/p"].refusees).toEqual([]);
    expect(r.store.data.taches["/p"].rayees).toMatchObject([{ id: "corriger le login", auto: true }]);
    await endSpeech(t);
    await say(t, "pas finie");
    await settle();
    expect(frSaid(t).at(-1)).toBe("Je remets la tâche en attente : corriger le login.");
    expect(r.store.data.taches["/p"].refusees).toEqual([`corriger le login|${HASH}`]);
  });

  it("a failing ritual phrase never leaves the Sage thinking: it becomes an ordinary request", async () => {
    const clock = { now: at(22, 14) };
    const r = rituals();
    const t = sage(r, clock);
    (t.orch as unknown as { rituals: { command: () => Promise<boolean> } }).rituals.command = async () => { throw new Error("boom"); };
    await say(t, "mes tâches");
    await settle();
    expect(t.task.command).toBe("mes tâches");
    expect(t.task.runs).toBe(1);
  });

  it("a bare « c'est fait » without a project is an ordinary request", async () => {
    const clock = { now: at(22, 14) };
    const t = sage(rituals(), clock);
    await say(t, "c'est fait");
    await settle();
    expect(t.task.command).toBe("c'est fait");
  });

  it("a greeting held before noon expires at noon; the grace applies only to a first opening after noon", async () => {
    const clock = { now: at(22, 11, 58) };
    const r = rituals();
    const t = sage(r, clock, ["aurore"]);
    t.orch.setCategory("video");
    t.orch.moment(opening(clock.now));
    clock.now = at(22, 12, 5);
    t.orch.setCategory("code");
    await settle();
    expect(r.calls.write).toEqual([]);
    expect(t.spoken).toEqual([]);

    const late = { now: at(22, 12, 30) };
    const r2 = rituals();
    const t2 = sage(r2, late, ["aurore"]);
    t2.orch.setCategory("video");
    t2.orch.moment(opening(late.now));
    late.now = at(22, 12, 35);
    t2.orch.setCategory("code");
    await settle();
    expect(r2.calls.write).toHaveLength(1);
  });

  it("a greeting held by a task comes as soon as the Sage is at rest again", async () => {
    const clock = { now: at(22, 8) };
    const r = rituals({}, { asked: ["meteo", "actus", "soir"] });
    const t = sage(r, clock);
    await say(t, "combien de fichiers");
    t.orch.moment(opening(clock.now));
    await settle();
    expect(t.spoken.filter((s) => LOCAL_GREETINGS.includes(s))).toEqual([]);
    await finishTask(t);
    await endSpeech(t);
    await settle();
    expect(t.spoken.filter((s) => LOCAL_GREETINGS.includes(s))).toHaveLength(1);
  });

  it("mute turns a greeting written by Claude into a note", async () => {
    const clock = { now: at(22, 8) };
    const r = rituals();
    const t = sage(r, clock, ["aurore"], { self: selfPort({ muet: () => true, setMuet: () => {} }) });
    t.orch.moment(opening(clock.now));
    await settle();
    expect(r.calls.write).toHaveLength(1);
    expect(t.spoken).toEqual([]);
    expect(t.notes.flat().some((n) => n.fr === "[aurore]")).toBe(true);
  });

  it("« où j'en étais » without Ley Lines uses the local template", async () => {
    const clock = { now: at(22, 14) };
    const r = rituals({}, {}, snapshot({ fichier: [task("écrire les tests")] }));
    const t = sage(r, clock, [], { memory: memoryWith({ "/p": { resume: "API en cours", maj: "2026-10-21" } }) });
    t.orch.setCategory("code");
    t.orch.projectOpened({ project: "/p", editor: "Visual Studio Code" });
    await settle();
    expect(t.plays).toEqual([]); // nothing automatic without the skill
    await say(t, "où j'en étais");
    await settle();
    expect(r.calls.write).toEqual([]);
    expect(frSaid(t).at(-1)).toContain("API en cours");
    expect(frSaid(t).at(-1)).toContain("écrire les tests");
  });

  it("checks of one project during a slow snapshot share a single snapshot", async () => {
    const clock = { now: at(22, 14) };
    let release: (s: ProjectSnapshot) => void = () => {};
    let count = 0;
    const r = rituals({ snapshot: () => { count++; return new Promise<ProjectSnapshot>((resolve) => { release = resolve; }); } });
    const t = sage(r, clock, ["lignes-force"]);
    t.orch.setCategory("code");
    t.orch.projectOpened({ project: "/p", editor: "Visual Studio Code" }); // the resume checks the project
    await say(t, "mes tâches"); // and the phrase too, before the snapshot came back
    await settle();
    release(snapshot({ fichier: [task("écrire la doc")] }));
    await settle();
    expect(count).toBe(1);
  });

  it("the voice log keeps the kind of a private ritual phrase, never its text", async () => {
    const clock = { now: at(22, 14) };
    const log: HeardLogEntry[] = [];
    const t = sage(rituals({}, {}, snapshot()), clock, [], { onHeardLog: (e) => log.push(e) });
    await say(t, "ajoute une tâche : appeler Jeanne");
    await say(t, "ma ville est Lyon");
    await settle();
    const text = JSON.stringify(log);
    expect(text).not.toContain("Jeanne");
    expect(text).not.toContain("Lyon");
    expect(log.map((e) => e.text)).toEqual(["[ritual:ajouteTache]", "[ritual:ville]"]);
  });

  it("tasks are added, listed and removed on the current project", async () => {
    const clock = { now: at(22, 14) };
    const r = rituals({}, {}, snapshot());
    const t = sage(r, clock);
    await say(t, "ajoute une tâche : écrire les tests");
    await settle();
    expect(frSaid(t).at(-1)).toBe("Aucun projet récent pour le moment.");
    await endSpeech(t);
    t.orch.projectOpened({ project: "/p", editor: "Visual Studio Code" });
    await say(t, "ajoute une tâche : écrire les tests");
    await settle();
    expect(frSaid(t).at(-1)).toBe("Tâche ajoutée : écrire les tests.");
    await endSpeech(t);
    await say(t, "mes tâches");
    await settle();
    expect(frSaid(t).at(-1)).toContain("écrire les tests");
    await endSpeech(t);
    await say(t, "supprime la tâche écrire les tests");
    await settle();
    expect(frSaid(t).at(-1)).toBe("Tâche retirée : écrire les tests.");
    expect(r.store.data.taches["/p"].dictees).toEqual([]);
  });

  it("a 51st dictated task is refused aloud", async () => {
    const clock = { now: at(22, 14) };
    const dictees = Array.from({ length: 50 }, (_, i) => ({ id: `tache ${i}`, texte: `tache ${i}`, source: "dictee" as const }));
    const r = rituals({}, { taches: { "/p": { dictees, rayees: [], refusees: [] } } }, snapshot());
    const t = sage(r, clock);
    t.orch.projectOpened({ project: "/p", editor: "Visual Studio Code" });
    await say(t, "ajoute une tâche : encore une");
    await settle();
    expect(frSaid(t).at(-1)).toBe("La liste est pleine : 50 tâches au plus.");
    expect(r.store.data.taches["/p"].dictees).toHaveLength(50);
  });

  it("« X est fait » without a matching task is an ordinary request", async () => {
    const clock = { now: at(22, 14) };
    const r = rituals({}, {}, snapshot({ fichier: [task("écrire la doc")] }));
    const t = sage(r, clock);
    t.orch.projectOpened({ project: "/p", editor: "Visual Studio Code" });
    await say(t, "le café est fait");
    await settle();
    expect(t.task.command).toBe("le café est fait");
    expect(t.task.runs).toBe(1);
  });

  it("forget all empties the rituals data too", () => {
    const clock = { now: at(22, 8) };
    const r = rituals({}, { asked: ["meteo"], bonjours: ["x"], prefs: { meteo: true, meteoSoir: null, actus: null, ville: "Lyon", soir: null } });
    const t = sage(r, clock, [], { growth: growthPort(), memory: { load: () => structuredClone(EMPTY_MEMORY), save: () => {}, warning: null, projectDir: "/p" } });
    t.orch.moment(opening(clock.now));
    t.orch.forgetAllMemory();
    expect(r.store.data).toEqual(EMPTY_RITUALS);
  });

  it("forget all over a locked rituals file says so", () => {
    const clock = { now: at(22, 8) };
    const r = rituals();
    r.ports.store.forget = () => false;
    const t = sage(r, clock, [], { growth: growthPort(), memory: { load: () => structuredClone(EMPTY_MEMORY), save: () => {}, warning: null, projectDir: "/p" } });
    const warning = t.orch.forgetAllMemory();
    expect(warning).toContain("rituels.json");
    expect(warning).not.toContain("memoire.json");
  });

  it("only the folders currently offered can be opened, and an excluded one never", async () => {
    const clock = { now: at(22, 8) };
    const excl: string[] = [];
    const r = rituals({ settings: () => ({ soir: true, exclus: excl }) });
    const t = sage(r, clock, ["lignes-force"], { memory: memoryWith({ "/Users/u/alpha": { resume: "r", maj: "2026-10-20" }, "/Users/u/beta": { resume: "r", maj: "2026-10-19" } }) });
    expect(t.orch.offeredProjects()).toEqual([]);
    t.orch.setCategory("code");
    clock.now += 10_000;
    t.orch.tick();
    clock.now += 30_000;
    t.orch.tick();
    await settle();
    expect(t.orch.offeredProjects()).toEqual(["/Users/u/alpha", "/Users/u/beta"]);
    excl.push("/Users/u/alpha");
    t.orch.dispatch({ type: "menuPick", key: "projet:0" });
    expect(r.calls.opened).toEqual([]);
  });
});

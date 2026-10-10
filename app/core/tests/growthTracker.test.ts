import { describe, expect, it, vi } from "vitest";
import { EMPTY_GROWTH, type GrowthData } from "../growth.js";
import { type GrowthHost, GrowthTracker, LONG_SESSION_MS, type TaskEnd } from "../growthTracker.js";
import * as workTime from "../workTime.js";
import type { WorkData } from "../work.js";
import { EMPTY_WORK } from "../work.js";
type NamingRequest = { lignes: string[]; consigne: string };
import type { Heard } from "../types.js";

const SUMMARY = { status: "success" as const, jp: "解。二つです。", fr: "Il y en a deux.", chips: [] };
const heard = (wake: boolean): Heard => ({ text: "x", wake, command: "x", stop: false, confirm: null });

function setup(over: Partial<GrowthHost> = {}, seed: Partial<GrowthData> = {}) {
  const box = { data: { ...EMPTY_GROWTH, ...seed } as GrowthData | null, t: new Date(2026, 8, 28, 10).getTime() };
  const host: GrowthHost = {
    growth: { objectif: 1e9 }, work: () => null, nameSkill: undefined, now: () => box.t, data: () => box.data,
    keep: vi.fn((d: GrowthData) => { box.data = d; }), earned: vi.fn(), phraseTaken: () => false, named: vi.fn(), ...over,
  };
  return { tracker: new GrowthTracker(host), host, box, counters: () => box.data!.compteurs };
}

const end = (over: Partial<TaskEnd> = {}): TaskEnd => ({
  event: { type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 }, success: true, mode: "analyse", command: "analyse ce projet",
  files: [], projet: undefined, attempts: 1, netRetries: 0, longue: false, testsFailed: false, firstFailure: null, ...over,
});
const failed = (reason: string): Partial<TaskEnd> => ({ event: { type: "failed", reason }, success: false });

describe("GrowthTracker", () => {
  it("bump counts through the host; nothing without a progression or for n ≤ 0", () => {
    const t = setup();
    t.tracker.bump("heure");
    t.tracker.bump("heure", 0);
    expect(t.counters().heure).toBe(1);
    const none = setup({ growth: undefined });
    none.tracker.bump("heure");
    expect(none.host.keep).not.toHaveBeenCalled();
  });

  it("apply keeps nothing when nothing changed, and tells whether the facts changed", () => {
    const t = setup();
    t.tracker.apply({ data: t.box.data!, unlocked: [] });
    expect(t.host.keep).not.toHaveBeenCalled();
    t.tracker.apply({ data: { ...t.box.data!, preferences: [{ texte: "café", date: "2026-09-28" }] } as GrowthData, unlocked: [] });
    expect(t.host.earned).toHaveBeenLastCalledWith([], true);
    t.tracker.apply({ data: { ...t.box.data!, points: 5 }, unlocked: [] });
    expect(t.host.earned).toHaveBeenLastCalledWith([], false);
  });

  it("a heard request counts voice or keyboard; an improvement counts nothing; a continued one is a dialogue", () => {
    const t = setup();
    t.tracker.input({ type: "heard", heard: heard(true) });
    t.tracker.startTask(true, true, false);
    t.tracker.input({ type: "hotkey" });
    t.tracker.startTask(true, true, true);
    t.tracker.startTask(false, true, true);
    t.tracker.startTask(true, false, false);
    expect([t.counters().demandesVoix, t.counters().demandesClavier, t.counters().dialogues]).toEqual([1, 1, 1]);
  });

  it("network failures are counted as overcome at the next success, with the cuts retried inside it", () => {
    const t = setup();
    t.tracker.finishTask(end(failed("fetch failed")));
    t.tracker.finishTask(end({ event: { type: "stopped" }, success: false }));
    expect([t.counters().echecs, t.counters().echecsReseau]).toEqual([1, 0]);
    t.tracker.finishTask(end({ netRetries: 2 }));
    t.tracker.finishTask(end());
    expect(t.counters().echecsReseau).toBe(3);
  });

  it("one long session per launch, a long task counts a delay", () => {
    const t = setup();
    t.box.t += LONG_SESSION_MS;
    t.tracker.finishTask(end({ longue: true }));
    t.tracker.finishTask(end());
    expect([t.counters().sessionsLongues, t.counters().delais]).toEqual([1, 1]);
  });

  it("names one at a time, only after a successful task of a project", async () => {
    let answer!: (v: unknown) => void;
    const nameSkill = vi.fn((_r: NamingRequest) => new Promise<unknown>((r) => { answer = r; }));
    const P = "/p", KEY = `action:${P}:analyse projet`;
    const dates = [21, 22, 23, 24].map((d) => new Date(2026, 8, d, 10).toISOString());
    const t = setup({ nameSkill }, { signatures: { [KEY]: { type: "action", projet: P, dates, libelle: "« analyse ce projet »",
      commande: "analyse ce projet", motsCles: ["analyse", "projet"] } } });
    t.tracker.finishTask(end(failed("boom")));
    t.tracker.finishTask(end());
    expect(nameSkill).not.toHaveBeenCalled(); // no project, no observation
    t.tracker.finishTask(end({ projet: P }));
    t.tracker.finishTask(end({ projet: P }));
    expect(nameSkill).toHaveBeenCalledTimes(1);
    answer({ kanji: "開拓", nom: "Éclaireur", description: "Relance ton analyse.", phrase: "nouvelle route" });
    await new Promise((r) => setTimeout(r, 0));
    expect(t.box.data!.emergentes).toHaveLength(1);
    expect(t.host.named).toHaveBeenCalledTimes(1);
    expect(t.host.earned).toHaveBeenLastCalledWith([expect.objectContaining({ emergente: true })], false);
  });
});


describe("GrowthTracker editor activity", () => {
  const work = (hours: number): WorkData => ({ ...EMPTY_WORK, anciens: { "2026-09-27": {total: hours*3600, langages: {typescript: hours*3600}, projets: {"/p": hours*3600}, frameworks:{}} } });
  it("logs a fixed path-free error when work becomes corrupt after naming", async () => {
    let answer!: (raw: unknown) => void;
    let w = work(6);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const t = setup({ work: () => w, nameSkill: () => new Promise(r => { answer = r; }) });
      t.box.t += 180000;
      t.tracker.observeWork(true);
      // The evolution is saved before the next naming reads the now-corrupt work.
      t.host.named = () => { w = { ...w, battements: null as never }; };
      answer(null);
      await new Promise(r => setTimeout(r, 0));
      expect(t.box.data?.langages[0]?.cle).toBe("typescript");
      expect(errors).toHaveBeenCalledWith("Échec du suivi des compétences après le nommage.");
      expect(errors).toHaveBeenCalledTimes(1);
    } finally { errors.mockRestore(); }
  });
  it("grants code time once, names only at rest after startup grace, and throttles checks", async () => {
    const requests: NamingRequest[]=[];
    let answer!: (raw: unknown)=>void;
    let w=work(6);
    const t=setup({work:()=>w,nameSkill:req=>{requests.push(req);return new Promise(r=>{answer=r;});}});
    t.box.t+=60000;t.tracker.observeWork(true);
    expect(requests).toHaveLength(0);
    expect(t.box.data?.pointsCode).toBe(36);
    t.box.t+=120000;t.tracker.observeWork(false);expect(requests).toHaveLength(0);
    t.tracker.observeWork(true);expect(requests).toHaveLength(1);
    expect(requests[0].lignes).toContain("type : compétence de langage");
    t.tracker.observeWork(true);expect(requests).toHaveLength(1);
    answer(null);await new Promise(r=>setTimeout(r,0));
    expect(t.box.data?.langages[0]).toMatchObject({id:"langage:typescript",niveau:1,nom:"Pratique de TypeScript"});
    expect(t.box.data?.pointsCode).toBe(36);
    w=work(50);t.box.t+=60000;t.tracker.observeWork(true);expect(requests).toHaveLength(1);
    t.box.t+=600000;t.tracker.observeWork(true);expect(requests).toHaveLength(2);
  });
  it("adds six code points and a time-of-code journal entry for one more hour", () => {
    let w = work(5);
    const t = setup({ work: () => w });
    t.tracker.observeWork(false);
    const before = t.box.data!.points;
    w = work(6); t.box.t += 60000;
    t.tracker.observeWork(false);
    expect(t.box.data!.points - before).toBe(6);
    expect(t.box.data!.journal.at(-1)).toMatchObject({ source: "temps de code", points: 6 });
    t.tracker.observeWork(false);
    expect(t.box.data!.points - before).toBe(6);
  });
  it("bounds heartbeat recomputation during a task and still catches up", () => {
    let w = work(1);
    const t = setup({ work: () => w });
    const summary = vi.spyOn(workTime, "timeSummary");
    try {
      t.tracker.startTask(false, false, false);
      t.tracker.observeWork(false);
      const calls = summary.mock.calls.length;
      w = { ...w, anciens: { ...w.anciens }, battements: [...w.battements] };
      t.box.t += 10000;
      t.tracker.observeWork(false);
      expect(summary).toHaveBeenCalledTimes(calls);
      expect(t.box.data?.pointsCode).toBe(6);
      t.box.t += 60000;
      w = work(2);
      t.tracker.observeWork(false);
      expect(t.box.data?.pointsCode).toBe(12);
      w = work(3);
      t.tracker.finishTask(end());
      expect(t.box.data?.pointsCode).toBe(18);
    } finally { summary.mockRestore(); }
  });
  it("credits and names code after a successful task without a memory project", async () => {
    const t = setup({ work: () => work(6) });
    t.tracker.finishTask(end());
    await new Promise(r => setTimeout(r, 0));
    expect(t.box.data?.pointsCode).toBe(36);
    expect(t.box.data?.langages[0]).toMatchObject({ id: "langage:typescript", niveau: 1 });
  });
  it("a task ending names skills from preloaded work and keeps a single queue", async () => {
    const requests: NamingRequest[]=[];const answers: Array<(v:unknown)=>void>=[];
    const key="action:/p:analyse projet";
    const t=setup({work:()=>work(6),nameSkill:req=>{requests.push(req);return new Promise(r=>answers.push(r));}},{signatures:{[key]:{type:"action",projet:"/p",libelle:"analyse projet",commande:"analyse ce projet",dates:[21,22,23,24].map(d=>new Date(2026,8,d,10).toISOString()),motsCles:["analyse","projet"]}}});
    t.tracker.finishTask(end({projet:"/p"}));
    expect(requests).toHaveLength(1);expect(requests[0].lignes).toContain("type : demande répétée");
    t.tracker.observeWork(false);expect(requests).toHaveLength(1);
    answers[0](null);await new Promise(r=>setTimeout(r,0));
    expect(requests).toHaveLength(2);expect(requests[1].lignes).toContain("type : compétence de langage");
    answers[1](null);await new Promise(r=>setTimeout(r,0));
    expect(t.box.data?.langages[0].niveau).toBe(1);
  });
});

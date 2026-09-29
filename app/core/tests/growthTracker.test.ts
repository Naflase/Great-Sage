import { describe, expect, it, vi } from "vitest";
import { EMPTY_GROWTH, type GrowthData } from "../growth.js";
import { type GrowthHost, GrowthTracker, LONG_SESSION_MS, type TaskEnd } from "../growthTracker.js";
import type { NamingRequest } from "../emergent.js";
import type { Heard } from "../types.js";

const SUMMARY = { status: "success" as const, jp: "解。二つです。", fr: "Il y en a deux.", chips: [] };
const heard = (wake: boolean): Heard => ({ text: "x", wake, command: "x", stop: false, confirm: null });

function setup(over: Partial<GrowthHost> = {}, seed: Partial<GrowthData> = {}) {
  const box = { data: { ...EMPTY_GROWTH, ...seed } as GrowthData | null, t: new Date(2026, 8, 28, 10).getTime() };
  const host: GrowthHost = {
    growth: { objectif: 1e9 }, nameSkill: undefined, now: () => box.t, data: () => box.data,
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

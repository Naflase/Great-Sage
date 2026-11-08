import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { MomentGate } from "../../core/moments.js";
import type { PauseGate } from "../../brain/confirm.js";
import { DEFAULT_RULES, type ContextRules } from "../../core/activity.js";
import { fakeFrontEntry, isNoteId, loadLatch, makeMoments, makeRulesSource, makeTitleAccess, readContextRules, modeMenuItems, noteCloseHandler, sessionSetting, taskModes } from "../contextWiring.js";

const win = () => {
  const webContents = { mainFrame: {} };
  return { webContents, destroyed: false, isDestroyed() { return this.destroyed; } };
};

describe("note-close from the screen", () => {
  it("accepts only a short note id", () => {
    for (const ok of ["n1", "say:12", "c-7.x", "a".repeat(64)]) expect(isNoteId(ok), ok).toBe(true);
    for (const bad of ["", "a".repeat(65), "a b", "<script>", "../x", 12, null, undefined, { id: "n1" }, ["n1"]]) expect(isNoteId(bad), String(bad)).toBe(false);
  });

  it("closes a note only when the main window sent a valid id", () => {
    const w = win();
    const close = vi.fn();
    const on = noteCloseHandler(w, close);
    on({ sender: w.webContents }, "n1");
    on({ sender: {} }, "n2"); // another window
    on({ sender: w.webContents }, "bad id");
    on({ sender: w.webContents }, 42);
    w.destroyed = true;
    on({ sender: w.webContents }, "n3");
    expect(close.mock.calls).toEqual([["n1"]]);
  });

  it("a throwing close never escapes the IPC handler", () => {
    const w = win();
    expect(() => noteCloseHandler(w, () => { throw new Error("x"); })({ sender: w.webContents }, "n1")).not.toThrow();
  });
});

describe("speaking moments", () => {
  it("passes absence from the gate to the receiver", () => {
    let now = 0;
    const gate = new MomentGate({ startLocked: false });
    const deliver = vi.fn();
    const m = makeMoments(gate, deliver, () => now);
    m.open();
    gate.sleep(100_000);
    now = 1_300_000;
    m.wake();
    expect(deliver.mock.calls).toEqual([
      [{ kind: "ouverture", at: 0, absentMs: null }],
      [{ kind: "retour", at: 1_300_000, absentMs: 1_200_000 }],
    ]);
  });

  it("a sleep before a wake gives the absence", () => {
    let now = 0;
    const seen: Array<number | null> = [];
    const m = makeMoments(new MomentGate({ startLocked: false }), (x) => seen.push(x.absentMs), () => now);
    m.open();
    now = 100_000;
    m.sleep();
    now = 100_000 + 40 * 60_000;
    m.wake();
    expect(seen).toEqual([null, 40 * 60_000]);
  });

  it("delivers the opening once, then merges a wake within a minute", () => {
    let now = 1_000;
    const seen: string[] = [];
    const m = makeMoments(new MomentGate({ startLocked: false }), (x) => seen.push(x.kind), () => now);
    m.open();
    m.open();
    now += 30_000;
    m.wake();
    now += 61_000;
    m.wake();
    expect(seen).toEqual(["ouverture", "retour"]);
  });

  it("a locked start waits for the first unlock to open", () => {
    let now = 0;
    const seen: string[] = [];
    const m = makeMoments(new MomentGate({ startLocked: true }), (x) => seen.push(x.kind), () => now);
    m.open();
    expect(seen).toEqual([]);
    now = 5_000;
    m.wake();
    expect(seen).toEqual(["ouverture"]);
  });

  it("a throwing receiver never breaks the power events", () => {
    const m = makeMoments(new MomentGate({ startLocked: false }), () => { throw new Error("x"); }, () => 0);
    expect(() => m.open()).not.toThrow();
  });
});

describe("browser title permission", () => {
  it("asks once with the dialog, remembers and saves the answer", async () => {
    const save = vi.fn();
    const access = makeTitleAccess({ initial: null, show: async () => 0, save });
    expect(access.state()).toBeNull();
    expect(await access.ask()).toBe("oui");
    expect(access.state()).toBe("oui");
    expect(save).toHaveBeenCalledWith("oui");
  });

  it("the second button, a failed dialog or a failed save count as no and never throw", async () => {
    expect(await makeTitleAccess({ initial: null, show: async () => 1, save: () => {} }).ask()).toBe("non");
    const broken = makeTitleAccess({ initial: null, show: async () => { throw new Error("x"); }, save: () => {} });
    expect(await broken.ask()).toBe("non");
    expect(broken.state()).toBe("non");
    const unsaved = makeTitleAccess({ initial: null, show: async () => 0, save: () => { throw new Error("disk"); } });
    expect(await unsaved.ask()).toBe("oui");
    expect(unsaved.state()).toBe("oui"); // kept for the session even when settings.json cannot be written
  });

  it("an answer already in settings.json is the state", () => {
    expect(makeTitleAccess({ initial: "non", show: async () => 0, save: () => {} }).state()).toBe("non");
  });
});

describe("fake front app (e2e only)", () => {
  it("passes only a known category", () => {
    const set = vi.fn();
    const front = fakeFrontEntry(set);
    expect(front("video")).toBe(true);
    for (const bad of ["Safari", "VIDEO", 1, null, { category: "video" }]) expect(front(bad)).toBe(false);
    expect(set.mock.calls).toEqual([["video"]]);
  });
});

describe("what a task run receives", () => {
  it("passes the coding help and the pause gate to the brain", () => {
    const pause = { paused: () => false, onChange: () => () => {} } as unknown as PauseGate;
    expect(taskModes({ mode: "execution", acceptAll: true, pause, aide: "apprendre" }))
      .toEqual({ mode: "execution", acceptAll: true, pause, aide: "apprendre" });
    expect(taskModes(undefined)).toEqual({ mode: undefined, acceptAll: undefined, pause: undefined, aide: undefined });
  });

  it("passes the skills' aptitudes to the brain", () => {
    expect(taskModes({ aptitudes: { suite: true, bref: true } }).aptitudes).toEqual({ suite: true, bref: true });
    expect(taskModes({}).aptitudes).toBeUndefined();
  });

  it("passes the effective trust grants the orchestrator computed (never the settings' own)", () => {
    const grants = { webSearch: true, webFetch: false, subagents: false };
    expect(taskModes({ grants }).grants).toEqual(grants);
    expect(taskModes({}).grants).toBeUndefined();
  });
});

describe("tray mute and coding help", () => {
  it("shows the current modes and switches through the orchestrator's path", () => {
    const set = vi.fn();
    const [mute, aide] = modeMenuItems({ muet: true, aide: "apprendre" }, set);
    expect(mute).toMatchObject({ type: "checkbox", checked: true });
    const sub = aide.submenu as { type: string; checked: boolean; click: () => void }[];
    expect(sub.map((i) => [i.type, i.checked])).toEqual([["radio", false], ["radio", true]]);
    (mute.click as (i: { checked: boolean }) => void)({ checked: false });
    sub[0].click();
    sub[1].click();
    (mute.click as (i: { checked: boolean }) => void)({ checked: true });
    expect(set.mock.calls).toEqual([["unmute"], ["direct"], ["learn"], ["mute"]]);
  });
});

describe("tray state follows the session", () => {
  it("a failed save keeps the new value for the session (as the orchestrator does) and still reports the failure", () => {
    const muet = sessionSetting(false, () => { throw new Error("disk"); });
    expect(() => muet.set(true)).toThrow("disk");
    expect(muet.get()).toBe(true);
    const ok = sessionSetting<"direct" | "apprendre">("direct", () => {});
    ok.set("apprendre");
    expect(ok.get()).toBe("apprendre");
  });
});

describe("activity rules", () => {
  it("are read again only when settings.json changed on disk, and a bad read keeps the last rules", () => {
    let stamp: number | null = 1;
    const other: ContextRules = { ...DEFAULT_RULES, titres: { vimeo: "video" } };
    const loads: ContextRules[] = [DEFAULT_RULES, other];
    const load = vi.fn(() => { const r = loads.shift(); if (!r) throw new Error("bad json"); return r; });
    const rules = makeRulesSource(() => stamp, load);
    expect(rules()).toBe(DEFAULT_RULES);
    expect(rules()).toBe(DEFAULT_RULES);
    expect(load).toHaveBeenCalledTimes(1);
    stamp = 2; // edited by hand
    expect(rules()).toBe(other);
    stamp = 3;
    expect(rules()).toBe(other); // unreadable: the last good rules stay
    stamp = null; // file gone or unreadable stat
    expect(rules()).toBe(other);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("a failed read is tried again at the next poll, even when the file time did not change", () => {
    let fail = true;
    const other: ContextRules = { ...DEFAULT_RULES, titres: { vimeo: "video" } };
    const rules = makeRulesSource(() => 7, () => { if (fail) throw new Error("busy"); return other; });
    expect(rules()).toEqual(DEFAULT_RULES);
    fail = false;
    expect(rules()).toBe(other);
  });

  it("corrupt JSON or a refused read of settings.json keeps the user's last rules (a game stays a game)", () => {
    const path = join(mkdtempSync(join(tmpdir(), "sage-rules-")), "settings.json");
    writeFileSync(path, JSON.stringify({ contexte: { applications: { "mon jeu": "jeu" } } }));
    let stamp = 1;
    const rules = makeRulesSource(() => stamp, () => readContextRules(path));
    expect(rules().applications["mon jeu"]).toBe("jeu");
    writeFileSync(path, "{ \"contexte\": "); // half-written by hand
    stamp = 2;
    expect(rules().applications["mon jeu"]).toBe("jeu");
    writeFileSync(path, "null");
    stamp = 3;
    expect(rules().applications["mon jeu"]).toBe("jeu");
    rmSync(path);
    mkdirSync(path); // the read itself fails (EISDIR)
    stamp = 4;
    expect(rules().applications["mon jeu"]).toBe("jeu");
  });

  it("no settings.json at all means the default rules", () => {
    expect(readContextRules(join(mkdtempSync(join(tmpdir(), "sage-rules-")), "settings.json"))).toEqual(DEFAULT_RULES);
  });

  it("a throwing first read falls back to the default rules", () => {
    expect(makeRulesSource(() => 1, () => { throw new Error("x"); })()).toEqual(DEFAULT_RULES);
  });
});

describe("the overlay page load latch", () => {
  const contents = () => {
    const listeners: Array<() => void> = [];
    return { once: (_e: "did-finish-load", cb: () => void) => { listeners.push(cb); }, fire: () => { for (const cb of listeners) cb(); } };
  };

  it("not loaded yet: runs at the load event, once, and says it is loaded", () => {
    const c = contents();
    const latch = loadLatch(c);
    const run = vi.fn();
    latch.whenLoaded(run);
    expect(latch.loaded).toBe(false);
    expect(run).not.toHaveBeenCalled();
    c.fire();
    c.fire(); // a second event (a reload) never runs it again
    expect(latch.loaded).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("already loaded (the event came during the start-up awaits): runs now, once", () => {
    const c = contents();
    const latch = loadLatch(c);
    c.fire();
    const run = vi.fn();
    latch.whenLoaded(run);
    expect(run).toHaveBeenCalledTimes(1);
    c.fire();
    expect(run).toHaveBeenCalledTimes(1);
  });
});

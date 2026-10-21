import { describe, expect, it, vi } from "vitest";
import { MomentGate } from "../../core/moments.js";
import type { PauseGate } from "../../brain/confirm.js";
import { fakeFrontEntry, isNoteId, makeMoments, makeTitleAccess, modeMenuItems, noteCloseHandler, taskModes } from "../contextWiring.js";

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

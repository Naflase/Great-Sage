import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readPickedRoot } from "../../core/sageRoot.js";
import { ROOT_PICK_CHANNEL, installRootPickerIpc, savePickedRoot, type RootPickerDeps } from "../rootPicker.js";

function setup(over: Partial<RootPickerDeps> = {}) {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const mainFrame = {};
  const webContents = { mainFrame };
  let destroyed = false;
  const win = { isDestroyed: () => destroyed, webContents };
  const saved: string[] = [];
  const chosen: string[] = [];
  installRootPickerIpc({ handle: (c, l) => handlers.set(c, l as never) }, win, {
    choose: async () => "/Users/u/Great-Sage",
    isRoot: () => true,
    save: (dir) => { saved.push(dir); },
    onChosen: (dir) => { chosen.push(dir); },
    ...over,
  });
  const ok = { sender: webContents, senderFrame: mainFrame };
  const send = (event: unknown = ok, ...args: unknown[]) => handlers.get(ROOT_PICK_CHANNEL)!(event, ...args) as Promise<unknown>;
  return { handlers, send, saved, chosen, destroy: () => { destroyed = true; }, webContents };
}

describe("root picker IPC", () => {
  it("one channel; a valid folder is saved, then the app restarts on it, once", async () => {
    const s = setup();
    expect([...s.handlers.keys()]).toEqual([ROOT_PICK_CHANNEL]);
    expect(await s.send()).toEqual({ ok: true });
    expect(s.saved).toEqual(["/Users/u/Great-Sage"]);
    expect(s.chosen).toEqual(["/Users/u/Great-Sage"]);
    expect(await s.send()).toEqual({ ok: false, reason: "refuse" });
    expect(s.chosen).toHaveLength(1);
  });

  it("a cancelled dialog changes nothing", async () => {
    const s = setup({ choose: async () => null });
    expect(await s.send()).toEqual({ ok: false, reason: "annule" });
    expect(s.saved).toEqual([]);
  });

  it("a folder without voice/ and settings.json is refused and not saved", async () => {
    const s = setup({ isRoot: () => false });
    expect(await s.send()).toEqual({ ok: false, reason: "invalide" });
    expect(s.saved).toEqual([]);
    expect(s.chosen).toEqual([]);
  });

  it("a failed write is reported, the app does not restart", async () => {
    const s = setup({ save: () => { throw new Error("EACCES"); } });
    expect(await s.send()).toEqual({ ok: false, reason: "ecriture" });
    expect(s.chosen).toEqual([]);
  });

  it("refuses a foreign sender, a sub-frame, extra arguments and a destroyed window", async () => {
    const s = setup();
    expect(await s.send({ sender: {}, senderFrame: {} })).toEqual({ ok: false, reason: "refuse" });
    expect(await s.send({ sender: s.webContents, senderFrame: {} })).toEqual({ ok: false, reason: "refuse" });
    expect(await s.send(undefined, "/etc")).toEqual({ ok: false, reason: "refuse" });
    s.destroy();
    expect(await s.send()).toEqual({ ok: false, reason: "refuse" });
    expect(s.saved).toEqual([]);
  });

  it("one dialog at a time", async () => {
    let open: (v: string | null) => void = () => {};
    const s = setup({ choose: () => new Promise((r) => { open = r; }) });
    const first = s.send();
    expect(await s.send()).toEqual({ ok: false, reason: "occupe" });
    open(null);
    expect(await first).toEqual({ ok: false, reason: "annule" });
  });
});

describe("savePickedRoot", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

  it("writes the userData file (folder created, owner-only) that findRoot reads back", () => {
    const base = mkdtempSync(join(tmpdir(), "sage-picked-"));
    dirs.push(base);
    const file = join(base, "ud", "project-root.json");
    savePickedRoot(file, "/Users/u/Great-Sage");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ root: "/Users/u/Great-Sage" });
    expect(readPickedRoot(file)).toBe("/Users/u/Great-Sage");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    savePickedRoot(file, "/Users/u/Other");
    expect(readPickedRoot(file)).toBe("/Users/u/Other");
  });
});

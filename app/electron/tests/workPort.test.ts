import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Beat } from "../../core/beats.js";
import { loadWork } from "../../core/workStore.js";
import { WorkHolder, startBeatsSafely } from "../workPort.js";

const T0 = new Date(2026, 8, 29, 10, 0).getTime();
const beat = (over: Partial<Beat> = {}): Beat => ({
  time: T0, project: "/Users/u/projet", file: "src/a.ts", language: "typescript",
  branch: "main", isWrite: false, editor: "vscode", ...over,
});

describe("WorkHolder", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0 + 60_000);
    dir = mkdtempSync(join(tmpdir(), "sage-workport-"));
    file = join(dir, "data", "travail.json");
  });
  afterEach(() => vi.useRealTimers());

  const holder = (onChanged = vi.fn()) => ({ onChanged, work: new WorkHolder(file, { now: () => Date.now(), onChanged }) });

  it("keeps a beat, writes it 30 s later, and reads it back", () => {
    const { work, onChanged } = holder();
    expect(work.beats([beat()])).toBe(1);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(work.data().battements).toEqual([beat()]);
    expect(existsSync(file)).toBe(false);
    vi.advanceTimersByTime(29_999);
    expect(existsSync(file)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(loadWork(file, new Date(Date.now())).data.battements).toEqual([beat()]);
  });

  it("a duplicate beat is not kept, not saved, and changes nothing", () => {
    const { work, onChanged } = holder();
    work.beats([beat()]);
    vi.advanceTimersByTime(30_000);
    onChanged.mockClear();
    expect(work.beats([beat()])).toBe(0);
    expect(onChanged).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("flush writes at once, and only when something changed", () => {
    const { work } = holder();
    work.flush();
    expect(existsSync(file)).toBe(false); // nothing new: no file
    work.beats([beat()]);
    work.flush();
    expect(loadWork(file, new Date(Date.now())).data.battements).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0); // the pending save is cancelled
  });

  it("dependencies are saved 30 s later and announced", () => {
    const { work, onChanged } = holder();
    work.dependencies({ project: "/Users/u/projet", actif: true, noms: ["react"] });
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(existsSync(file)).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(loadWork(file, new Date(Date.now())).data.dependances["/Users/u/projet"]?.noms).toEqual(["react"]);
  });

  it("discard drops the pending save: a restored file is not overwritten on quit (F4)", () => {
    const { work } = holder();
    work.beats([beat()]);
    mkdirSync(join(dir, "data"), { recursive: true });
    writeFileSync(file, '{"restauré":true}');
    work.discard();
    work.flush();
    vi.advanceTimersByTime(60_000);
    expect(readFileSync(file, "utf8")).toBe('{"restauré":true}');
  });

  it("after discard the holder is inert: a late beat or dependency cannot write over the restored file (F4)", () => {
    const { work, onChanged } = holder();
    mkdirSync(join(dir, "data"), { recursive: true });
    writeFileSync(file, '{"restauré":true}');
    work.discard();
    expect(work.beats([beat()])).toBe(0);
    work.dependencies({ project: "/Users/u/projet", actif: true, noms: ["react"] });
    expect(onChanged).not.toHaveBeenCalled();
    work.flush();
    vi.advanceTimersByTime(60_000);
    expect(readFileSync(file, "utf8")).toBe('{"restauré":true}');
  });

  it("loads the existing file and keeps its warning", () => {
    mkdirSync(join(dir, "data"), { recursive: true });
    writeFileSync(file, "{abîmé");
    const work = new WorkHolder(file, { now: () => Date.now() });
    expect(work.warning).toMatch(/mis de côté/);
    expect(work.data().battements).toEqual([]);
    const fine = new WorkHolder(join(dir, "autre.json"));
    expect(fine.warning).toBeNull();
  });

  it("a failed save never throws; it is reported and retried at the next flush", () => {
    const onError = vi.fn();
    writeFileSync(join(dir, "bloque"), ""); // a file where the data folder should be: every save fails
    const work = new WorkHolder(join(dir, "bloque", "travail.json"), { now: () => Date.now(), onError });
    work.beats([beat()]);
    expect(() => vi.advanceTimersByTime(30_000)).not.toThrow();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(() => work.flush()).not.toThrow();
    expect(onError).toHaveBeenCalledTimes(2); // still dirty: tried again
  });
});

describe("startBeatsSafely", () => {
  it("a server that cannot start is logged without stopping the Sage", async () => {
    const lines: string[] = [];
    const server = await startBeatsSafely(() => Promise.reject(new Error("EISDIR: illegal operation on a directory")), (l) => lines.push(l));
    expect(server).toBeNull();
    expect(lines).toEqual(["[battements] serveur impossible\n"]);
  });

  it("never logs heartbeat paths or tokens from a startup error", async () => {
    const lines: string[] = [];
    await startBeatsSafely(() => Promise.reject(new Error("EACCES /private/projet/travail.json jeton=secret")), line => lines.push(line));
    expect(lines).toEqual(["[battements] serveur impossible\n"]);
  });

  it("a real start failure (the token file is a folder) is caught too", async () => {
    const { startBeatServer } = await import("../beatServer.js");
    const tokenFile = join(mkdtempSync(join(tmpdir(), "sage-token-")), "battements.json");
    mkdirSync(tokenFile);
    const lines: string[] = [];
    const server = await startBeatsSafely(() => startBeatServer({ tokenFile, now: () => Date.now(), onBeats: () => {}, onDependencies: () => {} }),
      (l) => lines.push(l));
    expect(server).toBeNull();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe("[battements] serveur impossible\n");
  });

  it("a server that starts is returned", async () => {
    const fake = { port: 1234, address: () => "127.0.0.1:1234", close: async () => {} };
    expect(await startBeatsSafely(async () => fake, () => {})).toBe(fake);
  });
});

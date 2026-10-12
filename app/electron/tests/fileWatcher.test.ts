import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Beat } from "../../core/beats.js";
import { HookRecency } from "../../core/fallbackBeats.js";
import { FallbackWatcher, MAX_GIT_CHECKS, gitIgnoredAsync, makeGitIgnoredAsync, type Watch } from "../fileWatcher.js";

const P = "/Users/u/proj";
type Extra = { real?: (p: string) => string; home?: string; ignored?: (root: string, rel: string) => boolean | Promise<boolean> };
function harness(paused = false, extra: Extra = {}) {
  const handlers = new Map<string, (rel: string) => void>();
  const errors = new Map<string, () => void>();
  const closed: string[] = [];
  const watch: Watch = (dir, on, onError) => { handlers.set(dir, on); if (onError) errors.set(dir, onError); return { close: () => { closed.push(dir); } }; };
  const sent: Beat[][] = [];
  let now = Date.parse("2026-10-12T10:00:00Z");
  const recency = new HookRecency();
  const w = new FallbackWatcher({ watch, now: () => now, sink: (b) => { sent.push(b); }, recency, paused: () => paused, real: (p) => p, home: "/Users/u/home", ignored: () => false, ...extra }, 60_000);
  return { w, handlers, errors, closed, sent, recency, now: () => now, tick: (ms: number) => { now += ms; } };
}

describe("fallback watcher", () => {
  it("watches the given projects, batches their beats and stops on close", () => {
    const h = harness();
    h.w.set([P, "relatif"]);
    expect([...h.handlers.keys()]).toEqual([P]);
    h.handlers.get(P)!("src/a.ts");
    h.handlers.get(P)!("node_modules/x.js");
    h.tick(1_000);
    h.handlers.get(P)!("src/b.ts");
    h.w.close();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].map((b) => [b.file, b.editor])).toEqual([["src/a.ts", "fichiers"], ["src/b.ts", "fichiers"]]);
    expect(h.closed).toEqual([P]);
  });
  it("never feeds its own beats back into the hook recency (no chain)", () => {
    const h = harness();
    h.recency.note([{ time: h.now(), project: P, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "claude-code", acteur: "agent" }]);
    const before = h.recency.get(P);
    h.w.set([P]);
    h.tick(50_000);
    h.handlers.get(P)!("src/b.ts");
    h.w.flush();
    expect(h.sent[0].map((b) => [b.file, b.editor, b.acteur])).toEqual([["src/b.ts", "claude-code", "agent"]]);
    expect(h.recency.get(P)).toEqual(before);
    h.tick(50_000);
    h.handlers.get(P)!("src/c.ts");
    h.w.flush();
    expect(h.sent[1].map((b) => [b.file, b.editor])).toEqual([["src/c.ts", "fichiers"]]);
  });
  it("stops watching a project removed from the list and sends nothing while paused", () => {
    const h = harness(true);
    h.w.set([P]);
    h.handlers.get(P)!("src/a.ts");
    h.w.set([]);
    h.w.flush();
    expect(h.sent).toEqual([]);
    expect(h.closed).toEqual([P]);
  });
  it("a node_modules burst does not consume the quota", () => {
    const h = harness();
    h.w.set([P]);
    for (let i = 0; i < 500; i++) h.handlers.get(P)!(`node_modules/p${i}/i.js`);
    for (let i = 0; i < 30; i++) h.handlers.get(P)!(`src/f${i}.ts`);
    h.w.flush();
    expect(h.sent[0]).toHaveLength(30);
  });
  it("drops a symlink leading outside the project and never watches the home folder", () => {
    const real = (p: string) => (p === "/Users/u/link" ? "/Users/u/home" : p.endsWith("escape.ts") ? "/etc/escape.ts" : p);
    const h = harness(false, { real, home: "/Users/u/home" });
    h.w.set([P, "/Users/u/link", "/Users/u/home"]);
    expect([...h.handlers.keys()]).toEqual([P]);
    h.handlers.get(P)!("src/escape.ts");
    h.handlers.get(P)!("src/ok.ts");
    h.w.flush();
    expect(h.sent[0].map((b) => b.file)).toEqual(["src/ok.ts"]);
  });
  it("drops a deleted file whose path cannot be resolved", () => {
    const h = harness(false, { real: (p) => { if (p.endsWith("gone.ts")) throw new Error("ENOENT"); return p; } });
    h.w.set([P]);
    h.handlers.get(P)!("src/gone.ts");
    h.w.flush();
    expect(h.sent).toEqual([]);
  });

  it("withdrawn consent: nothing waiting is persisted and late callbacks are ignored", () => {
    const h = harness();
    h.w.set([P]);
    const on = h.handlers.get(P)!;
    on("src/a.ts");
    h.w.set([]);
    on("src/late.ts");
    h.w.flush();
    expect(h.sent).toEqual([]);
  });
  it("resolved alias to a sensitive or ignored file gives no beat", () => {
    const real = (p: string) => (p.endsWith("alias.ts") ? "/Users/u/proj/.env.ts" : p.endsWith("nm.ts") ? "/Users/u/proj/node_modules/x/a.ts" : p);
    const h = harness(false, { real });
    h.w.set([P]);
    h.handlers.get(P)!("src/alias.ts");
    h.handlers.get(P)!("src/nm.ts");
    h.w.flush();
    expect(h.sent).toEqual([]);
  });
  it("storm: 5 000 events call real a bounded number of times, then the quota stops them", () => {
    let calls = 0;
    const h = harness(false, { real: (p) => { calls++; return p; } });
    h.w.set([P]);
    const callsAfterSet = calls;
    for (let i = 0; i < 5_000; i++) h.handlers.get(P)!(`src/f${i}.ts`);
    h.w.flush();
    expect(calls - callsAfterSet).toBeLessThanOrEqual(200);
    expect(h.sent[0]).toHaveLength(30);
  });
  it("an async watcher error frees the entry; set() recreates it at most every 30 s", () => {
    const h = harness();
    h.w.set([P]);
    h.errors.get(P)!();
    h.handlers.delete(P);
    h.w.set([P]);
    expect(h.handlers.has(P)).toBe(false);
    h.tick(30_000);
    h.w.set([P]);
    expect(h.handlers.has(P)).toBe(true);
  });
});

describe("fallback watcher (fix batch)", () => {
  it("watches the canonical root, not the path as given, and names its beats by it (the same string as the hooks)", () => {
    const h = harness(false, { real: (p) => (p === "/Users/u/lien" ? "/Users/u/vrai" : p) });
    h.w.set(["/Users/u/lien"]);
    expect([...h.handlers.keys()]).toEqual(["/Users/u/vrai"]);
    h.handlers.get("/Users/u/vrai")!("src/a.ts");
    h.w.flush();
    expect(h.sent[0].map((b) => [b.project, b.file])).toEqual([["/Users/u/vrai", "src/a.ts"]]);
  });
  it("dropping the last waiting beat clears the pending timer", () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      h.w.set([P]);
      h.handlers.get(P)!("src/a.ts");
      expect(vi.getTimerCount()).toBe(1);
      h.w.set([]);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it("forgets the failure time of a project removed from the list", () => {
    const h = harness();
    h.w.set([P]);
    h.errors.get(P)!();
    h.handlers.delete(P);
    h.w.set([]);
    h.w.set([P]);
    expect(h.handlers.has(P)).toBe(true);
  });
});

describe("fallback watcher (final fix batch)", () => {
  it("the hook recency is looked up by the canonical root: a hook beat on the real folder labels the watched alias's beats", () => {
    const h = harness(false, { real: (p) => (p === "/Users/u/lien" ? "/Users/u/vrai" : p) });
    h.recency.note([{ time: h.now(), project: "/Users/u/vrai", file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "codex", acteur: "agent" }]);
    h.w.set(["/Users/u/lien"]);
    h.handlers.get("/Users/u/vrai")!("src/b.ts");
    h.w.flush();
    expect(h.sent[0].map((b) => [b.project, b.editor, b.acteur])).toEqual([["/Users/u/vrai", "codex", "agent"]]);
  });
  it("a git-ignored file gives no beat; only paths that passed the filters and the quota peek are checked", () => {
    const asked: string[] = [];
    const h = harness(false, { ignored: (_root, rel) => { asked.push(rel); return rel.startsWith("gen/"); } });
    h.w.set([P]);
    for (const rel of ["gen/a.ts", "src/a.ts", "node_modules/x.js", ".env.ts", "README"]) h.handlers.get(P)!(rel);
    h.handlers.get(P)!("src/a.ts"); // the same file again within 10 s: the peek says no, git is not asked
    h.w.flush();
    expect(h.sent[0].map((b) => b.file)).toEqual(["src/a.ts"]);
    expect(asked).toEqual(["gen/a.ts", "src/a.ts"]);
  });
  it("an asynchronous check: kept when not ignored, dropped on error, never after the consent is withdrawn", async () => {
    let fail = false;
    const h = harness(false, { ignored: async () => { if (fail) throw new Error("git"); return false; } });
    h.w.set([P]);
    h.handlers.get(P)!("src/a.ts");
    await h.w.settled();
    fail = true;
    h.handlers.get(P)!("src/b.ts");
    await h.w.settled();
    h.w.flush();
    expect(h.sent.flat().map((b) => b.file)).toEqual(["src/a.ts"]);
    fail = false;
    h.handlers.get(P)!("src/c.ts");
    h.w.set([]); // withdrawn while git runs
    await h.w.settled();
    h.w.flush();
    expect(h.sent.flat().map((b) => b.file)).toEqual(["src/a.ts"]);
  });
  it("bounded concurrency: a burst never runs more than MAX_GIT_CHECKS git processes at once", async () => {
    let running = 0, most = 0, calls = 0;
    const h = harness(false, { ignored: () => { calls++; running++; most = Math.max(most, running); return new Promise<boolean>((r) => setTimeout(() => { running--; r(false); }, 5)); } });
    h.w.set([P]);
    for (let i = 0; i < 20; i++) h.handlers.get(P)!(`src/f${i}.ts`);
    await h.w.settled();
    h.w.flush();
    expect(most).toBeLessThanOrEqual(MAX_GIT_CHECKS);
    expect(calls).toBeLessThanOrEqual(MAX_GIT_CHECKS); // the excess is dropped (fail-closed), not queued
    expect(h.sent.flat()).toHaveLength(calls);
  });
  it("gitIgnoredAsync: exit 0 ignored, 1 kept, anything else (no repository, error) dropped", async () => {
    const repo = realpathSync(mkdtempSync(join(tmpdir(), "sage-gi-")));
    execFileSync("git", ["init", "-q", repo]);
    writeFileSync(join(repo, ".gitignore"), "gen/\n");
    expect(await gitIgnoredAsync(repo, "gen/a.ts")).toBe(true);
    expect(await gitIgnoredAsync(repo, "src/a.ts")).toBe(false);
    const bare = realpathSync(mkdtempSync(join(tmpdir(), "sage-nogit-")));
    expect(await gitIgnoredAsync(bare, "src/a.ts")).toBe(true);
    expect(await gitIgnoredAsync(join(bare, "missing"), "src/a.ts")).toBe(true);
  });
});

describe("fallback watcher git check (fix round 2)", () => {
  const repos = () => {
    const a = realpathSync(mkdtempSync(join(tmpdir(), "sage-wga-")));
    const b = realpathSync(mkdtempSync(join(tmpdir(), "sage-wgb-")));
    for (const r of [a, b]) execFileSync("git", ["init", "-q", r]);
    writeFileSync(join(a, ".gitignore"), "gen/\n");
    return { a, b };
  };
  it("inherited GIT_* variables never point git at another repository", async () => {
    const { a, b } = repos();
    const old = { d: process.env.GIT_DIR, w: process.env.GIT_WORK_TREE };
    process.env.GIT_DIR = join(b, ".git"); process.env.GIT_WORK_TREE = b;
    try {
      expect(await makeGitIgnoredAsync()(a, "gen/x.ts")).toBe(true);
    } finally {
      if (old.d === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = old.d;
      if (old.w === undefined) delete process.env.GIT_WORK_TREE; else process.env.GIT_WORK_TREE = old.w;
    }
  });
  it("a hostile .git/config (core.fsmonitor) never runs its command", async () => {
    const { a } = repos();
    const marker = join(a, "..", `wmarker-${process.pid}-${Date.now()}`);
    writeFileSync(join(a, "fsmon.sh"), `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 });
    execFileSync("git", ["-C", a, "config", "core.fsmonitor", join(a, "fsmon.sh")]);
    writeFileSync(join(a, "t.ts"), "");
    await makeGitIgnoredAsync()(a, "t.ts");
    expect(existsSync(marker)).toBe(false);
  });
  it("git missing or broken: probed once, then every file dropped without running git again", async () => {
    const calls: string[][] = [];
    const exec = (_c: string, args: string[], _o: object, cb: (err: { code?: unknown } | null) => void) => { calls.push(args); cb({ code: 1 }); };
    const ignored = makeGitIgnoredAsync(exec, () => 0);
    expect(await Promise.all([ignored("/p", "a.ts"), ignored("/p", "b.ts")])).toEqual([true, true]);
    expect(await ignored("/p", "c.ts")).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("--version");
  });
});

describe("fallback watcher on the real disk", () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "t14-")));
  const home = join(base, "home");
  mkdirSync(join(home, ".ssh"), { recursive: true });
  mkdirSync(join(home, "code", "app", "src"), { recursive: true });
  mkdirSync(join(home, "Library", "x"), { recursive: true });
  const app = join(home, "code", "app");
  execFileSync("git", ["init", "-q", app]);
  writeFileSync(join(app, ".gitignore"), "gen/\n");
  mkdirSync(join(app, "gen"));
  writeFileSync(join(app, "gen", "out.ts"), "");
  writeFileSync(join(app, "src", "real.ts"), "");
  writeFileSync(join(app, ".env.ts"), "");
  symlinkSync(join(app, ".env.ts"), join(app, "src", "alias.ts"));
  symlinkSync(join(home, ".ssh"), join(base, "sshlink"));
  const mk = () => {
    const handlers = new Map<string, (rel: string) => void>();
    const sent: Beat[] = [];
    const w = new FallbackWatcher({ watch: (dir, on) => { handlers.set(dir, on); return { close() {} }; }, now: () => 1_000_000, sink: (b) => { sent.push(...b); },
      recency: new HookRecency(), paused: () => false, home }, 60_000); // default real: the native realpath
    return { w, handlers, sent };
  };
  it("watches a normal project and drops an alias to .env.ts and a git-ignored file (real git)", async () => {
    const h = mk();
    h.w.set([app]);
    expect([...h.handlers.keys()]).toEqual([app]);
    h.handlers.get(app)!("src/real.ts");
    h.handlers.get(app)!("src/alias.ts");
    h.handlers.get(app)!("gen/out.ts");
    await h.w.settled();
    h.w.flush();
    expect(h.sent.map((b) => b.file)).toEqual(["src/real.ts"]);
  });
  it("refuses home, a parent of home, protected folders and a symlink to ~/.ssh", () => {
    const h = mk();
    h.w.set([home, base, join(home, ".ssh"), join(home, "Library", "x"), join(base, "sshlink"), join(base, "missing")]);
    expect([...h.handlers.keys()]).toEqual([]);
  });
  it.runIf(process.platform === "darwin")("refuses the home folder given in another case", () => {
    const h = mk();
    h.w.set([home.toUpperCase()]);
    expect([...h.handlers.keys()]).toEqual([]);
  });
});

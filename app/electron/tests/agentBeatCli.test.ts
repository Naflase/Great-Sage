import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Beat } from "../../core/beats.js";
import type { Recent } from "../../core/agentBeat.js";
import { postLocal, readTokenFile } from "../../core/beatTransport.js";
import { startBeatServer } from "../beatServer.js";
import { addOurHooks, commandLine } from "../../core/agentHooks.js";
import { agentConnected, appSettingsFile, fileRecents, gitProbe, makeGitIgnored, readPause, readStdin, recentKey, runAgentBeat, type CliDeps } from "../agentBeatCli.js";
import { gitEnv } from "../gitCheck.js";

const PROJ = "/Users/u/proj";
const NOW = Date.parse("2026-10-12T10:00:00Z");
const J = "a".repeat(64);
const edit = (session = "s1") => JSON.stringify({ session_id: session, cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "Edit",
  tool_input: { file_path: `${PROJ}/src/a.ts`, new_string: "SECRET" }, prompt: "SECRET" });
function fake(stdin: string | null, over: Partial<CliDeps> = {}) {
  const posts: Array<{ url: string; token: string; body: string }> = [];
  const store = new Map<string, Recent>();
  const d: CliDeps = { readStdin: async () => stdin, readToken: async () => ({ port: 4321, jeton: J }),
    post: async (url, token, body) => { posts.push({ url, token, body }); return 200; }, probe: { hasGit: (dir) => dir === PROJ },
    home: "/Users/u", now: () => NOW, recents: { get: (k) => store.get(k), set: (k, r) => { store.set(k, r); } },
    ignored: () => false, connected: () => true, paused: () => false, deadlineAt: NOW + 2_000, ...over };
  return { d, posts, store };
}
afterEach(() => { vi.restoreAllMocks(); });

describe("grand-sage-beat", () => {
  it("sends one agent beat and prints nothing", async () => {
    const out = vi.spyOn(process.stdout, "write");
    const err = vi.spyOn(process.stderr, "write");
    const f = fake(edit());
    await runAgentBeat(["--agent", "claude-code", "--marque", "grand-sage"], f.d);
    expect(f.posts).toHaveLength(1);
    expect(f.posts[0].url).toBe("http://127.0.0.1:4321/battement");
    expect(JSON.parse(f.posts[0].body)).toEqual({ battements: [{ time: NOW, project: PROJ, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "claude-code", acteur: "agent" }] });
    expect(f.posts[0].body).not.toContain("SECRET");
    expect(out).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
  });
  it("stays silent and sends nothing when the Sage is off, unreachable or the input is missing", async () => {
    const ref = fake(edit());
    await runAgentBeat(["--agent", "claude-code"], ref.d);
    expect(ref.posts).toHaveLength(1); // the same input does reach a running Sage: the cases below are not empty by construction
    for (const over of [{ readToken: async () => null }, { readToken: async () => ({ port: 0, jeton: J }) }, { readStdin: async () => null }]) {
      const f = fake(edit(), over);
      await expect(runAgentBeat(["--agent", "claude-code"], f.d)).resolves.toBeUndefined();
      expect(f.posts).toEqual([]);
    }
    let tried = 0;
    const g = fake(edit(), { post: async () => { tried++; throw new Error("injoignable"); } });
    await expect(runAgentBeat(["--agent", "claude-code"], g.d)).resolves.toBeUndefined();
    expect(tried).toBe(1);
  });
  it("readStdin reads a whole input and gives up on an oversized or silent one", async () => {
    const ok = new PassThrough();
    const got = readStdin(1_024, 1_000, ok);
    ok.end('{"cwd":"/p"}');
    expect(await got).toBe('{"cwd":"/p"}');
    const big = new PassThrough();
    const tooBig = readStdin(1_024, 1_000, big);
    big.write(Buffer.alloc(2_048, 120));
    expect(await tooBig).toBeNull();
    const t0 = Date.now();
    expect(await readStdin(1_024, 50, new PassThrough())).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1_000);
  });
  it("refuses a missing, reserved or malformed agent name and a non-JSON input", async () => {
    for (const argv of [[], ["--agent"], ["--agent", "vscode"], ["--agent", "Claude Code"]]) {
      const f = fake(edit());
      await runAgentBeat(argv, f.d);
      expect(f.posts).toEqual([]);
    }
    const f = fake("{pas du json");
    await runAgentBeat(["--agent", "claude-code"], f.d);
    expect(f.posts).toEqual([]);
  });
  it("Stop repeats the session's last file; a Stop with no edit sends nothing", async () => {
    const f = fake(edit("s9"));
    await runAgentBeat(["--agent", "claude-code"], f.d);
    const stop = JSON.stringify({ session_id: "s9", cwd: PROJ, hook_event_name: "Stop", stop_hook_active: false });
    await runAgentBeat(["--agent", "claude-code"], { ...f.d, readStdin: async () => stop, now: () => NOW + 180_000 });
    expect(JSON.parse(f.posts[1].body).battements[0]).toMatchObject({ file: "src/a.ts", isWrite: false, time: NOW + 180_000 });
    const g = fake(JSON.stringify({ session_id: "autre", cwd: PROJ, hook_event_name: "Stop" }));
    await runAgentBeat(["--agent", "claude-code"], g.d);
    expect(g.posts).toEqual([]);
  });
  it("reaches the real beat server with the real transport", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-cli-"));
    const tokenFile = join(dir, "battements.json");
    const got: Beat[] = [];
    const server = await startBeatServer({ tokenFile, now: () => NOW, onBeats: (b) => { got.push(...b); }, onDependencies: () => {}, log: () => {} });
    try {
      const f = fake(edit(), { readToken: () => readTokenFile(tokenFile), post: (u, t, b) => postLocal(u, t, b, 1_500) });
      await runAgentBeat(["--agent", "claude-code"], f.d);
      expect(got).toEqual([{ time: NOW, project: PROJ, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "claude-code", acteur: "agent" }]);
    } finally { await server.close(); }
  });
});

describe("grand-sage-beat local state", () => {
  it("never keys the recents by the raw session id", async () => {
    const f = fake(edit("../../etc/passwd"));
    await runAgentBeat(["--agent", "claude-code"], f.d);
    expect([...f.store.keys()]).toEqual([recentKey("claude-code", "../../etc/passwd")]);
    expect(recentKey("claude-code", "../../etc/passwd")).toMatch(/^[0-9a-f]{32}$/);
    expect(recentKey("codex", "s1")).not.toBe(recentKey("claude-code", "s1"));
  });
  it("gitProbe reads <dir>/.git with lstat: a folder or a file, never a link", () => {
    const root = mkdtempSync(join(tmpdir(), "sage-git-"));
    const real = join(root, "real"), wt = join(root, "wt"), link = join(root, "link"), none = join(root, "none");
    for (const d of [real, wt, link, none]) mkdirSync(d);
    mkdirSync(join(real, ".git"));
    writeFileSync(join(wt, ".git"), "gitdir: ../real/.git\n");
    symlinkSync(join(real, ".git"), join(link, ".git"));
    expect([real, wt, link, none].map((d) => gitProbe.hasGit(d))).toEqual([true, true, false, false]);
  });
  it("fileRecents keeps the last file in a private file and ignores a linked or open one", () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-rec-"));
    const file = join(dir, "agents-recents.json");
    const store = fileRecents(file, () => NOW);
    const r: Recent = { project: PROJ, file: "src/a.ts", language: "typescript", at: NOW };
    const k = recentKey("claude-code", "s1");
    store.set(k, r);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(store.get(k)).toEqual(r);
    expect(store.get("__proto__")).toBeUndefined();
    const linked = join(dir, "lien.json");
    symlinkSync(file, linked);
    expect(fileRecents(linked, () => NOW).get(k)).toBeUndefined();
    const open = join(dir, "ouvert.json");
    writeFileSync(open, JSON.stringify({ version: 1, recents: { [k]: r } }), { mode: 0o644 });
    expect(fileRecents(open, () => NOW).get(k)).toBeUndefined();
  });
});

describe("grand-sage-beat review fixes", () => {
  it("fileRecents ignores a FIFO and an oversized file without blocking", () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-rec-"));
    const k = recentKey("claude-code", "s1");
    const r: Recent = { project: PROJ, file: "src/a.ts", language: "typescript", at: NOW };
    const fifo = join(dir, "fifo.json");
    execFileSync("mkfifo", ["-m", "600", fifo]);
    const t0 = Date.now();
    expect(fileRecents(fifo, () => NOW).get(k)).toBeUndefined();
    const big = join(dir, "gros.json");
    writeFileSync(big, JSON.stringify({ version: 1, recents: { [k]: r }, pad: "x".repeat(20_000) }), { mode: 0o600 });
    expect(fileRecents(big, () => NOW).get(k)).toBeUndefined();
    expect(Date.now() - t0).toBeLessThan(1_000);
  });

  it("fileRecents drops an entry dated more than a minute in the future", () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-rec-"));
    const file = join(dir, "agents-recents.json");
    const k = recentKey("claude-code", "s1"), k2 = recentKey("claude-code", "s2"), k3 = recentKey("claude-code", "s3");
    const r = (at: number): Recent => ({ project: PROJ, file: "src/a.ts", language: "typescript", at });
    writeFileSync(file, JSON.stringify({ version: 1, recents: { [k]: r(NOW + 3_600_000), [k3]: r(NOW + 30_000) } }), { mode: 0o600 });
    const store = fileRecents(file, () => NOW);
    expect(store.get(k)).toBeUndefined();
    store.set(k2, r(NOW));
    const kept = JSON.parse(readFileSync(file, "utf8")).recents;
    expect(Object.keys(kept).sort()).toEqual([k2, k3].sort());
  });
  it("stores no recent when the Sage is off", async () => {
    for (const over of [{ readToken: async () => null }, { readToken: async () => ({ port: 0, jeton: J }) }]) {
      const f = fake(edit(), over);
      await runAgentBeat(["--agent", "claude-code"], f.d);
      expect(f.store.size).toBe(0);
    }
    const on = fake(edit());
    await runAgentBeat(["--agent", "claude-code"], on.d);
    expect(on.store.size).toBe(1);
  });

  describe("paths through a link", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "sage-alias-")));
    const home = join(root, "home"), proj = join(root, "proj");
    for (const d of [join(home, ".git"), join(home, "src"), join(home, ".ssh"), join(proj, ".git"), join(proj, "src")]) mkdirSync(d, { recursive: true });
    symlinkSync(home, join(root, "alias"));
    symlinkSync(join(home, ".ssh"), join(proj, "cles"));
    symlinkSync(proj, join(root, "lienproj"));
    const run = async (file: string) => {
      const payload = JSON.stringify({ session_id: "s1", cwd: root, hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: file } });
      const f = fake(payload, { probe: gitProbe, home });
      await runAgentBeat(["--agent", "claude-code"], f.d);
      return f.posts.map((p) => JSON.parse(p.body).battements[0] as Beat);
    };
    it("an alias of the home folder (a dotfiles repository) is never a project", async () => {
      expect(await run(join(root, "alias", "src", "a.ts"))).toEqual([]);
    });
    it("an alias of ~/.ssh inside a project is never credited", async () => {
      expect(await run(join(proj, "cles", "notes.ts"))).toEqual([]);
    });
    mkdirSync(join(root, "other", ".git"), { recursive: true });
    mkdirSync(join(proj, "lib"));
    for (const f of [join(home, ".ssh", "id_rsa"), join(root, "other", "x.ts"), join(proj, "lib", "real.ts")]) writeFileSync(f, "");
    symlinkSync(join(home, ".ssh", "id_rsa"), join(proj, "src", "alias.ts"));
    symlinkSync(join(root, "other", "x.ts"), join(proj, "src", "dehors.ts"));
    symlinkSync(join(proj, "lib", "real.ts"), join(proj, "src", "inner.ts"));
    it("a leaf link to ~/.ssh/id_rsa or to a file of another repository sends nothing", async () => {
      expect(await run(join(proj, "src", "alias.ts"))).toEqual([]);
      expect(await run(join(proj, "src", "dehors.ts"))).toEqual([]);
    });
    it("a leaf link inside the project is credited to its real file", async () => {
      expect(await run(join(proj, "src", "inner.ts"))).toMatchObject([{ project: proj, file: "lib/real.ts" }]);
    });
    it("a plain path is unchanged and a linked project is named by its real folder", async () => {
      expect(await run(join(proj, "src", "a.ts"))).toMatchObject([{ project: proj, file: "src/a.ts" }]);
      expect(await run(join(root, "lienproj", "src", "a.ts"))).toMatchObject([{ project: proj, file: "src/a.ts" }]);
      expect(await run("proj/src/neuf.ts")).toMatchObject([{ project: proj, file: "src/neuf.ts" }]); // relative to cwd, not created yet
    });
  });

  describe("final fix batch", () => {
    it("a git-ignored file is never sent; git is asked only for paths that passed every filter", async () => {
      const asked: string[] = [];
      const ignored = (project: string, rel: string) => { asked.push(`${project}|${rel}`); return rel.startsWith("gen/"); };
      const gen = JSON.stringify({ session_id: "s", cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: `${PROJ}/gen/a.ts` } });
      const env = JSON.stringify({ session_id: "s", cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: `${PROJ}/.env.ts` } });
      for (const input of [gen, env]) {
        const f = fake(input, { ignored });
        await runAgentBeat(["--agent", "claude-code"], f.d);
        expect(f.posts).toEqual([]);
        expect(f.store.size).toBe(0);
      }
      expect(asked).toEqual([`${PROJ}|gen/a.ts`]);
      const ok = fake(edit(), { ignored });
      await runAgentBeat(["--agent", "claude-code"], ok.d);
      expect(ok.posts).toHaveLength(1);
    });
    it("makeGitIgnored: exit 0 drops, 1 keeps, any other status, signal, error or throw drops", () => {
      const calls: unknown[][] = [];
      const run = (status: number | null, error?: Error) => (cmd: string, args: string[], o: object) => {
        calls.push([cmd, args, o]); return args.includes("--version") ? { status: 0 } : { status, error }; };
      expect(makeGitIgnored(run(0))(PROJ, "gen/a.ts", 800)).toBe(true);
      expect(makeGitIgnored(run(1))(PROJ, "src/a.ts", 800)).toBe(false);
      expect(makeGitIgnored(run(128))(PROJ, "src/a.ts", 800)).toBe(true);
      expect(makeGitIgnored(run(null))(PROJ, "src/a.ts", 800)).toBe(true);
      expect(makeGitIgnored(run(1, new Error("ETIMEDOUT")))(PROJ, "src/a.ts", 800)).toBe(true);
      expect(makeGitIgnored(() => { throw new Error("spawn"); })(PROJ, "src/a.ts", 800)).toBe(true);
      const check = calls.find((c) => (c[1] as string[]).includes("check-ignore"))!;
      expect(check[0]).toBe("git");
      expect(check[1]).toEqual(["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "check-ignore", "-q", "--", "gen/a.ts"]);
      expect(check[2]).toMatchObject({ cwd: PROJ, timeout: 800, stdio: "ignore", shell: false });
    });
    it("makeGitIgnored with the real git: a temporary repository", () => {
      const repo = realpathSync(mkdtempSync(join(tmpdir(), "sage-gi-")));
      execFileSync("git", ["init", "-q", repo]);
      writeFileSync(join(repo, ".gitignore"), "gen/\n*.log\n");
      const ignored = makeGitIgnored();
      expect(ignored(repo, "gen/a.ts", 800)).toBe(true);
      expect(ignored(repo, "src/a.ts", 800)).toBe(false);
      expect(ignored(realpathSync(mkdtempSync(join(tmpdir(), "sage-nogit-"))), "src/a.ts", 800)).toBe(true); // no repository: fail-closed
    });
    it("a disconnected agent sends nothing, its Stop included, and records nothing", async () => {
      const f = fake(edit("s1"));
      await runAgentBeat(["--agent", "claude-code"], f.d);
      expect(f.posts).toHaveLength(1);
      const off = { ...f.d, connected: (a: string) => a !== "claude-code" };
      const stop = JSON.stringify({ session_id: "s1", cwd: PROJ, hook_event_name: "Stop" });
      await runAgentBeat(["--agent", "claude-code"], { ...off, readStdin: async () => stop, now: () => NOW + 60_000 });
      await runAgentBeat(["--agent", "claude-code"], { ...off, readStdin: async () => edit("s2") });
      expect(f.posts).toHaveLength(1);
      expect(f.store.size).toBe(1);
    });
    it("agentConnected reads the agent's real configuration, bounded", () => {
      const h = realpathSync(mkdtempSync(join(tmpdir(), "sage-conn-")));
      mkdirSync(join(h, ".claude")); mkdirSync(join(h, ".codex"));
      const ours = (agent: string, kind: "claude" | "codex") => { const r = addOurHooks(kind, null, commandLine("/A/Grand Sage", "/A/x/grand-sage-beat.cjs", agent)!); if (!r.ok) throw new Error(); return r.text; };
      expect(agentConnected(h, "claude-code")).toBe(false); // no file
      writeFileSync(join(h, ".claude", "settings.json"), '{"model":"x"}');
      expect(agentConnected(h, "claude-code")).toBe(false);
      writeFileSync(join(h, ".claude", "settings.json"), ours("claude-code", "claude"));
      expect(agentConnected(h, "claude-code")).toBe(true);
      expect(agentConnected(h, "codex")).toBe(false);
      writeFileSync(join(h, ".codex", "hooks.json"), ours("codex", "codex"));
      expect(agentConnected(h, "codex")).toBe(true);
      writeFileSync(join(h, ".codex", "hooks.json"), ours("codex", "codex") + " ".repeat(1_100_000));
      expect(agentConnected(h, "codex")).toBe(false); // over 1 MiB: not read
      expect(agentConnected(h, "generique")).toBe(true); // no file of ours to read: the main process decides
    });
    it("paused agents: nothing sent, nothing recorded", async () => {
      const f = fake(edit(), { paused: () => true });
      await runAgentBeat(["--agent", "claude-code"], f.d);
      expect(f.posts).toEqual([]);
      expect(f.store.size).toBe(0);
    });
    it("readPause reads app.agents.pause from the app settings; anything unreadable is not a pause", () => {
      const dir = realpathSync(mkdtempSync(join(tmpdir(), "sage-pause-")));
      const file = join(dir, "settings.json");
      expect(readPause(file)).toBe(false);
      writeFileSync(file, JSON.stringify({ app: { agents: { pause: true } } }));
      expect(readPause(file)).toBe(true);
      writeFileSync(file, JSON.stringify({ app: { agents: { pause: false } } }));
      expect(readPause(file)).toBe(false);
      writeFileSync(file, "{pas du json");
      expect(readPause(file)).toBe(false);
    });
    it("appSettingsFile finds settings.json from the command's folder like the app does", () => {
      const repo = realpathSync(mkdtempSync(join(tmpdir(), "sage-root-")));
      expect(appSettingsFile(join(repo, "app", "dist", "bin"), {})).toBe(join(repo, "settings.json"));
      mkdirSync(join(repo, "pkg", "dist", "bin"), { recursive: true });
      writeFileSync(join(repo, "pkg", "sage-root.json"), JSON.stringify({ root: "/Users/u/sage" }));
      expect(appSettingsFile(join(repo, "pkg", "dist", "bin"), {})).toBe("/Users/u/sage/settings.json");
      expect(appSettingsFile(join(repo, "pkg", "dist", "bin"), { SAGE_ROOT: "/r" })).toBe("/r/settings.json");
    });
    it("appSettingsFile, in a public app, uses the folder picked at first launch", () => {
      const base = realpathSync(mkdtempSync(join(tmpdir(), "sage-root-")));
      const clone = join(base, "Great-Sage");
      mkdirSync(join(clone, "voice"), { recursive: true });
      writeFileSync(join(clone, "settings.json"), "{}");
      const picked = join(base, "project-root.json");
      writeFileSync(picked, JSON.stringify({ root: clone }));
      const bin = join(base, "Grand Sage.app", "Contents", "Resources", "app", "dist", "bin");
      expect(appSettingsFile(bin, {}, picked)).toBe(join(clone, "settings.json"));
    });
  });

  describe("fix round 2", () => {
    it("gitEnv disables lazy fetch even when the inherited environment enables it", () => {
      expect(gitEnv({ PATH: "/usr/bin", GIT_DIR: "/unrelated/.git", GIT_NO_LAZY_FETCH: "0", git_no_lazy_fetch: "0" })).toEqual({
        PATH: "/usr/bin", GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1",
      });
    });
    const repos = () => {
      const a = realpathSync(mkdtempSync(join(tmpdir(), "sage-gia-")));
      const b = realpathSync(mkdtempSync(join(tmpdir(), "sage-gib-")));
      for (const r of [a, b]) execFileSync("git", ["init", "-q", r]);
      writeFileSync(join(a, ".gitignore"), "gen/\n");
      return { a, b };
    };
    const withEnv = <T>(vars: Record<string, string>, f: () => T): T => {
      const old = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
      Object.assign(process.env, vars);
      try { return f(); } finally { for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
    };
    it("inherited GIT_* variables never point git at another repository", () => {
      const { a, b } = repos();
      expect(withEnv({ GIT_DIR: join(b, ".git"), GIT_WORK_TREE: b, GIT_INDEX_FILE: join(b, ".git", "index") }, () => makeGitIgnored()(a, "gen/x.ts", 800))).toBe(true);
      const calls: Array<{ env?: Record<string, string | undefined> }> = [];
      withEnv({ GIT_DIR: "/x", GIT_CONFIG_GLOBAL: "/y" }, () => makeGitIgnored((_c, _a, o) => { calls.push(o as never); return { status: 1 }; })(a, "src/a.ts", 800));
      for (const o of calls) {
        expect(Object.keys(o.env ?? {}).filter((k) => k.startsWith("GIT_") && k !== "GIT_OPTIONAL_LOCKS" && k !== "GIT_TERMINAL_PROMPT" && k !== "GIT_NO_LAZY_FETCH")).toEqual([]);
        expect(o.env?.GIT_OPTIONAL_LOCKS).toBe("0");
        expect(o.env?.GIT_NO_LAZY_FETCH).toBe("1");
      }
    });
    it("a hostile .git/config (core.fsmonitor) never runs its command", () => {
      const { a } = repos();
      const marker = join(a, "..", `marker-${process.pid}-${Date.now()}`);
      const script = join(a, "fsmon.sh");
      writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 });
      execFileSync("git", ["-C", a, "config", "core.fsmonitor", script]);
      writeFileSync(join(a, "tracked.ts"), "");
      makeGitIgnored()(a, "gen/x.ts", 800);
      makeGitIgnored()(a, "tracked.ts", 800);
      expect(existsSync(marker)).toBe(false);
    });
    it("git missing or broken (no Command Line Tools): one probe per process, every file dropped", () => {
      const calls: string[][] = [];
      const ignored = makeGitIgnored((_c, args) => { calls.push(args); return { status: 1 }; }); // the xcode-select shim exits non-zero
      expect([ignored(PROJ, "a.ts", 800), ignored(PROJ, "b.ts", 800), ignored(PROJ, "c.ts", 800)]).toEqual([true, true, true]);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toContain("--version");
    });
    it("the 2 s deadline counts from the process start: each git call gets min(800 ms, what is left), under 100 ms nothing more is asked", async () => {
      let now = NOW;
      const timeouts: number[] = [];
      const patch = ["*** Begin Patch", ...["a", "b", "c", "d"].map((n) => `*** Add File: src/${n}.ts`), "*** End Patch"].join("\n");
      const input = JSON.stringify({ session_id: "s", cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: { input: patch } });
      const f = fake(input, { now: () => now, deadlineAt: NOW + 1_000,
        ignored: (_p, _r, ms) => { timeouts.push(ms); now += 460; return false; } }); // a slow git: 460 ms each
      await runAgentBeat(["--agent", "codex"], f.d);
      expect(timeouts).toEqual([800, 540]); // 1 000 left, then 540, then 80: under 100 ms, c and d are dropped unasked
      expect(JSON.parse(f.posts[0].body).battements.map((b: Beat) => b.file)).toEqual(["src/a.ts", "src/b.ts"]);
    });
  });

  describe("entry process", () => {
    const out = join(realpathSync(mkdtempSync(join(tmpdir(), "sage-entry-"))), "grand-sage-beat.cjs");
    buildSync({ entryPoints: [fileURLToPath(new URL("../agentBeatEntry.ts", import.meta.url))], bundle: true, platform: "node", format: "cjs", target: "node22", outfile: out, logLevel: "silent" });
    const fakeHome = realpathSync(mkdtempSync(join(tmpdir(), "sage-home-"))); // never the real token or recents file
    chmodSync(fakeHome, 0o700);
    const runEntry = (args: string[], input: string | null) => new Promise<{ code: number | null; ms: number; stdout: string; stderr: string }>((resolve) => {
      const t0 = Date.now();
      const child = spawn(process.execPath, [out, ...args], { env: { PATH: process.env.PATH ?? "", HOME: fakeHome }, stdio: ["pipe", "pipe", "pipe"] });
      let stdout = "", stderr = "";
      child.stdout.on("data", (c: Buffer) => { stdout += c.toString(); });
      child.stderr.on("data", (c: Buffer) => { stderr += c.toString(); });
      child.stdin.on("error", () => {});
      if (input !== null) child.stdin.end(input);
      child.on("close", (code) => resolve({ code, ms: Date.now() - t0, stdout, stderr }));
    });
    it("leaves with 0 and prints nothing when stdin is never closed", async () => {
      const r = await runEntry(["--agent", "claude-code"], null);
      expect(r).toMatchObject({ code: 0, stdout: "", stderr: "" });
      expect(r.ms).toBeLessThan(2_500);
    }, 10_000);
    it("leaves with 0 and prints nothing on hostile input", async () => {
      const hostile = [
        "{pas du json", "null", "[]", '{"__proto__":{"cwd":"/"},"constructor":{"prototype":{}}}',
        JSON.stringify({ session_id: "../../x", cwd: "/", hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: "/etc/passwd" } }),
        JSON.stringify({ session_id: "s", cwd: fakeHome, hook_event_name: "Stop" }),
        "x".repeat(1_100_000),
      ];
      for (const input of hostile) {
        const r = await runEntry(["--agent", "claude-code"], input);
        expect(r, input.slice(0, 40)).toMatchObject({ code: 0, stdout: "", stderr: "" });
      }
      const reserved = await runEntry(["--agent", "vscode"], hostile[4]);
      expect(reserved).toMatchObject({ code: 0, stdout: "", stderr: "" });
    }, 30_000);
  });
});

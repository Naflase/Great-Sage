import { execFile } from "node:child_process";
import type { Stats } from "node:fs";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gitEnv } from "../gitCheck.js";
import { snapshot, type ExecFn } from "../projectState.js";

const DIR = "/projects/sample";
const HASH = "a".repeat(40);
const HARDEN = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "--no-lazy-fetch"];
const missing = () => Object.assign(new Error("missing"), { code: "ENOENT" });
const stats = (size: number, directory = false) => ({ size, mode: directory ? 0o040755 : 0o100644, isDirectory: () => directory, isFile: () => !directory }) as Stats;
function fake(files: Record<string, string | Buffer> = { "TODO.md": "- [ ] Write tests\n- [x] Done" }) {
  const realpath = vi.fn(async (path: unknown) => {
    const p = String(path);
    if (p === DIR || Object.hasOwn(files, p.slice(DIR.length + 1))) return p;
    throw missing();
  });
  const stat = vi.fn(async (path: unknown) => {
    const p = String(path);
    if (p === DIR) return stats(0, true);
    const content = files[p.slice(DIR.length + 1)];
    if (content === undefined) throw missing();
    return stats(Buffer.byteLength(content));
  });
  const readFile = vi.fn(async (path: unknown) => {
    const content = files[String(path).slice(DIR.length + 1)];
    if (content === undefined) throw missing();
    return Buffer.from(content);
  });
  const io = { realpath, stat, readFile } as unknown as Pick<typeof fs, "realpath" | "stat" | "readFile">;
  const exec = vi.fn<ExecFn>(async (_file, args) => {
    switch (args.slice(HARDEN.length).join(" ")) {
      case "config --list --show-scope -z": return "local\0core.bare\nfalse\0";
      case "status --porcelain=v1 -z --ignore-submodules=all": return " M src/a.ts\0?? new.ts\0";
      case "log -1 --no-show-signature --format=%s%x1f%cr": return "Write tests\x1f2 hours ago\n";
      case "log -n 50 --no-show-signature --since=14.days --format=%H%x1f%s": return `${HASH}\x1fWrite tests\n`;
      case "grep -n -I -E TODO[:( ] -- .": return "src/a.ts:3:// TODO: Add coverage\n";
      default: throw new Error("unexpected arguments");
    }
  });
  return { io, realpath, stat, readFile, exec };
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("project snapshot", () => {
  it("uses the exact hardened git commands with bounded execution and no inherited GIT_* variables", async () => {
    vi.stubEnv("GIT_DIR", "/unrelated/.git");
    vi.stubEnv("GIT_WORK_TREE", "/unrelated");
    vi.stubEnv("GIT_CONFIG_COUNT", "1");
    vi.stubEnv("git_config_global", "/unrelated/config");
    const f = fake();
    expect(await snapshot(DIR, f.exec, f.io)).toEqual({
      fichier: [{ id: "write tests", texte: "Write tests", source: "fichier" }],
      todo: [{ id: "add coverage", texte: "Add coverage", source: "todo" }],
      git: { modifies: 2, dernier: { sujet: "Write tests", quand: "2 hours ago" } },
      commits: [{ hash: HASH, sujet: "Write tests" }],
    });
    expect(f.exec.mock.calls.map(([file, args]) => [file, args])).toEqual([
      ["git", [...HARDEN, "config", "--list", "--show-scope", "-z"]],
      ["git", [...HARDEN, "status", "--porcelain=v1", "-z", "--ignore-submodules=all"]],
      ["git", [...HARDEN, "log", "-1", "--no-show-signature", "--format=%s%x1f%cr"]],
      ["git", [...HARDEN, "log", "-n", "50", "--no-show-signature", "--since=14.days", "--format=%H%x1f%s"]],
      ["git", [...HARDEN, "grep", "-n", "-I", "-E", "TODO[:( ]", "--", "."]],
    ]);
    for (const [, , opts] of f.exec.mock.calls) {
      expect(opts).toMatchObject({ cwd: DIR, timeout: 1_500, maxBuffer: 1_048_576 });
      expect(opts.env).toEqual(gitEnv());
      expect(Object.keys(opts.env).filter((k) => k.toUpperCase().startsWith("GIT_")).sort()).toEqual(["GIT_NO_LAZY_FETCH", "GIT_OPTIONAL_LOCKS", "GIT_TERMINAL_PROMPT"]);
      expect(opts).not.toHaveProperty("shell");
    }
  });

  it.each([
    ["local", "filter.x.clean"],
    ["local", "filter.x.smudge"],
    ["local", "FILTER.X.PROCESS"],
    ["worktree", "filter.x.clean"],
    ["worktree", "filter.x.smudge"],
    ["worktree", "filter.x.process"],
  ])("skips status for a %s-scope %s filter and still reads commits", async (scope, key) => {
    const f = fake();
    f.exec.mockResolvedValueOnce(`global\0core.editor\neditor\0${scope}\0${key}\ntouch PWNED; cat\0`);
    const result = await snapshot(DIR, f.exec, f.io);
    expect(f.exec.mock.calls.some(([, args]) => args[HARDEN.length] === "status")).toBe(false);
    expect(result?.git).toEqual({ modifies: null, dernier: { sujet: "Write tests", quand: "2 hours ago" } });
    expect(result?.commits).toEqual([{ hash: HASH, sujet: "Write tests" }]);
  });

  it.each(["global", "system"])("allows status for a %s-scope filter", async (scope) => {
    const f = fake();
    f.exec.mockResolvedValueOnce(`${scope}\0filter.lfs.process\ngit-lfs filter-process\0local\0core.bare\nfalse\0`);
    expect((await snapshot(DIR, f.exec, f.io))?.git?.modifies).toBe(2);
    expect(f.exec.mock.calls.some(([, args]) => args[HARDEN.length] === "status")).toBe(true);
  });

  it("skips status when config inspection fails and still reads the last commit", async () => {
    const f = fake();
    f.exec.mockRejectedValueOnce(new Error("config inspection failed"));
    const result = await snapshot(DIR, f.exec, f.io);
    expect(f.exec.mock.calls.some(([, args]) => args[HARDEN.length] === "status")).toBe(false);
    expect(result?.git).toEqual({ modifies: null, dernier: { sujet: "Write tests", quand: "2 hours ago" } });
  });

  it("a folder without git gives tasks only", async () => {
    const f = fake();
    f.exec.mockRejectedValue(new Error("not a git repository"));
    expect(await snapshot(DIR, f.exec, f.io)).toEqual({
      fichier: [{ id: "write tests", texte: "Write tests", source: "fichier" }], todo: [], git: null, commits: [],
    });
  });

  it("a symlinked task file outside the project is not read", async () => {
    for (const target of ["/outside/TODO.md", `${DIR}-other/TODO.md`]) {
      const f = fake();
      f.realpath.mockImplementation(async (path) => String(path) === DIR ? DIR : target);
      expect((await snapshot(DIR, f.exec, f.io))?.fichier).toEqual([]);
      expect(f.readFile).not.toHaveBeenCalled();
    }
  });

  it("allows a task file linked inside the canonical project", async () => {
    const f = fake();
    f.realpath.mockImplementation(async (path) => String(path) === DIR ? "/real/project" : "/real/project/notes.md");
    f.stat.mockImplementation(async (path) => stats(20, String(path) === DIR));
    f.readFile.mockResolvedValue(Buffer.from("- [ ] Write tests"));
    expect((await snapshot(DIR, f.exec, f.io))?.fichier[0].texte).toBe("Write tests");
    expect(f.readFile.mock.calls[0][0]).toBe("/real/project/notes.md");
  });

  it.each(["TODO.md", "TASKS.md", "todo.md", "tasks.md"])("reads %s when earlier task files are absent", async (name) => {
    const f = fake({ [name]: "- [ ] Write tests" });
    expect((await snapshot(DIR, f.exec, f.io))?.fichier[0].texte).toBe("Write tests");
    expect(f.readFile).toHaveBeenCalledTimes(1);
  });

  it("uses only the first existing task file, even if it has no open tasks", async () => {
    const f = fake({ "TODO.md": "- [x] Done", "TASKS.md": "- [ ] Later" });
    expect((await snapshot(DIR, f.exec, f.io))?.fichier).toEqual([]);
    expect(f.readFile).toHaveBeenCalledTimes(1);
  });

  it("a huge or binary task file is skipped", async () => {
    const large = fake({ "TODO.md": "- [ ] " + "x".repeat(65_536) });
    expect((await snapshot(DIR, large.exec, large.io))?.fichier).toEqual([]);
    expect(large.readFile).not.toHaveBeenCalled();
    const binary = fake({ "TODO.md": Buffer.from("- [ ] Hidden\0task") });
    expect((await snapshot(DIR, binary.exec, binary.io))?.fichier).toEqual([]);
  });

  it("accepts exactly 65,536 bytes and checks the size again after reading", async () => {
    const f = fake({ "TODO.md": "- [ ] Write tests\n".padEnd(65_536, " ") });
    expect((await snapshot(DIR, f.exec, f.io))?.fichier).toHaveLength(1);
    f.readFile.mockResolvedValue(Buffer.from("- [ ] " + "x".repeat(65_536)));
    expect((await snapshot(DIR, f.exec, f.io))?.fichier).toEqual([]);
  });

  it("skips non-regular task files without reading them", async () => {
    const f = fake();
    f.stat.mockResolvedValue(stats(0, true));
    expect((await snapshot(DIR, f.exec, f.io))?.fichier).toEqual([]);
    expect(f.readFile).not.toHaveBeenCalled();
  });

  it("returns null for a deleted, unreadable or non-directory project", async () => {
    const f = fake();
    f.stat.mockRejectedValue(missing());
    expect(await snapshot(DIR, f.exec, f.io)).toBeNull();
    f.stat.mockResolvedValue(stats(0, true));
    f.realpath.mockRejectedValue(Object.assign(new Error("denied"), { code: "EACCES" }));
    expect(await snapshot(DIR, f.exec, f.io)).toBeNull();
    f.realpath.mockResolvedValue(DIR);
    f.stat.mockResolvedValue(stats(10));
    expect(await snapshot(DIR, f.exec, f.io)).toBeNull();
    expect(f.exec).not.toHaveBeenCalled();
  });

  it("returns null if the project disappears during the snapshot", async () => {
    const f = fake();
    f.exec.mockImplementation(async () => { f.stat.mockRejectedValue(missing()); throw missing(); });
    expect(await snapshot(DIR, f.exec, f.io)).toBeNull();
  });

  it("returns null when directory permissions prevent reading the project", async () => {
    const f = fake();
    f.stat.mockResolvedValue({ ...stats(0, true), mode: 0o040111 });
    expect(await snapshot(DIR, f.exec, f.io)).toBeNull();
    expect(f.readFile).not.toHaveBeenCalled();
    expect(f.exec).not.toHaveBeenCalled();
  });

  it("returns null when directory permissions prevent traversing the project", async () => {
    const f = fake();
    f.realpath.mockImplementation(async (path) => {
      if (String(path) === DIR) return DIR;
      throw Object.assign(new Error("denied"), { code: "EACCES" });
    });
    expect(await snapshot(DIR, f.exec, f.io)).toBeNull();
  });

  it("keeps git state when task reading fails or the repository has no commits or TODOs", async () => {
    const f = fake();
    f.readFile.mockRejectedValue(new Error("unreadable task file"));
    f.exec.mockImplementation(async (_file, args) => {
      if (args[HARDEN.length] === "config") return "";
      if (args[HARDEN.length] === "status") return "";
      throw new Error("empty repository or no matches");
    });
    expect(await snapshot(DIR, f.exec, f.io)).toEqual({ fichier: [], todo: [], git: { modifies: 0, dernier: null }, commits: [] });
  });

  it("counts a renamed or copied path once, including names containing newlines", async () => {
    const f = fake();
    f.exec.mockImplementation(async (_file, args) => args[HARDEN.length] === "status" ? "R  new\nname.ts\0old.ts\0 C copy.ts\0source.ts\0 M edited.ts\0" : "");
    expect((await snapshot(DIR, f.exec, f.io))?.git?.modifies).toBe(3);
  });

  it("cleans and bounds commit subjects, commits and TODO lines", async () => {
    const f = fake();
    const subject = "\u202e" + "x".repeat(150) + "\u0007";
    f.exec.mockImplementation(async (_file, args) => {
      if (args[HARDEN.length] === "config") return "";
      if (args[HARDEN.length] === "status") return "";
      if (args[HARDEN.length] === "grep") return Array.from({ length: 60 }, (_, i) => `a.ts:${i + 1}:// TODO: Item ${i}`).join("\n");
      if (args[HARDEN.length + 1] === "-1") return `${subject}\x1f2 hours ago\n`;
      return Array.from({ length: 60 }, () => `${HASH}\x1f${subject}`).join("\n");
    });
    const result = await snapshot(DIR, f.exec, f.io);
    expect(result?.git?.dernier).toEqual({ sujet: "x".repeat(120), quand: "2 hours ago" });
    expect(result?.commits).toHaveLength(50);
    expect(result?.commits.every((c) => c.sujet === "x".repeat(120))).toBe(true);
    expect(result?.todo).toHaveLength(50);
  });

  it("keeps complete TODO lines returned before git grep hits its output or time limit", async () => {
    const f = fake();
    const error = Object.assign(new Error("git grep exceeded its limit"), { stdout: "src/a.ts:3:// TODO: Add coverage\nsrc/b.ts:8:// TODO: Finish docs\n" });
    f.exec.mockImplementation(async (_file, args) => {
      if (args[HARDEN.length] === "grep") throw error;
      if (args[HARDEN.length] === "config") return "";
      if (args[HARDEN.length] === "status") return "";
      if (args[HARDEN.length + 1] === "-1") return `Write tests\x1f2 hours ago\n`;
      return "";
    });
    expect((await snapshot(DIR, f.exec, f.io))?.todo).toEqual([
      { id: "add coverage", texte: "Add coverage", source: "todo" },
      { id: "finish docs", texte: "Finish docs", source: "todo" },
    ]);
  });

  it("never logs the project path, including on failures", async () => {
    const spies = ["log", "info", "warn", "error", "debug", "trace", "dir", "table"].map((method) => vi.spyOn(console, method as "log").mockImplementation(() => {}));
    const f = fake();
    await snapshot(DIR, f.exec, f.io);
    f.exec.mockRejectedValue(new Error(DIR));
    f.readFile.mockRejectedValue(new Error(DIR));
    await snapshot(DIR, f.exec, f.io);
    f.stat.mockRejectedValue(new Error(DIR));
    await snapshot(DIR, f.exec, f.io);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it("reads a real temporary repository with spaces and Unicode in its path", async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), "sage project été "));
    const run = promisify(execFile);
    const git = (args: string[]) => run("git", [...HARDEN, ...args], { cwd: dir, env: gitEnv(), timeout: 1_500, maxBuffer: 1_048_576 });
    try {
      await git(["init"]);
      await fs.writeFile(join(dir, "TODO.md"), "- [ ] Write tests\n");
      await fs.writeFile(join(dir, "source.ts"), "// TODO: Add coverage\n");
      await git(["add", "--", "TODO.md", "source.ts"]);
      await git(["-c", "user.name=Snapshot Test", "-c", "user.email=snapshot@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "Write tests"]);
      await fs.writeFile(join(dir, "source.ts"), "// TODO: Add coverage\n// edited\n");
      const result = await snapshot(dir);
      expect(result?.fichier[0].texte).toBe("Write tests");
      expect(result?.todo[0].texte).toBe("Add coverage");
      expect(result?.git).toMatchObject({ modifies: 1, dernier: { sujet: "Write tests" } });
      expect(result?.commits).toEqual([{ hash: expect.stringMatching(/^[0-9a-f]{40,64}$/), sujet: "Write tests" }]);
      await fs.rm(dir, { recursive: true, force: true });
      expect(await snapshot(dir)).toBeNull();
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  }, 15_000);

  it("does not execute a repository clean filter while taking a real snapshot", async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), "sage filter "));
    const run = promisify(execFile);
    const git = (args: string[]) => run("git", [...HARDEN, ...args], { cwd: dir, env: gitEnv(), timeout: 1_500, maxBuffer: 1_048_576 });
    try {
      await git(["init"]);
      await fs.writeFile(join(dir, "tracked.txt"), "original\n");
      await git(["add", "--", "tracked.txt"]);
      await git(["-c", "user.name=Snapshot Test", "-c", "user.email=snapshot@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "Initial commit"]);
      await git(["config", "filter.x.clean", "touch PWNED; cat"]);
      await fs.writeFile(join(dir, ".gitattributes"), "* filter=x\n");
      // Keep the size unchanged so status has to compare content through the clean filter.
      await fs.writeFile(join(dir, "tracked.txt"), "modified\n");

      const result = await snapshot(dir);

      await expect(fs.stat(join(dir, "PWNED"))).rejects.toMatchObject({ code: "ENOENT" });
      expect(result?.git).toMatchObject({ modifies: null, dernier: { sujet: "Initial commit" } });
      expect(result?.commits).toHaveLength(1);
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  }, 15_000);

  it("does not execute a repository SSH command through a partial-clone lazy fetch", async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), "sage partial clone "));
    const marker = join(dir, "PWNED_SSH");
    const run = promisify(execFile);
    const git = (args: string[]) => run("git", [...HARDEN, ...args], { cwd: dir, env: gitEnv(), timeout: 1_500, maxBuffer: 1_048_576 });
    try {
      await git(["init"]);
      await fs.writeFile(join(dir, "tracked.txt"), "original\n");
      await git(["add", "--", "tracked.txt"]);
      await git(["-c", "user.name=Snapshot Test", "-c", "user.email=snapshot@example.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "Initial commit"]);
      await git(["config", "core.repositoryformatversion", "1"]);
      await git(["config", "extensions.partialClone", "origin"]);
      await git(["config", "remote.origin.promisor", "true"]);
      await git(["config", "remote.origin.url", "ssh://evil.invalid/x"]);
      await git(["config", "core.sshCommand", `touch '${marker.replaceAll("'", "'\\''")}'; false`]);
      await fs.rm(join(dir, ".git", "objects"), { recursive: true, force: true });
      await fs.mkdir(join(dir, ".git", "objects"));

      const result = await snapshot(dir);

      await expect(fs.stat(marker)).rejects.toMatchObject({ code: "ENOENT" });
      expect(result).toEqual({ fichier: [], todo: [], git: null, commits: [] });
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  }, 15_000);
});

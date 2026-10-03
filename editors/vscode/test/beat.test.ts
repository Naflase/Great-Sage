import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BEAT_KEYS } from "../../../app/core/beats.js";
import { editorName, makeBeat } from "../src/beat.js";
import { defaultExec, Git, type Exec } from "../src/git.js";

const o = { now: 1_000, isWrite: false, branch: "main", editor: "vscode" };
const doc = (fsPath: string, scheme = "file", languageId = "typescript") => ({ scheme, fsPath, languageId });

describe("makeBeat", () => {
  it("produit exactement les 7 champs d'un battement", () => {
    const beat = makeBeat(doc("/p/src/a.ts"), "/p", o);
    expect(beat).toEqual({ time: 1_000, project: "/p", file: "src/a.ts", language: "typescript", branch: "main", isWrite: false, editor: "vscode" });
    expect(Object.keys(beat!).sort()).toEqual([...BEAT_KEYS].sort());
  });
  it("refuse un document hors fichier, hors projet ou sans dossier", () => {
    expect(makeBeat(doc("/p/a.ts", "untitled"), "/p", o)).toBeNull();
    expect(makeBeat(doc("/p/a.ts"), undefined, o)).toBeNull();
    expect(makeBeat(doc("/q/x.ts"), "/p", o)).toBeNull();
    expect(makeBeat(doc("/p"), "/p", o)).toBeNull();
    expect(makeBeat(doc("/p/a.ts"), "/", o)).toBeNull();
  });
  it.each(["/p/.env.local", "/p/keys/id_rsa", "/p/certs/a.pem", "/p/.git/config", "/p/config/secrets.json"])(
    "refuse le fichier sensible %s", (fsPath) => {
      expect(makeBeat(doc(fsPath), "/p", o)).toBeNull();
    });
  it("refuse un langage invalide", () => {
    expect(makeBeat(doc("/p/a.ts", "file", "bad language!"), "/p", o)).toBeNull();
  });
});

describe("editorName", () => {
  it.each([["Cursor", "cursor"], ["VSCodium", "vscodium"], ["Visual Studio Code", "vscode"], ["Visual Studio Code - Insiders", "vscode"]])(
    "%s → %s", (app, name) => expect(editorName(app)).toBe(name));
});

describe("Git", () => {
  const make = (code: number, out = "") => {
    const exec = vi.fn<Exec>(async () => ({ code, out }));
    let t = 0;
    const git = new Git(exec, () => t);
    return { exec, git, tick: (ms: number) => { t += ms; } };
  };
  it("check-ignore depuis le dossier du fichier : 0 → ignoré, 1 → non, sans shell", async () => {
    expect(await make(0).git.ignored("/p", "a.ts")).toBe(true);
    expect(await make(1).git.ignored("/p", "a.ts")).toBe(false);
    const { exec, git } = make(1);
    await git.ignored("/p", "src/a b.ts");
    // From the file's own folder: inside a submodule, git then answers for the submodule's repository.
    // Both repositories answer: the project's (from its root) and the file's own (a submodule or a nested clone).
    expect(exec).toHaveBeenCalledWith("git", ["-c", "core.fsmonitor=", "check-ignore", "-q", "--", "src/a b.ts"], "/p");
    expect(exec).toHaveBeenCalledWith("git", ["-c", "core.fsmonitor=", "check-ignore", "-q", "--", "a b.ts"], "/p/src");
  });
  it("ignoré dès qu'un des deux dépôts l'ignore ou échoue", async () => {
    const by = (root: number, own: number) => new Git(vi.fn<Exec>(async (_c, _a, cwd) => ({ code: cwd === "/p" ? root : own, out: "" })), () => 0);
    expect(await by(0, 1).ignored("/p", "src/a.ts")).toBe(true);
    expect(await by(1, 0).ignored("/p", "src/a.ts")).toBe(true);
    expect(await by(1, -1).ignored("/p", "src/a.ts")).toBe(true);
    expect(await by(1, 1).ignored("/p", "src/a.ts")).toBe(false);
    // The project's 128 « in submodule » defers to the submodule's query; any other 128 inside a repo fails closed.
    const sub = (own: number, err: string) => new Git(vi.fn<Exec>(async (_c, args, cwd) => cwd === "/p"
      ? { code: 128, out: "", err: args.includes("rev-parse") ? "" : err } : { code: own, out: "" }), () => 0);
    expect(await sub(1, "fatal: Pathspec 'sub/a.ts' is in submodule 'sub'\n").ignored("/p", "sub/a.ts")).toBe(false);
    expect(await sub(0, "fatal: Pathspec 'sub/a.ts' is in submodule 'sub'\n").ignored("/p", "sub/a.ts")).toBe(true);
    expect(await sub(1, "fatal: detected dubious ownership in repository at '/p'\n").ignored("/p", "sub/a.ts")).toBe(true);
    expect(await sub(1, "fatal: Pathspec 'sub/a.ts' is in submodule 'sub'\n").ignored("/p", "a.ts")).toBe(true);
    // The root already ignores it: no second git.
    const exec = vi.fn<Exec>(async () => ({ code: 0, out: "" }));
    await new Git(exec, () => 0).ignored("/p", "src/a.ts");
    expect(exec).toHaveBeenCalledTimes(1);
  });
  const fatal = (revParse: { code: number; out?: string; err?: string }) => {
    const exec = vi.fn<Exec>(async (_c, args) => args.includes("check-ignore") ? { code: 128, out: "" } : { out: "", ...revParse });
    return { exec, git: new Git(exec, () => 0) };
  };
  it("128 : non ignoré seulement hors de tout dépôt, sinon ignoré (sous-module, propriété douteuse, autre)", async () => {
    const notRepo = fatal({ code: 128, err: "fatal: not a git repository (or any of the parent directories): .git\n" });
    expect(await notRepo.git.ignored("/p", "src/a.ts")).toBe(false);
    expect(notRepo.exec).toHaveBeenCalledWith("git", ["-c", "core.fsmonitor=", "rev-parse", "--is-inside-work-tree"], "/p/src");
    expect(await fatal({ code: 128, err: "fatal: detected dubious ownership in repository at '/p'\n" }).git.ignored("/p", "a.ts")).toBe(true);
    expect(await fatal({ code: 0, out: "true\n" }).git.ignored("/p", "a.ts")).toBe(true);
    expect(await fatal({ code: -1 }).git.ignored("/p", "a.ts")).toBe(true);
    expect(await fatal({ code: 128, err: "fatal: not a git repository: /p/.git/modules/sub\n" }).git.ignored("/p", "a.ts")).toBe(true);
  });
  it("128 : la question « dépôt ? » est gardée par dossier", async () => {
    const { exec, git } = fatal({ code: 128, err: "fatal: not a git repository (or any of the parent directories): .git\n" });
    await git.ignored("/p", "src/a.ts");
    await git.ignored("/p", "src/b.ts");
    // Once for the project root, once for the file's folder.
    expect(exec.mock.calls.filter(([, args]) => args.includes("rev-parse")).map(([, , cwd]) => cwd)).toEqual(["/p", "/p/src"]);
  });
  it("des appels simultanés pour un même fichier ne lancent qu'un git", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const exec = vi.fn<Exec>(async () => { await gate; return { code: 1, out: "" }; });
    const git = new Git(exec, () => 0);
    const all = Promise.all([git.ignored("/p", "a.ts"), git.ignored("/p", "a.ts"), git.ignored("/p", "a.ts")]);
    release();
    expect(await all).toEqual([false, false, false]);
    expect(exec).toHaveBeenCalledTimes(1);
  });
  it("une erreur ou un délai dépassé compte comme ignoré", async () => {
    expect(await make(-1).git.ignored("/p", "a.ts")).toBe(true);
    const git = new Git(async () => { throw new Error("boom"); }, () => 0);
    expect(await git.ignored("/p", "a.ts")).toBe(true);
  });
  it("garde la réponse 5 min", async () => {
    const { exec, git, tick } = make(0);
    await git.ignored("/p", "a.ts");
    tick(299_999);
    await git.ignored("/p", "a.ts");
    expect(exec).toHaveBeenCalledTimes(1);
    tick(1);
    await git.ignored("/p", "a.ts");
    expect(exec).toHaveBeenCalledTimes(2);
  });
  it("branche : nom nettoyé, invalide → null, gardée 60 s", async () => {
    const { exec, git, tick } = make(0, "main\n");
    expect(await git.branch("/p")).toBe("main");
    tick(59_999);
    expect(await git.branch("/p")).toBe("main");
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec).toHaveBeenCalledWith("git", ["-c", "core.fsmonitor=", "rev-parse", "--abbrev-ref", "HEAD"], "/p");
    expect(await make(0, "a b").git.branch("/p")).toBeNull();
    expect(await make(128, "").git.branch("/p")).toBeNull();
    expect(await make(0, "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789").git.branch("/p")).toBeNull();
  });
});

const hasGit = (() => { try { execFileSync("git", ["--version"]); return true; } catch { return false; } })();

/** Runs fn with git isolated from the user's and the system's config. */
async function isolated(fn: () => Promise<void>): Promise<void> {
  const saved = { global: process.env.GIT_CONFIG_GLOBAL, nosystem: process.env.GIT_CONFIG_NOSYSTEM };
  process.env.GIT_CONFIG_GLOBAL = "/dev/null";
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  try {
    await fn();
  } finally {
    for (const [k, v] of [["GIT_CONFIG_GLOBAL", saved.global], ["GIT_CONFIG_NOSYSTEM", saved.nosystem]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
}

describe("git contre de vrais dépôts", () => {
  const id = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];
  it.skipIf(!hasGit)("un fichier ignoré par le .gitignore d'un sous-module est ignoré", async () => {
    const root = mkdtempSync(join(tmpdir(), "gs-submodule-"));
    try {
      await isolated(async () => {
        const lib = join(root, "lib");
        const repo = join(root, "repo");
        mkdirSync(lib);
        mkdirSync(repo);
        execFileSync("git", ["init", "-q"], { cwd: lib });
        writeFileSync(join(lib, ".gitignore"), "secret.log\n");
        execFileSync("git", ["add", ".gitignore"], { cwd: lib });
        execFileSync("git", [...id, "commit", "-q", "-m", "x"], { cwd: lib });
        execFileSync("git", ["init", "-q"], { cwd: repo });
        execFileSync("git", ["-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "sub"], { cwd: repo, stdio: "ignore" });
        writeFileSync(join(repo, "sub", "secret.log"), "x");
        writeFileSync(join(repo, "sub", "kept.ts"), "x");
        const git = new Git(defaultExec, Date.now);
        expect(await git.ignored(repo, "sub/secret.log")).toBe(true);
        expect(await git.ignored(repo, "sub/kept.ts")).toBe(false);
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it.skipIf(!hasGit)("un dépôt imbriqué dans un dossier que le dépôt du projet ignore : ignoré", async () => {
    const root = mkdtempSync(join(tmpdir(), "gs-nested-"));
    try {
      await isolated(async () => {
        execFileSync("git", ["init", "-q"], { cwd: root });
        writeFileSync(join(root, ".gitignore"), "vendor/\n");
        const lib = join(root, "vendor", "lib");
        mkdirSync(lib, { recursive: true });
        // A cloned dependency: its own repository, which ignores nothing.
        execFileSync("git", ["init", "-q"], { cwd: lib });
        writeFileSync(join(lib, "x.ts"), "x");
        writeFileSync(join(root, "a.ts"), "x");
        const git = new Git(defaultExec, Date.now);
        expect(await git.ignored(root, "vendor/lib/x.ts")).toBe(true);
        expect(await git.ignored(root, "a.ts")).toBe(false);
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it.skipIf(!hasGit)("un dossier hors de tout dépôt : non ignoré", async () => {
    const root = mkdtempSync(join(tmpdir(), "gs-plain-"));
    try {
      await isolated(async () => {
        mkdirSync(join(root, "src"));
        writeFileSync(join(root, "src", "a.ts"), "x");
        const git = new Git(defaultExec, Date.now);
        expect(await git.ignored(root, "src/a.ts")).toBe(false);
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("git contre un dépôt hostile", () => {
  it.skipIf(!hasGit)("un core.fsmonitor du dépôt n'est jamais exécuté (arguments -c et variables d'environnement)", async () => {
    const repo = mkdtempSync(join(tmpdir(), "gs-fsmonitor-"));
    // Isolated from the user's and the system's git config.
    const saved = { global: process.env.GIT_CONFIG_GLOBAL, nosystem: process.env.GIT_CONFIG_NOSYSTEM };
    process.env.GIT_CONFIG_GLOBAL = "/dev/null";
    process.env.GIT_CONFIG_NOSYSTEM = "1";
    try {
      const marker = join(repo, "PWNED");
      execFileSync("git", ["init", "-q"], { cwd: repo, env: process.env });
      writeFileSync(join(repo, "a.ts"), "x");
      execFileSync("git", ["add", "a.ts"], { cwd: repo });
      execFileSync("git", ["config", "core.fsmonitor", `touch ${marker}`], { cwd: repo });
      // Through Git (leading -c) and through defaultExec alone (environment override).
      const git = new Git(defaultExec, Date.now);
      expect(await git.ignored(repo, "a.ts")).toBe(false);
      await git.branch(repo);
      await defaultExec("git", ["check-ignore", "-q", "--", "a.ts"], repo);
      expect(existsSync(marker)).toBe(false);
    } finally {
      for (const [k, v] of [["GIT_CONFIG_GLOBAL", saved.global], ["GIT_CONFIG_NOSYSTEM", saved.nosystem]] as const) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

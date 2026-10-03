import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  it("check-ignore : 0 → ignoré, 1 → non, 128 → non, sans shell", async () => {
    expect(await make(0).git.ignored("/p", "a.ts")).toBe(true);
    expect(await make(1).git.ignored("/p", "a.ts")).toBe(false);
    expect(await make(128).git.ignored("/p", "a.ts")).toBe(false);
    const { exec, git } = make(1);
    await git.ignored("/p", "src/a b.ts");
    expect(exec).toHaveBeenCalledWith("git", ["-c", "core.fsmonitor=", "check-ignore", "-q", "--", "src/a b.ts"], "/p");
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

describe("git contre un dépôt hostile", () => {
  const hasGit = (() => { try { execFileSync("git", ["--version"]); return true; } catch { return false; } })();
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

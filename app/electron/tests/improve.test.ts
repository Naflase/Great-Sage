import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeImprover } from "../improve.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo() {
  const root = mkdtempSync(join(tmpdir(), "sage-improve-"));
  const r = join(root, "repo");
  mkdirSync(join(r, "app", "node_modules"), { recursive: true });
  mkdirSync(join(r, "docs"), { recursive: true });
  writeFileSync(join(r, "docs", "ameliorations.md"), "# Améliorations\n- [ ] corriger x\n");
  writeFileSync(join(r, "app", "a.txt"), "1\n");
  writeFileSync(join(r, ".gitignore"), "app/node_modules/\n");
  git(r, "init", "-q", "-b", "main");
  git(r, "-c", "user.email=t@t", "-c", "user.name=t", "add", "-A");
  git(r, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "init");
  writeFileSync(join(r, ".gitignore"), "app/node_modules/\nmaquettes/\n"); // the user's local, uncommitted change
  return { r, base: join(root, "copies") };
}
const ok: Array<[string, string[]]> = [["node", ["-e", "process.exit(0)"]]];
const commitIn = (dir: string, file: string, text: string) => {
  writeFileSync(join(dir, file), text);
  git(dir, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qam", "change");
};

describe("improver", () => {
  it("works in a separate copy, then fast-forwards main, ticks the backlog line and cleans up", async () => {
    const { r, base } = repo();
    const imp = makeImprover({ repo: r, base, checks: ok, sandboxAllow: [] });
    const dir = await imp.prepare("a1");
    expect(dir.startsWith(base)).toBe(true);
    expect(git(dir, "rev-parse", "--abbrev-ref", "HEAD")).toBe("sage/amelioration-a1");
    expect(existsSync(join(dir, "app", "node_modules"))).toBe(true); // linked, not downloaded
    commitIn(dir, "app/a.txt", "2\n");
    expect(await imp.verify(dir)).toEqual({ ok: true, reason: "" });
    expect(await imp.diff(dir)).toContain("app/a.txt");
    expect(await imp.accept(dir, "corriger x")).toEqual({ ok: true, reason: "" });
    expect(readFileSync(join(r, "app", "a.txt"), "utf8")).toBe("2\n");
    expect(readFileSync(join(r, "docs", "ameliorations.md"), "utf8")).toContain("- [x] corriger x");
    expect(readFileSync(join(r, ".gitignore"), "utf8")).toContain("maquettes/"); // the user's change is untouched
    expect(existsSync(dir)).toBe(false);
    expect(git(r, "branch", "--list", "sage/*")).toBe("");
  });

  it("refuses no change, forbidden files and failing checks", async () => {
    const { r, base } = repo();
    const imp = makeImprover({ repo: r, base, checks: ok, sandboxAllow: [] });
    const empty = await imp.prepare("b1");
    expect((await imp.verify(empty)).ok).toBe(false);
    await imp.discard(empty);
    const bad = await imp.prepare("b2");
    commitIn(bad, ".gitignore", "x\n");
    expect(await imp.verify(bad)).toEqual({ ok: false, reason: "fichier interdit modifié : .gitignore" });
    await imp.discard(bad);
    const failing = makeImprover({ repo: r, base, checks: [["node", ["-e", "process.exit(1)"]]], sandboxAllow: [] });
    const red = await failing.prepare("b3");
    commitIn(red, "app/a.txt", "3\n");
    expect((await failing.verify(red)).ok).toBe(false);
    await failing.discard(red);
    expect(existsSync(red)).toBe(false);
    expect(readFileSync(join(r, "app", "a.txt"), "utf8")).toBe("1\n");
  });

  it("does not merge when main moved meanwhile", async () => {
    const { r, base } = repo();
    const imp = makeImprover({ repo: r, base, checks: ok, sandboxAllow: [] });
    const dir = await imp.prepare("c1");
    commitIn(dir, "app/a.txt", "2\n");
    commitIn(r, "docs/ameliorations.md", "# Améliorations\n- [ ] corriger x\n- [ ] autre\n");
    const res = await imp.accept(dir, null);
    expect(res.ok).toBe(false);
    expect(readFileSync(join(r, "app", "a.txt"), "utf8")).toBe("1\n");
    await imp.discard(dir);
  });
});

describe("improver review fixes", () => {
  it("refuses sensitive files and dependency changes, like the permission policy", async () => {
    for (const file of [".env", ".claude/settings.json", ".mcp.json", ".husky/pre-commit", ".gitattributes", "app/package.json"]) {
      const { r, base } = repo();
      const imp = makeImprover({ repo: r, base, checks: ok, sandboxAllow: [] });
      const dir = await imp.prepare("s1");
      mkdirSync(join(dir, file, ".."), { recursive: true });
      writeFileSync(join(dir, file), "x\n");
      const v = await imp.verify(dir);
      expect(v.ok, file).toBe(false);
      await imp.discard(dir);
    }
  });

  it("runs the checks in a sandbox: they cannot write outside the copy", async () => {
    const { r, base } = repo();
    const outside = join(r, "pirate.txt");
    const imp = makeImprover({ repo: r, base, sandboxAllow: ["/dev"],
      checks: [["node", ["-e", `require("fs").writeFileSync(${JSON.stringify(outside)}, "x")`]]] });
    const dir = await imp.prepare("s2");
    commitIn(dir, "app/a.txt", "2\n");
    expect((await imp.verify(dir)).ok).toBe(false);
    expect(existsSync(outside)).toBe(false);
    await imp.discard(dir);
  });

  it("merges nothing that changed after the checks", async () => {
    const { r, base } = repo();
    const imp = makeImprover({ repo: r, base, checks: ok, sandboxAllow: [] });
    const dir = await imp.prepare("s3");
    commitIn(dir, "app/a.txt", "2\n");
    expect((await imp.verify(dir)).ok).toBe(true);
    writeFileSync(join(dir, "app", "a.txt"), "changé après les tests\n");
    expect((await imp.accept(dir, "corriger x")).ok).toBe(false);
    expect(readFileSync(join(r, "app", "a.txt"), "utf8")).toBe("1\n");
    await imp.discard(dir);
  });

  it("cleans every leftover copy and branch at start-up", async () => {
    const { r, base } = repo();
    const imp = makeImprover({ repo: r, base, checks: ok, sandboxAllow: [] });
    const a = await imp.prepare("s4");
    await imp.prepare("s5");
    rmSync(a, { recursive: true, force: true }); // a copy already gone
    await imp.cleanupAll();
    expect(git(r, "branch", "--list", "sage/*")).toBe("");
    expect(git(r, "worktree", "list").split("\n")).toHaveLength(1);
  });
});

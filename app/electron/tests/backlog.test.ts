import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { appendBacklog, writeBacklogLine } from "../backlog.js";
import { makeImprover } from "../improve.js";

const dirs: string[] = [];
const fresh = () => { const d = mkdtempSync(join(tmpdir(), "sage-backlog-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const ID = ["-c", "user.email=t@t", "-c", "user.name=t"];

/** A repository on main with a committed backlog and the app's ignored node_modules. */
function repo(branch = "main") {
  const root = fresh();
  const r = join(root, "repo");
  mkdirSync(join(r, "app", "node_modules"), { recursive: true });
  mkdirSync(join(r, "docs"), { recursive: true });
  writeFileSync(join(r, "docs", "ameliorations.md"), "# Améliorations\n- [ ] corriger x\n");
  writeFileSync(join(r, "app", "a.txt"), "1\n");
  writeFileSync(join(r, ".gitignore"), "app/node_modules/\n");
  git(r, "init", "-q", "-b", branch);
  git(r, ...ID, "add", "-A");
  git(r, ...ID, "commit", "-q", "-m", "init");
  return { r, base: join(root, "copies") };
}
const md = (r: string) => readFileSync(join(r, "docs", "ameliorations.md"), "utf8");

describe("writeBacklogLine", () => {
  it("appends « - [ ] texte » on its own line, even without a final newline, and leaves no temp file", () => {
    const dir = fresh();
    const file = join(dir, "ameliorations.md");
    writeFileSync(file, "# Améliorations\n- [ ] a");
    writeBacklogLine(file, "corriger la voix");
    expect(readFileSync(file, "utf8")).toBe("# Améliorations\n- [ ] a\n- [ ] corriger la voix\n");
    expect(readdirSync(dir)).toEqual(["ameliorations.md"]);
  });
  it("creates the file when missing and cleans the text again", () => {
    const dir = fresh();
    const file = join(dir, "ameliorations.md");
    writeBacklogLine(file, "  une\n[ligne]\u0007  ");
    expect(readFileSync(file, "utf8")).toBe("- [ ] une ligne\n");
  });
  it("a temp file left by a crashed earlier write does not block the next one, and is never followed", () => {
    const dir = fresh();
    const file = join(dir, "ameliorations.md");
    writeFileSync(file, "# A\n");
    writeFileSync(`${file}.${process.pid}.tmp`, "reste d'un plantage");
    writeBacklogLine(file, "corriger la voix");
    expect(readFileSync(file, "utf8")).toBe("# A\n- [ ] corriger la voix\n");
    expect(readFileSync(`${file}.${process.pid}.tmp`, "utf8")).toBe("reste d'un plantage");
  });
  it("refuses a file that is a symbolic link: the link and its target are left as they are", () => {
    const dir = fresh();
    const target = join(dir, "ailleurs.md");
    writeFileSync(target, "# ailleurs\n");
    const file = join(dir, "ameliorations.md");
    symlinkSync(target, file);
    expect(() => writeBacklogLine(file, "corriger la voix")).toThrow();
    expect(lstatSync(file).isSymbolicLink()).toBe(true);
    expect(readFileSync(target, "utf8")).toBe("# ailleurs\n");
    expect(readdirSync(dir).sort()).toEqual(["ailleurs.md", "ameliorations.md"]);
  });
  it("refuses a text that would not survive the cleaning", () => {
    const dir = fresh();
    const file = join(dir, "ameliorations.md");
    expect(() => writeBacklogLine(file, "[]")).toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("appendBacklog (I-1: the line is committed on main, alone)", () => {
  it("a clean append commits only docs/ameliorations.md, with the app's identity, and leaves the tree clean", async () => {
    const { r } = repo();
    writeFileSync(join(r, "app", "a.txt"), "user's own change\n"); // never swept into the commit
    git(r, "add", "app/a.txt"); // even staged
    expect(await appendBacklog(r, "corriger la voix")).toEqual({ ok: true, reason: "" });
    expect(md(r)).toBe("# Améliorations\n- [ ] corriger x\n- [ ] corriger la voix\n");
    expect(git(r, "show", "--name-only", "--format=%an", "HEAD")).toBe("Grand Sage\n\ndocs/ameliorations.md");
    expect(git(r, "status", "--porcelain", "--", "docs/ameliorations.md")).toBe("");
    expect(git(r, "diff", "--cached", "--name-only")).toBe("app/a.txt"); // the user's staging is kept
  });

  it("refuses, writes nothing, when docs/ameliorations.md already has uncommitted changes", async () => {
    const { r } = repo();
    writeFileSync(join(r, "docs", "ameliorations.md"), "# Améliorations\n- [ ] corriger x\n- [ ] à moi\n");
    const before = git(r, "rev-parse", "HEAD");
    const res = await appendBacklog(r, "corriger la voix");
    expect(res.ok).toBe(false);
    expect(res.reason).not.toBe("");
    expect(md(r)).toBe("# Améliorations\n- [ ] corriger x\n- [ ] à moi\n");
    expect(git(r, "rev-parse", "HEAD")).toBe(before);
  });

  it("refuses when the folder is not a git repository", async () => {
    const dir = fresh();
    mkdirSync(join(dir, "docs"));
    writeFileSync(join(dir, "docs", "ameliorations.md"), "# A\n");
    expect((await appendBacklog(dir, "corriger la voix")).ok).toBe(false);
    expect(readFileSync(join(dir, "docs", "ameliorations.md"), "utf8")).toBe("# A\n");
  });

  it("refuses on another branch and on a detached HEAD", async () => {
    const other = repo("travail").r;
    expect((await appendBacklog(other, "corriger la voix")).ok).toBe(false);
    expect(md(other)).toBe("# Améliorations\n- [ ] corriger x\n");
    const { r } = repo();
    git(r, "checkout", "-q", "--detach");
    expect((await appendBacklog(r, "corriger la voix")).ok).toBe(false);
    expect(md(r)).toBe("# Améliorations\n- [ ] corriger x\n");
  });

  it("refuses a committed docs/ameliorations.md that is a symbolic link, without writing through it", async () => {
    const { r } = repo();
    const outside = join(r, "..", "dehors.md");
    writeFileSync(outside, "# dehors\n");
    rmSync(join(r, "docs", "ameliorations.md"));
    symlinkSync(outside, join(r, "docs", "ameliorations.md"));
    git(r, ...ID, "add", "-A");
    git(r, ...ID, "commit", "-q", "-m", "link");
    const before = git(r, "rev-parse", "HEAD");
    const res = await appendBacklog(r, "corriger la voix");
    expect(res.ok).toBe(false);
    expect(res.reason).not.toBe("");
    expect(readFileSync(outside, "utf8")).toBe("# dehors\n");
    expect(lstatSync(join(r, "docs", "ameliorations.md")).isSymbolicLink()).toBe(true);
    expect(git(r, "rev-parse", "HEAD")).toBe(before);
  });

  it("never throws when docs/ameliorations.md is a directory", async () => {
    const { r } = repo();
    rmSync(join(r, "docs", "ameliorations.md"));
    mkdirSync(join(r, "docs", "ameliorations.md"));
    writeFileSync(join(r, "docs", "ameliorations.md", "x"), "x\n");
    git(r, ...ID, "add", "-A");
    git(r, ...ID, "commit", "-q", "-m", "dir");
    const res = await appendBacklog(r, "corriger la voix");
    expect(res.ok).toBe(false);
    expect(res.reason).not.toBe("");
  });

  it("refuses when docs/ is a symbolic link out of the repository", async () => {
    const { r } = repo();
    const outside = join(r, "..", "docs-dehors");
    mkdirSync(outside);
    writeFileSync(join(outside, "ameliorations.md"), "# dehors\n");
    rmSync(join(r, "docs"), { recursive: true });
    symlinkSync(outside, join(r, "docs"));
    git(r, ...ID, "add", "-A");
    git(r, ...ID, "commit", "-q", "-m", "link");
    expect((await appendBacklog(r, "corriger la voix")).ok).toBe(false);
    expect(readFileSync(join(outside, "ameliorations.md"), "utf8")).toBe("# dehors\n");
  });

  it("two appends fired at once both land, each in its own commit", async () => {
    const { r } = repo();
    const before = Number(git(r, "rev-list", "--count", "HEAD"));
    const [a, b] = await Promise.all([appendBacklog(r, "ligne a"), appendBacklog(r, "ligne b")]);
    expect(a).toEqual({ ok: true, reason: "" });
    expect(b).toEqual({ ok: true, reason: "" });
    expect(md(r)).toBe("# Améliorations\n- [ ] corriger x\n- [ ] ligne a\n- [ ] ligne b\n");
    expect(Number(git(r, "rev-list", "--count", "HEAD"))).toBe(before + 2);
    expect(git(r, "status", "--porcelain", "--", "docs/ameliorations.md")).toBe("");
  });

  it("refuses an empty line without touching anything", async () => {
    const { r } = repo();
    expect((await appendBacklog(r, "[]")).ok).toBe(false);
    expect(md(r)).toBe("# Améliorations\n- [ ] corriger x\n");
  });

  it("an improvement after an append still merges, and the appended line reaches the copy", async () => {
    const { r, base } = repo();
    expect((await appendBacklog(r, "nouvelle ligne")).ok).toBe(true);
    const imp = makeImprover({ repo: r, base, checks: [["node", ["-e", "process.exit(0)"]]], sandboxAllow: [] });
    const dir = await imp.prepare("d1");
    expect(readFileSync(join(dir, "docs", "ameliorations.md"), "utf8")).toContain("- [ ] nouvelle ligne");
    writeFileSync(join(dir, "app", "a.txt"), "2\n");
    git(dir, ...ID, "commit", "-qam", "change");
    expect((await imp.verify(dir)).ok).toBe(true);
    expect(await imp.accept(dir, "corriger x")).toEqual({ ok: true, reason: "" });
    expect(readFileSync(join(r, "app", "a.txt"), "utf8")).toBe("2\n");
    expect(md(r)).toBe("# Améliorations\n- [x] corriger x\n- [ ] nouvelle ligne\n");
  });
});

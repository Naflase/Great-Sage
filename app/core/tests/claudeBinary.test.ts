import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { claudeCandidates, findClaude, isExecutableFile } from "../claudeBinary.js";

describe("claudeCandidates", () => {
  it("lists the usual install paths first, then each PATH folder, without duplicates", () => {
    expect(claudeCandidates("/Users/u", "/usr/bin:/opt/homebrew/bin::/Users/u/n/bin")).toEqual([
      "/Users/u/.local/bin/claude",
      "/opt/homebrew/bin/claude",
      "/usr/local/bin/claude",
      "/Users/u/.claude/local/claude",
      "/usr/bin/claude",
      "/Users/u/n/bin/claude",
    ]);
  });
  it("ignores relative PATH entries (never a binary from the current folder)", () => {
    expect(claudeCandidates("/h", ".:bin:/x")).toEqual([
      "/h/.local/bin/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude", "/h/.claude/local/claude", "/x/claude",
    ]);
  });
  it("works without PATH", () => {
    expect(claudeCandidates("/h", undefined)).toHaveLength(4);
  });
});

describe("findClaude", () => {
  it("returns the first executable candidate", () => {
    const ok = new Set(["/usr/local/bin/claude", "/h/.claude/local/claude"]);
    expect(findClaude({ home: "/h", path: "", isExecutable: (p) => ok.has(p) })).toBe("/usr/local/bin/claude");
  });
  it("prefers ~/.local/bin (the native installer) over Homebrew", () => {
    expect(findClaude({ home: "/h", path: "", isExecutable: () => true })).toBe("/h/.local/bin/claude");
  });
  it("finds it on PATH when no usual path has it", () => {
    expect(findClaude({ home: "/h", path: "/a:/b", isExecutable: (p) => p === "/b/claude" })).toBe("/b/claude");
  });
  it("returns null when Claude Code is not installed", () => {
    expect(findClaude({ home: "/h", path: "/a", isExecutable: () => false })).toBeNull();
  });
  it("treats a failing check as not found", () => {
    expect(findClaude({ home: "/h", path: "/a", isExecutable: () => { throw new Error("EACCES"); } })).toBeNull();
  });
});

describe("isExecutableFile", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const tmp = () => {
    const d = mkdtempSync(join(tmpdir(), "sage-claude-bin-"));
    dirs.push(d);
    return d;
  };

  it("accepts an executable file, also through a symlink (the native installer links ~/.local/bin/claude)", () => {
    const d = tmp();
    const real = join(d, "claude-2.1");
    writeFileSync(real, "#!/bin/sh\n");
    chmodSync(real, 0o755);
    symlinkSync(real, join(d, "claude"));
    expect(isExecutableFile(real)).toBe(true);
    expect(isExecutableFile(join(d, "claude"))).toBe(true);
  });
  it("refuses a non-executable file, a folder, a missing path and a dangling link", () => {
    const d = tmp();
    writeFileSync(join(d, "plain"), "");
    chmodSync(join(d, "plain"), 0o644);
    mkdirSync(join(d, "folder"));
    symlinkSync(join(d, "gone"), join(d, "dangling"));
    for (const p of ["plain", "folder", "missing", "dangling"]) expect(isExecutableFile(join(d, p))).toBe(false);
  });
});

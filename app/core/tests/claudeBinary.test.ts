import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { claudeCandidates, findClaude, isExecutableFile } from "../claudeBinary.js";

describe("claudeCandidates", () => {
  it("lists the usual install paths first, then each PATH folder, without duplicates", () => {
    expect(claudeCandidates("/Users/u", "/usr/bin:/opt/homebrew/bin::/Users/u/n/bin", "darwin")).toEqual([
      "/Users/u/.local/bin/claude",
      "/opt/homebrew/bin/claude",
      "/usr/local/bin/claude",
      "/Users/u/.claude/local/claude",
      "/usr/bin/claude",
      "/Users/u/n/bin/claude",
    ]);
  });
  it("ignores relative PATH entries (never a binary from the current folder)", () => {
    expect(claudeCandidates("/h", ".:bin:/x", "darwin")).toEqual([
      "/h/.local/bin/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude", "/h/.claude/local/claude", "/x/claude",
    ]);
  });
  it("works without PATH", () => {
    expect(claudeCandidates("/h", undefined, "darwin")).toHaveLength(4);
  });
  it("uses Windows executable names and separators", () => {
    expect(claudeCandidates("C:\\Users\\u", "C:\\Tools;relative", "win32")).toEqual([
      "C:\\Users\\u\\.local\\bin\\claude.exe",
      "C:\\Tools\\claude.exe",
    ]);
  });
});

describe("findClaude", () => {
  it("returns the first executable candidate", () => {
    const ok = new Set(["/usr/local/bin/claude", "/h/.claude/local/claude"]);
    expect(findClaude({ home: "/h", path: "", platform: "darwin", isExecutable: (p) => ok.has(p) })).toBe("/usr/local/bin/claude");
  });
  it("prefers ~/.local/bin (the native installer) over Homebrew", () => {
    expect(findClaude({ home: "/h", path: "", platform: "darwin", isExecutable: () => true })).toBe("/h/.local/bin/claude");
  });
  it("finds it on PATH when no usual path has it", () => {
    expect(findClaude({ home: "/h", path: "/a:/b", platform: "darwin", isExecutable: (p) => p === "/b/claude" })).toBe("/b/claude");
  });
  it("returns null when Claude Code is not installed", () => {
    expect(findClaude({ home: "/h", path: "/a", platform: "darwin", isExecutable: () => false })).toBeNull();
  });
  it("treats a failing check as not found", () => {
    expect(findClaude({ home: "/h", path: "/a", platform: "darwin", isExecutable: () => { throw new Error("EACCES"); } })).toBeNull();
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

  it.skipIf(process.platform === "win32")("accepts an executable file, also through a symlink (the native installer links ~/.local/bin/claude)", () => {
    const d = tmp();
    const real = join(d, "claude-2.1");
    writeFileSync(real, "#!/bin/sh\n");
    chmodSync(real, 0o755);
    symlinkSync(real, join(d, "claude"));
    expect(isExecutableFile(real, "darwin")).toBe(true);
    expect(isExecutableFile(join(d, "claude"), "darwin")).toBe(true);
  });
  it.skipIf(process.platform === "win32")("refuses a non-executable file, a folder, a missing path and a dangling link", () => {
    const d = tmp();
    writeFileSync(join(d, "plain"), "");
    chmodSync(join(d, "plain"), 0o644);
    mkdirSync(join(d, "folder"));
    symlinkSync(join(d, "gone"), join(d, "dangling"));
    for (const p of ["plain", "folder", "missing", "dangling"]) expect(isExecutableFile(join(d, p), "darwin")).toBe(false);
  });
  it("accepts only .exe candidates on Windows", () => {
    const d = tmp();
    const executable = join(d, "claude.exe");
    writeFileSync(executable, "");
    writeFileSync(join(d, "claude"), "");
    expect(isExecutableFile(executable, "win32")).toBe(true);
    expect(isExecutableFile(join(d, "claude"), "win32")).toBe(false);
  });
});

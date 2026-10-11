import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { shimsDir, taskEnv } from "../task.js";

const SHIM_GREP = join(dirname(fileURLToPath(import.meta.url)), "..", "shims", "grep");
let dir: string;

const grep = (args: string[], input?: string) =>
  spawnSync(SHIM_GREP, args, { cwd: dir, encoding: "utf8", input, env: { ...process.env, PATH: `${dirname(SHIM_GREP)}:${process.env.PATH}` } });

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "shim-"));
  mkdirSync(join(dir, "data"));
  mkdirSync(join(dir, "node_modules/x"), { recursive: true });
  writeFileSync(join(dir, "data/onboarding.json"), '{"name":"secret-needle"}');
  writeFileSync(join(dir, "data/onboarding.json.corrompu-1"), "secret-needle");
  writeFileSync(join(dir, "data/onboarding.json.bak"), "secret-needle");
  writeFileSync(join(dir, "node_modules/x/i.js"), "secret-needle");
  writeFileSync(join(dir, "ok.txt"), "secret-needle here\n-dash pattern\nhello big world\n");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("grep shim", () => {
  it("is executable", () => {
    expect(() => execFileSync(SHIM_GREP, ["-q", "x"], { input: "x" })).not.toThrow();
  });

  for (const flag of ["-r", "-R", "--recursive", "-rn", "-inr"]) {
    it(`skips private files and node_modules under ${flag}`, () => {
      const r = grep([flag, "secret-needle", "."]);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("ok.txt");
      expect(r.stdout).not.toContain("onboarding.json");
      expect(r.stdout).not.toContain("corrompu");
      expect(r.stdout).not.toContain("node_modules");
    });
  }

  it("still reads an explicitly named file without -r", () => {
    const r = grep(["secret-needle", "data/onboarding.json"]);
    expect(r.status).toBe(0);
  });

  it("passes stdin through and keeps exit codes", () => {
    expect(grep(["b"], "a\nb\n").stdout).toBe("b\n");
    expect(grep(["zzz"], "a\nb\n").status).toBe(1);
    expect(grep(["-r", "zzz-none", "."]).status).toBe(1);
  });

  it("handles a pattern with spaces and a leading dash after --", () => {
    expect(grep(["-r", "big world", "."]).stdout).toContain("ok.txt");
    const r = grep(["-r", "--", "-dash pattern", "."]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("ok.txt");
  });

  it("does not loop when its own directory heads PATH", () => {
    const r = spawnSync("grep", ["-r", "hello", "."], { cwd: dir, encoding: "utf8", timeout: 5000, env: { ...process.env, PATH: `${dirname(SHIM_GREP)}:/usr/bin:/bin` } });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("ok.txt");
  });
});

describe("task environment", () => {
  it("puts the shims directory first in PATH", () => {
    const env = taskEnv({ PATH: "/usr/bin:/bin", HOME: "/h" });
    expect(env.PATH).toBe(`${shimsDir}:/usr/bin:/bin`);
    expect(env.HOME).toBe("/h");
    expect(shimsDir.endsWith("shims")).toBe(true);
  });
});

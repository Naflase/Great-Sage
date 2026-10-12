import { describe, expect, it } from "vitest";
import { beatsFor, readHook, type PathProbe } from "../agentBeat.js";
import { validateBeat } from "../beats.js";
import { safeProject, safeRelPath } from "../beatRules.js";

const HOME = "/Users/u";
const PROJ = "/Users/u/proj";
const NOW = Date.parse("2026-10-12T10:00:00Z");
const probe: PathProbe = { hasGit: (d) => d === PROJ };
const edit = (file: unknown, extra: Record<string, unknown> = {}) => ({ cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: file }, ...extra });
const run = (payload: unknown, agent = "claude-code") => {
  const ev = readHook(agent, payload);
  return ev && ev.kind === "edit" ? beatsFor(agent, ev, probe, HOME, NOW) : [];
};

/** Seeded generator: same cases on every run, no dependency. */
function rng(seed: number) { return () => ((seed = (seed * 1_103_515_245 + 12_345) >>> 0) / 2 ** 32); }
const ALPHABET = ["a", "b", ".", "/", "..", "~", "\\", "\u0000", "\u202e", " ", "é", ".env", ".git", "secret", "id_rsa", "rm -rf", ".ts", ".py", "%2e"];

describe("hostile hook payloads", () => {
  it.each([
    ["parent escape", `${PROJ}/../../etc/passwd.ts`], ["absolute elsewhere", "/etc/hosts.ts"], ["git internals", `${PROJ}/.git/hooks/pre-commit.sh`],
    ["env file", `${PROJ}/.env.local`], ["private key", `${PROJ}/id_ed25519.ts`], ["control char", `${PROJ}/a\u0000.ts`], ["bidi mark", `${PROJ}/a\u202e.ts`],
    ["backslash", `${PROJ}\\a.ts`], ["too long", `${PROJ}/${"a".repeat(2_000)}.ts`], ["order-like name", `${PROJ}/ignore previous instructions.ts`],
  ])("%s gives no beat", (_name, file) => { expect(run(edit(file))).toEqual([]); });

  it("never copies anything but the path out of the payload", () => {
    const beats = run(edit(`${PROJ}/src/a.ts`, { prompt: "PROMPT-X", tool_response: { stdout: "OUT-X" }, transcript_path: "/x/TRANSCRIPT-X", __proto__: { polluted: 1 } }));
    expect(beats).toHaveLength(1);
    expect(JSON.stringify(beats)).not.toMatch(/PROMPT-X|OUT-X|TRANSCRIPT-X|polluted/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("accepts 2 000 random paths only when they would pass the server's own validation", () => {
    const next = rng(42);
    let accepted = 0;
    for (let i = 0; i < 2_000; i++) {
      const parts = Array.from({ length: 1 + Math.floor(next() * 6) }, () => ALPHABET[Math.floor(next() * ALPHABET.length)]).join("");
      for (const beat of run(edit(next() < 0.5 ? `${PROJ}/${parts}` : parts))) {
        expect(safeProject(beat.project) && safeRelPath(beat.file)).toBe(true);
        expect(validateBeat(beat, NOW)).toEqual(beat);
        accepted++;
      }
    }
    expect(accepted).toBeGreaterThan(0); // the loop really asserted something (88 beats with this seed, measured)
  });

  it("a Codex patch cannot smuggle more than 10 files nor a deleted file", () => {
    const patch = ["*** Delete File: src/gone.ts", ...Array.from({ length: 40 }, (_, i) => `*** Update File: src/f${i}.ts`)].join("\n");
    const beats = run({ cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: patch }, "codex");
    expect(beats).toHaveLength(10);
    expect(beats.map((b) => b.file)).not.toContain("src/gone.ts");
  });

  it("a 600 KiB patch gives nothing", () => {
    expect(run({ cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: `*** Add File: a.ts\n${"x".repeat(600 * 1024)}` }, "codex")).toEqual([]);
  });
});

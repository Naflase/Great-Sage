import { describe, expect, it } from "vitest";
import { agentName, beatsFor, locate, patchFiles, readHook, stopBeat, type PathProbe } from "../agentBeat.js";

const HOME = "/Users/u";
const PROJ = "/Users/u/proj";
const NOW = Date.parse("2026-10-12T10:00:00Z");
const probe = (...roots: string[]): PathProbe => ({ hasGit: (dir) => roots.includes(dir) });
const claude = (over: Record<string, unknown> = {}) => ({ session_id: "s1", cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "Edit",
  tool_input: { file_path: `${PROJ}/src/a.ts`, old_string: "SECRET", new_string: "x" }, tool_response: { content: "SECRET" }, ...over });

describe("agentName", () => {
  it("accepts known and generic names, refuses human editors and malformed names", () => {
    expect(["claude-code", "codex", "mon-agent"].map(agentName)).toEqual(["claude-code", "codex", "mon-agent"]);
    for (const n of [undefined, "vscode", "cursor", "fichiers", "Claude", "a b", "x".repeat(21), ""]) expect(agentName(n)).toBeNull();
  });
});

describe("readHook", () => {
  it("reads a Claude Code edit and nothing else", () => {
    expect(readHook("claude-code", claude())).toEqual({ kind: "edit", cwd: PROJ, session: "s1", files: [`${PROJ}/src/a.ts`] });
    expect(readHook("claude-code", claude({ tool_name: "NotebookEdit", tool_input: { notebook_path: `${PROJ}/n.ipynb` } }))!.kind).toBe("edit");
  });
  it("ignores other tools, other events, relative cwd and odd shapes", () => {
    for (const p of [claude({ tool_name: "Bash" }), claude({ hook_event_name: "PreToolUse" }), claude({ cwd: "proj" }), claude({ tool_input: { file_path: ["x"] } }),
      claude({ tool_input: null }), null, "x", [claude()]]) expect(readHook("claude-code", p)).toBeNull();
  });
  it("reads Stop with its session", () => {
    expect(readHook("claude-code", { session_id: "s1", cwd: PROJ, hook_event_name: "Stop", stop_hook_active: false })).toEqual({ kind: "stop", cwd: PROJ, session: "s1" });
  });
  it("reads a Codex apply_patch in its known shapes", () => {
    const patch = "*** Begin Patch\n*** Update File: src/a.ts\n@@\n-x\n+y\n*** Delete File: old.ts\n*** Add File: src/b.ts\n+z\n*** End Patch";
    for (const tool_input of [patch, { input: patch }, { patch }, { command: ["apply_patch", patch] }]) {
      expect(readHook("codex", { cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input })).toEqual({ kind: "edit", cwd: PROJ, session: null, files: ["src/a.ts", "src/b.ts"] });
    }
  });
  it("reads the generic shape { cwd, file_path }", () => {
    expect(readHook("mon-agent", { cwd: PROJ, file_path: "src/a.ts" })).toEqual({ kind: "edit", cwd: PROJ, session: null, files: ["src/a.ts"] });
  });
});

describe("patchFiles", () => {
  it("keeps added, updated and moved-to files, at most 10, without duplicates", () => {
    expect(patchFiles("*** Update File: a.ts\n*** Move to: b.ts\n*** Update File: a.ts\n*** Delete File: c.ts")).toEqual(["a.ts", "b.ts"]);
    expect(patchFiles(Array.from({ length: 30 }, (_, i) => `*** Add File: f${i}.ts`).join("\n"))).toHaveLength(10);
  });
});

describe("locate", () => {
  it("finds the closest folder with .git and the relative path", () => {
    expect(locate(`${PROJ}/src/a.ts`, PROJ, probe(PROJ), HOME)).toEqual({ project: PROJ, rel: "src/a.ts" });
    expect(locate("src/a.ts", `${PROJ}/sub`, probe(PROJ), HOME)).toEqual({ project: PROJ, rel: "sub/src/a.ts" });
  });
  it("never takes home as a project, even with a dotfiles repository", () => {
    expect(locate(`${HOME}/notes/a.ts`, HOME, probe(HOME), HOME)).toBeNull();
    expect(locate(`${HOME}/a.ts`, HOME, probe(HOME), HOME)).toBeNull();
  });
  it("home guard ignores case, Unicode form and a trailing slash", () => {
    expect(locate("/users/U/notes/a.ts", "/", probe("/users/U"), HOME)).toBeNull();
    expect(locate(`${HOME}/notes/a.ts`, HOME, probe(HOME), `${HOME}/`)).toBeNull();
    expect(locate(`${HOME}/a.ts`, HOME, probe(HOME), "")).toBeNull();
  });
  it("home guard matches an NFD path against an NFC home", () => {
    const homeNfc = "/Users/rené";
    const homeNfd = "/Users/rené";
    expect(locate(`${homeNfd}/notes/a.ts`, homeNfd, probe(homeNfd), homeNfc)).toBeNull();
  });
  it("refuses paths escaping the project to a folder without .git, protected files and folders without .git", () => {
    expect(locate(`${PROJ}/../other/a.ts`, PROJ, probe(PROJ), HOME)).toBeNull();
    for (const f of [`${PROJ}/.env`, `${PROJ}/.git/config`, `${PROJ}/keys/id_rsa`, `${PROJ}/secret/a.ts`]) expect(locate(f, PROJ, probe(PROJ), HOME)).toBeNull();
    expect(locate("/tmp/x/a.ts", "/tmp/x", probe(), HOME)).toBeNull();
  });
});

describe("beatsFor and stopBeat", () => {
  it("builds agent beats from the path only", () => {
    const ev = readHook("claude-code", claude())!;
    const beats = beatsFor("claude-code", ev as Extract<typeof ev, { kind: "edit" }>, probe(PROJ), HOME, NOW);
    expect(beats).toEqual([{ time: NOW, project: PROJ, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "claude-code", acteur: "agent" }]);
    expect(JSON.stringify(beats)).not.toContain("SECRET");
  });
  it("drops files without a known language", () => {
    expect(beatsFor("codex", { kind: "edit", cwd: PROJ, session: null, files: ["Makefile", "src/a.py"] }, probe(PROJ), HOME, NOW).map((b) => b.file)).toEqual(["src/a.py"]);
  });
  it("Stop repeats the last file of the session within 15 minutes only", () => {
    const r = { project: PROJ, file: "src/a.ts", language: "typescript", at: NOW - 60_000 };
    expect(stopBeat("codex", r, NOW)).toEqual({ time: NOW, project: PROJ, file: "src/a.ts", language: "typescript", branch: null, isWrite: false, editor: "codex", acteur: "agent" });
    expect(stopBeat("codex", { ...r, at: NOW - 15 * 60_000 }, NOW)).toBeNull();
    expect(stopBeat("codex", undefined, NOW)).toBeNull();
  });
});

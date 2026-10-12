import { describe, expect, it } from "vitest";
import { addOurHooks, commandLine, hasOurHooks, lineDiff, removeOurHooks } from "../agentHooks.js";

const RT = "/Applications/Grand Sage.app/Contents/MacOS/Grand Sage";
const SC = "/Applications/Grand Sage.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs";
const CMD = commandLine(RT, SC, "claude-code")!;
const GRAPHIFY = { hooks: { PreToolUse: [{ matcher: "Bash|Grep", hooks: [{ type: "command", command: "graphify hook-guard search", timeout: 10 }] }] }, enabledPlugins: { x: true } };

describe("agent hooks", () => {
  it("builds a quoted command line and refuses unsafe paths or names", () => {
    expect(CMD).toBe(`ELECTRON_RUN_AS_NODE=1 NODE_NO_WARNINGS=1 '${RT}' '${SC}' --agent claude-code --marque grand-sage`);
    expect(commandLine("/a/b'; rm -rf ~; '", SC, "codex")).toBeNull();
    expect(commandLine(RT, "relative/x.cjs", "codex")).toBeNull();
    expect(commandLine(RT, SC, "vscode")).toBeNull();
  });
  it("adds PostToolUse and Stop entries and keeps every other key and hook", () => {
    const r = addOurHooks("claude", JSON.stringify(GRAPHIFY, null, 2), CMD);
    expect(r.ok && r.changed).toBe(true);
    const j = JSON.parse((r as { text: string }).text);
    expect(j.enabledPlugins).toEqual({ x: true });
    expect(j.hooks.PreToolUse).toEqual(GRAPHIFY.hooks.PreToolUse);
    expect(j.hooks.PostToolUse).toEqual([{ matcher: "Edit|Write|MultiEdit|NotebookEdit", hooks: [{ type: "command", command: CMD, timeout: 5 }] }]);
    expect(j.hooks.Stop).toEqual([{ hooks: [{ type: "command", command: CMD, timeout: 5 }] }]);
    expect(hasOurHooks((r as { text: string }).text)).toBe(true);
  });
  it("uses the apply_patch matcher for Codex and creates a missing file", () => {
    const r = addOurHooks("codex", null, CMD);
    expect(JSON.parse((r as { text: string }).text).hooks.PostToolUse[0].matcher).toBe("apply_patch");
  });
  it("is idempotent", () => {
    const once = (addOurHooks("claude", "{}", CMD) as { text: string }).text;
    expect(addOurHooks("claude", once, CMD)).toEqual({ ok: true, text: once, changed: false });
  });
  it("refuses invalid JSON and unexpected shapes", () => {
    expect(addOurHooks("claude", "{ // commentaire\n}", CMD)).toEqual({ ok: false, reason: "json" });
    for (const t of ["[]", '{"hooks":[]}', '{"hooks":{"Stop":{}}}']) expect(addOurHooks("claude", t, CMD)).toEqual({ ok: false, reason: "forme" });
  });
  it("removes only our entries, even inside a group the user merged", () => {
    const added = JSON.parse((addOurHooks("claude", JSON.stringify(GRAPHIFY), CMD) as { text: string }).text);
    added.hooks.Stop[0].hooks.push({ type: "command", command: "say fini" });
    const r = removeOurHooks(JSON.stringify(added));
    const j = JSON.parse((r as { text: string }).text);
    expect(j.hooks.PostToolUse).toBeUndefined();
    expect(j.hooks.Stop).toEqual([{ hooks: [{ type: "command", command: "say fini" }] }]);
    expect(j.hooks.PreToolUse).toEqual(GRAPHIFY.hooks.PreToolUse);
    expect(hasOurHooks((r as { text: string }).text)).toBe(false);
  });
  it("diffs lines with context", () => {
    expect(lineDiff("a\nb\nc\nd\ne\nf", "a\nb\nc\nX\ne\nf", 1)).toBe("…\n  c\n- d\n+ X\n  e\n…");
  });
});

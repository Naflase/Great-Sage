import { describe, expect, it } from "vitest";
import { addOurHooks, commandLine, hasOurHooks, isOurs, lineDiff, removeOurHooks } from "../agentHooks.js";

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

describe("agent hooks (fix round 1)", () => {
  const OLD = commandLine("/Old Place/Grand Sage", "/Old Place/dist/bin/grand-sage-beat.cjs", "claude-code")!;
  const user = (command: string) => ({ type: "command", command });
  const parsed = (r: ReturnType<typeof addOurHooks>) => JSON.parse((r as { text: string }).text);

  it("recognizes only the exact command line it generates", () => {
    expect(isOurs(CMD)).toBe(true);
    expect(isOurs(OLD)).toBe(true);
    expect(isOurs(commandLine(RT, SC, "codex"))).toBe(true);
    for (const c of ["my-logger grand-sage-beat seen --marque grand-sage", "echo grand-sage-beat --marque grand-sage", `${CMD}; rm -rf ~ --marque grand-sage`, `x ${CMD}`, `${CMD}\n`]) expect(isOurs(c)).toBe(false);
    expect(commandLine(RT, "/Applications/x/other.cjs", "codex")).toBeNull();
  });
  it("never removes a lookalike user hook and installs next to it", () => {
    const text = JSON.stringify({ hooks: { Stop: [{ hooks: [user("echo grand-sage-beat --marque grand-sage")] }] } });
    expect(removeOurHooks(text)).toEqual({ ok: true, text, changed: false });
    const j = parsed(addOurHooks("claude", text, CMD));
    expect(j.hooks.Stop).toEqual([{ hooks: [user("echo grand-sage-beat --marque grand-sage")] }, { hooks: [{ ...user(CMD), timeout: 5 }] }]);
    expect(j.hooks.PostToolUse).toHaveLength(1);
  });
  it("refreshes an old path and restores a missing event", () => {
    const old = (addOurHooks("claude", "{}", OLD) as { text: string }).text;
    const r = addOurHooks("claude", old, CMD);
    expect(r.ok && r.changed).toBe(true);
    const j = parsed(r);
    expect(j.hooks.PostToolUse).toEqual([{ matcher: "Edit|Write|MultiEdit|NotebookEdit", hooks: [{ ...user(CMD), timeout: 5 }] }]);
    expect(j.hooks.Stop).toEqual([{ hooks: [{ ...user(CMD), timeout: 5 }] }]);
    const stopOnly = JSON.stringify({ hooks: { Stop: [{ hooks: [{ ...user(CMD), timeout: 5 }] }] } });
    const k = parsed(addOurHooks("claude", stopOnly, CMD));
    expect(k.hooks.PostToolUse).toEqual([{ matcher: "Edit|Write|MultiEdit|NotebookEdit", hooks: [{ ...user(CMD), timeout: 5 }] }]);
    expect(k.hooks.Stop).toEqual([{ hooks: [{ ...user(CMD), timeout: 5 }] }]);
    const wrongMatcher = (addOurHooks("codex", "{}", CMD) as { text: string }).text;
    expect(parsed(addOurHooks("claude", wrongMatcher, CMD)).hooks.PostToolUse[0].matcher).toBe("Edit|Write|MultiEdit|NotebookEdit");
  });
  it("refuses huge, deeply nested or lossy files without throwing", () => {
    expect(addOurHooks("claude", `{"a":"${"x".repeat(1024 * 1024)}"}`, CMD)).toEqual({ ok: false, reason: "taille" });
    expect(addOurHooks("claude", `{"a":${"[".repeat(10_000)}${"]".repeat(10_000)}}`, CMD)).toEqual({ ok: false, reason: "profondeur" });
    expect(removeOurHooks(`{"a":${"[".repeat(10_000)}${"]".repeat(10_000)}}`)).toEqual({ ok: false, reason: "profondeur" });
    expect(addOurHooks("claude", `{"a":${"[".repeat(60)}${"]".repeat(60)}}`, CMD).ok).toBe(true);
    for (const t of ['{"id":9007199254740993}', '{"a":1,"a":2}', '{"a":{"b":1,"\\u0062":2}}', '{"x":1e400}']) expect(addOurHooks("claude", t, CMD)).toEqual({ ok: false, reason: "perte" });
    expect(addOurHooks("claude", '{"a":[{"k":1},{"k":2}],"f":1.5,"n":-3}', CMD).ok).toBe(true);
    const lossyWithOurs = JSON.stringify({ hooks: { Stop: [{ hooks: [user(CMD)] }] } }).replace(/^\{/, '{"id":9007199254740993,');
    expect(removeOurHooks(lossyWithOurs)).toEqual({ ok: false, reason: "perte" });
  });
  it("diffs exactly past the old cap and refuses a diff it cannot compute exactly", () => {
    const before = Array.from({ length: 1001 }, (_, i) => `line ${i}`);
    const after = before.map((l, i) => (i === 500 ? "changed" : l));
    expect(lineDiff(before.join("\n"), after.join("\n"), 1)).toBe("…\n  line 499\n- line 500\n+ changed\n  line 501\n…");
    const big = Array.from({ length: 1500 }, (_, i) => `a${i}`).join("\n");
    const other = Array.from({ length: 1500 }, (_, i) => `b${i}`).join("\n");
    expect(() => lineDiff(big, other)).toThrow(RangeError);
    const wide = JSON.stringify({ hooks: {}, list: Array.from({ length: 1500 }, (_, i) => i) }, null, 4);
    expect(addOurHooks("claude", wide, CMD)).toEqual({ ok: false, reason: "diff" });
  });
  it("keeps an empty event array the user wrote", () => {
    const text = JSON.stringify({ hooks: { PostToolUse: [], Stop: [{ hooks: [user(CMD)] }] } });
    const j = parsed(removeOurHooks(text));
    expect(j.hooks).toEqual({ PostToolUse: [] });
    const withEmptyStop = JSON.stringify({ hooks: { Stop: [], PostToolUse: [{ matcher: "x", hooks: [user(CMD)] }] } });
    expect(parsed(removeOurHooks(withEmptyStop)).hooks).toEqual({ Stop: [] });
  });
});

describe("agent hooks (fix batch)", () => {
  const user = (command: string) => ({ type: "command", command });
  const parsed = (r: ReturnType<typeof addOurHooks>) => JSON.parse((r as { text: string }).text);

  it("refuses an unsafe integer written with a fraction or an exponent", () => {
    for (const t of ['{"id":9007199254740993.0}', '{"id":9007199254740993e0}', '{"id":-9007199254740993.00}', '{"x":1e400}', '{"x":1E400}']) {
      expect(addOurHooks("claude", t, CMD), t).toEqual({ ok: false, reason: "perte" });
    }
    for (const t of ['{"x":1.0}', '{"x":2.5e3}', '{"x":9007199254740991.0}', '{"x":0.1}']) expect(addOurHooks("claude", t, CMD).ok, t).toBe(true);
  });
  it("refreshes an entry of ours with another timeout or type", () => {
    const once = (addOurHooks("claude", "{}", CMD) as { text: string }).text;
    const slow = once.split('"timeout": 5').join('"timeout": 60');
    expect(slow).not.toBe(once);
    const r = addOurHooks("claude", slow, CMD);
    expect(r.ok && r.changed).toBe(true);
    expect(parsed(r).hooks.Stop).toEqual([{ hooks: [{ ...user(CMD), timeout: 5 }] }]);
    expect(parsed(r).hooks.PostToolUse[0].hooks).toEqual([{ ...user(CMD), timeout: 5 }]);
    const typed = once.split('"type": "command"').join('"type": "prompt"');
    const s = addOurHooks("claude", typed, CMD);
    expect(s.ok && s.changed).toBe(true);
    expect(parsed(s).hooks.Stop[0].hooks[0].type).toBe("command");
  });
  it("keeps the position of an event emptied by the refresh", () => {
    const text = JSON.stringify({ hooks: { Stop: [{ hooks: [{ ...user("/old"), timeout: 5 }] }], PreToolUse: [{ hooks: [user("graphify")] }], PostToolUse: [] } })
      .replace('"/old"', JSON.stringify(commandLine("/Old/Grand Sage", "/Old/grand-sage-beat.cjs", "claude-code")));
    expect(Object.keys(parsed(addOurHooks("claude", text, CMD)).hooks)).toEqual(["Stop", "PreToolUse", "PostToolUse"]);
    const proto = '{"hooks":{"__proto__":{"x":1},"Stop":[]}}';
    const j = parsed(addOurHooks("claude", proto, CMD));
    expect(Object.keys(j.hooks)).toEqual(["__proto__", "Stop", "PostToolUse"]);
  });
});

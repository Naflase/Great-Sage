import { describe, expect, it } from "vitest";
import { claudeRuntime, makeClaudeQuery } from "../claudeQuery.js";
import { bundledClaude } from "../../core/claudeBinary.js";
import { setLanguage, t } from "../../core/i18n.js";
import { fakeQuery, resultSuccess } from "./fake-sdk.js";

const drain = async (it: AsyncIterable<unknown>) => {
  const out: unknown[] = [];
  for await (const m of it) out.push(m);
  return out;
};

describe("claudeRuntime", () => {
  it("keeps the SDK's bundled binary when the app ships it (personal build): no user lookup", () => {
    let looked = false;
    expect(claudeRuntime({ bundled: () => "/app/node_modules/x/claude", find: () => { looked = true; return "/u/claude"; } }))
      .toEqual({ kind: "bundled" });
    expect(looked).toBe(false);
  });
  it("uses the user's Claude Code when the binary is not bundled (public build)", () => {
    expect(claudeRuntime({ bundled: () => null, find: () => "/Users/u/.local/bin/claude" }))
      .toEqual({ kind: "path", path: "/Users/u/.local/bin/claude" });
  });
  it("is missing when neither is there", () => {
    expect(claudeRuntime({ bundled: () => null, find: () => null })).toEqual({ kind: "missing" });
  });
});

describe("bundledClaude", () => {
  it("resolves the platform package's binary, or null when it is not installed", () => {
    expect(bundledClaude((id) => `/nm/${id}`, "darwin", "arm64")).toBe("/nm/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude");
    expect(bundledClaude(() => { throw new Error("MODULE_NOT_FOUND"); }, "darwin", "arm64")).toBeNull();
  });
});

describe("makeClaudeQuery", () => {
  const base = () => fakeQuery(async function* () { yield resultSuccess({}); });

  it("passes the call through untouched with the bundled binary", async () => {
    const q = base();
    await drain(makeClaudeQuery(q, () => ({ kind: "bundled" }))({ prompt: "p", options: { maxTurns: 3 } }));
    expect(q.calls).toEqual([{ prompt: "p", options: { maxTurns: 3 } }]);
  });

  it("points the SDK at the user's claude", async () => {
    const q = base();
    await drain(makeClaudeQuery(q, () => ({ kind: "path", path: "/u/claude" }))({ prompt: "p", options: { maxTurns: 3 } }));
    expect(q.calls[0]?.options).toEqual({ maxTurns: 3, pathToClaudeCodeExecutable: "/u/claude" });
    await drain(makeClaudeQuery(q, () => ({ kind: "path", path: "/u/claude" }))({ prompt: "p" }));
    expect(q.calls[1]?.options).toEqual({ pathToClaudeCodeExecutable: "/u/claude" });
  });

  it("keeps an explicit pathToClaudeCodeExecutable", async () => {
    const q = base();
    await drain(makeClaudeQuery(q, () => ({ kind: "path", path: "/u/claude" }))({ prompt: "p", options: { pathToClaudeCodeExecutable: "/x" } }));
    expect(q.calls[0]?.options?.pathToClaudeCodeExecutable).toBe("/x");
  });

  it("without Claude Code, fails on first read with a clear message and never calls the SDK", async () => {
    setLanguage("fr");
    const q = base();
    const run = makeClaudeQuery(q, () => ({ kind: "missing" }));
    const it = run({ prompt: "p" }); // no throw at call time: callers start iterating inside their try
    await expect(drain(it)).rejects.toThrow(t("brain.claude.missing"));
    expect(q.calls).toHaveLength(0);
    expect(t("brain.claude.missing")).toMatch(/Claude Code/);
    expect(t("brain.claude.missing")).toMatch(/Codex/);
    setLanguage("en");
    expect(t("brain.claude.missing")).toMatch(/Claude Code/);
    setLanguage("fr");
  });

  it("looks again at each call (Claude Code installed while the app runs)", async () => {
    const q = base();
    let runtime: { kind: "missing" } | { kind: "path"; path: string } = { kind: "missing" };
    const run = makeClaudeQuery(q, () => runtime);
    await expect(drain(run({ prompt: "a" }))).rejects.toThrow();
    runtime = { kind: "path", path: "/u/claude" };
    await drain(run({ prompt: "b" }));
    expect(q.calls).toHaveLength(1);
  });
});

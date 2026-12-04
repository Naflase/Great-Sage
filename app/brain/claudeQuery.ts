import { query as sdkQuery } from "@anthropic-ai/claude-agent-sdk";
import { homedir } from "node:os";
import { bundledClaude, findClaude } from "../core/claudeBinary.js";
import { t } from "../core/i18n.js";
import type { QueryFn } from "./classify.js";

/**
 * Which Claude Code the Agent SDK starts. The personal build (npm run package) ships the SDK's platform binary and keeps it;
 * the public build (npm run package:public) does not ship it and uses the user's own `claude` (pathToClaudeCodeExecutable).
 */
export type ClaudeRuntime = { kind: "bundled" } | { kind: "path"; path: string } | { kind: "missing" };

export function claudeRuntime(d: { bundled: () => string | null; find: () => string | null }): ClaudeRuntime {
  if (d.bundled()) return { kind: "bundled" };
  const path = d.find();
  return path ? { kind: "path", path } : { kind: "missing" };
}

async function* missing(): AsyncGenerator<never> {
  throw new Error(t("brain.claude.missing"));
}

/** `base` with the runtime decided at each call; without Claude Code, the first read fails with a clear message. */
export function makeClaudeQuery(base: QueryFn, runtime: () => ClaudeRuntime): QueryFn {
  return (params) => {
    const r = runtime();
    if (r.kind === "missing") return missing();
    if (r.kind === "bundled") return base(params);
    return base({ ...params, options: { ...params.options, pathToClaudeCodeExecutable: params.options?.pathToClaudeCodeExecutable ?? r.path } });
  };
}

/** The Agent SDK's query, for every brain call that talks to Claude. */
export const claudeQuery: QueryFn = makeClaudeQuery(sdkQuery,
  () => claudeRuntime({ bundled: () => bundledClaude(), find: () => findClaude({ home: homedir(), path: process.env.PATH }) }));

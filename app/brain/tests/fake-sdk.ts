import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { QueryFn } from "../classify.js";

export interface FakeQuery extends QueryFn {
  calls: Array<{ prompt: string; options?: Options }>;
}

/** Each call runs `script(options, callIndex)`; the script can call options.canUseTool like the SDK would. */
export function fakeQuery(script: (options: Options, call: number) => AsyncGenerator<SDKMessage>): FakeQuery {
  const calls: FakeQuery["calls"] = [];
  const fn = ((params: { prompt: string; options?: Options }) => {
    calls.push(params);
    return script(params.options ?? {}, calls.length - 1);
  }) as unknown as FakeQuery;
  fn.calls = calls;
  return fn;
}

export function assistantToolUse(name: string, input: Record<string, unknown>, parent: string | null = null): SDKMessage {
  return {
    type: "assistant",
    parent_tool_use_id: parent,
    message: { content: [{ type: "tool_use", id: `tu_${name}`, name, input }] },
  } as unknown as SDKMessage;
}

export function resultSuccess(structured: unknown, opts: { cost?: number; text?: string } = {}): SDKMessage {
  return {
    type: "result", subtype: "success", is_error: false, result: opts.text ?? "ok",
    structured_output: structured, total_cost_usd: opts.cost ?? 0.01,
  } as unknown as SDKMessage;
}

export function systemInit(apiKeySource: string, sessionId = "sess-1"): SDKMessage {
  return { type: "system", subtype: "init", apiKeySource, session_id: sessionId, cwd: "/", tools: [] } as unknown as SDKMessage;
}

export function resultError(subtype: string): SDKMessage {
  return { type: "result", subtype, is_error: true, total_cost_usd: 0 } as unknown as SDKMessage;
}

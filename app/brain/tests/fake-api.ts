import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";

export type Call = [tool: string, input: Record<string, unknown>];
export interface ToolResult { text: string; error: boolean }

/**
 * A local stand-in for the Claude API, to drive the real Claude Code binary: turn n asks for the n-th call, then the
 * summary is given. No request leaves the Mac: any other address goes to a closed proxy.
 */
export async function fakeApi(calls: Call[], summary: unknown) {
  const results: ToolResult[] = [];
  const offered = new Set<string>();
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; });
    req.on("end", () => {
      if (!req.url?.startsWith("/v1/messages") || req.url.includes("count_tokens")) return void res.writeHead(404).end("{}");
      const { messages = [], tools = [], stream } = JSON.parse(body) as { messages?: Array<{ content: unknown }>; tools?: Array<{ name: string }>; stream?: boolean };
      for (const tool of tools) offered.add(tool.name);
      const done = messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "tool_result");
      results.splice(0, results.length, ...done.map((b) => ({ error: b.is_error === true,
        text: typeof b.content === "string" ? b.content : (b.content ?? []).map((c: { text?: string }) => c.text ?? "").join("") })));
      const call: Call | null = !tools.length ? null : calls[done.length] ?? ["StructuredOutput", summary as Record<string, unknown>];
      const block = call ? { type: "tool_use", id: `toolu_${done.length}`, name: call[0], input: {} } : { type: "text", text: "" };
      const delta = call ? { type: "input_json_delta", partial_json: JSON.stringify(call[1]) } : { type: "text_delta", text: "ok" };
      const message = { id: `msg_${done.length}`, type: "message", role: "assistant", model: "claude-fake", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
      if (!stream) {
        res.writeHead(200, { "content-type": "application/json" });
        return void res.end(JSON.stringify({ ...message, content: [call ? { ...block, input: call[1] } : { type: "text", text: "ok" }], stop_reason: call ? "tool_use" : "end_turn" }));
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const event of [{ type: "message_start", message }, { type: "content_block_start", index: 0, content_block: block }, { type: "content_block_delta", index: 0, delta },
        { type: "content_block_stop", index: 0 }, { type: "message_delta", delta: { stop_reason: call ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } }, { type: "message_stop" }]) {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
      res.end();
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const home = mkdtempSync(join(tmpdir(), "sage-claude-"));
  const env: Options["env"] = {
    PATH: process.env.PATH, SHELL: process.env.SHELL, TMPDIR: process.env.TMPDIR, HOME: home, CLAUDE_CONFIG_DIR: join(home, ".claude"),
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, ANTHROPIC_API_KEY: "fake",
    HTTPS_PROXY: "http://127.0.0.1:1", HTTP_PROXY: "http://127.0.0.1:1", NO_PROXY: "127.0.0.1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1",
  };
  return { env, results, offered, close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }) };
}

import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Mode } from "./policy.js";
import { t } from "../core/i18n.js";

/** The SDK's query() — injected so tests can replace it. */
export type QueryFn = (params: { prompt: string; options?: Options }) => AsyncIterable<SDKMessage>;

export const CLASSIFY_SCHEMA = {
  type: "object",
  properties: { mode: { type: "string", enum: ["analyse", "execution"] } },
  required: ["mode"],
  additionalProperties: false,
};

export const classifyPrompt = (command: string, previous?: string) => [
  t("brain.classify.intro"),
  t("brain.classify.execution"),
  t("brain.classify.analyse"),
  t("brain.classify.doubt"),
  ...(previous ? [t("brain.classify.previous", { previous })] : []),
  t("brain.classify.request", { command }),
].join("\n");

/** Spec §5: Claude picks the mode; any doubt or failure means Analyse (read-only). */
export async function classifyMode(command: string, run: QueryFn, model?: string,
  abortController?: AbortController, previous?: string): Promise<Mode> {
  try {
    const options: Options = {
      tools: [],
      maxTurns: 3,
      settingSources: [],
      outputFormat: { type: "json_schema", schema: CLASSIFY_SCHEMA },
      ...(model ? { model } : {}),
      ...(abortController ? { abortController } : {}),
    };
    for await (const m of run({ prompt: classifyPrompt(command, previous), options })) {
      if (m.type === "result") {
        const mode = m.subtype === "success" ? (m.structured_output as { mode?: unknown } | undefined)?.mode : undefined;
        return mode === "execution" ? "execution" : "analyse";
      }
    }
  } catch {
    // not logged in, network, abort… → safe mode
  }
  return "analyse";
}

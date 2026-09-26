import { query as sdkQuery } from "@anthropic-ai/claude-agent-sdk";
import type { QueryFn } from "./classify.js";

const SCHEMA = {
  type: "object",
  properties: { url: { type: ["string", "null"] } },
  required: ["url"],
  additionalProperties: false,
};

/** Asks Claude (no tools, isolated) for a site's official https address; anything else is null. */
export async function lookupSite(name: string, run: QueryFn = sdkQuery, model?: string,
  timeoutMs = 20_000): Promise<string | null> {
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), timeoutMs);
  const timedOut = new Promise<null>((resolve) => abortController.signal.addEventListener("abort", () => resolve(null)));
  try {
    return await Promise.race([ask(name, run, model, abortController), timedOut]);
  } finally {
    clearTimeout(timer);
    abortController.abort();
  }
}

async function ask(name: string, run: QueryFn, model: string | undefined, abortController: AbortController): Promise<string | null> {
  try {
    const prompt = `Donne l'adresse officielle (page d'accueil, en https) du site « ${name} ». ` +
      "Si tu ne la connais pas avec certitude, réponds null.";
    for await (const m of run({ prompt, options: { tools: [], maxTurns: 3, settingSources: [],
      outputFormat: { type: "json_schema", schema: SCHEMA }, abortController, ...(model ? { model } : {}) } })) {
      if (m.type === "result") {
        const url = m.subtype === "success" ? (m.structured_output as { url?: unknown } | undefined)?.url : null;
        return typeof url === "string" && /^https:\/\/\S+$/.test(url) ? url : null;
      }
    }
  } catch {
    // offline, not logged in… → not found
  }
  return null;
}

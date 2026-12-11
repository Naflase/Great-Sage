import { claudeQuery as sdkQuery } from "./claudeQuery.js";
import type { QueryFn } from "./classify.js";
import { withTimeout } from "./timeout.js";
import { t } from "../core/i18n.js";

const SCHEMA = {
  type: "object",
  properties: { jp: { type: "string" }, fr: { type: "string" } },
  required: ["jp", "fr"],
  additionalProperties: false,
};

/** « Qu'as-tu vécu … » (spec conscience §2): Claude, without tools and isolated, tells a short account of the journal. */
export async function narrate(journal: string[], periode: string, ton: string, run: QueryFn = sdkQuery, model?: string,
  timeoutMs = 20_000, signal?: AbortSignal): Promise<{ jp: string; fr: string } | null> {
  return withTimeout((abortController) => {
    if (signal?.aborted) {
      abortController.abort();
      return Promise.resolve(null);
    }
    const abort = () => abortController.abort();
    signal?.addEventListener("abort", abort, { once: true });
    return ask(journal, periode, ton, run, model, abortController)
      .finally(() => signal?.removeEventListener("abort", abort));
  }, timeoutMs);
}

async function ask(journal: string[], periode: string, ton: string, run: QueryFn, model: string | undefined,
  abortController: AbortController): Promise<{ jp: string; fr: string } | null> {
  const prompt = [
    t("brain.narrate.role", { period: periode }),
    ton,
    t("brain.narrate.format"),
    t("brain.narrate.data"),
    ...journal.map((l) => `- ${l}`),
  ].join("\n");
  try {
    for await (const m of run({ prompt, options: { tools: [], maxTurns: 3, settingSources: [],
      outputFormat: { type: "json_schema", schema: SCHEMA }, abortController, ...(model ? { model } : {}) } })) {
      if (m.type === "result") {
        const v = m.subtype === "success" ? (m.structured_output as { jp?: unknown; fr?: unknown } | undefined) : undefined;
        const jp = typeof v?.jp === "string" ? v.jp.trim() : "";
        const fr = typeof v?.fr === "string" ? v.fr.trim() : "";
        return jp && fr ? { jp, fr } : null;
      }
    }
  } catch {
    // offline, not logged in… → local summary instead
  }
  return null;
}

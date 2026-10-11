import { query as sdkQuery } from "@anthropic-ai/claude-agent-sdk";
import type { QueryFn } from "./classify.js";
import { withTimeout } from "./timeout.js";
import { t, translate } from "../core/i18n.js";

/** core/emergent.ts hands over its fixed French markers (PHRASE_ASK / NO_PHRASE); Claude reads them in the interface language. */
const localConsigne = (consigne: string): string =>
  consigne === translate("fr", "brain.name.phraseAsk") ? t("brain.name.phraseAsk")
    : consigne === translate("fr", "brain.name.noPhrase") ? t("brain.name.noPhrase")
      : consigne;

const SCHEMA = {
  type: "object",
  properties: { kanji: { type: "string" }, nom: { type: "string" }, description: { type: "string" }, phrase: { type: ["string", "null"] } },
  required: ["kanji", "nom", "description", "phrase"],
  additionalProperties: false,
};

/**
 * Name of an emergent skill (spec compétences §5): Claude, without any tool and isolated (like the narration), only invents
 * a name from the observations given as data. The app filters the answer and chooses the effect itself.
 */
export async function nameSkill(lignes: string[], consigne: string, run: QueryFn = sdkQuery, model?: string,
  timeoutMs = 20_000): Promise<unknown | null> {
  return withTimeout((abortController) => ask(lignes, consigne, run, model, abortController), timeoutMs);
}

async function ask(lignes: string[], consigne: string, run: QueryFn, model: string | undefined,
  abortController: AbortController): Promise<unknown | null> {
  const prompt = [
    t("brain.name.role"),
    t("brain.name.kanji"),
    t("brain.name.description"),
    localConsigne(consigne),
    t("brain.name.rules"),
    t("brain.name.data"),
    ...lignes.map((l) => `- ${l}`),
  ].join("\n");
  try {
    for await (const m of run({ prompt, options: { tools: [], maxTurns: 3, settingSources: [],
      outputFormat: { type: "json_schema", schema: SCHEMA }, abortController, ...(model ? { model } : {}) } })) {
      if (m.type === "result") return m.subtype === "success" ? (m.structured_output ?? null) : null;
    }
  } catch {
    // offline, not logged in… → local name instead
  }
  return null;
}

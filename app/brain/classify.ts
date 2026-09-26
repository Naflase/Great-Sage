import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Mode } from "./policy.js";

/** The SDK's query() — injected so tests can replace it. */
export type QueryFn = (params: { prompt: string; options?: Options }) => AsyncIterable<SDKMessage>;

export const CLASSIFY_SCHEMA = {
  type: "object",
  properties: { mode: { type: "string", enum: ["analyse", "execution"] } },
  required: ["mode"],
  additionalProperties: false,
};

export const classifyPrompt = (command: string, previous?: string) => `Tu classes une demande vocale adressée à un assistant de code.
Réponds "execution" seulement si la demande exige de modifier, créer ou supprimer des fichiers, ou d'exécuter des commandes (corriger, créer, ajouter, supprimer, installer, lancer, renommer, refactorer…).
Réponds "analyse" si elle demande d'examiner, expliquer, résumer, vérifier, chercher ou compter sans rien modifier.
En cas de doute, réponds "analyse".
${previous ? `Cette demande poursuit la conversation ; demande précédente : """${previous}"""\n` : ""}Demande : """${command}"""`;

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

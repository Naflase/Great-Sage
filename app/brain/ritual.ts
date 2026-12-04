import type { CanUseTool } from "@anthropic-ai/claude-agent-sdk";
import { claudeQuery as sdkQuery } from "./claudeQuery.js";
import type { QueryFn } from "./classify.js";
import { withTimeout } from "./timeout.js";
import { t } from "../core/i18n.js";
import type { RitualKind } from "../core/rituals.js";
import { cleanCity, cleanTaskText, cleanTopic, TOPICS_MAX } from "../core/untrusted.js";

// Two isolated Claude calls behind the rituals (plan 17, D7):
// - searchMorning: the only network call; its prompt holds the city, the topics and today's date, nothing else.
// - writeRitual: no tools at all; every piece of user or web text sits in one fenced data block.

export const WEB_TIMEOUT_MS = 25_000;
export const WEB_MAX_TURNS = 4;
export const WRITE_TIMEOUT_MS = 20_000;
export const WRITE_MAX_TURNS = 3;
const WEB_TEXT_MAX = 200;
const INFOS_MAX = 3;
const INFOS_READ = 16;
const DATA_TEXT_MAX = 300;
const DATA_ITEMS_MAX = 50;

export interface MorningInfo { meteo: string | null; infos: string[] }

export interface RitualInput {
  kind: Exclude<RitualKind, "nuit"> | "aurore" | "aube"; // bonjour, aurore, aube, rebonjour, soir, reprise
  hier: string[];
  taches: { projet: string; taches: string[] }[];
  habitudes: string[];
  recents: string[];
  info: MorningInfo | null;
  projet?: { nom: string; resume: string | null; git: string | null; suivante: string | null };
  ton: string;
  nom: string | null;
}

const SEARCH_SCHEMA = {
  type: "object",
  properties: {
    meteo: { type: ["string", "null"] },
    infos: { type: "array", items: { type: "string" }, maxItems: INFOS_MAX },
  },
  required: ["meteo", "infos"],
  additionalProperties: false,
};

const WRITE_SCHEMA = {
  type: "object",
  properties: { jp: { type: "string" }, fr: { type: "string" } },
  required: ["jp", "fr"],
  additionalProperties: false,
};

const INVISIBLE = /[\p{Cc}\p{Cf}\u2028\u2029\u034F]/gu;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Untrusted text (web, files, commits): strip invisible characters, NFC, cut without splitting a code point. */
function clip(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.slice(0, max * 8).replace(LONE_SURROGATE, "").replace(INVISIBLE, "").normalize("NFC").trim();
  const cut = Array.from(s).slice(0, max).join("").trim();
  return cut === "" ? null : cut;
}

function today(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The web call may run WebSearch and nothing else; no allowedTools, so every call meets this callback. */
const onlyWebSearch: CanUseTool = async (toolName, input) =>
  toolName === "WebSearch" ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: "WebSearch only" };

/** Weather and news for the morning, from the city and topics only; null when there is nothing to ask or on any failure. */
export async function searchMorning(p: { ville: string | null; sujets: string[] }, run: QueryFn = sdkQuery, model?: string,
  timeoutMs = WEB_TIMEOUT_MS): Promise<MorningInfo | null> {
  const ville = p.ville === null ? null : cleanCity(p.ville);
  const sujets = (Array.isArray(p.sujets) ? p.sujets.slice(0, TOPICS_MAX * 4) : [])
    .map(cleanTopic).filter((s): s is string => s !== null).slice(0, TOPICS_MAX);
  if (ville === null && sujets.length === 0) return null;
  // Built from the cleaned values alone: nothing else from the caller can reach the network.
  const prompt = [
    t("brain.ritual.search"),
    t("brain.ritual.searchFormat"),
    `${t("brain.ritual.data")} (${t("brain.ritual.fence")})`,
    JSON.stringify({ ville, sujets, date: today() }),
  ].join("\n");
  return withTimeout(async (abortController) => {
    for await (const m of run({ prompt, options: { tools: ["WebSearch"], canUseTool: onlyWebSearch, permissionMode: "default",
      maxTurns: WEB_MAX_TURNS, settingSources: [], outputFormat: { type: "json_schema", schema: SEARCH_SCHEMA }, abortController,
      ...(model ? { model } : {}) } })) {
      if (m.type === "result") return m.subtype === "success" ? readMorning(m.structured_output) : null;
    }
    return null;
  }, timeoutMs);
}

/** Web content is untrusted: keep strings only, tidy and bound them; nothing usable → null. */
function readMorning(v: unknown): MorningInfo | null {
  if (typeof v !== "object" || v === null) return null;
  const { meteo: rawMeteo, infos: rawInfos } = v as Record<string, unknown>;
  const meteo = clip(rawMeteo, WEB_TEXT_MAX);
  const infos = (Array.isArray(rawInfos) ? rawInfos.slice(0, INFOS_READ) : [])
    .map((s) => clip(s, WEB_TEXT_MAX)).filter((s): s is string => s !== null).slice(0, INFOS_MAX);
  return meteo === null && infos.length === 0 ? null : { meteo, infos };
}

/** The ritual line itself: Claude without tools, every piece of data fenced; null on any failure (local phrase instead). */
export async function writeRitual(i: RitualInput, run: QueryFn = sdkQuery, model?: string,
  timeoutMs = WRITE_TIMEOUT_MS): Promise<{ jp: string; fr: string } | null> {
  const prompt = [
    t("brain.ritual.role"),
    t(`brain.ritual.kind.${i.kind}`),
    t(i.kind === "rebonjour" ? "brain.ritual.lengthOne" : "brain.ritual.length"),
    t("brain.ritual.recents"),
    t("brain.ritual.format"),
    i.ton,
    `${t("brain.ritual.data")} (${t("brain.ritual.fence")})`,
    "<donnees>",
    fenced(i),
    "</donnees>",
  ].join("\n");
  return withTimeout(async (abortController) => {
    for await (const m of run({ prompt, options: { tools: [], maxTurns: WRITE_MAX_TURNS, settingSources: [],
      outputFormat: { type: "json_schema", schema: WRITE_SCHEMA }, abortController, ...(model ? { model } : {}) } })) {
      if (m.type === "result") {
        const v = m.subtype === "success" ? (m.structured_output as { jp?: unknown; fr?: unknown } | undefined) : undefined;
        const jp = clip(v?.jp, DATA_TEXT_MAX * 2);
        const fr = clip(v?.fr, DATA_TEXT_MAX * 2);
        return jp && fr ? { jp, fr } : null;
      }
    }
    return null;
  }, timeoutMs);
}

const texts = (list: unknown, max = DATA_TEXT_MAX): string[] =>
  (Array.isArray(list) ? list.slice(0, DATA_ITEMS_MAX) : []).map((s) => clip(s, max)).filter((s): s is string => s !== null);

/** One JSON object: quotes and newlines are escaped, and < > too, so no data line can close the fence. */
function fenced(i: RitualInput): string {
  const data = {
    nom: clip(i.nom, 40),
    hier: (Array.isArray(i.hier) ? i.hier.slice(0, DATA_ITEMS_MAX) : []).map(cleanTaskText).filter((s): s is string => s !== null),
    taches: (Array.isArray(i.taches) ? i.taches.slice(0, DATA_ITEMS_MAX) : []).map((p) => ({
      projet: clip(p?.projet, 80),
      taches: (Array.isArray(p?.taches) ? p.taches.slice(0, DATA_ITEMS_MAX) : []).map(cleanTaskText).filter((s): s is string => s !== null),
    })),
    habitudes: texts(i.habitudes),
    recents: texts(i.recents),
    meteo: clip(i.info?.meteo, WEB_TEXT_MAX),
    infos: texts(i.info?.infos, WEB_TEXT_MAX).slice(0, INFOS_MAX),
    projet: i.projet ? {
      nom: clip(i.projet.nom, 80), resume: clip(i.projet.resume, DATA_TEXT_MAX),
      git: clip(i.projet.git, DATA_TEXT_MAX), suivante: cleanTaskText(i.projet.suivante),
    } : null,
  };
  return JSON.stringify(data, null, 1).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

import type { CanUseTool, Options } from "@anthropic-ai/claude-agent-sdk";
import { claudeQuery as sdkQuery } from "./claudeQuery.js";
import type { QueryFn } from "./classify.js";
import { withTimeout } from "./timeout.js";
import { getLanguage, translate, type MessageKey } from "../core/i18n.js";
import { isSensitivePath, safeRelPath } from "../core/beatRules.js";
import { looksSecret } from "../core/learning.js";
import { maskSecretLines } from "../core/learnExtract.js";
import { cleanAnimation, cleanRoadmap, PROTOCOL_MASKED_LINE } from "../core/learnProtocol.js";
import {
  ANIM_STEPS_MAX, EXPLAIN_MAX, EXTRACT_MAX_CHARS, EXTRACT_MAX_LINES, GOAL_MAX, LEARN_MAX_TURNS, LINE_MAX_CHARS,
  NOTIONS_PER_ANIM, PLAN_TIMEOUT_MS, ROADMAP_FILE_MAX_BYTES, ROADMAP_FILE_MAX_CHARS, ROADMAP_FILE_MAX_LINES, ROADMAP_FILES_MAX, ROADMAP_MAX, ROADMAP_MIN, SCENE_KINDS, SCENE_LINKS_MAX, SCENE_NODES_MAX, SHOW_CODE_MAX_LINES,
  STEP_FILES_MAX, STEP_TITLE_MAX, TEXT_TIMEOUT_MS, TRAJET_MAX, VARS_MAX,
  type Animation, type Extract, type Language, type Niveau, type Roadmap, type RoadmapStep, type TrajetPlan,
} from "../core/learnTypes.js";
import { cleanShort } from "../core/untrusted.js";

// Isolated Claude calls of the learn mode (plan 18, D10): no tool at all (every tool request is denied too),
// no setting file, no web, two turns, a JSON answer with a closed schema. What leaves is the project name
// (last path segment only) and the bounded extract, or the listed roadmap files: never a path, a task or memory.
// Every piece of code sits after the data warning, between <data> fences, as one JSON object with < and >
// escaped (so no line can close the fence, and `Array<string>` stays readable), every format and control
// character stripped (tag characters U+E0000..E007F included: no hidden ASCII reaches Claude). Every answer is re-cleaned (cleanAnimation, cleanRoadmap); any failure,
// error result or timeout gives null, never a throw.

export interface LearnCall { run?: QueryFn; model?: string; timeoutMs?: number }

const NAME_MAX = 80;
const LANG_MAX = 40;
const FOLDED_MAX = 1_000_000;
/** Entries read from an array produced by Claude before giving up on it. */
const READ_MAX = 32;
/** cleanAnimation needs a text per step; the trajectory plan has none, so a marker stands in and is dropped. */
const NO_TEXT = "-";

// Same classes as tidy() in core/untrusted.ts (format, control, separators, silent marks), the tab kept for
// code, plus the whole tag block U+E0000..E007F (some of it unassigned, so outside \p{Cf}).
const INVISIBLE_IN_CODE = /(?!\t)[\p{Cc}\p{Cf}\u2028\u2029\u034F\u180B-\u180F\uFE00-\uFE0F\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu;
const FULLWIDTH_LT = /[\uFF1C\uFE64]/g;
const FULLWIDTH_GT = /[\uFF1E\uFE65]/g;

/**
 * Every string that goes into a prompt passes here (prompt() applies it to the whole data object): format,
 * control (tab kept), separator, silent-mark, variation-selector and tag characters removed, and the
 * fullwidth / small brackets turned into < > so that the JSON escaping that follows catches them.
 */
function promptText(s: string): string {
  return s.replace(LONE_SURROGATE, "").replace(INVISIBLE_IN_CODE, "").replace(FULLWIDTH_LT, "<").replace(FULLWIDTH_GT, ">");
}

/** Deep copy of the data with every string through promptText (keys are ours, values are untrusted). */
function scrub(v: unknown): unknown {
  if (typeof v === "string") return promptText(v);
  if (Array.isArray(v)) return v.map(scrub);
  if (typeof v === "object" && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x)]));
  return v;
}

/** A look-alike bracket from an older escaping step: given back as the real character in code from Claude. */
const LOOK_ALIKE_LT = /\u2039/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

const denyAll: CanUseTool = async () => ({ behavior: "deny", message: "no tool in learn mode" });

const str = { type: "string" } as const;
const VARIABLES = {
  type: "array", maxItems: VARS_MAX,
  items: { type: "object", properties: { nom: str, valeur: str }, required: ["nom", "valeur"], additionalProperties: false },
};
const RANK = { type: "integer", minimum: 0 } as const;
const TRAJET_SCHEMA = {
  type: "object",
  properties: {
    etapes: {
      type: "array", maxItems: ANIM_STEPS_MAX,
      items: {
        type: "object",
        properties: {
          ligne: { type: "integer" }, variables: VARIABLES, appel: { type: ["string", "null"] },
          noeuds: { type: "array", minItems: 1, maxItems: SCENE_NODES_MAX, items: RANK }, liens: { type: "array", maxItems: SCENE_LINKS_MAX, items: RANK },
          valeur: { anyOf: [{ type: "null" }, { type: "object", properties: { noeud: RANK, texte: str }, required: ["noeud", "texte"], additionalProperties: false }] },
        },
        required: ["ligne", "variables", "appel", "noeuds", "liens", "valeur"], additionalProperties: false,
      },
    },
    scene: {
      type: "object",
      properties: {
        noeuds: {
          type: "array", minItems: 2, maxItems: SCENE_NODES_MAX,
          items: { type: "object", properties: { genre: { type: "string", enum: [...SCENE_KINDS] }, nom: str }, required: ["genre", "nom"], additionalProperties: false },
        },
        liens: {
          type: "array", maxItems: SCENE_LINKS_MAX,
          items: { type: "object", properties: { de: RANK, vers: RANK, nom: { type: ["string", "null"] } }, required: ["de", "vers", "nom"], additionalProperties: false },
        },
      },
      required: ["noeuds", "liens"], additionalProperties: false,
    },
    notions: { type: "array", maxItems: NOTIONS_PER_ANIM, items: str },
  },
  required: ["scene", "etapes", "notions"],
  additionalProperties: false,
};
/** One text per planned step, each tied to its step by `n` (1-based rank in the plan sent). */
const stepsSchema = (count: number) => ({
  type: "object",
  properties: {
    titre: str,
    etapes: {
      type: "array", minItems: count, maxItems: count,
      items: { type: "object", properties: { n: { type: "integer", minimum: 1, maximum: count }, texte: str }, required: ["n", "texte"], additionalProperties: false },
    },
    recap: str, idee: str, surTonCode: str,
  },
  required: ["titre", "etapes", "recap", "idee", "surTonCode"],
  additionalProperties: false,
});
const ROADMAP_SCHEMA = {
  type: "object",
  properties: {
    objectif: str,
    etapes: {
      type: "array", minItems: ROADMAP_MIN, maxItems: ROADMAP_MAX,
      items: {
        type: "object",
        properties: { id: str, titre: str, minutes: { type: "integer" }, fichiers: { type: "array", maxItems: STEP_FILES_MAX, items: str }, symbole: { type: ["string", "null"] } },
        required: ["id", "titre", "minutes", "fichiers", "symbole"], additionalProperties: false,
      },
    },
  },
  required: ["objectif", "etapes"],
  additionalProperties: false,
};
const VERIFY_SCHEMA = {
  type: "object", properties: { tient: { type: "boolean" }, raison: str }, required: ["tient", "raison"], additionalProperties: false,
};
const CODE_SCHEMA = {
  type: "object", properties: { lignes: { type: "array", maxItems: SHOW_CODE_MAX_LINES, items: str } }, required: ["lignes"], additionalProperties: false,
};

/** An own data property of a plain object (JSON from Claude): never runs a getter. */
function field(v: unknown, key: string): unknown {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined;
  const d = Object.getOwnPropertyDescriptor(v, key);
  return d && "value" in d ? d.value : undefined;
}
const list = (v: unknown, max = READ_MAX): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);

/** Only the last segment of the project path leaves: never the absolute path. */
function projectName(p: unknown): string | null {
  if (typeof p !== "string") return null;
  return cleanShort(p.split(/[\\/]+/).filter(Boolean).pop() ?? "", NAME_MAX);
}

/** A code line: invisible characters stripped, cut, secret-looking lines masked, fence markers neutralised. */
function codeLine(v: unknown): string {
  if (typeof v !== "string") return "";
  const clean = v.slice(0, LINE_MAX_CHARS * 2).replace(LONE_SURROGATE, "").replace(INVISIBLE_IN_CODE, "");
  return looksSecret(v) || looksSecret(clean) ? PROTOCOL_MASKED_LINE : Array.from(clean).slice(0, LINE_MAX_CHARS).join("");
}

/** At most `maxLines` lines and `maxChars` characters, in order. */
function boundedCode(lines: unknown[], maxLines: number, maxChars: number): string[] {
  const out: string[] = [];
  let total = 0;
  for (const raw of lines.slice(0, maxLines)) {
    const line = codeLine(raw);
    if (total + line.length > maxChars) break;
    total += line.length + 1;
    out.push(line);
  }
  return out;
}

const count = (v: unknown): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? Math.min(v as number, FOLDED_MAX) : 0);

/** The extract as data: project name, numbered lines (rank 1-based in Extract.lignes) and counts, nothing else. */
function extractData(e: Extract): { lignes: number; data: Record<string, unknown> } | null {
  const lines = boundedCode(list(e.lignes, EXTRACT_MAX_LINES), EXTRACT_MAX_LINES, EXTRACT_MAX_CHARS);
  if (!lines.length) return null;
  return {
    lignes: lines.length,
    data: {
      projet: projectName(e.projet),
      langage: cleanShort(e.langage, LANG_MAX),
      symbole: cleanShort(e.symbole, NAME_MAX),
      lignes: lines.map((code, i) => ({ n: i + 1, code })),
      replieesAvant: count(e.replieesAvant),
      replieesApres: count(e.replieesApres),
      appels: list(e.appels, TRAJET_MAX).map((a) => cleanShort(a, NAME_MAX)).filter((a): a is string => a !== null),
    },
  };
}

/** Instructions, then the data warning, then one JSON object between fences (< and > escaped). */
function prompt(lang: Language, consignes: string[], data: unknown): string {
  return [
    ...consignes,
    translate(lang, "brain.learn.fence"),
    "<data>",
    JSON.stringify(scrub(data), null, 1).replace(/</g, "\\u003c").replace(/>/g, "\\u003e"),
    "</data>",
  ].join("\n");
}

const say = (lang: Language, key: MessageKey): string => translate(lang, key);
const doubt = (lang: Language): string => translate(lang, "brain.learn.doubt", { doubt: translate(lang, "learn.doubt") });

/** One isolated call: no tool, no setting file, closed schema, bounded turns and time; null on any failure. */
async function ask<T>(text: string, schema: object, read: (v: unknown) => T | null, c: LearnCall, defaultMs: number, effort?: Options["effort"]): Promise<T | null> {
  const run = c.run ?? sdkQuery;
  return withTimeout(async (abortController) => {
    const options: Options = {
      tools: [], canUseTool: denyAll, permissionMode: "default", maxTurns: LEARN_MAX_TURNS, settingSources: [],
      outputFormat: { type: "json_schema", schema: schema as Record<string, unknown> }, abortController,
      ...(c.model ? { model: c.model } : {}), ...(effort ? { effort } : {}),
    };
    for await (const m of run({ prompt: text, options })) {
      if (m.type === "result") return m.subtype === "success" ? read(m.structured_output) : null;
    }
    return null;
  }, c.timeoutMs ?? defaultMs);
}

/** D7: the roadmap from the goal and the listed files (relative, not sensitive, bounded); nothing to go on → no call. */
export async function planRoadmap(i: { projet: string; objectif: string | null; fichiers: { chemin: string; texte: string }[]; niveau: Niveau; langue: Language },
  c: LearnCall = {}): Promise<Roadmap | null> {
  const objectif = cleanShort(i.objectif, GOAL_MAX);
  const fichiers: { chemin: string; lignes: string[] }[] = [];
  for (const f of list(i.fichiers)) {
    if (fichiers.length >= ROADMAP_FILES_MAX) break;
    const chemin = field(f, "chemin"), texte = field(f, "texte");
    // A file name is attacker-controlled (cloned repo): one carrying hidden characters is left out entirely.
    if (typeof chemin !== "string" || typeof texte !== "string" || promptText(chemin) !== chemin || !safeRelPath(chemin) || isSensitivePath(chemin)) continue;
    // Cut again here whatever the extension sent (never trusted): whole lines, at most ROADMAP_FILE_MAX_LINES lines
    // and ROADMAP_FILE_MAX_CHARS characters, secret-looking lines masked.
    const lignes = boundedCode(maskSecretLines(texte.slice(0, ROADMAP_FILE_MAX_BYTES).split("\n").slice(0, ROADMAP_FILE_MAX_LINES)),
      ROADMAP_FILE_MAX_LINES, ROADMAP_FILE_MAX_CHARS);
    fichiers.push({ chemin, lignes });
  }
  if (objectif === null && fichiers.length === 0) return null;
  const lang = i.langue;
  const text = prompt(lang, [say(lang, "brain.learn.roadmap"), say(lang, "brain.learn.language")],
    { projet: projectName(i.projet), objectif, niveau: i.niveau, fichiers });
  return ask(text, ROADMAP_SCHEMA, (v) => {
    const etapes = list(field(v, "etapes")).map((s) => ({
      id: field(s, "id"), titre: field(s, "titre"), minutes: field(s, "minutes"), fichiers: field(s, "fichiers"),
      symbole: field(s, "symbole"), etat: "a_faire",
    }));
    return cleanRoadmap({ objectif: objectif ?? field(v, "objectif"), etapes, validee: false, maj: new Date().toISOString() });
  }, c, PLAN_TIMEOUT_MS);
}

/**
 * Call 1 of an animation: lines to follow, example variables, calls, notions, and the closed description of the scene
 * (here rather than in call 2: the shorter answer of the two, with the longer deadline). An invalid scene is left out, never the plan.
 */
export async function planTrajet(e: Extract, niveau: Niveau, c: LearnCall = {}): Promise<TrajetPlan | null> {
  const x = extractData(e);
  if (!x) return null;
  // No interface text comes out of this call, so it follows the language in force.
  const lang = getLanguage();
  const text = prompt(lang, [say(lang, "brain.learn.plan"), say(lang, "brain.learn.scene"), doubt(lang)], { ...x.data, niveau });
  // A masked line has no value to show: Claude tends to engrave its doubt there instead.
  const lines = list(e.lignes, EXTRACT_MAX_LINES), hidden = (s: unknown): boolean => {
    const n = field(s, "ligne"), texte = field(field(s, "valeur"), "texte");
    return (typeof n === "number" && lines[n - 1] === PROTOCOL_MASKED_LINE) || (typeof texte === "string" && translate(lang, "learn.doubt").startsWith(texte.slice(0, 12)) && texte.length >= 12);
  };
  return ask(text, TRAJET_SCHEMA, (v) => {
    const raw = {
      etapes: list(field(v, "etapes")).map((s) => ({ ligne: field(s, "ligne"), variables: field(s, "variables"), appel: field(s, "appel"), texte: NO_TEXT })),
      notions: field(v, "notions"),
      scene: {
        noeuds: field(field(v, "scene"), "noeuds"), liens: field(field(v, "scene"), "liens"),
        etapes: list(field(v, "etapes")).map((s) => ({ noeuds: field(s, "noeuds"), liens: field(s, "liens"), valeur: hidden(s) ? null : field(s, "valeur") })),
      },
    };
    const a = cleanAnimation(raw, { cle: e.cle, empreinte: e.empreinte, lignes: x.lignes });
    return a && { cle: a.cle, empreinte: a.empreinte, notions: a.notions, etapes: a.etapes.map(({ ligne, variables, appel }) => ({ ligne, variables, appel })), ...(a.scene ? { scene: a.scene } : {}) };
  }, c, PLAN_TIMEOUT_MS, "low"); // a plan, not a reasoning: the scene made this call longer, the low effort keeps it far from its deadline
}

/** Call 2 of an animation: the texts, in the learner's language and level, joined to the plan, then cleaned. */
export async function writeSteps(e: Extract, plan: TrajetPlan, niveau: Niveau, langue: Language, c: LearnCall = {}): Promise<Animation | null> {
  if (plan?.cle !== e.cle || plan?.empreinte !== e.empreinte) return null;
  const x = extractData(e);
  const steps = list(plan.etapes, ANIM_STEPS_MAX);
  if (!x || !steps.length) return null;
  const etapes = steps.map((s, n) => ({
    n: n + 1, ligne: field(s, "ligne"),
    variables: list(field(s, "variables"), VARS_MAX).map((w) => ({ nom: cleanShort(field(w, "nom"), NAME_MAX), valeur: cleanShort(field(w, "valeur"), NAME_MAX) })),
    appel: cleanShort(field(s, "appel"), NAME_MAX),
  }));
  const text = prompt(langue, [say(langue, "brain.learn.steps"), doubt(langue), say(langue, "brain.learn.language")],
    { ...x.data, niveau, etapes });
  return ask(text, stepsSchema(steps.length), (v) => {
    // Linked by n, never by position: a skipped, extra, duplicated or out-of-range n refuses the whole answer.
    const given = field(v, "etapes");
    if (!Array.isArray(given) || given.length !== steps.length) return null;
    const texts: unknown[] = new Array<unknown>(steps.length);
    for (const item of given) {
      const n = field(item, "n");
      if (!Number.isSafeInteger(n) || (n as number) < 1 || (n as number) > steps.length || texts[(n as number) - 1] !== undefined) return null;
      texts[(n as number) - 1] = item;
    }
    const raw = {
      titre: field(v, "titre"), recap: field(v, "recap"), idee: field(v, "idee"), surTonCode: field(v, "surTonCode"),
      notions: plan.notions, scene: plan.scene,
      etapes: steps.map((s, n) => ({ ligne: field(s, "ligne"), variables: field(s, "variables"), appel: field(s, "appel"), texte: field(texts[n], "texte") })),
    };
    return cleanAnimation(raw, { cle: e.cle, empreinte: e.empreinte, lignes: x.lignes });
  }, c, TEXT_TIMEOUT_MS);
}

/** D14: read-only check of a roadmap step against the extract of its symbol. */
export async function verifyStep(e: Extract, etape: RoadmapStep, langue: Language, c: LearnCall = {}): Promise<{ tient: boolean; raison: string } | null> {
  const x = extractData(e);
  const titre = cleanShort(etape?.titre, STEP_TITLE_MAX);
  if (!x || titre === null) return null;
  const text = prompt(langue, [say(langue, "brain.learn.verify"), say(langue, "brain.learn.language")],
    { ...x.data, etape: { titre, symbole: cleanShort(etape.symbole, NAME_MAX) } });
  return ask(text, VERIFY_SCHEMA, (v) => {
    const tient = field(v, "tient"), raison = cleanShort(field(v, "raison"), EXPLAIN_MAX);
    return typeof tient === "boolean" && raison !== null ? { tient, raison } : null;
  }, c, TEXT_TIMEOUT_MS);
}

/** « Montre le code »: only on an explicit click; at most SHOW_CODE_MAX_LINES lines, masked and bounded. */
export async function showCode(e: Extract, etape: RoadmapStep | null, langue: Language, c: LearnCall = {}): Promise<string[] | null> {
  const x = extractData(e);
  if (!x) return null;
  const text = prompt(langue, [say(langue, "brain.learn.showCode"), say(langue, "brain.learn.language")],
    { ...x.data, etape: etape ? cleanShort(etape.titre, STEP_TITLE_MAX) : null });
  return ask(text, CODE_SCHEMA, (v) => {
    const raw = field(v, "lignes");
    if (!Array.isArray(raw)) return null;
    // Safe only because the panel renders these lines with textContent, never as HTML (D8; T14 tests it).
    const strings = raw.slice(0, READ_MAX).filter((l): l is string => typeof l === "string").map((l) => l.replace(LOOK_ALIKE_LT, "<"));
    const lines = boundedCode(strings, SHOW_CODE_MAX_LINES, EXTRACT_MAX_CHARS);
    return lines.length ? lines : null;
  }, c, TEXT_TIMEOUT_MS);
}

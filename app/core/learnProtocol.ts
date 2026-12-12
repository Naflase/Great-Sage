// Trust boundary of the learn mode: messages between the editor extension and the Sage, and the
// outputs of Claude. Shared by the app and the extension: pure TypeScript, no Node, Electron nor
// `vscode` import (so `learnExtract.ts`, which hashes with node:crypto, is not imported here).
// Guarantee: a validator rebuilds its result from known fields only and returns null on any
// unknown field, wrong type, out-of-bounds value or object that is not a plain object (so
// `__proto__` / `constructor` keys and getters never reach the result); a cleaner (`cleanAnimation`,
// `cleanRoadmap`) reads only known fields of Claude's output, drops what is invalid and cuts what
// is too long. Strings are NFC, without control or bidi characters, bounded. No function throws.
import { isSensitivePath, safeProject, safeRelPath, secretPath } from "./beatRules.js";
import { looksSecret } from "./learning.js";
import { learnLanguage } from "./learnLanguages.js";
import { maskSecretLines, secretLine } from "./learnMask.js";
import {
  ANIM_MAX_MS, ANIM_STEPS_MAX, ANIM_TEXT_MAX, EXPLAIN_MAX, EXTRACT_MAX_CHARS, EXTRACT_MAX_LINES, GOAL_MAX, LINE_MAX_CHARS,
  NOTIONS_MAX, NOTIONS_PER_ANIM, ORDERS_MAX, RECAP_MAX, ROADMAP_FILE_MAX_BYTES, ROADMAP_FILES_MAX, ROADMAP_MAX, ROADMAP_MIN,
  SHOW_CODE_MAX_LINES, STEP_FILES_MAX, STEP_MINUTES_MAX, STEP_TITLE_MAX, TRAJET_MAX, VAR_NAME_MAX, VAR_VALUE_MAX, VARS_MAX,
  SCENE_KINDS, SCENE_LABEL_MAX, SCENE_LINK_LABEL_MAX, SCENE_LINKS_MAX, SCENE_NODES_MAX, type Scene, type SceneStep,
  type Animation, type AnimStep, type ExplainRequest, type Extract, type Language, type LearnEvent, type Order, type ProjectMode,
  type Proposal, type Roadmap, type RoadmapRequest, type RoadmapStep, type StepEtat, type VerifyRequest, type WaitRequest,
  type WaitResponse, type Zoom,
} from "./learnTypes.js";
import { cleanNotionId, cleanShort } from "./untrusted.js";

/** Same marker as `MASKED_LINE` in learnExtract.ts (a test keeps both equal). */
export const PROTOCOL_MASKED_LINE = "[masked]";
export const QUESTION_MAX = 300;
const KEY_MAX = 512;
const NAME_MAX = 80;
const PATTERN_MAX = 120;
/** Stars allowed per pattern (the matcher is linear anyway; this keeps patterns simple). */
const STARS_MAX = 4;
const FOLDED_MAX = 1_000_000;
const LINE_NUMBER_MAX = 10_000_000;
/** Entries read from an array produced by Claude before giving up on it. */
const READ_MAX = 32;

type Rec = Record<string, unknown>;
type Shape = Record<string, (v: unknown) => boolean>;

/** A plain object (prototype Object or null) whose own keys are exactly `required` (+ some of `optional`). */
function plain(v: unknown, required: readonly string[], optional: readonly string[] = []): Rec | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const proto: unknown = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return null;
  const keys = Object.keys(v);
  if (Object.getOwnPropertySymbols(v).length) return null;
  if (keys.some(k => !required.includes(k) && !optional.includes(k)) || required.some(k => !keys.includes(k))) return null;
  const out: Rec = Object.create(null) as Rec;
  for (const k of keys) {
    const d = Object.getOwnPropertyDescriptor(v, k);
    if (!d || !("value" in d)) return null; // getters are never run
    out[k] = d.value;
  }
  return out;
}

/** Reads a plain object loosely (Claude's output): only `keys` are copied, values never run a getter. */
function loose(v: unknown, keys: readonly string[]): Rec | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const proto: unknown = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return null;
  const out: Rec = Object.create(null) as Rec;
  for (const k of keys) {
    const d = Object.getOwnPropertyDescriptor(v, k);
    if (d && "value" in d) out[k] = d.value;
  }
  return out;
}

/** The first `max` entries of a real array, read without running getters; null otherwise. */
function items(v: unknown, max: number): unknown[] | null {
  if (!Array.isArray(v) || Object.getPrototypeOf(v) !== Array.prototype) return null;
  const out: unknown[] = [];
  const n = Math.min(v.length, max);
  for (let i = 0; i < n; i++) {
    const d = Object.getOwnPropertyDescriptor(v, i);
    if (!d || !("value" in d)) return null;
    out.push(d.value);
  }
  return out;
}

const safe = <T>(fn: () => T | null): T | null => { try { return fn(); } catch { return null; } };
const oneOf = <T extends string | number>(list: readonly T[]) => (v: unknown): v is T => list.includes(v as T);
const int = (v: unknown, low: number, high: number): v is number => Number.isSafeInteger(v) && (v as number) >= low && (v as number) <= high;
/** Same rule as `canExplain` in learnExtract.ts (a test compares both on a set of paths). */
export const explainable = (rel: unknown): rel is string => typeof rel === "string" && safeRelPath(rel) && !isSensitivePath(rel);
const project = (v: unknown): v is string => typeof v === "string" && safeProject(v);
const window_ = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(v);
const stepId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) && !(v in Object.prototype);
/** A string accepted only if cleaning leaves it unchanged (validators refuse rather than repair). */
const exact = (max: number) => (v: unknown): v is string => typeof v === "string" && v.length <= max && cleanShort(v, max) === v;
const name = exact(NAME_MAX);
/** A function name: letters, digits, `_`, `$` and `.` only. */
const identifier = (v: unknown): v is string => typeof v === "string" && /^[\p{L}\p{N}_$.]{1,80}$/u.test(v);
/** `<relative file>#<containers>/<name>`: the file part must be explainable. */
const symbolKey = (v: unknown): v is string => {
  if (!exact(KEY_MAX)(v)) return false;
  const at = v.indexOf("#");
  return at > 0 && at < v.length - 1 && explainable(v.slice(0, at));
};
const notionId = (v: unknown): v is string => typeof v === "string" && cleanNotionId(v) === v;
const isZoom = oneOf<Zoom>(["carte", "trajet", "lignes"]);
const isLevel = oneOf<1 | 2 | 3>([1, 2, 3]);
const isLanguage = oneOf<Language>(["fr", "en"]);
const isMode = oneOf<ProjectMode>(["apprendre", "direct", "non"]);
const isEtat = oneOf<StepEtat>(["a_faire", "en_cours", "faite"]);

function check(v: unknown, shape: Shape, optional: Shape = {}): Rec | null {
  const r = plain(v, Object.keys(shape), Object.keys(optional));
  if (!r) return null;
  for (const [k, ok] of Object.entries({ ...shape, ...optional })) if (k in r && !ok(r[k])) return null;
  return r;
}

/**
 * Format characters (bidi, zero-width, tags...) and every default-ignorable code point (silent marks,
 * variation selectors, Hangul fillers...), plus line / paragraph separators. Known cost: composed emoji
 * lose their joiners (family emoji split) and Persian ZWNJ disappears from code lines; acceptable,
 * since the text is only shown and explained, never run.
 */
const INVISIBLE_MARKS = /[\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu;
const INVISIBLE_IN_CODE = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f]/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
/** A code line keeps its tabs; invisible characters are stripped and secret-looking lines masked again. */
const codeLine = (line: string): string => {
  const clean = line.replace(LONE_SURROGATE, "").replace(INVISIBLE_IN_CODE, "").replace(INVISIBLE_MARKS, "");
  return looksSecret(line) || looksSecret(clean) ? PROTOCOL_MASKED_LINE : clean;
};

function codeLines(v: unknown, max: number): string[] | null {
  const list = items(v, max + 1);
  if (!list || list.length === 0 || list.length > max) return null;
  let total = 0;
  for (const line of list) {
    if (typeof line !== "string" || line.length > LINE_MAX_CHARS) return null;
    total += line.length + 1;
  }
  return total - 1 > EXTRACT_MAX_CHARS ? null : (list as string[]).map(codeLine);
}

function validateExtract(v: unknown): Extract | null {
  const r = check(v, {
    projet: project, fichier: explainable, langage: (x) => typeof x === "string",
    cle: symbolKey, empreinte: (x) => typeof x === "string" && /^[0-9a-f]{16}$/.test(x),
    symbole: (x) => x === "" || name(x), debut: (x) => int(x, 1, LINE_NUMBER_MAX),
    numeros: () => true, lignes: () => true,
    replieesAvant: (x) => int(x, 0, FOLDED_MAX), replieesApres: (x) => int(x, 0, FOLDED_MAX), appels: () => true,
  });
  if (!r || !(r.cle as string).startsWith(`${r.fichier as string}#`)) return null;
  // The closed list, checked here for both sides: the app never trusts the extension's own check.
  const langage = learnLanguage(r.fichier, r.langage);
  if (langage === null) return null;
  const received = codeLines(r.lignes, EXTRACT_MAX_LINES);
  // Masked again with the same rules as in the editor (an older extension knows fewer forms).
  const lignes = received && maskSecretLines(received);
  const numeros = items(r.numeros, EXTRACT_MAX_LINES + 1);
  if (!lignes || !numeros || numeros.length !== lignes.length || numeros[0] !== r.debut) return null;
  for (let i = 0; i < numeros.length; i++) {
    if (!int(numeros[i], 1, LINE_NUMBER_MAX) || (i > 0 && (numeros[i] as number) <= (numeros[i - 1] as number))) return null;
  }
  // Editors name calls freely (`Foo::bar`, `get value`, `<anonymous>`): non-identifiers are dropped.
  const appels = items(r.appels, TRAJET_MAX + 1);
  if (!appels || appels.length > TRAJET_MAX || !appels.every(x => typeof x === "string")) return null;
  return {
    projet: r.projet as string, fichier: r.fichier as string, langage, cle: r.cle as string,
    empreinte: r.empreinte as string, symbole: r.symbole as string, debut: r.debut as number, numeros: numeros as number[], lignes,
    replieesAvant: r.replieesAvant as number, replieesApres: r.replieesApres as number, appels: (appels as string[]).filter(identifier),
  };
}

export function validateWait(v: unknown): WaitRequest | null {
  return safe(() => {
    const r = check(v, { fenetre: window_, projet: (x) => x === null || project(x) });
    return r && { fenetre: r.fenetre as string, projet: r.projet as string | null };
  });
}

export function validateExplain(v: unknown): ExplainRequest | null {
  return safe(() => {
    const r = check(v, { fenetre: window_, extrait: () => true, niveau: isLevel, zoom: isZoom });
    const extrait = r && validateExtract(r.extrait);
    return r && extrait && { fenetre: r.fenetre as string, extrait, niveau: r.niveau as 1 | 2 | 3, zoom: r.zoom as Zoom };
  });
}

/** One segment against one pattern segment, `*` = any run of characters: greedy with one back-off point, linear. */
function segmentMatches(text: string, pat: string): boolean {
  if (text.startsWith(".") && !pat.startsWith(".")) return false; // `*` never reaches a hidden name
  let t = 0, p = 0, star = -1, mark = 0;
  while (t < text.length) {
    if (p < pat.length && pat[p] !== "*" && pat[p] === text[t]) { t++; p++; }
    else if (p < pat.length && pat[p] === "*") { star = p++; mark = t; }
    else if (star >= 0) { p = star + 1; t = ++mark; }
    else return false;
  }
  while (p < pat.length && pat[p] === "*") p++;
  return p === pat.length;
}

/**
 * Design note for the extension: whoever reads a `feuille` order MUST filter candidate files with
 * `matchesPattern`, never hand the pattern to `workspace.findFiles(glob)` (whose glob syntax and
 * dot-file rules differ and would bypass these checks).
 *
 * Simple patterns: literal segments and `*` within one segment (at most STARS_MAX). The candidate
 * must be explainable (never sensitive, never `..`, never absolute) and `*` never matches a hidden name.
 */
export function matchesPattern(rel: string, pattern: string): boolean {
  try {
    if (typeof rel !== "string" || typeof pattern !== "string" || pattern.length > PATTERN_MAX || rel.length > KEY_MAX) return false;
    const bad = (p: string) => p === "" || p.startsWith("/") || p.includes("\\") || p.split("/").some(s => s === "" || s === "." || s === "..");
    if (bad(rel) || bad(pattern) || !explainable(rel) || pattern.split("*").length - 1 > STARS_MAX) return false;
    const a = rel.split("/"), b = pattern.split("/");
    return a.length === b.length && a.every((seg, i) => segmentMatches(seg, b[i]));
  } catch { return false; }
}

const utf8Bytes = (s: string): number => {
  let n = 0;
  for (const ch of s) { const c = ch.codePointAt(0)!; n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
  return n;
};

export function validateRoadmapRequest(v: unknown, allowed: readonly string[]): RoadmapRequest | null {
  return safe(() => {
    const r = check(v, { fenetre: window_, projet: project, fichiers: () => true });
    const list = r && items(r.fichiers, ROADMAP_FILES_MAX + 1);
    if (!r || !list || list.length > ROADMAP_FILES_MAX || (allowed.length === 0 && list.length > 0)) return null;
    const fichiers: { chemin: string; texte: string }[] = [];
    for (const item of list) {
      const f = check(item, {
        chemin: (x) => explainable(x) && allowed.some(p => matchesPattern(x, p)),
        texte: (x) => typeof x === "string" && x.length <= ROADMAP_FILE_MAX_BYTES && utf8Bytes(x) <= ROADMAP_FILE_MAX_BYTES,
      });
      if (!f || fichiers.some(e => e.chemin === f.chemin)) return null;
      fichiers.push({ chemin: f.chemin as string, texte: (f.texte as string).replace(/\r\n?/g, "\n").split("\n").map(codeLine).join("\n") });
    }
    return { fenetre: r.fenetre as string, projet: r.projet as string, fichiers };
  });
}

export function validateVerify(v: unknown): VerifyRequest | null {
  return safe(() => {
    const r = check(v, { fenetre: window_, projet: project, etape: stepId, extrait: () => true });
    const extrait = r && validateExtract(r.extrait);
    if (!r || !extrait || extrait.projet !== r.projet) return null;
    return { fenetre: r.fenetre as string, projet: r.projet as string, etape: r.etape as string, extrait };
  });
}

const EVENTS: Record<LearnEvent["type"], Shape> = {
  choixProjet: { projet: project, choix: oneOf(["apprendre", "direct", "non", "plusTard"]) },
  proposition: { projet: project, etape: stepId, choix: oneOf(["lancer", "plusTard", "jeConnais"]) },
  etape: { cle: symbolKey, n: (x) => int(x, 1, ANIM_STEPS_MAX) },
  fin: { cle: symbolKey, choix: oneOf(["compris", "rejouer", "aRevoir"]) },
  niveau: { cle: symbolKey, n: isLevel },
  montreCode: { cle: symbolKey },
  question: { cle: symbolKey, texte: (x) => typeof x === "string" },
  tests: { projet: project, etape: stepId, resultat: oneOf(["ok", "echec", "refuse", "absent", "delai"]) },
  feuilleModif: { projet: project, feuille: () => true },
  objectif: { projet: project, texte: (x) => typeof x === "string" },
  enregistre: { projet: project, fichier: explainable },
  entrees: { projet: project, fichiers: (x) => entryNames(x) !== null },
};

/** T19: a usual entry file's name at the project root, one that could be offered to read (no path, no star, never sensitive). */
const entryName = (x: unknown): x is string => typeof x === "string" && x.length <= NAME_MAX && !x.includes("/") && !x.includes("*")
  && explainable(x) && pattern(x);

/** The names of the entry files found (never their content): at most ROADMAP_FILES_MAX, each once. */
function entryNames(v: unknown): string[] | null {
  const list = items(v, ROADMAP_FILES_MAX + 1);
  if (!list || list.length > ROADMAP_FILES_MAX || !list.every(entryName) || new Set(list).size !== list.length) return null;
  return list as string[];
}

function typed(v: unknown): string | null {
  if (typeof v !== "object" || v === null) return null;
  const d = Object.getOwnPropertyDescriptor(v, "type");
  return d && "value" in d && typeof d.value === "string" ? d.value : null;
}

export function validateEvent(v: unknown): LearnEvent | null {
  return safe(() => {
    const type = typed(v);
    if (type === null || !Object.prototype.hasOwnProperty.call(EVENTS, type)) return null;
    const r = check(v, { type: () => true, ...EVENTS[type as LearnEvent["type"]] });
    if (!r) return null;
    if (type === "question" || type === "objectif") {
      const texte = cleanShort(r.texte, type === "question" ? QUESTION_MAX : GOAL_MAX);
      if (texte === null) return null;
      r.texte = texte;
    }
    if (type === "entrees") r.fichiers = entryNames(r.fichiers);
    if (type === "feuilleModif") {
      const feuille = cleanRoadmap(r.feuille, 1);
      if (!feuille) return null;
      r.feuille = feuille;
    }
    return { ...r } as unknown as LearnEvent;
  });
}

function validateStep(v: unknown): RoadmapStep | null {
  const r = check(v, {
    id: stepId, titre: exact(STEP_TITLE_MAX), minutes: (x) => int(x, 1, STEP_MINUTES_MAX),
    fichiers: () => true, symbole: (x) => x === null || name(x), etat: isEtat,
  });
  const fichiers = r && items(r.fichiers, STEP_FILES_MAX + 1);
  if (!r || !fichiers || fichiers.length > STEP_FILES_MAX || !fichiers.every(explainable)) return null;
  return { id: r.id as string, titre: r.titre as string, minutes: r.minutes as number, fichiers: fichiers as string[], symbole: r.symbole as string | null, etat: r.etat as StepEtat };
}

function validateProposal(v: unknown): Proposal | null {
  const r = check(v, {
    etape: () => true, fichier: explainable, symbole: (x) => x === null || name(x),
    lignes: (x) => int(x, 1, EXTRACT_MAX_LINES), secondes: (x) => int(x, 0, Math.ceil(ANIM_MAX_MS / 1000)),
  });
  const etape = r && validateStep(r.etape);
  return r && etape && { etape, fichier: r.fichier as string, symbole: r.symbole as string | null, lignes: r.lignes as number, secondes: r.secondes as number };
}

function notionList(v: unknown): string[] | null {
  const list = items(v, NOTIONS_MAX + 1);
  return list && list.length <= NOTIONS_MAX && list.every(notionId) ? list as string[] : null;
}

/** A file pattern sent to the extension: simple, never naming a sensitive or secret file by itself. */
const pattern = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9_.*\/ -]{1,120}$/.test(x)
  && !isSensitivePath(x) && !secretPath(x) && matchesPattern(x.replace(/\*/g, "a"), x);

/** Extension side: an order sent by the Sage is validated again before it drives the editor. */
export function validateOrder(v: unknown): Order | null {
  return safe((): Order | null => {
    const type = typed(v);
    switch (type) {
      case "annonce": {
        const r = check(v, { type: () => true, projet: project });
        return r && { type, projet: r.projet as string };
      }
      case "expliquerCurseur": case "arreter": case "objectif": case "entrees": return check(v, { type: () => true }) && { type };
      case "lancer": {
        const r = check(v, { type: () => true, etape: stepId });
        return r && { type, etape: r.etape as string };
      }
      case "proposer": {
        const r = check(v, { type: () => true, proposition: () => true });
        const proposition = r && validateProposal(r.proposition);
        return proposition && { type, proposition };
      }
      case "jouer": {
        const r = check(v, { type: () => true, animation: () => true, numeros: () => true, niveau: isLevel }, { reextraire: (x) => x === true });
        const numeros = r && items(r.numeros, EXTRACT_MAX_LINES + 1);
        if (!r || !numeros || numeros.length === 0 || numeros.length > EXTRACT_MAX_LINES) return null;
        for (let i = 0; i < numeros.length; i++) {
          if (!int(numeros[i], 1, LINE_NUMBER_MAX) || (i > 0 && (numeros[i] as number) <= (numeros[i - 1] as number))) return null;
        }
        const raw = plain(r.animation, ["cle", "empreinte", "titre", "etapes", "recap", "idee", "surTonCode", "notions", "exemple"], ["scene"]);
        if (!raw || raw.exemple !== true || !symbolKey(raw.cle) || typeof raw.empreinte !== "string") return null;
        const steps = items(raw.etapes, ANIM_STEPS_MAX + 1);
        // Sage side already cleaned it: a step past the sent lines means a mismatch, refused whole.
        if (!steps || steps.length > ANIM_STEPS_MAX) return null;
        const animation = cleanAnimation(raw, { cle: raw.cle, empreinte: raw.empreinte, lignes: numeros.length });
        if (!animation || animation.etapes.length !== steps.length) return null;
        return { type, animation, numeros: numeros as number[], niveau: r.niveau as 1 | 2 | 3, ...(r.reextraire === true ? { reextraire: true as const } : {}) };
      }
      case "code": {
        const r = check(v, { type: () => true, cle: symbolKey, lignes: () => true });
        const lignes = r && codeLines(r.lignes, SHOW_CODE_MAX_LINES);
        return r && lignes && { type, cle: r.cle as string, lignes };
      }
      case "feuille": {
        const r = check(v, { type: () => true, fichiers: () => true });
        const list = r && items(r.fichiers, ROADMAP_FILES_MAX + 1);
        return list && list.length <= ROADMAP_FILES_MAX && list.every(pattern) ? { type, fichiers: list as string[] } : null;
      }
      case "verifier": {
        const r = check(v, { type: () => true, etape: stepId, fichier: explainable, symbole: (x) => x === null || name(x), tests: oneOf(["non", "confirmer", "auto"]) });
        return r && { type, etape: r.etape as string, fichier: r.fichier as string, symbole: r.symbole as string | null, tests: r.tests as "non" | "confirmer" | "auto" };
      }
      case "montrerFeuille": {
        const r = check(v, { type: () => true, feuille: () => true });
        const feuille = r && cleanRoadmap(r.feuille, 1);
        return feuille && { type, feuille };
      }
      case "montrerMemoire": {
        const r = check(v, { type: () => true, resume: () => true });
        const s = r && check(r.resume, { vues: () => true, aRevoir: () => true, pasVues: () => true });
        const vues = s && notionList(s.vues), aRevoir = s && notionList(s.aRevoir), pasVues = s && notionList(s.pasVues);
        return vues && aRevoir && pasVues ? { type, resume: { vues, aRevoir, pasVues } } : null;
      }
      case "controle": {
        const zoom = check(v, { type: () => true, action: (x) => x === "zoom", vers: (x) => isZoom(x) || x === "remonter" });
        if (zoom) return { type, action: "zoom", vers: zoom.vers as Zoom | "remonter" };
        const r = check(v, { type: () => true, action: oneOf(["pause", "rejouer", "ralentir", "passer"]) });
        return r && { type, action: r.action as "pause" | "rejouer" | "ralentir" | "passer" };
      }
      default: return null;
    }
  });
}

/** Extension side: the answer to a long wait. Invalid orders are dropped, a malformed answer is refused. */
export function validateWaitResponse(v: unknown): WaitResponse | null {
  return safe(() => {
    const r = check(v, { ordres: () => true, langue: isLanguage, mode: (x) => x === null || isMode(x) });
    const list = r && items(r.ordres, ORDERS_MAX + 1);
    if (!r || !list || list.length > ORDERS_MAX) return null;
    const ordres = list.map(validateOrder).filter((o): o is Order => o !== null);
    return { ordres, langue: r.langue as Language, mode: r.mode as ProjectMode | null };
  });
}

/** A variable value from Claude: text, or a finite number / boolean written as text. */
function cleanValue(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return String(v).slice(0, VAR_VALUE_MAX);
  if (typeof v === "boolean") return String(v);
  return cleanShort(v, VAR_VALUE_MAX);
}

function cleanAnimStep(v: unknown, lignes: number): AnimStep | null {
  const r = loose(v, ["ligne", "texte", "variables", "appel"]);
  if (!r || !int(r.ligne, 1, lignes)) return null;
  const texte = cleanShort(r.texte, ANIM_TEXT_MAX);
  if (texte === null) return null;
  const variables: AnimStep["variables"] = [];
  for (const item of items(r.variables, READ_MAX) ?? []) {
    if (variables.length >= VARS_MAX) break;
    const x = loose(item, ["nom", "valeur"]);
    const nom = x && cleanShort(x.nom, VAR_NAME_MAX), valeur = x && cleanValue(x.valeur);
    if (nom && valeur !== null) variables.push({ nom, valeur });
  }
  const appel = cleanShort(r.appel, NAME_MAX);
  return { ligne: r.ligne as number, texte, variables, appel: identifier(appel) ? appel : null };
}

/** A label of a scene: one clean line, shortened with an ellipsis; null when empty or when it looks secret. */
function sceneLabel(v: unknown, max: number): string | null {
  const text = cleanShort(v, max * 4);
  if (text === null || text.includes(PROTOCOL_MASKED_LINE) || looksSecret(text) || secretLine(text)) return null;
  const points = Array.from(text);
  return points.length > max ? `${points.slice(0, max - 1).join("").trim()}…` : text;
}

/**
 * The scene of an animation of `steps` steps, or null: refused whole when its structure is wrong (unknown kind, too many
 * nodes or links, index out of range, a step without a node, a secret in a label), so the panel falls back to its own.
 * A repeated link is merged, a link from a node to itself dropped, a value that looks secret next to its node's name dropped.
 * Cycles are allowed (a loop goes back). `kept`: the steps that survived, when some were dropped.
 */
export function cleanScene(raw: unknown, steps: number, kept?: readonly number[]): Scene | null {
  return safe(() => {
    const r = loose(raw, ["noeuds", "liens", "etapes"]);
    const nodes = r && items(r.noeuds, SCENE_NODES_MAX + 1), links = r && items(r.liens, SCENE_LINKS_MAX + 1), given = r && items(r.etapes, READ_MAX);
    if (!nodes || !links || !given || nodes.length < 2 || nodes.length > SCENE_NODES_MAX || links.length > SCENE_LINKS_MAX || given.length !== steps) return null;
    const noeuds: Scene["noeuds"] = [];
    for (const item of nodes) {
      const n = loose(item, ["genre", "nom"]), nom = n && sceneLabel(n.nom, SCENE_LABEL_MAX);
      if (!n || !nom || !oneOf(SCENE_KINDS)(n.genre)) return null;
      noeuds.push({ genre: n.genre, nom });
    }
    const isNode = (v: unknown): v is number => int(v, 0, noeuds.length - 1);
    const liens: Scene["liens"] = [], place: (number | null)[] = [];
    for (const item of links) {
      const l = loose(item, ["de", "vers", "nom"]);
      if (!l || !isNode(l.de) || !isNode(l.vers)) return null;
      const nom = l.nom === null || l.nom === undefined || l.nom === "" ? null : sceneLabel(l.nom, SCENE_LINK_LABEL_MAX);
      if (nom === null && typeof l.nom === "string" && l.nom.trim()) return null;
      const same = liens.findIndex((x) => x.de === l.de && x.vers === l.vers);
      if (l.de === l.vers) place.push(null);
      else if (same >= 0) place.push(same);
      else { place.push(liens.length); liens.push({ de: l.de, vers: l.vers, nom }); }
    }
    const etapes: SceneStep[] = [];
    for (const item of kept ? kept.map((n) => given[n]) : given) {
      const s = loose(item, ["noeuds", "liens", "valeur"]);
      const on = s && items(s.noeuds, READ_MAX), used = s && items(s.liens, READ_MAX);
      if (!s || !on || !used || !on.length || !on.every(isNode) || !used.every((x) => int(x, 0, links.length - 1))) return null;
      const v = s.valeur === null || s.valeur === undefined ? null : loose(s.valeur, ["noeud", "texte"]);
      if (v && !isNode(v.noeud)) return null;
      const texte = v && sceneLabel(cleanValue(v.texte), VAR_VALUE_MAX);
      const hidden = texte !== null && secretLine(`${noeuds[v!.noeud as number].nom} = "${texte}"`);
      etapes.push({
        noeuds: [...new Set(on)].sort((a, b) => a - b),
        liens: [...new Set(used.map((x) => place[x as number]).filter((x): x is number => x !== null))].sort((a, b) => a - b),
        valeur: texte !== null && !hidden ? { noeud: v!.noeud as number, texte } : null,
      });
    }
    // a condition with one way out: its name (« yes ») would tell of a choice the scene does not show, and may contradict the value
    noeuds.forEach((n, i) => {
      const out = liens.filter((l) => l.de === i);
      if (n.genre === "condition" && out.length === 1) out[0].nom = null;
    });
    return etapes.length ? { noeuds, liens, etapes } : null;
  });
}

/** D9: Claude's animation, bounded and tied to the extract it explains. Null when no step survives. */
export function cleanAnimation(raw: unknown, bornes: { cle: string; empreinte: string; lignes: number }): Animation | null {
  return safe(() => {
    if (!symbolKey(bornes.cle) || !/^[0-9a-f]{16}$/.test(bornes.empreinte) || !int(bornes.lignes, 1, EXTRACT_MAX_LINES)) return null;
    const r = loose(raw, ["titre", "etapes", "recap", "idee", "surTonCode", "notions", "scene"]);
    if (!r) return null;
    const etapes: AnimStep[] = [], kept: number[] = [];
    const given = items(r.etapes, READ_MAX) ?? [];
    given.forEach((item, n) => {
      const s = etapes.length < ANIM_STEPS_MAX ? cleanAnimStep(item, bornes.lignes) : null;
      if (s) { etapes.push(s); kept.push(n); }
    });
    if (!etapes.length) return null;
    const notions: string[] = [];
    for (const item of items(r.notions, READ_MAX) ?? []) {
      const id = cleanNotionId(item);
      if (id && !notions.includes(id) && notions.length < NOTIONS_PER_ANIM) notions.push(id);
    }
    const scene = cleanScene(r.scene, given.length, kept);
    return {
      ...(scene ? { scene } : {}),
      cle: bornes.cle, empreinte: bornes.empreinte, titre: cleanShort(r.titre, STEP_TITLE_MAX) ?? "", etapes,
      recap: cleanShort(r.recap, RECAP_MAX) ?? "", idee: cleanShort(r.idee, EXPLAIN_MAX) ?? "",
      surTonCode: cleanShort(r.surTonCode, EXPLAIN_MAX) ?? "", notions, exemple: true,
    };
  });
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

/** D7: a roadmap from Claude (min = ROADMAP_MIN) or loaded / edited by the user (min = 1). */
export function cleanRoadmap(raw: unknown, min = ROADMAP_MIN): Roadmap | null {
  return safe(() => {
    const r = loose(raw, ["objectif", "etapes", "validee", "maj"]);
    const list = r && items(r.etapes, READ_MAX);
    if (!r || !list) return null;
    const etapes: RoadmapStep[] = [];
    for (const item of list) {
      if (etapes.length >= ROADMAP_MAX) break;
      const s = loose(item, ["id", "titre", "minutes", "fichiers", "symbole", "etat"]);
      const titre = s && cleanShort(s.titre, STEP_TITLE_MAX);
      const minutes = typeof s?.minutes === "string" && /^\d{1,4}$/.test(s.minutes.trim()) ? Number(s.minutes.trim()) : s?.minutes;
      if (!s || !titre || typeof minutes !== "number" || !Number.isFinite(minutes)) continue;
      const fichiers: string[] = [];
      for (const f of items(s.fichiers, READ_MAX) ?? []) {
        if (fichiers.length < STEP_FILES_MAX && explainable(f) && !fichiers.includes(f)) fichiers.push(f);
      }
      let id = stepId(s.id) && !etapes.some(e => e.id === s.id) ? s.id : `etape-${etapes.length + 1}`;
      for (let n = etapes.length + 1; etapes.some(e => e.id === id); n++) id = `etape-${n}`;
      etapes.push({
        id, titre, minutes: Math.min(STEP_MINUTES_MAX, Math.max(1, Math.round(minutes))), fichiers,
        symbole: cleanShort(s.symbole, NAME_MAX), etat: isEtat(s.etat) ? s.etat : "a_faire",
      });
    }
    if (etapes.length < Math.max(1, min)) return null;
    const maj = typeof r.maj === "string" && ISO.test(r.maj) && !Number.isNaN(Date.parse(r.maj)) ? r.maj : new Date().toISOString();
    return { objectif: cleanShort(r.objectif, GOAL_MAX) ?? "", etapes, validee: r.validee === true, maj };
  });
}

/**
 * Code and files sent to Claude sit between data fences. Format characters, silent marks, variation
 * selectors, tag characters and other default-ignorables are removed first; fullwidth, small and
 * mathematical `<` `>` `/` look-alikes are folded to ASCII and combining marks after `<`, `/`, a backtick
 * or a tilde dropped, so nothing can split or disguise a marker; then a tag-like `<name` / `</name`, or a run of
 * three backticks or tildes, is replaced with a look-alike that closes nothing. Comparisons such as
 * `a < b` are left as they are.
 */
export function neutraliseFence(line: string): string {
  return String(line).replace(LONE_SURROGATE, "").replace(INVISIBLE_MARKS, "")
    .replace(/[\uFF1C\uFE64\u3008\u27E8]/g, "<").replace(/[\uFF1E\uFE65\u3009\u27E9]/g, ">").replace(/[\uFF0F\u2215\u2044\u29F8]/g, "/")
    // NFD splits `≮` into `<` + mark; marks right after a marker character are dropped, the rest recomposed.
    .normalize("NFD").replace(/([<\/`~])\p{M}+/gu, "$1").normalize("NFC")
    .replace(/<(?=[\p{L}_!?])|<(\s*\/\s*)(?=[\p{L}_])/gu, (_m, close: string | undefined) => `\u2039${close ?? ""}`)
    .replace(/`{3,}/g, (m) => "\u02CB".repeat(m.length))
    .replace(/~{3,}/g, (m) => "\u02DC".repeat(m.length));
}

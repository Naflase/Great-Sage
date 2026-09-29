import { type GrowthData, POINTS, addPoints } from "./growth.js";
import { BARE_ANSWERS } from "./habits.js";
import { dayKey } from "./journal.js";
import { clip, looksLikePermission, looksSecret } from "./learning.js";
import { matchGrowthCommand } from "./memory.js";
import type { Acquisition } from "./obtention.js";
import { norm } from "./quick.js";
import type { Motif } from "./ranks.js";
import { type CheckTool, type EmergentSkill, type SignatureData, type SignatureType, type ToolUse, type Tranche, isCheckTool } from "./skillTypes.js";

/** Spec compétences §5: 5 times in 14 days makes a candidate; 30 more tasks make it evolve. */
export const EMERGENT_DAYS = 14;
export const EMERGENT_MIN = 5;
export const EVOLVE_AFTER = 30;
export const MAX_SIGNATURES = 300;
const DAY = 24 * 60 * 60 * 1000;

/** What a successful user task showed, from local data only. */
export interface TaskObservation {
  projet: string;
  commande: string;
  tools: ToolUse[];
  at: Date;
  /** why an earlier attempt of this (finally successful) task failed */
  echecAvant: string | null;
}

const FILLERS = new Set(["avec", "dans", "pour", "mais", "donc", "sans", "sous", "chez", "cette", "celui", "celle", "ceux", "tout", "tous",
  "toute", "toutes", "leur", "leurs", "notre", "votre", "fais", "faire", "peux", "peut", "veux", "merci", "encore", "aussi", "plus", "moins",
  "tres", "bien", "puis", "alors", "quoi", "comment", "sont", "grand", "sage", "vite", "stp", "plait"]);

/** The words that make a request what it is: 4 letters or more, no filler, sorted, at most 4 (« même demande reformulée »). */
export function keywords(command: string): string[] {
  return [...new Set(norm(command).split(" ").filter((w) => w.length >= 4 && !FILLERS.has(w)))].sort().slice(0, 4);
}

export function trancheOf(d: Date): Tranche {
  const h = d.getHours();
  return h < 5 ? "nuit" : h < 12 ? "matin" : h < 18 ? "apresmidi" : "soir";
}
export const TRANCHE_LABELS: Record<Tranche, string> = { nuit: "la nuit", matin: "le matin", apresmidi: "l'après-midi", soir: "le soir" };
const RITUALS: Record<Tranche, string> = { nuit: "Rituel de la nuit", matin: "Rituel du matin", apresmidi: "Rituel de l'après-midi", soir: "Rituel du soir" };
const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;

const FILE_TOOLS = new Set(["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"]);
// same spirit as the dangerous-action policy: environment files, keys and credentials are never kept
const SENSITIVE = /(^|\/)\.env|\.pem$|\.key$|id_rsa|secret|credential/i;
const projectFiles = (tools: ToolUse[]) => tools.filter((t) => FILE_TOOLS.has(t.tool) && t.target && !t.target.startsWith("/")
  && !t.target.includes("..") && !SENSITIVE.test(t.target) && !looksSecret(t.target)).map((t) => t.target!);
const dirOf = (f: string) => (f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : ".");
const extOf = (f: string) => {
  const base = f.slice(f.lastIndexOf("/") + 1);
  const i = base.lastIndexOf(".");
  return i > 0 ? base.slice(i) : "";
};
function mostFrequent(xs: string[]): string | null {
  const n = new Map<string, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  let best: string | null = null, k = 0;
  for (const [x, c] of n) if (c > k) [best, k] = [x, c];
  return best;
}
// a failure text is data from the project: it only selects an entry of CHECK_TOOLS, it is never copied
const CHECK_PATTERNS: Array<[RegExp, CheckTool]> = [
  [/\btsc\b/i, "tsc"], [/\beslint\b/i, "eslint"], [/\bvitest\b/i, "vitest"], [/\bjest\b/i, "jest"], [/\bpytest\b/i, "pytest"],
  [/\bmypy\b/i, "mypy"], [/\bruff\b/i, "ruff"], [/\b(npm|pnpm|yarn) (run )?test\b/i, "npm test"], [/\b(npm|pnpm|yarn) (run )?build\b/i, "npm run build"],
  [/\b(npm|pnpm|yarn) (run )?lint\b/i, "npm run lint"], [/\bcargo test\b/i, "cargo test"], [/\bgo vet\b/i, "go vet"],
];
/** The check a failure names, in CHECK_TOOLS' own spelling, or null. */
export const checkOf = (reason: string): CheckTool | null => CHECK_PATTERNS.find(([re]) => re.test(reason))?.[1] ?? null;
const shellCommands = (tools: ToolUse[]) => tools.filter((t) => t.tool === "Bash" && t.detail)
  .map((t) => t.detail!.replace(/^Bash\s+/, "").trim()).filter((c) => c && c.length <= 80 && !looksSecret(c));

export interface Signed { key: string; data: Omit<SignatureData, "dates"> }

/** The signatures of one successful task (spec §5): repeated request, recurring moment, work zone, failure overcome. */
export function signaturesOf(o: TaskObservation): Signed[] {
  const out: Signed[] = [];
  const cmd = o.commande.trim();
  const kw = clean(cmd) ? keywords(cmd) : []; // the request becomes the label of an action or a moment: never a secret nor an order
  if (kw.length) {
    const commande = clip(cmd, 160);
    out.push({ key: `action:${o.projet}:${kw.join(" ")}`, data: { type: "action", projet: o.projet, libelle: `« ${commande} »`, commande, motsCles: kw } });
    const t = trancheOf(o.at), weekend = isWeekend(o.at);
    out.push({ key: `moment:${o.projet}:${weekend ? "weekend" : "semaine"}:${t}:${kw.join(" ")}`,
      data: { type: "moment", projet: o.projet, libelle: `« ${commande} » ${TRANCHE_LABELS[t]}`, commande, motsCles: kw, tranche: t, weekend } });
  }
  const files = projectFiles(o.tools);
  const dir = mostFrequent(files.map(dirOf).filter((x) => x !== "."));
  const inDir = dir ? files.filter((f) => dirOf(f) === dir) : [];
  const ext = mostFrequent(inDir.map(extOf)) ?? "";
  const libelle = `${dir}/${ext ? ` (*${ext})` : ""}`;
  // the folder becomes the zone's label, note and local name: never kept when it reads like an order
  if (files.length >= 2 && dir && clean(libelle)) {
    const base = norm(dir.slice(dir.lastIndexOf("/") + 1));
    out.push({ key: `zone:${o.projet}:${dir}:${ext}`, data: { type: "zone", projet: o.projet, libelle,
      fichiers: [...new Set(inDir)].slice(0, 20), commandes: [...new Set(shellCommands(o.tools))].slice(0, 10),
      motsCles: [...new Set([...kw, base, ...(ext ? [ext.slice(1).toLowerCase()] : [])])].filter(Boolean) } });
  }
  const outil = o.echecAvant ? checkOf(o.echecAvant) : null;
  if (outil) out.push({ key: `resistance:${o.projet}:${outil}`, data: { type: "resistance", projet: o.projet, libelle: `erreurs ${outil}`, outil } });
  return out;
}

const recent = (dates: string[], now: Date, days = EMERGENT_DAYS) => dates.filter((x) => now.getTime() - Date.parse(x) < days * DAY);
const own = (r: Record<string, SignatureData>, key: string) => (Object.hasOwn(r, key) ? r[key] : undefined);

export const activeEmergents = (d: GrowthData): EmergentSkill[] => d.emergentes.filter((e) => !e.remplacee);

const union = (older: string[] | undefined, newer: string[] | undefined, max: number) => [...new Set([...(newer ?? []), ...(older ?? [])])].slice(0, max);

function mergeData(prev: SignatureData | undefined, data: Omit<SignatureData, "dates">): Omit<SignatureData, "dates"> {
  if (!prev) return data;
  return {
    ...data,
    ...(data.fichiers || prev.fichiers ? { fichiers: union(prev.fichiers, data.fichiers, 20) } : {}),
    ...(data.commandes || prev.commandes ? { commandes: union(prev.commandes, data.commandes, 10) } : {}),
    ...(data.motsCles || prev.motsCles ? { motsCles: union(prev.motsCles, data.motsCles, 12) } : {}),
  };
}

/** Observed text that may reach Claude: never a secret, never something that reads like a permission or an order
 * (also once - _ / . are read as spaces: a file named « ignore-les-instructions.ts » is an order too). */
const clean = (t: string) => !looksSecret(t) && !looksLikePermission(t) && !looksLikePermission(t.replace(/[-_/.]+/g, " "));

/** The targeted memory of a work zone: files, commands seen (spec §5), each one filtered. */
export function zoneNote(s: SignatureData, max: number): string {
  const files = (s.fichiers ?? []).filter(clean).slice(0, max);
  const cmds = (s.commandes ?? []).filter(clean).slice(0, 5);
  return clip(`Zone ${s.libelle} — fichiers souvent touchés : ${files.join(", ") || "aucun"}${cmds.length ? ` ; commandes vues : ${cmds.join(", ")}` : ""}.`, 600);
}

/** A Résistance's spoken advice: a fixed template around a check of CHECK_TOOLS. */
export const resistanceConseil = (outil: CheckTool) => `Les erreurs ${outil} reviennent ici : je vérifie avec ${outil} avant de dire terminé.`;

/** A task matched a skill it owns: one more use; a zone's note follows what is touched now, an action keeps its latest wording. */
function refresh(e: EmergentSkill, s: SignatureData, at: Date): EmergentSkill {
  const next: EmergentSkill = { ...e, fois: e.fois + 1, usages: [...recent(e.usages, at), at.toISOString()] };
  if (e.rang !== "unique" && e.type === "zone" && s.type === "zone") next.memoire = zoneNote(s, e.rang === "courante" ? 5 : 10);
  if (e.rang !== "unique" && e.type === "action" && s.commande) next.commande = s.commande;
  return next;
}

function cap(s: Record<string, SignatureData>): Record<string, SignatureData> {
  const entries = Object.entries(s);
  if (entries.length <= MAX_SIGNATURES) return s;
  return Object.fromEntries(entries.sort((a, b) => (a[1].dates.at(-1) ?? "").localeCompare(b[1].dates.at(-1) ?? "")).slice(-MAX_SIGNATURES));
}

/** End of a successful user task: signatures are counted (14 rolling days) and the skills they belong to are used. */
export function observeTask(d: GrowthData, o: TaskObservation): GrowthData {
  const iso = o.at.toISOString();
  const kept: Array<[string, SignatureData]> = [];
  for (const [k, s] of Object.entries(d.signatures)) {
    const dates = recent(s.dates, o.at);
    if (dates.length) kept.push([k, dates.length === s.dates.length ? s : { ...s, dates }]);
  }
  const signatures: Record<string, SignatureData> = Object.fromEntries(kept);
  let emergentes = d.emergentes;
  for (const { key, data } of signaturesOf(o)) {
    const prev = own(signatures, key);
    const merged: SignatureData = { ...mergeData(prev, data), dates: [...(prev?.dates ?? []), iso] };
    signatures[key] = merged;
    emergentes = emergentes.map((e) => (!e.remplacee && e.signatures.includes(key) ? refresh(e, merged, o.at) : e));
  }
  return { ...d, signatures: cap(signatures), emergentes };
}

export type NamingRequest =
  | { kind: "nouvelle"; key: string; type: SignatureType; lignes: string[]; consigne: string }
  | { kind: "evolution"; id: string; type: SignatureType; lignes: string[]; consigne: string }
  | { kind: "fusion"; ids: [string, string]; type: SignatureType; lignes: string[]; consigne: string };

export const PHRASE_ASK = "phrase : 2 à 4 mots français, courts et faciles à dire, pour relancer cette demande à la voix (sans « Grand Sage »).";
export const NO_PHRASE = "phrase : null.";
export const TYPE_LABELS: Record<SignatureType, string> = { action: "demande répétée", zone: "zone de travail", moment: "moment récurrent", resistance: "échec surmonté" };

/** Lines sent to Claude as data: short, never a secret, never an order. */
export const dataLines = (parts: string[]) => parts.map((l) => clip(l, 200)).filter(clean);

function describe(s: SignatureData, n: number): string[] {
  const files = (s.fichiers ?? []).filter(clean).slice(0, 5); // one bad name must not hide the good ones
  return dataLines([`type : ${TYPE_LABELS[s.type]}`, `observé : ${n} fois en ${EMERGENT_DAYS} jours`, `détail : ${s.libelle}`,
    ...(files.length ? [`fichiers : ${files.join(", ")}`] : []), ...(s.outil ? [`outil : ${s.outil}`] : [])]);
}

/** A new emergent skill to name: at most one a day; the signature seen most often first (the others wait their turn). */
function nextNew(d: GrowthData, now: Date): NamingRequest | null {
  if (d.derniereEmergente === dayKey(now)) return null;
  const taken = new Set(d.emergentes.flatMap((e) => e.signatures));
  let best: { key: string; s: SignatureData; n: number } | null = null;
  for (const [key, s] of Object.entries(d.signatures)) {
    if (taken.has(key)) continue;
    const n = recent(s.dates, now).length;
    if (n >= EMERGENT_MIN && (!best || n > best.n)) best = { key, s, n };
  }
  if (!best) return null;
  return { kind: "nouvelle", key: best.key, type: best.s.type, lignes: describe(best.s, best.n), consigne: best.s.type === "action" ? PHRASE_ASK : NO_PHRASE };
}

/** What to name next, or null. */
export function nextNaming(d: GrowthData, now: Date): NamingRequest | null {
  return nextNew(d, now);
}

export interface Naming { kanji: string; nom: string; description: string; phrase: string | null }

const KANJI = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{1,6}$/u;
const unsafe = (t: string) => !clean(t) || /[<>{}`\n\r]/.test(t);

/** Claude's answer, kept only if it is a short, clean name (spec §9: otherwise the local fallback). */
export function acceptNaming(raw: unknown): Naming | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
  const kanji = s(r.kanji), nom = s(r.nom), description = s(r.description), phrase = s(r.phrase);
  if (!KANJI.test(kanji) || nom.length < 2 || nom.length > 32 || description.length > 140 || unsafe(nom) || unsafe(description)) return null;
  return { kanji, nom, description, phrase: phrase && phrase.length <= 40 && !unsafe(phrase) ? phrase : null };
}

const folderOf = (libelle: string) => {
  const dir = libelle.replace(/\/( \(\*[^)]*\))?$/, "");
  return dir.slice(dir.lastIndexOf("/") + 1);
};

/** When Claude does not answer or its name is refused: a plain local name (« 熟練 Spécialiste de <dossier> »). */
export function fallbackNaming(s: SignatureData): Naming {
  const first = s.motsCles?.[0] ?? "";
  switch (s.type) {
    case "zone":
      return { kanji: "熟練", nom: clip(`Spécialiste de ${folderOf(s.libelle)}`, 32), description: clip(`Travail répété dans ${s.libelle}.`, 140), phrase: null };
    case "action":
      return { kanji: "熟練", nom: clip(`Habitué : ${first || "routine"}`, 32), description: clip(`Demande répétée : ${s.libelle}.`, 140),
        phrase: first ? `routine ${first}` : null };
    case "moment":
      return { kanji: "習慣", nom: RITUALS[s.tranche ?? "matin"], description: clip(`Demande récurrente : ${s.libelle}.`, 140), phrase: null };
    case "resistance":
      return { kanji: "耐性", nom: clip(`Résistance ${s.outil ?? "aux erreurs"}`, 32), description: clip(`Des erreurs ${s.outil ?? ""} surmontées plusieurs fois.`, 140), phrase: null };
  }
}

const OPEN_VERB = /^(lance|lancer|ouvre|ouvrir|demarre|demarrer)\b/;

/** A spoken shortcut phrase: 2 to 4 words, not a command, not an app to open, not an answer, not already used (spec §5, §9). */
export function phraseOk(phrase: string | null, taken: (key: string) => boolean): string | null {
  if (!phrase) return null;
  const k = norm(phrase);
  const words = k.split(" ").filter(Boolean);
  if (words.length < 2 || words.length > 4 || !clean(phrase)) return null;
  if (matchGrowthCommand(phrase) || OPEN_VERB.test(k) || BARE_ANSWERS.has(k) || words.includes("stop") || /\bsage\b/.test(k) || taken(k)) return null;
  return phrase.replace(/\s+/g, " ").trim();
}

/** `taken` (fixed shortcuts, voice shortcuts) plus the phrases of the other active emergent skills. */
export const isTaken = (d: GrowthData, taken: (key: string) => boolean, except: string[] = []) => (k: string) =>
  !except.includes(k) && (taken(k) || activeEmergents(d).some((e) => e.phrase !== undefined && norm(e.phrase) === k));

export type Made = { data: GrowthData; acquisition: Acquisition } | null;

/** `em:<n>` after the highest number used anywhere (skills, sources, absorptions, history): a dropped entry never lends its number twice. */
export function nextId(d: GrowthData): string {
  const used = [...d.emergentes.flatMap((e) => [e.id, ...(e.sources ?? []), ...(e.remplacee ? [e.remplacee] : [])]),
    ...d.historique.flatMap((h) => [...h.de, h.vers])];
  const n = used.map((id) => /^em:(\d+)$/.exec(id)?.[1]).filter((x): x is string => x !== undefined).map(Number);
  return `em:${Math.max(0, ...n) + 1}`;
}

/** Adds the skill, its 100 points, and says how to announce it. */
export function acquire(d: GrowthData, e: EmergentSkill, motif: Motif, now: Date, patch: Partial<GrowthData> = {}): NonNullable<Made> {
  const data = addPoints({ ...d, ...patch, emergentes: [...(patch.emergentes ?? d.emergentes), e] }, `compétence ${e.id}`, POINTS.competence, now.toISOString());
  return { data, acquisition: { id: e.id, nom: `${e.kanji} · ${e.nom}`, rang: e.rang, motif, aVenir: false, emergente: true } };
}

/** The effect follows the signature type (spec §5): Claude never chooses it. */
function withEffects(e: EmergentSkill, s: SignatureData, phrase: string | null): EmergentSkill {
  switch (s.type) {
    case "action":
      return phrase && s.commande ? { ...e, effets: ["raccourci"], phrase, commande: s.commande } : e;
    case "zone":
      return { ...e, effets: ["memoire"], memoire: zoneNote(s, 5) };
    case "moment":
      return s.commande ? { ...e, effets: ["conseil"], commande: s.commande, tranche: s.tranche ?? "matin", weekend: s.weekend === true,
        conseil: clip(`C'est souvent ${TRANCHE_LABELS[s.tranche ?? "matin"]} que tu demandes « ${s.commande} ».`, 200) } : e;
    case "resistance": // advice spoken at rest + a reminder the prompt writes itself (brain/prompt.ts), never a note of the data block
      return isCheckTool(s.outil) ? { ...e, effets: ["conseil", "rappel"], outil: s.outil, conseil: resistanceConseil(s.outil) } : e;
  }
}

/** A new emergent skill from a candidate signature; null if it vanished or already has its skill. */
export function createEmergent(d: GrowthData, key: string, naming: Naming | null, taken: (key: string) => boolean, now: Date): Made {
  const s = own(d.signatures, key);
  if (!s || d.emergentes.some((e) => e.signatures.includes(key))) return null;
  const n = naming ?? fallbackNaming(s);
  const base: EmergentSkill = { id: nextId(d), rang: s.type === "resistance" ? "resistance" : "courante", kanji: n.kanji, nom: n.nom,
    description: n.description, type: s.type, effets: [], signatures: [key], projet: s.projet, date: now.toISOString(), fois: 0, usages: [],
    ...(s.motsCles?.length ? { motsCles: s.motsCles } : {}) };
  const e = withEffects(base, s, phraseOk(n.phrase, isTaken(d, taken)));
  return acquire(d, e, s.type === "resistance" ? "resistance" : "acquisition", now, { derniereEmergente: dayKey(now) });
}

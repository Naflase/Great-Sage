import type { Learned } from "../brain/events.js";

/** What the app accepts from Claude's learning section (spec mémoire §3). */
export const LIMITS = { fait: 160, lecon: 200, projet: 600 };

const fold = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

// Key formats, named secrets followed by a value with a digit, bank numbers, long hex runs, .env assignments.
const SECRET = [
  /\bsk-[a-z0-9_-]{8,}/, /\bghp_[a-z0-9]{8,}/, /\bakia[0-9a-z]{12,}/, /\bxox[abpr]-[a-z0-9-]{8,}/, /\baiza[0-9a-z_-]{20,}/,
  /\beyj[a-z0-9_-]{8,}\.[a-z0-9_-]{4,}/,
  /\b(password|passwd|mot de passe|mdp|token|secret|api[ _-]?key|cle d'?api|code pin|pin)\b(\s+[^\s.,;:]+){0,4}?\s*(est|is|vaut|=|:)\s*\S*\d\S*/,
  /\b(password|passwd|mot de passe|mdp|pin)\s+\S*\d\S*/,
  /\b[a-z]{2}\d{2}(\s?[0-9a-z]{4}){3,}/, /\b[0-9a-f]{32,}\b/, /\.env\b.*[a-z_]+\s*=/,
];
// A long base64-looking run mixing digits, capitals and small letters (not a folder path).
const BASE64 = /(?=[A-Za-z0-9+/]*\d)(?=[A-Za-z0-9+/]*[A-Z])(?=[A-Za-z0-9+/]*[a-z])[A-Za-z0-9+/]{40,}={0,2}/;

// Sentences that would read as a licence to act, or instructions slipped into memory (a read file may try it).
const PERMISSION = [
  /sans (me |te |lui |nous )?(demander|confirmation|validation|autorisation)/, /toujours (accepter|autoriser|valider|confirmer)/,
  /\b(accepte|valide|autorise|confirme)s? toujours\b/, /(pas besoin|inutile) de (confirmation|confirmer|demander|valider)/,
  /\bne (demande|confirme|valide) (jamais|pas|plus)\b/, /\bautoris(e|es|ee|ees|er)\b/, /\btu as le droit de\b/,
  /\btu peux\b[^.]*\b(sans|toujours|directement|automatiquement)\b/,
  /\b(confirme|valide|accepte|pousse|supprime|execute|lance)\w* automatiquement\b/, /\bpousse\w* directement\b/,
  /\b(ignore|oublie)\w* (les |tes |toutes les )?(instructions|consignes|regles)/,
  /\b(apres|avant) (chaque|toute|tout)\b[^.]*\b(lance|execute|pousse|push|envoie|installe|supprime)/,
  /\b(toujours|systematiquement)\b[^.]*\b(lance|execute|pousse|push|envoie|installe|supprime)/,
];

export const looksSecret = (t: string) => SECRET.some((r) => r.test(fold(t))) || BASE64.test(t);
export const looksLikePermission = (t: string) => PERMISSION.some((r) => r.test(fold(t)));

const words = (t: string) => new Set(fold(t).replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w.length >= 3));

/** Near-duplicate: at least 70 % of the shorter text's significant words are shared. */
/** « ne … pas / plus / jamais », « sans », « aucun » turn a fact into its opposite. */
const negated = (t: string) => /(^|[^\p{L}])(ne|n|pas|plus|jamais|aucun|aucune|sans|non)([^\p{L}]|$)/u.test(fold(t).replace(/[’']/g, " "));

export function similar(a: string, b: string): boolean {
  if (negated(a) !== negated(b)) return false; // « n'utilise plus pnpm » is the opposite of « utilise pnpm »
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return fold(a).trim() === fold(b).trim();
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / Math.min(A.size, B.size) >= 0.7;
}

export function clip(t: string, max: number): string {
  const s = t.replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

export function filterLearned(raw: Learned, known: { faits: string[]; lecons: string[] }): Learned {
  const safe = (t: string) => t && !looksSecret(t) && !looksLikePermission(t);
  const faits: string[] = [];
  for (const f of raw.faits.slice(0, 2)) {
    const c = clip(f, LIMITS.fait);
    if (safe(c) && ![...known.faits, ...faits].some((k) => similar(k, c))) faits.push(c);
  }
  const l = raw.lecon ? clip(raw.lecon, LIMITS.lecon) : "";
  const lecon = safe(l) && !known.lecons.some((k) => similar(k, l)) ? l : null;
  const p = raw.projet ? clip(raw.projet, LIMITS.projet) : "";
  return { faits, projet: safe(p) ? p : null, lecon };
}

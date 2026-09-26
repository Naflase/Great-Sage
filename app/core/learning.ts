import type { Learned } from "../brain/events.js";

/** What the app accepts from Claude's learning section (spec mémoire §3). */
export const LIMITS = { fait: 160, lecon: 200, projet: 600 };

const fold = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

// Key formats, named secrets followed by a value, long hex or base64 runs, .env assignments.
const SECRET = [
  /\bsk-[a-z0-9_-]{8,}/, /\bghp_[a-z0-9]{8,}/, /\bakia[0-9a-z]{12,}/,
  /\b(password|passwd|mot de passe|mdp|token|secret|api[ _-]?key|cle d'?api)\b\s*(est|is|=|:)\s*\S+/,
  /\b[0-9a-f]{32,}\b/, /[a-z0-9+/]{40,}={0,2}/, /\.env\b.*[a-z_]+\s*=/,
];

// Sentences that would read as a licence to act (information is never a permission).
const PERMISSION = [
  /sans (me |te |lui |nous )?demander/, /toujours (accepter|autoriser|valider|confirmer)/,
  /pas besoin de (confirmation|demander|valider)/, /\bautorise[es]?\s+a\b/, /\b(tu peux|tu as le droit de)\b/,
];

export const looksSecret = (t: string) => SECRET.some((r) => r.test(fold(t)));
export const looksLikePermission = (t: string) => PERMISSION.some((r) => r.test(fold(t)));

const words = (t: string) => new Set(fold(t).replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w.length >= 3));

/** Near-duplicate: at least 70 % of the shorter text's significant words are shared. */
export function similar(a: string, b: string): boolean {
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

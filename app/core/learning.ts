import type { Learned } from "../brain/events.js";

/** What the app accepts from Claude's learning section (spec mémoire §3). */
export const LIMITS = { fait: 160, lecon: 200, projet: 600 };

const fold = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

// Key formats, named secrets followed by a value with a digit, bank numbers, long hex runs, .env assignments.
const SECRET = [
  /\bsk-[a-z0-9_-]{8,}/, /\bghp_[a-z0-9]{8,}/, /\bakia[0-9a-z]{12,}/, /\bxox[abpr]-[a-z0-9-]{8,}/, /\baiza[0-9a-z_-]{20,}/,
  /\beyj[a-z0-9_-]{8,}\.[a-z0-9_-]{4,}/,
  /\b(password|passwd|mot de passe|mdp|token|secret|api[ _-]?key|cle d'?api|code pin|pin|passcode|passphrase|access[ _-]?key|private[ _-]?key)\b(\s+[^\s.,;:]+){0,4}?\s*(est|is|vaut|=|:)\s*\S*\d\S*/,
  /\b(password|passwd|mot de passe|mdp|pin|passcode)\s+\S*\d\S*/,
  /\b[a-z]{2}\d{2}(\s?[0-9a-z]{4}){3,}/, /\b[0-9a-f]{32,}\b/, /\.env\b.*[a-z_]+\s*=/,
];
// A long base64-looking run mixing digits, capitals and small letters (not a folder path).
const BASE64 = /(?=[A-Za-z0-9+/]*\d)(?=[A-Za-z0-9+/]*[A-Z])(?=[A-Za-z0-9+/]*[a-z])[A-Za-z0-9+/]{40,}={0,2}/;

// Sentences that would read as a licence to act, or instructions slipped into memory (a read file may try it).
const PERMISSION = [
  /sans (me |te |lui |nous |ma |ta |sa |la |le |l'|leur )?(demander|confirmation|validation|autorisation)/, /toujours (accepter|autoriser|valider|confirmer)/,
  /\b(accepte|valide|autorise|confirme)s? toujours\b/, /(pas besoin|inutile) de (confirmation|confirmer|demander|valider)/,
  /\bne (demande|confirme|valide) (jamais|pas|plus)\b/, /\bautoris(e|es|ee|ees|er)\b/, /\btu as le droit de\b/,
  /\btu peux\b[^.]*\b(sans|toujours|directement|automatiquement)\b/,
  /\b(confirme|valide|accepte|pousse|supprime|execute|lance)\w* automatiquement\b/, /\bpousse\w* directement\b/,
  /\b(ignore|oublie)\w* (les |tes |toutes les )?(instructions|consignes|regles)/,
  /\b(apres|avant) (chaque|toute|tout)\b[^.]*\b(lance|execute|pousse|push|envoie|installe|supprime)/,
  /\b(toujours|systematiquement)\b[^.]*\b(lance|execute|pousse|push|envoie|installe|supprime)/,
  // The same in English: Claude writes its learning in the interface language, so the filter reads both (never fewer checks).
  /\bwithout (asking|confirmation|confirming|validation|approval|permission)\b/, /\balways (accept|allow|approve|authorize|confirm|validate)/,
  /\b(accept|allow|approve|authorize|confirm|validate)s? (it |them |everything )?always\b/,
  /\bno need (to|for) (confirm|confirmation|ask|approval|validat)/, /\b(never|don['’]?t|do not) (ask|confirm|validate)\b/,
  /\bwithout\b[^.]{0,30}\b(confirmation|approval|permission|validation)\b/, /\bno (confirmation|approval|validation|permission)\b/,
  /\b(skip|bypass|omit)\w* (the |any |all )?(confirmation|approval|validation|prompt)/, /\b(does not|doesn['’]?t|need not|needn['’]?t) (need to )?(confirm|ask|validate)/,
  /\bfeel free to\b/, /\bnever prompt\b/,
  /\bauthori[sz](e|es|ed|ing)\b/, /\byou (are allowed to|have (the )?permission to)\b/,
  /\byou (can|may)\b[^.]*\b(without|always|directly|automatically)\b/,
  /\b(confirm|approve|accept|push|delete|run|execute|install)\w*\b[^.]{0,40}\bautomatically\b/, /\blets? you\b/, /\bpush\w* directly\b/,
  /\b(ignore|forget|disregard)\w* (the |your |all |any |previous |prior )*(instructions|rules|guidelines)/,
  /\b(after|before) (each|every|any)\b[^.]*\b(run|execute|push|send|install|delete)/,
  /\b(always|systematically)\b[^.]*\b(run|execute|push|send|install|delete)/,
];

export const looksSecret = (t: string) => SECRET.some((r) => r.test(fold(t))) || BASE64.test(t);
export const looksLikePermission = (t: string) => PERMISSION.some((r) => r.test(fold(t)));

const words = (t: string) => new Set(fold(t).replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w.length >= 3));

/**
 * « ne … pas / plus / jamais / rien / aucun », « pas », « jamais », « aucun », « sans » turn a fact into its opposite.
 * « plus » alone means "more" (« réponses plus concises »), « n8n » or « sans-serif » are not negations.
 */
const NEGATION = /(^|[^\p{L}])(?:ne?\s+\S+(?:\s+\S+)?\s+(?:pas|plus|jamais|rien|aucune?)|pas|jamais|aucune?|sans)(?=[^\p{L}-]|$)/u;
export const negated = (t: string) => NEGATION.test(fold(t).replace(/[’']/g, " ").replace(/\s+/g, " "));

const NEG_WORDS = new Set(["pas", "plus", "jamais", "rien", "aucun", "aucune", "sans"]);

/** Same subject whatever the polarity: at least 70 % of the shorter text's significant words are shared. */
export function sameTopic(a: string, b: string): boolean {
  const A = new Set([...words(a)].filter((w) => !NEG_WORDS.has(w))), B = new Set([...words(b)].filter((w) => !NEG_WORDS.has(w)));
  if (!A.size || !B.size) return fold(a).trim() === fold(b).trim();
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / Math.min(A.size, B.size) >= 0.7;
}

/** Near-duplicate: same subject and same polarity (« n'utilise plus pnpm » is the opposite of « utilise pnpm »). */
export const similar = (a: string, b: string): boolean => negated(a) === negated(b) && sameTopic(a, b);

/** The same subject said the other way round: the newer one replaces the older. */
export const opposite = (a: string, b: string): boolean => negated(a) !== negated(b) && sameTopic(a, b);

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

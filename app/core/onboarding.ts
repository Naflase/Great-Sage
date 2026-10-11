import type { Tranche } from "./skillTypes.js";

export interface OnboardingParams {
  durationMs: number;
  tranche: Tranche;
  voiceFound: boolean;
  nameGiven: boolean;
  refreshes: number;
  introSkipped: boolean;
}

export type BirthSkillId =
  | "eveil-eclair" | "eveil-mesure" | "eveil-patient"
  | "aube" | "plein-jour" | "crepuscule" | "nuit"
  | "voix-choisie" | "nom-recu" | "perseverance" | "contemplation";

export const BIRTH_SKILLS: Record<BirthSkillId, { kanji: string; nom: string; parametre: string }> = {
  "eveil-eclair": { kanji: "電光覚醒", nom: "Éveil éclair", parametre: "configuration en moins de 90 s" },
  "eveil-mesure": { kanji: "平静覚醒", nom: "Éveil mesuré", parametre: "configuration de 90 s à 4 min" },
  "eveil-patient": { kanji: "忍耐覚醒", nom: "Éveil patient", parametre: "configuration en plus de 4 min" },
  aube: { kanji: "暁生", nom: "Né de l'aube", parametre: "premier lancement le matin" },
  "plein-jour": { kanji: "昼生", nom: "Né du plein jour", parametre: "premier lancement l'après-midi" },
  crepuscule: { kanji: "夕生", nom: "Né du crépuscule", parametre: "premier lancement le soir" },
  nuit: { kanji: "夜生", nom: "Né de la nuit", parametre: "premier lancement la nuit" },
  "voix-choisie": { kanji: "選声", nom: "Voix choisie", parametre: "modèle de voix posé" },
  "nom-recu": { kanji: "命名", nom: "Nom reçu", parametre: "nom donné" },
  perseverance: { kanji: "再試", nom: "Nouvel essai", parametre: "2 rafraîchissements ou plus" },
  contemplation: { kanji: "観照", nom: "Contemplation", parametre: "intro vue en entier" },
};

const MOMENT: Record<Tranche, BirthSkillId> = {
  matin: "aube", apresmidi: "plein-jour", soir: "crepuscule", nuit: "nuit",
};

export function awardBirthSkills(p: OnboardingParams): BirthSkillId[] {
  const duration: BirthSkillId =
    p.durationMs < 90_000 ? "eveil-eclair" : p.durationMs > 240_000 ? "eveil-patient" : "eveil-mesure";
  const out: BirthSkillId[] = [duration, MOMENT[p.tranche]];
  if (p.voiceFound) out.push("voix-choisie");
  if (p.nameGiven) out.push("nom-recu");
  if (p.refreshes >= 2) out.push("perseverance");
  if (!p.introSkipped) out.push("contemplation");
  return out; // every earned skill; the final sequence shows at most 5 cards (spec §5)
}

const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;

/** Katakana letters, the long vowel mark ー and the middle dot ・; ASCII or ideographic spaces between words. */
const READING = /^[\u30a1-\u30fa\u30fc\u30fb \u3000]+$/u;
const KATAKANA_LETTER = /[\u30a1-\u30fa]/u;
export const MAX_READING = 24;

/** How to pronounce the name (katakana only, 1 to 24 characters, at least one letter); anything else is refused (null), never repaired. */
export function cleanReading(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.replace(/[ \u3000]+/g, " ").trim();
  if (!s || [...s].length > MAX_READING || !READING.test(s) || !KATAKANA_LETTER.test(s)) return null;
  return s;
}

export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.replace(UNSAFE, "").replace(/\s+/g, " ").trim();
  return s ? [...s].slice(0, 40).join("").trim() || null : null;
}

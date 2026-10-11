import { t } from "./i18n.js";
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
  "eveil-eclair": { kanji: "電光覚醒", get nom() { return t("onboarding.birth.flashName"); }, get parametre() { return t("onboarding.birth.flashParameter"); } },
  "eveil-mesure": { kanji: "平静覚醒", get nom() { return t("onboarding.birth.measuredName"); }, get parametre() { return t("onboarding.birth.measuredParameter"); } },
  "eveil-patient": { kanji: "忍耐覚醒", get nom() { return t("onboarding.birth.patientName"); }, get parametre() { return t("onboarding.birth.patientParameter"); } },
  aube: { kanji: "暁生", get nom() { return t("onboarding.birth.dawnName"); }, get parametre() { return t("onboarding.birth.dawnParameter"); } },
  "plein-jour": { kanji: "昼生", get nom() { return t("onboarding.birth.dayName"); }, get parametre() { return t("onboarding.birth.dayParameter"); } },
  crepuscule: { kanji: "夕生", get nom() { return t("onboarding.birth.duskName"); }, get parametre() { return t("onboarding.birth.duskParameter"); } },
  nuit: { kanji: "夜生", get nom() { return t("onboarding.birth.nightName"); }, get parametre() { return t("onboarding.birth.nightParameter"); } },
  "voix-choisie": { kanji: "選声", get nom() { return t("onboarding.birth.voiceName"); }, get parametre() { return t("onboarding.birth.voiceParameter"); } },
  "nom-recu": { kanji: "命名", get nom() { return t("onboarding.birth.nameName"); }, get parametre() { return t("onboarding.birth.nameParameter"); } },
  perseverance: { kanji: "再試", get nom() { return t("onboarding.birth.retryName"); }, get parametre() { return t("onboarding.birth.retryParameter"); } },
  contemplation: { kanji: "観照", get nom() { return t("onboarding.birth.contemplationName"); }, get parametre() { return t("onboarding.birth.contemplationParameter"); } },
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

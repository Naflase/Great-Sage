import { MESSAGES, getLanguage, type Language, type MessageKey } from "./i18n.js";

/**
 * Display text of the catalogue skills (spec 2026-10-11 « version anglaise »): the catalogue keeps French as its source,
 * every screen asks here for the name and the effect in the ACTIVE language. Pure; no import of the catalogue (it imports us).
 * Keys: skill.<camelCaseId>.nom / .effet (hyphens become camelCase). The 11 birth skills (ids « naissance-… ») are named by the onboarding table.
 */
const BIRTH_NAME_KEYS: Record<string, MessageKey> = {
  "naissance-eveil-eclair": "onboarding.birth.flashName",
  "naissance-eveil-mesure": "onboarding.birth.measuredName",
  "naissance-eveil-patient": "onboarding.birth.patientName",
  "naissance-aube": "onboarding.birth.dawnName",
  "naissance-plein-jour": "onboarding.birth.dayName",
  "naissance-crepuscule": "onboarding.birth.duskName",
  "naissance-nuit": "onboarding.birth.nightName",
  "naissance-voix-choisie": "onboarding.birth.voiceName",
  "naissance-nom-recu": "onboarding.birth.nameName",
  "naissance-perseverance": "onboarding.birth.retryName",
  "naissance-contemplation": "onboarding.birth.contemplationName",
};

/** « pensee-acceleree » → « penseeAcceleree »: message keys have no hyphen. */
const keyId = (id: string): string => id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

const lookup = (lang: Language, key: string): string | undefined => {
  const dict: Record<string, string> = MESSAGES[lang] ?? MESSAGES.fr;
  return Object.hasOwn(dict, key) ? dict[key] : undefined;
};

/** The name of a catalogue skill in one given language; undefined for an id the catalogue does not know (emergent, portal). */
export const skillNameIn = (id: string, lang: Language): string | undefined =>
  lookup(lang, BIRTH_NAME_KEYS[id] ?? `skill.${keyId(id)}.nom`);

/** The effect text of a catalogue skill in one given language; undefined when it has none (a plain title). */
export const skillEffectIn = (id: string, lang: Language): string | undefined => lookup(lang, `skill.${keyId(id)}.effet`);

/** The skill's name in the active language; `fallback` (default the id) when the catalogue does not know it. */
export const localizedSkillName = (id: string, fallback: string = id): string => skillNameIn(id, getLanguage()) ?? fallback;

/** The skill's effect text in the active language; `fallback` (default none) when it has no text. */
export const localizedSkillEffect = (id: string, fallback = ""): string => skillEffectIn(id, getLanguage()) ?? fallback;

/**
 * French messages: the reference dictionary. Every other language has exactly these keys (core/tests/i18n.test.ts).
 * Keys are stable dotted names; parameters are named ({nom}) and never built by concatenation.
 * Naming rule: the character is « Grand Sage » in French and « Great Sage » in English, everywhere it is shown.
 */
export const fr = {
  "app.name": "Grand Sage",
  "onboarding.title": "Naissance — {name}",
  "onboarding.intro.title": "Compétence unique « {name} » acquise.",
  "onboarding.voice.title": "Vérification de la voix",
  "onboarding.voice.tag": "VOIX · NOTICE",
  "onboarding.name.title": "Quel est ton nom ?",
  "onboarding.name.tag": "ATTRIBUTION DU NOM",
  "onboarding.fin.title": "Fin du parcours",
  /** The language's own name, as its speakers write it (the choice buttons, the menu). */
  "language.name": "Français",

  // First-launch language choice: shown in both languages at once, before the intro.
  "lang.title": "Langue",
  "lang.lead": "Choisis ta langue. Tu pourras la changer plus tard dans le menu.",
  "lang.choose": "Choisir le français",
  "lang.error": "La langue n'a pas pu être enregistrée. Réessaie.",

  // Ring menu
  "menu.language": "Langue",
  "menu.language.question": "Quelle langue ?",
  "menu.language.auto": "Auto (système)",
  "menu.back": "Retour",
};

export type Messages = typeof fr;
export type MessageKey = keyof Messages;

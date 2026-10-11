import type { Messages } from "./fr.js";

/**
 * English messages (American English). Exactly the keys of fr.ts, with the same {params}.
 * Naming rule: the character is « Great Sage » here, never « Grand Sage » (the wake word still accepts both).
 */
export const en = {
  "app.name": "Great Sage",
  "onboarding.title": "Birth — {name}",
  "onboarding.intro.title": "Unique skill “{name}” acquired.",
  "onboarding.voice.title": "Voice check",
  "onboarding.voice.tag": "VOICE · NOTICE",
  "onboarding.name.title": "What is your name?",
  "onboarding.name.tag": "NAME ASSIGNMENT",
  "onboarding.fin.title": "End of the journey",
  "language.name": "English",

  "lang.title": "Language",
  "lang.lead": "Choose your language. You can change it later from the menu.",
  "lang.choose": "Choose English",
  "lang.error": "The language could not be saved. Try again.",

  "menu.language": "Language",
  "menu.language.question": "Which language?",
  "menu.language.auto": "Auto (system)",
  "menu.back": "Back",
} satisfies Messages;

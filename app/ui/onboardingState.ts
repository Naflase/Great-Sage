import { isLanguage, type Language } from "../core/i18n.js";
import { cleanName, cleanReading, MAX_READING } from "../core/onboarding.js";

/** "lang" comes first, on a first launch only: the language choice, shown in both languages. */
export type OnboardingStep = "lang" | "intro" | "voice" | "name" | "fin";
export interface VoiceStatus { voicevox: boolean; rvc: boolean }

export interface OnboardingState {
  step: OnboardingStep;
  voice: VoiceStatus | null;
  refreshes: number;
  introSkipped: boolean;
  name: string;
  sayName: boolean;
  /** What was typed in « Comment le prononcer ? »; validated (katakana) when the name is confirmed. */
  reading: string;
  error: string | null;
  /** The voice folder was opened at least once: the view then highlights REFRESH. */
  folderOpened: boolean;
  /** Selected on the language step (the system's at first), then the language chosen. */
  lang: Language;
}

export type OnboardingAction =
  | { type: "langSelect"; lang: Language }
  | { type: "langChosen"; lang: Language }
  | { type: "langError" }
  | { type: "introDone" }
  | { type: "introSkip" }
  | { type: "voiceStatus"; voice: VoiceStatus }
  | { type: "folderOpened" }
  | { type: "refresh" }
  | { type: "voiceContinue" }
  | { type: "voiceSkip" }
  | { type: "nameInput"; value: string }
  | { type: "readingInput"; value: string }
  | { type: "toggleSay" }
  | { type: "nameContinue" }
  | { type: "nameSkip" }
  | { type: "nameError"; message: string }
  | { type: "finDone" };

/** `askLanguage`: a first launch (main decides); `lang`: the system language, preselected. */
export function initialState(opts: { askLanguage?: boolean; lang?: Language } = {}): OnboardingState {
  const lang: Language = isLanguage(opts.lang) ? opts.lang : "fr";
  return { step: opts.askLanguage === true ? "lang" : "intro", lang, voice: null, refreshes: 0, introSkipped: false, name: "", sayName: false, reading: "", error: null, folderOpened: false };
}

export function reduce(s: OnboardingState, a: OnboardingAction): OnboardingState {
  switch (a.type) {
    case "langSelect":
      return s.step === "lang" && isLanguage(a.lang) ? { ...s, lang: a.lang, error: null } : s;
    case "langChosen": // main has saved it: the intro starts in that language
      return s.step === "lang" && isLanguage(a.lang) ? { ...s, step: "intro", lang: a.lang, error: null } : s;
    case "langError":
      return s.step === "lang" ? { ...s, error: "lang" } : s;
    case "introDone":
      return s.step === "intro" ? { ...s, step: "voice" } : s;
    case "introSkip":
      return s.step === "intro" ? { ...s, step: "voice", introSkipped: true } : s;
    case "voiceStatus":
      return { ...s, voice: { voicevox: !!a.voice.voicevox, rvc: !!a.voice.rvc } };
    case "folderOpened":
      return { ...s, folderOpened: true };
    case "refresh":
      return { ...s, refreshes: s.refreshes + 1 };
    case "voiceContinue":
      return s.step === "voice" && s.voice?.rvc === true ? { ...s, step: "name" } : s;
    case "voiceSkip":
      return s.step === "voice" ? { ...s, step: "name" } : s;
    case "nameInput":
      return s.step === "name" ? { ...s, name: cleanName(a.value) ?? "", error: null } : s;
    case "readingInput": // only control characters are dropped while typing (an IME composes); the katakana rule applies on confirm
      return s.step === "name" ? { ...s, reading: [...String(a.value).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, "")]
        .slice(0, MAX_READING).join(""), error: null } : s;
    case "toggleSay":
      return s.step === "name" ? { ...s, sayName: !s.sayName } : s;
    case "nameContinue":
      if (s.step !== "name" || !s.name) return s;
      if (s.reading.trim() !== "" && cleanReading(s.reading) === null) return { ...s, error: "reading" };
      return { ...s, step: "fin" };
    case "nameSkip":
      return s.step === "name" ? { ...s, step: "fin", name: "", sayName: false, reading: "" } : s;
    case "nameError":
      return s.step === "name" ? { ...s, error: a.message } : s;
    case "finDone":
      return s;
  }
}

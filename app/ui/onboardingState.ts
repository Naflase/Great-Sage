import { cleanName } from "../core/onboarding.js";

export type OnboardingStep = "intro" | "voice" | "name" | "fin";
export interface VoiceStatus { voicevox: boolean; rvc: boolean }

export interface OnboardingState {
  step: OnboardingStep;
  voice: VoiceStatus | null;
  refreshes: number;
  introSkipped: boolean;
  name: string;
  sayName: boolean;
  error: string | null;
  /** The voice folder was opened at least once: the view then highlights REFRESH. */
  folderOpened: boolean;
}

export type OnboardingAction =
  | { type: "introDone" }
  | { type: "introSkip" }
  | { type: "voiceStatus"; voice: VoiceStatus }
  | { type: "folderOpened" }
  | { type: "refresh" }
  | { type: "voiceContinue" }
  | { type: "voiceSkip" }
  | { type: "nameInput"; value: string }
  | { type: "toggleSay" }
  | { type: "nameContinue" }
  | { type: "nameSkip" }
  | { type: "nameError"; message: string }
  | { type: "finDone" };

export function initialState(): OnboardingState {
  return { step: "intro", voice: null, refreshes: 0, introSkipped: false, name: "", sayName: false, error: null, folderOpened: false };
}

export function reduce(s: OnboardingState, a: OnboardingAction): OnboardingState {
  switch (a.type) {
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
    case "toggleSay":
      return s.step === "name" ? { ...s, sayName: !s.sayName } : s;
    case "nameContinue":
      return s.step === "name" && s.name ? { ...s, step: "fin" } : s;
    case "nameSkip":
      return s.step === "name" ? { ...s, step: "fin", name: "", sayName: false } : s;
    case "nameError":
      return s.step === "name" ? { ...s, error: a.message } : s;
    case "finDone":
      return s;
  }
}

import { norm } from "./quick.js";

export type ModeWord = "mute" | "unmute" | "learn" | "direct";

export const isModeWord = (v: unknown): v is ModeWord =>
  v === "mute" || v === "unmute" || v === "learn" || v === "direct";

// Keep these complete-command patterns aligned with voice/keywords.py.
const MODES: Record<ModeWord, RegExp> = {
  mute: /^(?:mode muet|passe en mode muet|tais toi|mute|mute mode)$/,
  unmute: /^(?:tu peux parler|mode voix|unmute|speak|you can speak)$/,
  learn: /^(?:apprends moi|apprend moi|mode apprendre|teach me|learning mode)$/,
  direct: /^(?:mode direct|direct mode)$/,
};

export function modeOf(text: string): ModeWord | null {
  const normalized = norm(text);
  for (const mode of Object.keys(MODES) as ModeWord[]) {
    if (MODES[mode].test(normalized)) return mode;
  }
  return null;
}

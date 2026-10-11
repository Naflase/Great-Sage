import { t } from "./i18n.js";
/** « Voix choisie » (spec onboarding §5): the two feels the menu cycles through, and the ranges the voice service accepts. */
export interface Choice { label: string; value: number }

export const SPEED_RANGE = { min: 0.5, max: 1.5 } as const;
export const INTONATION_RANGE = { min: 0, max: 2 } as const;
/** settings.json voice_service.voice defaults (voice/config.py VoiceSettings). */
export const DEFAULT_FEEL = { speed: 0.95, intonation: 0.8 } as const;

export const SPEED_CHOICES: readonly Choice[] = [
  { get label() { return t("voiceFeel.slow"); }, value: 0.85 }, { get label() { return t("voiceFeel.normal"); }, value: 0.95 }, { get label() { return t("voiceFeel.fast"); }, value: 1.1 },
];
export const INTONATION_CHOICES: readonly Choice[] = [
  { get label() { return t("voiceFeel.gentle"); }, value: 0.6 }, { get label() { return t("voiceFeel.normal"); }, value: 0.8 }, { get label() { return t("voiceFeel.expressive"); }, value: 1.0 },
];

export interface VoiceFeel { speed: number; intonation: number }

const within = (v: unknown, r: { min: number; max: number }): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= r.min && v <= r.max;
export const validSpeed = (v: unknown): v is number => within(v, SPEED_RANGE);
export const validIntonation = (v: unknown): v is number => within(v, INTONATION_RANGE);

const nearest = (choices: readonly Choice[], value: number): number =>
  choices.reduce((best, c, i) => (Math.abs(c.value - value) < Math.abs(choices[best]!.value - value) ? i : best), 0);

/** The name of a value the menu shows: the preset it equals, else the number itself. */
export function feelLabel(choices: readonly Choice[], value: number): string {
  const c = choices.find((x) => Math.abs(x.value - value) < 1e-9);
  return c ? c.label : String(value);
}

/** The next preset after `value` (the nearest one when the saved value is custom). */
export function nextFeel(choices: readonly Choice[], value: number): number {
  return choices[(nearest(choices, value) + 1) % choices.length]!.value;
}

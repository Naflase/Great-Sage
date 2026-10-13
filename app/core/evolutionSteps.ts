import { t } from "./i18n.js";
import type { Line } from "./lines.js";

/** The evolution into Raphael (spec 4b §4.2): what each step shows, how long, and who speaks. */
export type EvoStepName = "notice" | "world" | "ok" | "prog" | "attempt" | "tiles" | "veins" | "ring" | "emb";

export interface EvoStep {
  name: EvoStepName;
  ms: number;
  voice: "sage" | "world" | null;
  line: Line | null;
}

const S = (name: EvoStepName, ms: number, voice: EvoStep["voice"] = null, jp?: string, fr?: () => string): EvoStep =>
  ({ name, ms, voice, line: jp ? { jp, get fr() { return fr?.() ?? ""; } } : null });

/** Shown before the question, at rest. */
export const NOTICE_STEP = S("notice", 1200, "sage", "告。", () => t("evolutionSteps.notice"));

/** The Sage offers the evolution himself (spec 4b §4.1); the Voix du Monde answers after « oui ». */
export const EVOLUTION_QUESTION: Line = {
  jp: "問。進化が可能です。大賢者の進化を申請しますか？",
  get fr() { return t("evolutionSteps.question", { name: t("app.name") }); },
};

export const EVOLUTION_POSTPONED: Line = { jp: "了。", get fr() { return t("evolutionSteps.postponed"); } };

const FINAL = S("emb", 2300, "world", "ユニークスキル「大賢者」が究極能力「智慧之王ラファエル」へと進化しました。",
  () => t("evolutionSteps.final", { name: t("app.name") }));

/** After « oui » (validated split, anim-avant-apres.html cas 3): one failure cycle, then the gold, ≈ 12.3 s.
 *  tiles = tilesTiming(9, { soft: true, holdMs: 300 }).totalMs and veins = VEINS_MS (ui/evolution.ts), checked by the UI tests.
 *  The orchestrator sleeps each step and does not wait for the voice: every line fits its step (speechMs); three lines were
 *  shortened for that (進化中, 再度, 成功); the last line holds the emblem until it ends (announceId), so it is never cut. */
export const EVOLUTION_STEPS: EvoStep[] = [
  S("ok", 600, "world", "了。", () => t("evolutionSteps.understood")),
  S("prog", 1400, "world", "進化中。", () => t("evolutionSteps.progress", { name: t("app.name") })),
  S("attempt", 1000, "sage", "再度。", () => "Repeating attempt."),
  S("tiles", 2750, "world", "失敗。", () => t("evolutionSteps.failed")),
  S("attempt", 600),
  S("veins", 2420),
  S("ring", 1200, "world", "成功。", () => "Successful."),
  FINAL,
];

/** Spoken-length estimate of a Japanese line (no TTS at test time): VOICEVOX speaks ≈ 7.5 morae / s at speedScale 1,
 *  the voice runs at 0.95 (voice/config.py); a kanji counts 2 morae (its usual on-reading), a kana 1, a small kana 0
 *  (it joins the previous mora); 、 and a 。 inside the line add a pause; pre- and post-phoneme silences add padMs. */
export const SPEECH = { moraPerSecond: 7.5 * 0.95, padMs: 200, pauseMs: 300 } as const;
const SMALL = /[ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ]/;
const KANA = /[\u3040-\u30ff]/;
const KANJI = /[\u3400-\u9fff々]/;

export function speechMs(jp: string): number {
  const body = jp.replace(/[。！？\s]+$/u, "");
  let morae = 0, pauses = 0;
  for (const ch of body) {
    if (KANJI.test(ch)) morae += 2;
    else if (SMALL.test(ch)) continue;
    else if (KANA.test(ch)) morae += 1;
    else if (/[、。，！？]/.test(ch)) pauses++;
  }
  return Math.round(SPEECH.padMs + pauses * SPEECH.pauseMs + (morae / SPEECH.moraPerSecond) * 1000);
}

/** settings.json app.animations = "reduit" (or the OS setting): no sequence, only the answer and the result, same texts;
 *  the 了 card stays long enough to be read. */
export const REDUCED_STEPS: EvoStep[] = [{ ...EVOLUTION_STEPS[0], ms: 1500 }, FINAL];

const spoken = (voice: EvoStep["voice"]) => [NOTICE_STEP, ...EVOLUTION_STEPS].filter((s) => s.voice === voice && s.line).map((s) => s.line!.jp);
export const WORLD_PHRASES: string[] = [...new Set(spoken("world"))];
export const SAGE_EVOLUTION_PHRASES: string[] = [...new Set([...spoken("sage"), EVOLUTION_QUESTION.jp, EVOLUTION_POSTPONED.jp])];

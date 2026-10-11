import { t } from "./i18n.js";
import type { Line } from "./lines.js";

/** The evolution into Raphael (spec 4b §4.2): what each step shows, how long, and who speaks. */
export type EvoStepName = "notice" | "world" | "ok" | "prog" | "attempt" | "failed" | "tiles" | "tiles2" | "veins" | "ring" | "emb";

export interface EvoStep {
  name: EvoStepName;
  ms: number;
  voice: "sage" | "world" | null;
  line: Line | null;
}

const S = (name: EvoStepName, ms: number, voice: EvoStep["voice"] = null, jp?: string, fr?: () => string): EvoStep =>
  ({ name, ms, voice, line: jp ? { jp, get fr() { return fr?.() ?? ""; } } : null });

/** Shown before the question, at rest. */
export const NOTICE_STEP = S("notice", 2200, "sage", "告。", () => t("evolutionSteps.notice"));

/** The Sage offers the evolution himself (spec 4b §4.1); the Voix du Monde answers after « oui ». */
export const EVOLUTION_QUESTION: Line = {
  jp: "問。進化が可能です。大賢者の進化を申請しますか？",
  get fr() { return t("evolutionSteps.question", { name: t("app.name") }); },
};

export const EVOLUTION_POSTPONED: Line = { jp: "了。", get fr() { return t("evolutionSteps.postponed"); } };

const FINAL = S("emb", 5200, "world", "ユニークスキル「大賢者」が究極能力「智慧之王ラファエル」へと進化しました。",
  () => t("evolutionSteps.final", { name: t("app.name") }));

/** After « oui ». */
export const EVOLUTION_STEPS: EvoStep[] = [
  S("ok", 1500, "world", "了。", () => t("evolutionSteps.understood")),
  S("prog", 3800, "world", "ユニークスキル「大賢者」が進化へ挑戦します。", () => t("evolutionSteps.progress", { name: t("app.name") })),
  S("attempt", 1500, "sage", "再度実行します。", () => "Repeating attempt."),
  S("failed", 1300, "world", "失敗しました。", () => t("evolutionSteps.failed")),
  S("attempt", 1100, "sage", "再度実行。", () => "Repeating attempt."),
  S("failed", 1000, "world", "失敗。", () => t("evolutionSteps.failed")),
  S("attempt", 800),
  S("failed", 800),
  S("tiles", 4500),
  S("attempt", 1200, "sage", "再度実行。", () => "Repeating attempt."),
  S("tiles2", 3800, "world", "失敗。", () => t("evolutionSteps.failed")),
  S("attempt", 1100),
  S("failed", 1300, "world", "失敗。", () => t("evolutionSteps.failed")),
  S("veins", 4700),
  S("ring", 2200, "world", "成功しました。", () => "Successful."),
  FINAL,
];

/** settings.json app.animations = "reduit": no sequence, only the answer and the result. */
export const REDUCED_STEPS: EvoStep[] = [EVOLUTION_STEPS[0], FINAL];

const spoken = (voice: EvoStep["voice"]) => [NOTICE_STEP, ...EVOLUTION_STEPS].filter((s) => s.voice === voice && s.line).map((s) => s.line!.jp);
export const WORLD_PHRASES: string[] = [...new Set(spoken("world"))];
export const SAGE_EVOLUTION_PHRASES: string[] = [...new Set([...spoken("sage"), EVOLUTION_QUESTION.jp, EVOLUTION_POSTPONED.jp])];

import { t } from "./i18n.js";
import type { GrowthView } from "./growth.js";
import type { LearnedRecord } from "./knowledge.js";
import type { Line } from "./lines.js";
import type { Acquisition } from "./obtention.js";
import { heraldOf } from "./ranks.js";

const [jpOf, frOf] = [(nom: string) => nom.split(" · ")[0], (nom: string) => nom.split(" · ")[1] ?? nom];

export const MEMORISED = (texte: string): Line => ({ jp: "了。記憶しました。", fr: t("growth.line.memorised", { texte: texte }) });
export const ALREADY_KNOWN: Line = { jp: "告。既に記憶しています。", get fr() { return t("growth.line.alreadyKnown"); } };
export const forgotLine = (texte: string): Line => ({ jp: "了。忘れました。", fr: t("growth.line.forgot", { texte: texte }) });
export const NOTHING_TO_FORGET: Line = { jp: "告。該当する記憶がありません。", get fr() { return t("growth.line.nothingToForget"); } };
export const knowledgeLine = (prefs: string[]): Line => prefs.length
  ? { jp: `告。記憶は${prefs.length}件です。`, fr: t("growth.line.knowledge", { prefs: prefs.join(" ; ") }) }
  : { jp: "告。記憶はまだありません。", fr: t("growth.line.noKnowledge") };
export const progressLine = (v: Pick<GrowthView, "points" | "objectif" | "ratio">): Line => {
  const pct = Math.floor(v.ratio * 100);
  return { jp: `告。成長率は${pct}パーセントです。`, fr: t("growth.line.progress", { points: v.points, objectif: v.objectif, pct: pct }) };
};
export const appAddedLine = (name: string): Line => ({ jp: `了。${name}を追加しました。`, fr: t("growth.line.appAdded", { name: name }) });
export const appNotFoundLine = (name: string): Line => ({ jp: "告。アプリが見つかりません。", fr: t("growth.line.appNotFound", { name: name }) });
export const siteNotFoundLine = (name: string): Line => ({ jp: "告。サイトが見つかりません。", fr: t("growth.line.siteNotFound", { name: name }) });
export const siteAddedLine = (name: string): Line => ({ jp: `了。${name}を追加しました。`, fr: t("growth.line.siteAdded", { name: name }) });
export const SITE_NOT_ADDED: Line = { jp: "了。追加しませんでした。", get fr() { return t("growth.line.siteNotAdded"); } };
export const siteReason = (name: string) => t("growth.line.siteReason", { name: name });
export const corruptLine = (warning: string): Line => ({ jp: "告。成長データを初期化しました。", fr: warning });
export const SAVE_FAILED: Line = { jp: "告。成長データを保存できませんでした。", get fr() { return t("growth.line.saveFailed"); } };
export const alreadyShortcutLine = (name: string): Line => ({ jp: "告。既に登録されています。", fr: t("growth.line.alreadyShortcut", { name: name }) });

export const LEARNED_JP = "告。新しい知識を記憶しました。";
export const CONSEIL_JP = "告。助言があります。";
/** A skill's advice (spec compétences §5): spoken at rest, never an action. */
export const conseilLine = (texte: string): Line => ({ jp: CONSEIL_JP, fr: t("growth.line.advice", { texte: texte }) });
export function learnedLine(r: LearnedRecord): Line {
  const parts: string[] = [];
  if (r.faits.length) parts.push(t("growth.line.learnedFacts", { facts: r.faits.map((f) => `« ${f} »`).join(" ; ") }));
  if (r.lecon) parts.push(t("growth.line.lesson", { lesson: r.lecon }));
  if (r.projet) parts.push(parts.length ? t("growth.line.projectAlsoUpdated") : t("growth.line.projectUpdated"));
  return { jp: LEARNED_JP, fr: parts.join(" ") };
}
export const FORGOT_LAST: Line = { jp: "了。忘れました。", get fr() { return t("growth.line.forgotLast"); } };
export const NOTHING_RECENT: Line = { jp: "告。最近の記憶はありません。", get fr() { return t("growth.line.nothingRecent"); } };
export const projectLine = (resume: string | undefined): Line => resume
  ? { jp: "告。このプロジェクトについて記憶しています。", fr: resume }
  : { jp: "告。このプロジェクトについての記憶はありません。", fr: t("growth.line.unknownProject") };
export const memoryCorruptLine = (warning: string): Line => ({ jp: "告。記憶データを初期化しました。", fr: warning });
export const MEMORY_SAVE_FAILED: Line = { jp: "告。記憶を保存できませんでした。", get fr() { return t("growth.line.memorySaveFailed"); } };
export const progressionCorruptLine = (warning: string): Line => ({ jp: "告。進捗データを初期化しました。", fr: warning });
export const PROGRESSION_SAVE_FAILED: Line = { jp: "告。進捗を保存できませんでした。", get fr() { return t("growth.line.progressionSaveFailed"); } };
export const NARRATION_CANCELLED: Line = { jp: "了。中止しました。", get fr() { return t("growth.line.narrationCancelled"); } };
export const journalCorruptLine = (warning: string): Line => ({ jp: "告。日誌を初期化しました。", fr: warning });
export const SUGGESTION_APPLIED: Line = { jp: "了。設定を変更しました。", get fr() { return t("growth.line.suggestionApplied"); } };
export const SUGGESTION_FAILED = (reason: string): Line => ({ jp: "告。提案を適用できませんでした。", fr: t("growth.line.suggestionFailed", { reason: reason }) });
export const IMPROVE_STARTED: Line = { jp: "了。改善を開始します。", get fr() { return t("growth.line.improveStarted"); } };
export const IMPROVE_READY: Line = { jp: "告。改善の準備ができました。", get fr() { return t("growth.line.improveReady"); } };
export const LINE_ADDED: Line = { jp: "了。改善項目に追加しました。", get fr() { return t("autonomy.lineAdded"); } };
export const LINE_IMPOSSIBLE = (reason: string): Line => ({ jp: "告。改善項目を追加できませんでした。", fr: t("autonomy.lineImpossible", { reason: reason }) });
export const IMPROVE_FAILED = (reason: string): Line => ({ jp: "告。改善は失敗しました。", fr: t("growth.line.improveFailed", { reason: reason }) });
export const IMPROVE_DONE: Line = { jp: "了。改善を適用しました。", get fr() { return t("growth.line.improveDone"); } };

/** 「獲得。解析者。」 / 「進化。…」 / 「統合。…」 / 「耐性獲得。…」 (spec compétences §2), the French name in the subtitle. */
export function acquisitionLine(a: Acquisition): Line {
  const name = a.id === "grand-sage" ? t("app.name") : frOf(a.nom);
  const fr = a.motif === "evolution" ? t("growth.line.evolution", { name: name }) : a.motif === "fusion" ? t("growth.line.fusion", { name: name })
    : a.motif === "resistance" ? t("growth.line.resistance", { name: name }) : a.motif === "annulation" ? t("growth.line.annulation", { name: name })
    : t("growth.line.skill", { name: name });
  return { jp: `${heraldOf(a.rang, a.motif).voix}。${jpOf(a.nom)}。`,
    fr: t("growth.line.acquisition", { line: fr, emergent: a.emergente ? t("growth.line.emergent") : "", future: a.aVenir ? t("growth.line.future") : "" }) };
}

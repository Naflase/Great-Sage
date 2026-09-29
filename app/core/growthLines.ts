import type { GrowthView } from "./growth.js";
import type { LearnedRecord } from "./knowledge.js";
import type { Line } from "./lines.js";
import type { Acquisition } from "./obtention.js";
import { heraldOf } from "./ranks.js";

const fmt = (n: number) => n.toLocaleString("fr-FR").replace(/ | /g, " ");
const [jpOf, frOf] = [(nom: string) => nom.split(" · ")[0], (nom: string) => nom.split(" · ")[1] ?? nom];

export const MEMORISED = (texte: string): Line => ({ jp: "了。記憶しました。", fr: `Compris. Je retiens : « ${texte} ».` });
export const ALREADY_KNOWN: Line = { jp: "告。既に記憶しています。", fr: "Je le savais déjà." };
export const forgotLine = (texte: string): Line => ({ jp: "了。忘れました。", fr: `J'ai oublié : « ${texte} ».` });
export const NOTHING_TO_FORGET: Line = { jp: "告。該当する記憶がありません。", fr: "Je ne trouve rien de tel dans ma mémoire." };
export const knowledgeLine = (prefs: string[]): Line => prefs.length
  ? { jp: `告。記憶は${prefs.length}件です。`, fr: `Je sais : ${prefs.join(" ; ")}.` }
  : { jp: "告。記憶はまだありません。", fr: "Je ne sais encore rien de toi." };
export const progressLine = (v: Pick<GrowthView, "points" | "objectif" | "ratio">): Line => {
  const pct = Math.floor(v.ratio * 100);
  return { jp: `告。成長率は${pct}パーセントです。`, fr: `Croissance : ${fmt(v.points)} / ${fmt(v.objectif)} (${pct} %).` };
};
export const appAddedLine = (name: string): Line => ({ jp: `了。${name}を追加しました。`, fr: `Compris. ${name} est ajouté à tes raccourcis.` });
export const appNotFoundLine = (name: string): Line => ({ jp: "告。アプリが見つかりません。", fr: `Je ne trouve pas l'application ${name}.` });
export const siteNotFoundLine = (name: string): Line => ({ jp: "告。サイトが見つかりません。", fr: `Je ne trouve pas l'adresse du site ${name}.` });
export const siteAddedLine = (name: string): Line => ({ jp: `了。${name}を追加しました。`, fr: `Compris. Le site ${name} est ajouté à tes raccourcis.` });
export const SITE_NOT_ADDED: Line = { jp: "了。追加しませんでした。", fr: "Compris, je n'ajoute rien." };
export const siteReason = (name: string) => `ajouter le site ${name} à tes raccourcis`;
export const EVOLUTION_LINE: Line = { jp: "告。進化が完了しました。智慧之王、ラファエルです。", fr: "Évolution terminée : le Grand Sage devient Raphael." };
export const corruptLine = (warning: string): Line => ({ jp: "告。成長データを初期化しました。", fr: warning });
export const SAVE_FAILED: Line = { jp: "告。成長データを保存できませんでした。", fr: "Impossible d'enregistrer la progression (data/croissance.json)." };
export const alreadyShortcutLine = (name: string): Line => ({ jp: "告。既に登録されています。", fr: `${name} est déjà dans tes raccourcis.` });

export const LEARNED_JP = "告。新しい知識を記憶しました。";
export const CONSEIL_JP = "告。助言があります。";
/** A skill's advice (spec compétences §5): spoken at rest, never an action. */
export const conseilLine = (texte: string): Line => ({ jp: CONSEIL_JP, fr: `Conseil : ${texte}` });
export function learnedLine(r: LearnedRecord): Line {
  const parts: string[] = [];
  if (r.faits.length) parts.push(`J'ai retenu : ${r.faits.map((f) => `« ${f} »`).join(" ; ")}.`);
  if (r.lecon) parts.push(`Leçon : « ${r.lecon} ».`);
  if (r.projet) parts.push(parts.length ? "Et j'ai mis à jour ce que je sais du projet." : "J'ai mis à jour ce que je sais du projet.");
  return { jp: LEARNED_JP, fr: parts.join(" ") };
}
export const FORGOT_LAST: Line = { jp: "了。忘れました。", fr: "Compris, j'ai oublié ce que je venais d'apprendre." };
export const NOTHING_RECENT: Line = { jp: "告。最近の記憶はありません。", fr: "Je n'ai rien appris récemment à oublier." };
export const projectLine = (resume: string | undefined): Line => resume
  ? { jp: "告。このプロジェクトについて記憶しています。", fr: resume }
  : { jp: "告。このプロジェクトについての記憶はありません。", fr: "Je ne sais encore rien de ce projet." };
export const memoryCorruptLine = (warning: string): Line => ({ jp: "告。記憶データを初期化しました。", fr: warning });
export const MEMORY_SAVE_FAILED: Line = { jp: "告。記憶を保存できませんでした。", fr: "Impossible d'enregistrer la mémoire (data/memoire.json)." };
export const NARRATION_CANCELLED: Line = { jp: "了。中止しました。", fr: "Compris, j'arrête." };
export const journalCorruptLine = (warning: string): Line => ({ jp: "告。日誌を初期化しました。", fr: warning });
export const SUGGESTION_APPLIED: Line = { jp: "了。設定を変更しました。", fr: "Compris, c'est réglé." };
export const SUGGESTION_FAILED = (reason: string): Line => ({ jp: "告。提案を適用できませんでした。", fr: `Je n'ai pas pu l'appliquer : ${reason}` });
export const IMPROVE_STARTED: Line = { jp: "了。改善を開始します。", fr: "Compris, je travaille sur cette amélioration dans une copie à part." };
export const IMPROVE_READY: Line = { jp: "告。改善の準備ができました。", fr: "L'amélioration est prête et testée : regarde-la avant que je l'applique." };
export const IMPROVE_FAILED = (reason: string): Line => ({ jp: "告。改善は失敗しました。", fr: `Amélioration abandonnée, rien n'a changé : ${reason}` });
export const IMPROVE_DONE: Line = { jp: "了。改善を適用しました。", fr: "Amélioration appliquée. Je me mets à jour." };

/** 「獲得。解析者。」 / 「進化。…」 / 「統合。…」 / 「耐性獲得。…」 (spec compétences §2), the French name in the subtitle. */
export function acquisitionLine(a: Acquisition): Line {
  const name = frOf(a.nom);
  const fr = a.motif === "evolution" ? `Évolution : ${name}.` : a.motif === "fusion" ? `Fusion : ${name}.`
    : a.motif === "resistance" ? `Résistance acquise : ${name}.` : a.motif === "annulation" ? `Annulation acquise : ${name}.`
    : `Compétence acquise : ${name}.`;
  return { jp: `${heraldOf(a.rang, a.motif).voix}。${jpOf(a.nom)}。`,
    fr: `${fr}${a.emergente ? " Compétence émergente." : ""}${a.aVenir ? " Effet à venir." : ""}` };
}

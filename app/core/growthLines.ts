import type { GrowthView } from "./growth.js";
import type { Line } from "./lines.js";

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
export const skillLine = (nom: string): Line => ({ jp: `告。スキル「${jpOf(nom)}」を獲得しました。`, fr: `Compétence acquise : ${frOf(nom)}.` });
export const EVOLUTION_LINE: Line = { jp: "告。進化が完了しました。智慧之王、ラファエルです。", fr: "Évolution terminée : le Grand Sage devient Raphael." };
export const corruptLine = (warning: string): Line => ({ jp: "告。成長データを初期化しました。", fr: warning });
export const SAVE_FAILED: Line = { jp: "告。成長データを保存できませんでした。", fr: "Impossible d'enregistrer la progression (data/croissance.json)." };
export const alreadyShortcutLine = (name: string): Line => ({ jp: "告。既に登録されています。", fr: `${name} est déjà dans tes raccourcis.` });

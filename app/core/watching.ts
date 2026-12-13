import { t } from "./i18n.js";
import type { Line } from "./lines.js";

/** What the user is watching (electron/watching.ts). `refus`: the Sage may not read the tab titles. */
export type Watching = { kind: "video"; titre: string; site: string | null } | { kind: "rien" } | { kind: "refus" };

// « comme video », « sur youtube »…: where, never what
const WHERE = "(?: (?:comme|en) (?:video|film|serie))?(?: (?:sur|on) (?:youtube|twitch|netflix|prime video|disney|crunchyroll))?(?: (?:la|en ce moment|maintenant|actuellement|right now|now))?";
const ASKS = new RegExp(`^(?:${[
  "je regarde quoi", "(?:qu est ce que|qu) (?:je regarde|regarde je)", "que regarde je", "je suis en train de regarder quoi", "qu est ce que je suis en train de regarder",
  "(?:quelle|quel) (?:video|film|serie)(?: est ce que)? je regarde", "je regarde (?:quelle|quel) (?:video|film|serie)",
  "(?:c est quoi|quelle est|quel est)(?: le titre de)? (?:cette|la|ma) video(?: que je regarde)?", "c est quoi le titre de (?:la|cette) video",
  "what am i watching", "what(?: s| is) (?:this|the) video(?: i m watching)?", "what video (?:is this|am i watching)",
].join("|")})${WHERE}$`);

/** `n`: the normalized phrase (quick.ts norm). The whole phrase only: « je regarde quoi ce soir » stays a request. */
export const asksWatching = (n: string): boolean => ASKS.test(n);

/** The title is shown only: the Japanese voice does not read it. */
export function watchingLine(w: Watching): Line {
  if (w.kind === "refus") return { jp: "告。タブの題名を読む許可がありません。", fr: t("watching.refused") };
  if (w.kind === "rien") return { jp: "解。再生中の動画は見つかりません。", fr: t("watching.none") };
  return { jp: "解。ご覧の動画を表示しました。", fr: w.site ? t("watching.videoOn", { title: w.titre, site: w.site }) : t("watching.video", { title: w.titre }) };
}

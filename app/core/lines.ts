import { EVOLUTION_QUESTION } from "./evolutionSteps.js";
import type { TaskOutcome } from "../brain/events.js";
import type { Mode } from "../brain/policy.js";
import type { PendingConfirm } from "./types.js";

export interface Line {
  jp: string;
  fr: string;
}

const LABELS: Record<string, string> = { "告": "Rapport", "解": "Réponse", "問": "Question" };

/** The French subtitle opens like the Sage speaks: 告。 → « Rapport : », 解。 → « Réponse : », 問。 → « Question : ». */
export function labelled(line: Line): Line {
  const label = LABELS[line.jp.charAt(0)];
  if (!label || line.jp.charAt(1) !== "。" || line.fr.startsWith(`${label} :`)) return line;
  return { ...line, fr: `${label} : ${line.fr}` };
}

export const ackLine = (mode: Mode): Line =>
  mode === "analyse"
    ? { jp: "了。解析を開始します。", fr: "Compris. Lancement de l'analyse." }
    : { jp: "了。実行を開始します。", fr: "Compris. Lancement de l'exécution." };

export const confirmLine = (c: PendingConfirm): Line =>
  c.kind === "continue"
    ? { jp: "問。処理に時間がかかっています。続けますか？", fr: "La tâche est longue. Voulez-vous continuer ?" }
    : c.kind === "suggestion"
      ? { jp: "問。提案があります。", fr: `Suggestion : ${c.detail}` }
      : c.kind === "evolution"
      ? EVOLUTION_QUESTION
      : { jp: "問。この操作を実行してもよろしいですか？", fr: `Confirmez-vous ? ${c.reason} — ${c.detail}` };

export const REPEAT: Line = { jp: "問。もう一度お願いします。", fr: "Pouvez-vous répéter ?" };
export const NEW_CONVERSATION: Line = { jp: "了。新しい会話を始めます。", fr: "Compris, nouvelle conversation." };
export function timeLine(d: Date): Line {
  const [h, m] = [d.getHours(), d.getMinutes()];
  return { jp: m ? `告。現在、${h}時${m}分です。` : `告。現在、${h}時ちょうどです。`, fr: `Il est ${h}h${String(m).padStart(2, "0")}.` };
}

export const RELOAD: Line = { jp: "了。再起動します。", fr: "Compris, je me recharge." };
export const UPDATE_FAILED: Line = { jp: "告。更新に失敗しました。", fr: "La mise à jour a échoué : je garde la version actuelle." };

/** `actions` = tool calls actually performed (not denied), announced after a stop (spec §5); `attempts` > 1 after retries. */
export function outcomeLine(o: TaskOutcome, actions: number, attempts = 1): Line {
  const after = attempts > 1 ? ` (après ${attempts} tentatives)` : "";
  if (o.type === "done") {
    if (o.summary.status === "failure") return { jp: o.summary.jp, fr: `${o.summary.fr}${after}` };
    return { jp: o.summary.jp, fr: attempts > 1 ? `Réussi à la ${attempts}ᵉ tentative. ${o.summary.fr}` : o.summary.fr };
  }
  if (o.type === "failed") return { jp: "告。失敗しました。", fr: `${o.reason}${after}` };
  return { jp: "了。停止しました。", fr: actions ? `Arrêté. ${actions} action(s) déjà effectuée(s).` : "Arrêté. Aucune action effectuée." };
}

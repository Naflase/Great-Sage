import { t, type MessageKey, type Params } from "./i18n.js";
import type { Line } from "./lines.js";

const GREETINGS = {
  bonjour: ["おはようございます。始めましょうか。", "おはようございます。あなたのペースで進めましょう。", "おはようございます。新しい一日が始まります。", "おはようございます。何から始めますか。"],
  rebonjour: ["お帰りなさい。続けましょうか。", "また会えて嬉しいです。どこまで進みましたか。", "戻りましたね。準備はできています。"],
  nuit: ["夜も遅くなりました。休憩しませんか。", "少し休むことも忘れないでください。", "一息つくと良さそうです。"],
};

/** Zero-based variants wrap so callers can keep their own greeting counter. */
export function greetingLine(kind: keyof typeof GREETINGS, index = 0, name = ""): Line {
  const variants = GREETINGS[kind];
  const i = Number.isFinite(index) ? ((Math.trunc(index) % variants.length) + variants.length) % variants.length : 0;
  const fr = t(`ritual.${kind}.${i + 1}` as MessageKey, { name }).replace(/ +([.,!])/g, "$1").trim();
  return { jp: `${name ? `${name}。` : ""}${variants[i]!}`, fr };
}

export function repriseLine(kind: "simple", params: { project: string; resume: string }): Line;
export function repriseLine(kind: "git", params: { count: number; last: string }): Line;
export function repriseLine(kind: "next", params: { task: string }): Line;
export function repriseLine(kind: "none"): Line;
export function repriseLine(kind: "simple" | "git" | "next" | "none", params: Params = {}): Line {
  const jp = {
    simple: `${params.project}を再開しましょう。${params.resume}`,
    git: `変更されたファイルは${params.count}件です。最後のコミットは${params.last}。`,
    next: `次のタスクは${params.task}。`,
    none: "このプロジェクトに未完了のタスクはありません。",
  }[kind];
  return { jp, fr: t(`ritual.reprise.${kind}`, params) };
}

const TASK_JP = {
  added: "タスクを追加しました。", done: "タスクが完了しました。", struck: "このコミットでタスクが完了しました。",
  unstruck: "タスクを未完了に戻しました。", removed: "タスクを削除しました。", unknown: "そのタスクは見つかりません。",
  list: "未完了のタスクをお伝えします。", empty: "未完了のタスクはありません。",
};
export function taskLine(kind: keyof typeof TASK_JP, params: Params = {}): Line {
  const detail = kind === "list" ? `${params.count}件。${params.tasks}`
    : kind === "unknown" || kind === "empty" ? "" : String(params.task ?? "");
  return { jp: `${TASK_JP[kind]}${detail}`, fr: t(`ritual.task.${kind}`, params) };
}

const ASK_JP = {
  meteo: "朝に天気をお伝えしましょうか。", actus: "朝にニュースをお伝えしましょうか。", soir: "夕方に一日を振り返りましょうか。",
  city: "住んでいる街を教えてください。", topics: "知りたいニュースの話題を教えてください。",
};
export const askLine = (kind: keyof typeof ASK_JP): Line => ({ jp: ASK_JP[kind], fr: t(`ritual.ask.${kind}`) });

export function preferenceLine(kind: "saved"): Line;
export function preferenceLine(kind: "stopped", what: "meteo" | "actus" | "soir"): Line;
export function preferenceLine(kind: "saved" | "stopped", what?: "meteo" | "actus" | "soir"): Line {
  if (kind === "saved") return { jp: "了解しました。", fr: t("ritual.pref.saved") };
  const jp = { meteo: "天気", actus: "ニュース", soir: "夕方の振り返り" }[what!];
  return { jp: `${jp}を停止します。`, fr: t("ritual.pref.stopped", { what: t(`ritual.pref.what.${what!}`) }) };
}

export const projectLine = (kind: "choose" | "noProject"): Line => ({
  jp: kind === "choose" ? "どのプロジェクトを始めますか。" : "最近のプロジェクトはまだありません。", fr: t(`ritual.${kind}`),
});

import { localeOf, t, translate } from "../core/i18n.js";
import type { HeardLogEntry } from "../core/voiceLog.js";

export const MAX_LINES = 200;

const time = (at: number) => new Date(at).toLocaleTimeString(localeOf(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function cell(doc: Document, cls: string, text: string): HTMLElement {
  const span = doc.createElement("span");
  span.className = cls;
  span.textContent = text; // what the microphone heard is always shown as text, never as HTML
  return span;
}

export function addEntry(doc: Document, e: HeardLogEntry): void {
  const list = doc.getElementById("log");
  if (!list) return;
  const li = doc.createElement("li");
  li.append(cell(doc, "time", time(e.at)), cell(doc, "text", t("ui.voicelog.heard", { text: e.text })), cell(doc, "understood", e.understood),
    cell(doc, "outcome", e.outcome));
  // the outcome text comes from the log's own language: either language's « ignored » marks the line
  if ([translate("fr", "voiceLog.ignored"), translate("en", "voiceLog.ignored")].some((w) => e.outcome.startsWith(w))) li.classList.add("ignored");
  list.append(li);
  while (list.children.length > MAX_LINES) list.firstElementChild?.remove();
}

export function clearLog(doc: Document): void {
  doc.getElementById("log")?.replaceChildren();
}

export function logText(doc: Document): string {
  return [...doc.querySelectorAll("#log li")].map((li) =>
    [".time", ".text", ".understood", ".outcome"].map((c) => li.querySelector(c)?.textContent ?? "")
      .reduce((line, part, i) => (i === 0 ? part : `${line}${i === 1 ? "  " : "  →  "}${part}`), "")).join("\n");
}

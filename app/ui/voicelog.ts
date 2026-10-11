import type { HeardLogEntry } from "../core/voiceLog.js";
import { initWindowLanguage } from "./i18nDom.js";
import { addEntry, clearLog, logText } from "./voicelogView.js";

declare global {
  interface Window {
    voiceLog: { onEntry(cb: (e: HeardLogEntry) => void): void; copy(text: string): void };
  }
}

initWindowLanguage(document);
window.voiceLog.onEntry((e) => {
  const atBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 40;
  addEntry(document, e);
  if (atBottom) window.scrollTo(0, document.body.scrollHeight);
});
document.getElementById("clear")!.addEventListener("click", () => clearLog(document));
document.getElementById("copy")!.addEventListener("click", () => window.voiceLog.copy(logText(document)));

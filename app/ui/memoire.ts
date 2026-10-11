import type { MemoryKind, MemoryView } from "../core/knowledge.js";
import { initWindowLanguage, useLanguage } from "./i18nDom.js";
import { renderMemory } from "./memoireView.js";

declare global {
  interface Window {
    memoire: { onView(cb: (v: MemoryView) => void): void; forget(kind: MemoryKind, id: string): void; forgetAll(): void };
  }
}

initWindowLanguage(document);
window.memoire.onView((v) => {
  useLanguage(document, (v as { lang?: unknown }).lang); // main may add `lang` to the view
  renderMemory(document, v, {
  forget: (kind, id) => window.memoire.forget(kind, id),
  forgetAll: () => window.memoire.forgetAll(),
  });
});

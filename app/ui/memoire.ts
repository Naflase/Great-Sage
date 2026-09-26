import type { MemoryKind, MemoryView } from "../core/knowledge.js";
import { renderMemory } from "./memoireView.js";

declare global {
  interface Window {
    memoire: { onView(cb: (v: MemoryView) => void): void; forget(kind: MemoryKind, id: string): void; forgetAll(): void };
  }
}

window.memoire.onView((v) => renderMemory(document, v, {
  forget: (kind, id) => window.memoire.forget(kind, id),
  forgetAll: () => window.memoire.forgetAll(),
}));

import type { Suggestion } from "../core/suggestions.js";
import { initWindowLanguage } from "./i18nDom.js";
import { renderSuggestions } from "./suggestionsView.js";

declare global {
  interface Window {
    suggestions: { onView(cb: (items: Suggestion[]) => void): void; accept(id: string): void; refuse(id: string): void; next(): void };
  }
}

initWindowLanguage(document);
window.suggestions.onView((items) => renderSuggestions(document, items, {
  accept: (id) => window.suggestions.accept(id), refuse: (id) => window.suggestions.refuse(id), next: () => window.suggestions.next(),
}));

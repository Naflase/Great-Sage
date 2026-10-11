import type { ImprovementView } from "../core/orchestrator.js";
import { type ImprovementState, renderImprovement } from "./ameliorationView.js";
import { initWindowLanguage } from "./i18nDom.js";

declare global {
  interface Window {
    amelioration: {
      onView(cb: (v: ImprovementView, state: ImprovementState) => void): void;
      accept(id: string): void; refuse(id: string): void; publish(): void; finish(): void;
    };
  }
}

initWindowLanguage(document);
window.amelioration.onView((v, state) => renderImprovement(document, v, {
  accept: () => window.amelioration.accept(v.id), refuse: () => window.amelioration.refuse(v.id), publish: () => window.amelioration.publish(),
  finish: () => window.amelioration.finish(),
}, state));

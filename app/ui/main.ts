import type { View } from "../core/types.js";
import { render } from "./render.js";
import { mountScene, sceneViewOf } from "./scene/engine.js";

export interface SageBridge {
  onView(cb: (view: View) => void): void;
  onPlay(cb: (p: { id: string; url: string | null; ms: number }) => void): void;
  speechEnded(id: string): void;
  click(id: string, ok: boolean, all?: boolean): void;
  menuPick(key: string): void;
  setInteractive(on: boolean): void;
}

declare global {
  interface Window {
    sage: SageBridge;
  }
}

const root = document.getElementById("sage")!;
const audio = document.getElementById("voice") as HTMLAudioElement;
const scene = mountScene(document.getElementById("scene") as HTMLCanvasElement, root);
const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
let current: string | null = null;
let fallback: ReturnType<typeof setTimeout> | undefined;
let interactive = false;
let confirmId: string | null = null;

/** The window lets clicks through to other apps, except while the pointer is over the confirmation box. */
function setInteractive(on: boolean): void {
  if (on === interactive) return;
  interactive = on;
  window.sage.setInteractive(on);
}

window.sage.onView((view) => {
  render(document, view);
  scene?.update(sceneViewOf(view, reducedMotion?.matches ?? false));
  confirmId = view.confirm?.id ?? null;
  if (!confirmId) setInteractive(false);
});

const box = document.getElementById("confirm")!;
box.addEventListener("mouseenter", () => setInteractive(confirmId !== null));
box.addEventListener("mouseleave", () => setInteractive(false));

window.sage.onPlay(({ id, url, ms }) => {
  current = id;
  clearTimeout(fallback);
  audio.pause();
  root.dataset.speaking = "on";
  const done = () => {
    if (current !== id) return; // a newer phrase replaced this one
    current = null;
    root.dataset.speaking = "off";
    window.sage.speechEnded(id);
  };
  const byTime = () => {
    fallback = setTimeout(done, ms);
  };
  if (!url) return byTime();
  audio.src = url;
  audio.onended = done;
  audio.onerror = byTime;
  audio.play().catch(byTime);
});

const answer = (ok: boolean, all = false) => () => {
  if (confirmId) window.sage.click(confirmId, ok, all); // the id ties the click to the question on screen
};
document.getElementById("yes")!.addEventListener("click", answer(true));
document.getElementById("no")!.addEventListener("click", answer(false));
document.getElementById("all")!.addEventListener("click", answer(true, true));
// the ring menu: a click chooses; the ring takes the mouse only while an option is pointed
const ringMenu = document.getElementById("ring-menu")!;
ringMenu.addEventListener("click", (ev) => {
  const key = (ev.target as HTMLElement).closest?.(".node")?.getAttribute("data-key");
  if (key) window.sage.menuPick(key);
});
ringMenu.addEventListener("mouseover", (ev) => { if ((ev.target as HTMLElement).closest?.(".node")) setInteractive(true); });
ringMenu.addEventListener("mouseout", (ev) => { if ((ev.target as HTMLElement).closest?.(".node")) setInteractive(false); });
// the evolution offer has its own Oui / Non (spec 4b §4.1)
const evoBox = document.getElementById("evo")!;
evoBox.addEventListener("click", (ev) => {
  const id = (ev.target as HTMLElement).id;
  if (id === "evo-yes") answer(true)();
  if (id === "evo-no") answer(false)();
});
evoBox.addEventListener("mouseover", (ev) => { if ((ev.target as HTMLElement).closest?.(".btns")) setInteractive(confirmId !== null); });
evoBox.addEventListener("mouseout", (ev) => { if ((ev.target as HTMLElement).closest?.(".btns")) setInteractive(false); });

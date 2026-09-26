import type { View } from "../core/types.js";
import { render } from "./render.js";

export interface SageBridge {
  onView(cb: (view: View) => void): void;
  onPlay(cb: (p: { id: string; url: string | null; ms: number }) => void): void;
  speechEnded(id: string): void;
  click(ok: boolean): void;
  setInteractive(on: boolean): void;
}

declare global {
  interface Window {
    sage: SageBridge;
  }
}

const root = document.getElementById("sage")!;
const audio = document.getElementById("voice") as HTMLAudioElement;
let current: string | null = null;
let fallback: ReturnType<typeof setTimeout> | undefined;
let interactive = false;

window.sage.onView((view) => {
  render(document, view);
  const wanted = view.phase === "confirmation"; // clicks go through the window except for the Oui/Non buttons
  if (wanted !== interactive) {
    interactive = wanted;
    window.sage.setInteractive(wanted);
  }
});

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

document.getElementById("yes")!.addEventListener("click", () => window.sage.click(true));
document.getElementById("no")!.addEventListener("click", () => window.sage.click(false));

import type { View } from "../core/types.js";
import { getLanguage, isLanguage, setLanguage, t } from "../core/i18n.js";
import { applyDom } from "./i18nDom.js";
import { mountAgentConfirm, type AgentConfirmQuestion } from "./agentConfirm.js";
import { render } from "./render.js";
import { mountGrowthPanel } from "./growthPanel.js";
import { showNotes } from "./notes.js";
import type { Note } from "../core/notes.js";
import { mountScene, sceneViewOf } from "./scene/engine.js";

export interface SageBridge {
  onView(cb: (view: View) => void): void;
  onNotes(cb: (notes: Note[]) => void): void;
  closeNote(id: string): void;
  onPlay(cb: (p: { id: string; url: string | null; ms: number; more?: boolean }) => void): void;
  /** A following sound of the phrase being played (it said `more`); no url: the rest could not be made. */
  onPlayNext(cb: (p: { id: string; url: string | null; ms: number; more: boolean }) => void): void;
  /** A video came in front: the phrase stops now; the main process ends it itself. */
  onCut(cb: () => void): void;
  speechEnded(id: string): void;
  /** A coach phrase (plan 21) on its own channel: it never ends or replaces the Sage's phrase. */
  onCoachPlay(cb: (p: { id: string; url: string; ms: number }) => void): void;
  coachEnded(id: string): void;
  click(id: string, ok: boolean, all?: boolean): void;
  menuPick(key: string): void;
  onAgentConfirm(cb: (question: AgentConfirmQuestion) => void): void;
  /** The question ended without this page's answer (refused by the main process). */
  onAgentConfirmClose(cb: (id: string) => void): void;
  agentConfirmShown(id: string): void;
  agentConfirmResult(id: string, accepted: boolean): void;
  setInteractive(on: boolean): void;
  typed(text: string): Promise<boolean>;
  typing(on: boolean): void;
  onCloseTyped(cb: () => void): void;
}

declare global {
  interface Window {
    sage: SageBridge;
  }
}

const root = document.getElementById("sage")!;
const audio = document.getElementById("voice") as HTMLAudioElement;
const coachAudio = document.getElementById("coach-voice") as HTMLAudioElement;
const scene = mountScene(document.getElementById("scene") as HTMLCanvasElement, root);
const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
let current: string | null = null;
let fallback: ReturnType<typeof setTimeout> | undefined;
let interactive = false;
let confirmId: string | null = null;
const orb = document.getElementById("mini")!;
const typedBox = document.getElementById("typed-box")!;
const typedInput = document.getElementById("typed-input") as HTMLInputElement;
const typedHint = document.getElementById("typed-hint")!;
let sendingTyped = false;
let overOrb = false;
let overTyped = false;
let overConfirm = false;
let overClose = false;
let overPanel = false;
let panelOpen = false;
let overSkip = false;
let overNotes = false;
/** The evolution steps where « Passer » is shown (sage.css .skipb): elsewhere it is hidden and cannot hold the mouse. */
const SKIP_STEPS = new Set(["ok", "prog", "attempt", "tiles", "veins", "ring"]);
let orbAvailable = true;

/** Only the currently pointed controls take the mouse from the apps underneath; the agent question takes it until answered. */
function setInteractive(wanted: boolean): void {
  const on = wanted || agentConfirm.isOpen();
  if (on === interactive) return;
  interactive = on;
  window.sage.setInteractive(on);
}

function refreshInteractive(): void {
  setInteractive((overOrb && orbAvailable && !confirmId) || (overTyped && !typedBox.hidden) || (overConfirm && confirmId !== null) || ((overClose || overPanel) && panelOpen) || overSkip || overNotes);
}

const agentConfirm = mountAgentConfirm(document, {
  shown: (id) => window.sage.agentConfirmShown(id),
  answer: (id, accepted) => window.sage.agentConfirmResult(id, accepted),
  changed: refreshInteractive,
});
window.sage.onAgentConfirm(agentConfirm.open);
window.sage.onAgentConfirmClose(agentConfirm.close);

function closeTyped(): void {
  const wasOpen = !typedBox.hidden;
  typedBox.hidden = true;
  typedInput.value = "";
  typedHint.textContent = "";
  typedHint.hidden = true;
  typedInput.blur();
  root.dataset.typing = "off";
  orb.setAttribute("aria-expanded", "false");
  overTyped = false;
  refreshInteractive();
  if (wasOpen) window.sage.typing(false);
}

function openTyped(): void {
  if (confirmId || !orbAvailable) return;
  typedBox.hidden = false;
  root.dataset.typing = "on";
  orb.setAttribute("aria-expanded", "true");
  window.sage.typing(true);
  typedInput.focus();
}

orb.addEventListener("mouseenter", () => { overOrb = true; refreshInteractive(); });
orb.addEventListener("mouseleave", () => { overOrb = false; refreshInteractive(); });
orb.addEventListener("click", openTyped);
orb.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openTyped(); }
});
typedBox.addEventListener("mouseenter", () => { overTyped = true; refreshInteractive(); });
typedBox.addEventListener("mouseleave", () => { overTyped = false; refreshInteractive(); });
typedInput.addEventListener("keydown", async (ev) => {
  if (ev.isComposing) return;
  if (ev.key === "Escape") { ev.preventDefault(); closeTyped(); }
  if (ev.key === "Enter" && !confirmId) {
    ev.preventDefault();
    if (sendingTyped) return;
    const text = typedInput.value;
    sendingTyped = true;
    try {
      const accepted = await window.sage.typed(text);
      if (typedBox.hidden || typedInput.value !== text) return;
      if (accepted) closeTyped();
      else {
        typedHint.textContent = t("ui.main.busyHint");
        typedHint.hidden = false;
      }
    } catch {
      typedHint.textContent = t("ui.main.notSent");
      typedHint.hidden = false;
    } finally {
      sendingTyped = false;
    }
  }
});
document.addEventListener("click", (ev) => {
  const target = ev.target as Node;
  if (!typedBox.hidden && !orb.contains(target) && !typedBox.contains(target)) closeTyped();
});
// Outside clicks pass through the overlay: clicking another app blurs this window.
window.addEventListener("blur", () => { overOrb = false; overConfirm = false; overClose = false; overPanel = false; overSkip = false; overNotes = false; closeTyped(); refreshInteractive(); });
window.sage.onCloseTyped(closeTyped);

window.sage.onView((view) => {
  if (isLanguage(view.lang)) {
    const changed = view.lang !== getLanguage();
    setLanguage(view.lang);
    document.documentElement.lang = view.lang;
    document.title = t("app.name");
    if (changed) applyDom(document); // static labels (aria, placeholder, headings) follow the language
  }
  render(document, view);
  scene?.update(sceneViewOf(view, reducedMotion?.matches ?? false));
  confirmId = view.confirm?.id ?? null;
  panelOpen = view.phase === "annonce" && view.celebration?.kind === "croissance";
  if (!SKIP_STEPS.has(document.getElementById("evo")?.dataset.step ?? "")) overSkip = false; // « Passer » went away under the pointer
  if (!panelOpen) { overClose = false; overPanel = false; } // the panel went away under the pointer: the mouse goes back to the apps
  orbAvailable = view.phase !== "reflexion" && !(view.phase === "annonce" && view.outcome !== null);
  orb.style.pointerEvents = orbAvailable && !confirmId ? "auto" : "none";
  typedInput.disabled = confirmId !== null;
  orb.setAttribute("aria-disabled", String(confirmId !== null));
  if (confirmId || !orbAvailable) { overOrb = false; closeTyped(); }
  refreshInteractive();
});

// the Croissance panel stays until closed: « Fermer » asks the Sage like the typed word « close » (same path as voice, no new channel)
const growthClose = document.getElementById("growth-close")!;
growthClose.addEventListener("mouseenter", () => { overClose = true; refreshInteractive(); });
growthClose.addEventListener("mouseleave", () => { overClose = false; refreshInteractive(); });
const closeGrowth = () => { void window.sage.typed("close").catch(() => {}); };
growthClose.addEventListener("click", closeGrowth);
// the whole panel takes the mouse while pointed (tabs, stars, sheet); Échap closes the sheet, then the panel
const growthPanel = document.getElementById("growth")!;
growthPanel.addEventListener("mouseenter", () => { overPanel = true; refreshInteractive(); });
growthPanel.addEventListener("mouseleave", () => { overPanel = false; refreshInteractive(); });
mountGrowthPanel(document, { close: closeGrowth });

const box = document.getElementById("confirm")!;
box.addEventListener("mouseenter", () => { overConfirm = true; refreshInteractive(); });
box.addEventListener("mouseleave", () => { overConfirm = false; refreshInteractive(); });

// written messages: buttons take the mouse only while pointed (the stack itself lets clicks through)
const notesBox = document.getElementById("notes")!;
const noteActions = {
  close: (id: string) => window.sage.closeNote(id),
  answer: (id: string, ok: boolean, all: boolean) => window.sage.click(id, ok, all), // the existing click channel
};
window.sage.onNotes((notes) => {
  showNotes(document, Array.isArray(notes) ? notes : [], noteActions);
  if (!notesBox.querySelector("button")) overNotes = false;
  refreshInteractive();
});
notesBox.addEventListener("mouseover", (ev) => { if ((ev.target as HTMLElement).closest?.("button")) { overNotes = true; refreshInteractive(); } });
notesBox.addEventListener("mouseout", (ev) => { if ((ev.target as HTMLElement).closest?.("button")) { overNotes = false; refreshInteractive(); } });

let next: Array<{ url: string; ms: number }> = []; // sounds of the current phrase that wait for their turn
let moreToCome = false;
let idle = false; // the sound ended before the next one came

/** The next sound of the phrase, or its end. */
function advance(): void {
  const sound = next.shift();
  idle = !sound && moreToCome;
  if (sound) return playSound(sound.url, sound.ms);
  if (idle) return;
  const id = current!;
  current = null;
  root.dataset.speaking = "off";
  window.sage.speechEnded(id);
}

function playSound(url: string | null, ms: number): void {
  const id = current;
  let over = false; // an error can be reported twice (event and refused play): one end per sound
  const done = () => {
    if (over || current !== id) return; // a newer phrase replaced this one
    over = true;
    advance();
  };
  const byTime = () => {
    fallback = setTimeout(done, ms);
  };
  if (!url) return byTime();
  audio.src = url;
  audio.onended = done;
  audio.onerror = byTime;
  audio.play().catch(byTime);
}

window.sage.onPlay(({ id, url, ms, more }) => {
  current = id;
  next = [];
  moreToCome = more === true;
  idle = false;
  clearTimeout(fallback);
  audio.pause();
  root.dataset.speaking = "on";
  playSound(url, ms);
});

window.sage.onPlayNext(({ id, url, ms, more }) => {
  if (current !== id) return;
  moreToCome = more;
  if (url) next.push({ url, ms });
  if (idle) advance();
});

// `current`, the fallback timer and data-speaking stay the Sage's: a coach phrase never swallows the end of a Sage phrase
window.sage.onCoachPlay(({ id, url }) => {
  let told = false;
  const done = () => {
    if (told) return;
    told = true;
    coachAudio.onended = coachAudio.onerror = null;
    window.sage.coachEnded(id);
  };
  coachAudio.pause();
  coachAudio.src = url;
  coachAudio.onended = done;
  coachAudio.onerror = done;
  coachAudio.play().catch(done);
});

window.sage.onCut(() => {
  current = null; // a late `ended` or timer of the cut phrase reports nothing
  clearTimeout(fallback);
  audio.pause();
  root.dataset.speaking = "off";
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
  if (id === "evo-skip") window.sage.click("evo-skip", true); // the existing evolution skip (same as Escape)
});
evoBox.addEventListener("mouseover", (ev) => {
  const el = ev.target as HTMLElement;
  if (el.closest?.(".btns")) setInteractive(confirmId !== null);
  else if (el.closest?.(".skipb")) { overSkip = true; refreshInteractive(); }
});
evoBox.addEventListener("mouseout", (ev) => {
  const el = ev.target as HTMLElement;
  if (el.closest?.(".skipb")) { overSkip = false; refreshInteractive(); }
  else if (el.closest?.(".btns")) setInteractive(false);
});

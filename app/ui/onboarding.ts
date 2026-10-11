import "./onboardingBridge.js";
import { playFin } from "./onboardingFin.js";
import { cleanReading } from "../core/onboarding.js";
import { initialState, reduce, type OnboardingAction, type OnboardingState } from "./onboardingState.js";
import { render, type OnboardingActions } from "./onboardingView.js";

const INTRO_AUTO_MS = 11_000;

const mediaReduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The media query, or app.animations « reduit » told by main with the first state() answer (read before anything animates). */
let reduced = mediaReduced;
let state: OnboardingState = initialState();
let introTimer: ReturnType<typeof setTimeout> | undefined;
let finHandle: { skip(): void; stop(): void } | null = null;
let finStarted = false;

function dispatch(a: OnboardingAction): void {
  const prev = state;
  state = reduce(state, a);
  if (state === prev) return;
  render(document, state, actions, { reduced });
  if (prev.step !== state.step) onStep();
}

async function rescan(): Promise<void> {
  try { dispatch({ type: "voiceStatus", voice: await window.onboarding.rescan() }); } catch { /* keep the last status */ }
}

const actions: OnboardingActions = {
  introDone: () => dispatch({ type: "introDone" }),
  introSkip: () => dispatch({ type: "introSkip" }),
  openFolder: () => {
    dispatch({ type: "folderOpened" });
    void window.onboarding.openFolder().catch(() => {});
  },
  refresh: () => {
    dispatch({ type: "refresh" });
    void rescan(); // the main process measures the refreshes itself
  },
  voiceContinue: () => dispatch({ type: "voiceContinue" }),
  voiceSkip: () => dispatch({ type: "voiceSkip" }),
  nameInput: (value) => dispatch({ type: "nameInput", value }),
  readingInput: (value) => dispatch({ type: "readingInput", value }),
  toggleSay: () => dispatch({ type: "toggleSay" }),
  nameContinue: () => {
    if (!state.name || state.step !== "name") return;
    void window.onboarding.setName(state.name, state.sayName, cleanReading(state.reading) ?? undefined).then(
      (r) => { if (r.ok) dispatch({ type: "nameContinue" }); else dispatch({ type: "nameError", message: "name" }); },
      () => dispatch({ type: "nameError", message: "name" }),
    );
  },
  nameSkip: () => dispatch({ type: "nameSkip" }),
};

function onStep(): void {
  if (introTimer) { clearTimeout(introTimer); introTimer = undefined; }
  if (state.step === "intro" && !reduced) introTimer = setTimeout(() => dispatch({ type: "introDone" }), INTRO_AUTO_MS);
  if (state.step === "voice" && state.voice === null) void window.onboarding.state().then((s) => dispatch({ type: "voiceStatus", voice: s.voice }), () => {});
  if (state.step === "fin") void startFin();
}

async function startFin(): Promise<void> {
  if (finStarted) return;
  finStarted = true;
  const host = document.getElementById("fin-host");
  if (!host) return;
  let skills: string[] = [];
  try { skills = (await window.onboarding.finish({ introSkipped: state.introSkipped })).skills; } catch { /* show the end without cards */ }
  finHandle = playFin(host, { skills, reduced, onDone: () => {
    dispatch({ type: "finDone" });
    void window.onboarding.done().catch(() => {}); // main closes the window and shows the desktop orb
  } });
}

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && state.step === "fin") finHandle?.skip();
});

void window.onboarding.state().then(
  (s) => { reduced = mediaReduced || s.reduced === true; return s; },
  () => null,
).then((s) => {
  render(document, state, actions, { reduced });
  onStep();
  if (s) dispatch({ type: "voiceStatus", voice: s.voice });
});

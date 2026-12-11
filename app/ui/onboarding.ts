import "./onboardingBridge.js";
import { playFin } from "./onboardingFin.js";
import { cleanReading } from "../core/onboarding.js";
import { applyDom } from "./i18nDom.js";
import { isLanguage, type Language, setLanguage, t } from "../core/i18n.js";
import { initialState, reduce, type OnboardingAction, type OnboardingState } from "./onboardingState.js";
import { render, type OnboardingActions } from "./onboardingView.js";

const mediaReduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The media query, or app.animations « reduit » told by main with the first state() answer (read before anything animates). */
let reduced = mediaReduced;
let state: OnboardingState = initialState();
let finHandle: { skip(): void; stop(): void } | null = null;
let finStarted = false;
/** A language choice is on its way to main: a second click or Escape does not send another. */
let choosing = false;
/** Same for the provider choice. */
let choosingProvider = false;

/** The renderer's texts (ONBOARDING_TEXT, FIN_LABELS read the active language) and the document follow the language. */
function applyLanguage(lang: Language): void {
  setLanguage(lang);
  document.documentElement.lang = lang;
  document.title = t("onboarding.title", { name: t("app.name") });
  applyDom(document);
}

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
  providerChosen: (provider) => {
    if (choosingProvider || state.step !== "provider" || (provider !== "claude" && provider !== "codex")) return;
    choosingProvider = true;
    void window.onboarding.setProvider(provider).then(
      (ok) => { if (ok === true) dispatch({ type: "providerChosen", provider }); else dispatch({ type: "providerError" }); },
      () => dispatch({ type: "providerError" }),
    ).finally(() => { choosingProvider = false; });
  },
  providerSkip: () => { if (!choosingProvider) dispatch({ type: "providerSkip" }); }, // nothing is saved; ignored while a save is in flight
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
  selectLanguage: (lang) => dispatch({ type: "langSelect", lang }),
  chooseLanguage: (lang) => {
    if (choosing || state.step !== "lang" || !isLanguage(lang)) return;
    choosing = true;
    void window.onboarding.setLanguage(lang).then(
      (r) => {
        if (r?.ok && isLanguage(r.lang)) { applyLanguage(r.lang); dispatch({ type: "langChosen", lang: r.lang }); } else dispatch({ type: "langError" });
      },
      () => dispatch({ type: "langError" }),
    ).finally(() => { choosing = false; });
  },
};

window.onboarding.onVoiceStatus((voice) => {
  if (state.step === "voice") dispatch({ type: "voiceStatus", voice });
});

function onStep(): void {
  if (state.step === "provider" && state.report === null) {
    void window.onboarding.providers().then(
      (p) => { if (p?.report) dispatch({ type: "providerReport", report: p.report, recommended: p.recommended === "codex" ? "codex" : "claude" }); },
      () => {}, // no report: Claude stays choosable, Codex stays out of reach
    );
  }
  if (state.step === "voice" && state.voice === null) void window.onboarding.state().then((s) => dispatch({ type: "voiceStatus", voice: s.voice }), () => {});
  if (state.step === "fin") void (state.only === "provider" ? closeNow() : startFin());
}

/** Provider-only mode: no end animation, the choice is recorded and the window closes. */
async function closeNow(): Promise<void> {
  if (finStarted) return;
  finStarted = true;
  try { await window.onboarding.finish({ introSkipped: false }); } catch { /* main closes anyway */ }
  void window.onboarding.done().catch(() => {});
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
  const lang: Language = isLanguage(s?.lang) ? s.lang : "fr";
  applyLanguage(lang);
  const selected = s?.askLanguage === true && isLanguage(s.systemLang) ? s.systemLang : lang;
  state = initialState({ askLanguage: s?.askLanguage === true, lang: selected, ...(s?.only === "provider" ? { only: "provider" as const } : {}) });
  render(document, state, actions, { reduced });
  onStep();
  if (s) dispatch({ type: "voiceStatus", voice: s.voice });
});

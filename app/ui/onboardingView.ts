import { LANGUAGES, type Language, translate, t } from "../core/i18n.js";
import { miniMarkup } from "./mini.js";
import { all, hold, play, reduced as motionReduced, skip as motionSkip } from "./motion.js";
import { ONBOARDING_TEXT as T } from "./onboardingText.js";
import type { OnboardingState } from "./onboardingState.js";

export interface OnboardingActions {
  introDone(): void;
  introSkip(): void;
  openFolder(): void;
  refresh(): void;
  voiceContinue(): void;
  voiceSkip(): void;
  /** Provider step: a ready card was picked (the choice is saved by main before the step moves on). */
  providerChosen(provider: "claude" | "codex"): void;
  /** Provider step: ignored (PASSER, Escape); Claude stays. */
  providerSkip(): void;
  nameInput(value: string): void;
  readingInput(value: string): void;
  toggleSay(): void;
  nameContinue(): void;
  nameSkip(): void;
  /** Language step: moves the selection (arrows). */
  selectLanguage(lang: Language): void;
  /** Language step: the choice is sent to main (click, Enter on the focused button, Escape keeps the selected one). */
  chooseLanguage(lang: Language): void;
}

export interface RenderOptions {
  /** prefers-reduced-motion: final state, no animation. */
  reduced?: boolean;
}

type El = HTMLElement;

function el(doc: Document, tag: string, cls?: string, text?: string): El {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text; // always text, never HTML
  return e;
}

function button(doc: Document, label: string, aria: string, cls: string, onClick: () => void): HTMLButtonElement {
  const b = doc.createElement("button");
  b.type = "button";
  b.className = `btn ${cls}`;
  b.textContent = label;
  b.setAttribute("aria-label", aria);
  b.addEventListener("click", (ev) => { ev.stopPropagation(); onClick(); });
  return b;
}

function decor(e: El): El {
  e.setAttribute("aria-hidden", "true");
  return e;
}

function header(doc: Document, tag: string): El[] {
  const dia = decor(el(doc, "div", "dia"));
  const k = decor(el(doc, "div", "dia-k", "告"));
  const t = decor(el(doc, "div", "tag", tag));
  return [dia, k, t];
}

function stage(doc: Document): El[] {
  return [decor(el(doc, "div", "stars")), decor(el(doc, "div", "col"))];
}

type Kf = Keyframe[];
interface IntroPlay { sel: string; kf: Kf; ms: number }
/** One step of the intro: its animations start together, then the step waits for the longest. */
interface IntroStep { plays: IntroPlay[]; pause?: number; ready?: boolean }

const fade = (from: number, to: number): Kf => [{ opacity: from }, { opacity: to }];
/** The intro in about 4 s: motif, local glow then orb, success line, card and buttons (no full-screen layer). */
export const INTRO_STEPS: IntroStep[] = [
  { plays: [
    { sel: ".dia.big", kf: [{ opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1 }], ms: 600 },
    { sel: ".kj", kf: [{ opacity: 0, scale: 1.25 }, { opacity: 1, scale: 1 }], ms: 600 },
    { sel: ".bottom", kf: fade(0, 1), ms: 500 },
  ], pause: 700 },
  { plays: [
    { sel: ".dia.big", kf: [{ opacity: 1, scale: 1 }, { opacity: 0, scale: 1.15 }], ms: 350 },
    { sel: ".kj", kf: fade(1, 0), ms: 350 },
    { sel: ".bottom", kf: fade(1, 0), ms: 350 },
  ] },
  { plays: [
    { sel: ".glow", kf: [{ opacity: 0, scale: 0.6 }, { opacity: 0.7, scale: 1, offset: 0.45 }, { opacity: 0, scale: 1.15 }], ms: 900 },
    { sel: "#mini", kf: [{ opacity: 0, scale: 0.2 }, { opacity: 1, scale: 1.08, offset: 0.7 }, { opacity: 1, scale: 1 }], ms: 600 },
  ] },
  { plays: [{ sel: ".speaker", kf: fade(0, 1), ms: 400 }, { sel: ".ok", kf: fade(0, 1), ms: 400 }], pause: 600 },
  { plays: [{ sel: ".ok", kf: fade(1, 0), ms: 300 }] },
  { ready: true, plays: [
    { sel: ".card", kf: [{ opacity: 0, translate: "-50% 14px" }, { opacity: 1, translate: "-50% 0" }], ms: 400 },
    { sel: ".intro-actions", kf: fade(0, 1), ms: 400 },
  ] },
];
/** Time before the « Suivant » / « Passer » buttons are usable (the start of the last step). */
export function introButtonsMs(steps: IntroStep[] = INTRO_STEPS): number {
  let t = 0;
  for (const st of steps) {
    if (st.ready) return t;
    t += Math.max(0, ...st.plays.map((p) => p.ms)) + (st.pause ?? 0);
  }
  return t;
}

/** Plays the intro on the motion kit; stops by itself when the intro leaves the document. */
async function runIntro(node: El): Promise<void> {
  const q = (sel: string) => node.querySelector(sel);
  for (const st of INTRO_STEPS) {
    if (!node.isConnected) return;
    if (st.ready) {
      node.classList.add("ready");
      node.querySelector<HTMLButtonElement>(".intro-actions .yes")?.focus();
    }
    await all(st.plays.map((p) => play(q(p.sel), p.kf, { duration: p.ms, easing: "ease-out", fill: "both" })));
    if (st.pause) await hold(st.pause);
  }
}

function intro(doc: Document, act: OnboardingActions, animate: boolean): El[] {
  const root = el(doc, "div", animate ? "intro seq" : "intro");
  root.addEventListener("click", () => act.introSkip());
  const orb = el(doc, "div", "orbwrap");
  orb.id = "mini";
  orb.setAttribute("role", "img");
  orb.setAttribute("aria-label", T.intro.orbLabel);
  orb.innerHTML = miniMarkup("sage"); // static own markup, no user data
  const ok = el(doc, "div", "ok", T.intro.success);
  ok.append(el(doc, "span", "oksub", T.intro.successSub));
  const card = el(doc, "div", "card");
  card.append(el(doc, "b", undefined, T.intro.cardTitle), el(doc, "span", undefined, t("onboarding.intro.title", { name: t("app.name") })));
  const actions = el(doc, "div", "intro-actions");
  actions.append(
    button(doc, T.intro.next, T.intro.nextLabel, "yes", () => act.introDone()),
    button(doc, T.intro.skip, T.intro.skipLabel, "skip", () => act.introSkip()),
  );
  // Available from the first frame: ends the running animations at once, then leaves the intro.
  const pass = button(doc, T.intro.skip, T.intro.skipLabel, "skip pass", () => { motionSkip(); act.introSkip(); });
  root.append(
    decor(el(doc, "div", "dia big")), decor(el(doc, "div", "kj", "告")), decor(el(doc, "div", "bottom", T.intro.notice)),
    decor(el(doc, "div", "glow")), orb, decor(el(doc, "div", "speaker", T.intro.speaker)), ok, card, actions, pass,
  );
  return [...stage(doc), root];
}

/** Both languages at once (English first, as « Language · Langue »): nothing is chosen yet. */
const both = (key: "lang.title" | "lang.error") => `${translate("en", key)} · ${translate("fr", key)}`;

function langStep(doc: Document, s: OnboardingState, act: OnboardingActions): El[] {
  const wrap = el(doc, "div", "wrap langwrap");
  wrap.append(...header(doc, both("lang.title").toUpperCase()));
  wrap.append(el(doc, "h1", "t", both("lang.title")));
  for (const l of ["en", "fr"] as const) {
    const lead = el(doc, "p", "s", translate(l, "lang.lead"));
    lead.lang = l;
    wrap.append(lead);
  }
  const group = el(doc, "div", "langs");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", both("lang.title"));
  for (const l of LANGUAGES) {
    const b = button(doc, translate(l, "language.name"), translate(l, "lang.choose"), l === s.lang ? "lang yes sel" : "lang ghost",
      () => act.chooseLanguage(l));
    b.lang = l;
    b.setAttribute("aria-pressed", String(l === s.lang));
    group.append(b);
  }
  const err = el(doc, "p", "err", s.error === "lang" ? both("lang.error") : "");
  err.setAttribute("role", "alert");
  wrap.append(group, err);
  return [...stage(doc), wrap];
}

type CardId = "claude" | "codex";

function providerCard(doc: Document, id: CardId, s: OnboardingState, act: OnboardingActions): El {
  const status = s.report?.[id] ?? null;
  const name = id === "claude" ? T.provider.claudeName : T.provider.codexName;
  // Claude is the default and stays choosable; Codex needs to be found. Nothing is choosable while the detection is pending, except Claude.
  const ready = id === "claude" ? true : status === "connecte" || status === "installe";
  const rec = s.recommended === id;
  const card = doc.createElement("button");
  card.type = "button";
  card.className = `pcard${rec ? " rec" : ""}${status === "connecte" ? " ok" : ""}${ready ? "" : " off"}`;
  card.dataset.provider = id;
  card.disabled = !ready;
  card.setAttribute("aria-label", t("ui.ob.provider.choose", { name }));
  const mark = rec ? el(doc, "span", "prec", T.provider.recommended) : el(doc, "span", "prec none");
  if (!rec) mark.setAttribute("aria-hidden", "true");
  const label = status === null ? T.provider.checking : status === "connecte" ? T.provider.connected
    : status === "installe" ? (id === "claude" ? T.provider.claudeInstalled : T.provider.codexInstalled) : T.provider.absent;
  const st = el(doc, "span", `pst ${status === "connecte" ? "st-ok" : status === null ? "st-fb" : status === "installe" ? "st-mid" : "st-no"}`, label);
  card.append(mark, el(doc, "b", "pname", name), el(doc, "span", "pdesc", id === "claude" ? T.provider.claudeDesc : T.provider.codexDesc), st);
  if (id === "codex") card.append(el(doc, "span", "ppriv", T.provider.codexPrivacy));
  if (id === "claude" && status === "installe") card.append(el(doc, "span", "phint", T.provider.claudeConnect));
  if (id === "codex" && status === "installe") card.append(el(doc, "span", "phint", T.provider.codexConnect));
  if (id === "codex" && status === "absent") card.append(el(doc, "span", "phint", T.provider.codexInstall));
  if (id === "claude" && status === "absent") card.append(el(doc, "span", "phint", T.provider.claudeInstall));
  card.addEventListener("click", (ev) => { ev.stopPropagation(); if (ready) act.providerChosen(id); });
  return card;
}

function providerStep(doc: Document, s: OnboardingState, act: OnboardingActions): El[] {
  const wrap = el(doc, "div", "wrap providerwrap");
  wrap.append(...header(doc, T.provider.tag));
  wrap.append(el(doc, "h1", "t", T.provider.title), el(doc, "p", "s", T.provider.lead));
  const cards = el(doc, "div", "pcards");
  cards.setAttribute("role", "group");
  cards.setAttribute("aria-label", T.provider.groupLabel);
  // the local AI is not available yet: a plain greyed block, neither a button nor focusable, with no action behind it
  const local = el(doc, "div", "pcard soon");
  local.dataset.provider = "local";
  local.setAttribute("aria-disabled", "true");
  local.append(el(doc, "span", "prec none"), el(doc, "b", "pname", T.provider.localName), el(doc, "span", "pdesc", T.provider.localDesc),
    el(doc, "span", "pst st-soon", T.provider.soon));
  cards.append(providerCard(doc, "claude", s, act), providerCard(doc, "codex", s, act), local);
  const err = el(doc, "p", "err", s.error === "provider" ? T.provider.error : "");
  err.setAttribute("role", "alert");
  const bar = el(doc, "div", "bar");
  bar.append(el(doc, "p", "pfoot", T.provider.foot), button(doc, T.provider.skip, T.provider.skipLabel, "skip", () => act.providerSkip()));
  wrap.append(cards, err, bar);
  return [...stage(doc), wrap];
}

function statusRow(doc: Document, label: string, found: boolean | null): El {
  const row = el(doc, "div", "row");
  row.setAttribute("role", "listitem");
  const bullet = decor(el(doc, "i", `bu ${found === null ? "fb" : found ? "ok" : "no"}`));
  const name = el(doc, "b", undefined, label);
  const st = el(doc, "em", found === null ? "st-fb" : found ? "st-ok" : "st-no",
    found === null ? T.voice.checking : found ? T.voice.found : T.voice.missing);
  row.append(bullet, name, st);
  return row;
}

function voice(doc: Document, s: OnboardingState, act: OnboardingActions): El[] {
  const wrap = el(doc, "div", "wrap voice");
  const found = s.voice?.rvc === true;
  const rows = el(doc, "div", "rows");
  rows.setAttribute("role", "list");
  rows.setAttribute("aria-label", T.voice.statusLabel);
  rows.append(
    statusRow(doc, T.voice.engine, s.voice ? s.voice.voicevox : null),
    statusRow(doc, T.voice.model, s.voice ? s.voice.rvc : null),
  );
  const hint = el(doc, "p", found ? "hint b" : "hint a");
  hint.setAttribute("role", "status");
  if (found) hint.textContent = T.voice.hintFound;
  else {
    const code = (txt: string): El => el(doc, "code", undefined, txt);
    hint.append(T.voice.hintPrefix, code(T.voice.ext), T.voice.hintMiddle, code(T.voice.indexExt),
      T.voice.hintBeforePath, code(T.voice.path), T.voice.hintSuffix);
  }
  const bar = el(doc, "div", "bar");
  const open = button(doc, T.voice.openFolder, T.voice.openLabel, found || s.folderOpened ? "ghost" : "yes", () => act.openFolder());
  const refresh = button(doc, T.voice.refresh, T.voice.refreshLabel,
    !found && s.folderOpened ? "yes pulse" : "ghost", () => act.refresh());
  if (found) {
    bar.append(button(doc, T.voice.next, T.voice.nextLabel, "yes", () => act.voiceContinue()), open, refresh);
  } else {
    bar.append(open, refresh, button(doc, T.voice.skip, T.voice.skipLabel, "skip", () => act.voiceSkip()));
  }
  wrap.append(...header(doc, t("onboarding.voice.tag")));
  const title = el(doc, "h1", "t", t("onboarding.voice.title"));
  wrap.append(title, el(doc, "p", "s", T.voice.lead), rows);
  if (!found && s.folderOpened) wrap.append(el(doc, "p", "say", T.voice.askAgain));
  wrap.append(hint, bar);
  if (found) wrap.append(decor(el(doc, "div", "pop", T.voice.detected)));
  return [...stage(doc), wrap];
}

function nameStep(doc: Document, s: OnboardingState, act: OnboardingActions): El[] {
  const wrap = el(doc, "div", "wrap namewrap");
  wrap.append(...header(doc, t("onboarding.name.tag")));
  wrap.append(decor(el(doc, "div", "wv", T.name.worldVoice)));
  const big = el(doc, "div", "big");
  big.append(el(doc, "b", undefined, T.name.ask), t("onboarding.name.title"));
  const field = el(doc, "div", "inp");
  const input = doc.createElement("input");
  input.type = "text";
  input.id = "nom";
  input.maxLength = 40;
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("aria-label", T.name.inputLabel);
  input.setAttribute("aria-describedby", "nom-aide");
  input.addEventListener("input", () => act.nameInput(input.value));
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); act.nameContinue(); }
  });
  field.append(input);
  const help = el(doc, "p", "help", T.name.inputHelp);
  help.id = "nom-aide";
  const reading = el(doc, "div", "reading");
  const rlab = doc.createElement("label");
  rlab.className = "rlab";
  rlab.htmlFor = "lecture";
  rlab.textContent = T.name.readingLabel;
  const rfield = el(doc, "div", "inp rinp");
  const rin = doc.createElement("input");
  rin.type = "text";
  rin.id = "lecture";
  rin.lang = "ja";
  rin.maxLength = 24;
  rin.autocomplete = "off";
  rin.spellcheck = false;
  rin.placeholder = T.name.readingHint;
  rin.setAttribute("aria-label", T.name.readingField);
  rin.addEventListener("input", () => act.readingInput(rin.value));
  rin.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); act.nameContinue(); }
  });
  rfield.append(rin);
  reading.append(rlab, rfield);
  const stamp = decor(el(doc, "div", "stamp"));
  stamp.append(el(doc, "i", undefined, T.name.seal));
  const tg = el(doc, "div", "tg");
  const sw = doc.createElement("button");
  sw.type = "button";
  sw.id = "dire";
  sw.className = "sw";
  sw.setAttribute("role", "switch");
  sw.setAttribute("aria-label", T.name.sayLabel);
  sw.append(doc.createElement("i"));
  sw.addEventListener("click", () => act.toggleSay());
  const swText = el(doc, "span", "swtext", T.name.sayToggle);
  swText.addEventListener("click", () => act.toggleSay());
  tg.append(sw, swText);
  const err = el(doc, "p", "err");
  err.id = "nom-erreur";
  err.setAttribute("role", "alert");
  const bar = el(doc, "div", "bar");
  const next = button(doc, T.name.next, T.name.nextLabel, "yes", () => act.nameContinue());
  next.id = "continuer";
  bar.append(next, button(doc, T.name.skip, T.name.skipLabel, "skip", () => act.nameSkip()));
  wrap.append(big, field, help, reading, stamp, tg, err, bar);
  return [...stage(doc), wrap];
}

function patchName(root: El, s: OnboardingState): void {
  const stamp = root.querySelector(".stamp");
  stamp?.classList.toggle("on", s.name !== "");
  const next = root.querySelector<HTMLButtonElement>("#continuer");
  if (next) next.disabled = s.name === "";
  const sw = root.querySelector("#dire");
  if (sw) { sw.setAttribute("aria-checked", String(s.sayName)); sw.classList.toggle("on", s.sayName); }
  const err = root.querySelector("#nom-erreur");
  if (err) err.textContent = s.error === "reading" ? T.name.readingError : s.error === "name" ? T.name.error : s.error ?? "";
}

function fin(doc: Document): El[] {
  const host = el(doc, "div", "fin-host");
  host.id = "fin-host";
  host.setAttribute("aria-label", t("onboarding.fin.title"));
  return [host];
}

// Escape / Enter wiring: one document listener, always reading the latest state.
const live = new WeakMap<Document, { state: OnboardingState; act: OnboardingActions }>();

const bound = new WeakSet<Document>();

function bindKeys(doc: Document): void {
  if (bound.has(doc)) return;
  bound.add(doc);
  doc.addEventListener("keydown", (ev) => {
    const cur = live.get(doc);
    if (!cur) return;
    const { state, act } = cur;
    if (state.step === "lang" && /^Arrow(?:Left|Right|Up|Down)$/.test(ev.key)) { // two choices: any arrow goes to the other
      ev.preventDefault();
      act.selectLanguage(state.lang === "fr" ? "en" : "fr");
      return;
    }
    if (ev.key !== "Escape") return;
    if (state.step === "lang") act.chooseLanguage(state.lang); // keeps the preselected (system) language
    else if (state.step === "intro") act.introSkip();
    else if (state.step === "provider") act.providerSkip();
    else if (state.step === "voice") act.voiceSkip();
    else if (state.step === "name") act.nameSkip();
  });
}

export function render(doc: Document, state: OnboardingState, act: OnboardingActions, opts: RenderOptions = {}): void {
  let root = doc.getElementById("ob");
  if (!root) {
    root = el(doc, "div", "ob");
    root.id = "ob";
    doc.body.append(root);
  }
  live.set(doc, { state, act });
  bindKeys(doc);
  root.classList.toggle("reduced", !!opts.reduced);
  const same = root.dataset.step === state.step;
  if (same && state.step === "name") { patchName(root, state); return; }
  if (same && state.step === "fin") return; // the fin host is driven by playFin, never rebuilt
  root.dataset.step = state.step;
  const animateIntro = !opts.reduced && !motionReduced() && typeof root.animate === "function";
  const nodes = state.step === "lang" ? langStep(doc, state, act)
    : state.step === "intro" ? intro(doc, act, animateIntro)
    : state.step === "provider" ? providerStep(doc, state, act)
    : state.step === "voice" ? voice(doc, state, act)
    : state.step === "name" ? nameStep(doc, state, act)
    : fin(doc);
  root.replaceChildren(...nodes);
  if (state.step === "name") {
    patchName(root, state);
    root.querySelector<HTMLInputElement>("#nom")?.focus();
  } else if (state.step === "provider") {
    root.querySelector<HTMLButtonElement>(".pcard.rec:not(:disabled)")?.focus();
  } else if (state.step === "voice") {
    root.querySelector<HTMLButtonElement>(".btn.yes")?.focus();
  } else if (state.step === "lang") {
    root.querySelector<HTMLButtonElement>(".langs .btn.sel")?.focus();
  } else if (state.step === "intro") {
    const node = root.querySelector<HTMLElement>(".intro");
    if (node && animateIntro) void runIntro(node); // the buttons take focus when they appear
    else root.querySelector<HTMLButtonElement>(".btn.yes")?.focus();
  }
}

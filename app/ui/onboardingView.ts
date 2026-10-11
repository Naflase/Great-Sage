import { LANGUAGES, type Language, translate, t } from "../core/i18n.js";
import { miniMarkup } from "./mini.js";
import { ONBOARDING_TEXT as T } from "./onboardingText.js";
import type { OnboardingState } from "./onboardingState.js";

export interface OnboardingActions {
  introDone(): void;
  introSkip(): void;
  openFolder(): void;
  refresh(): void;
  voiceContinue(): void;
  voiceSkip(): void;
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

function intro(doc: Document, act: OnboardingActions): El[] {
  const root = el(doc, "div", "intro");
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
  root.append(
    decor(el(doc, "div", "dia big")), decor(el(doc, "div", "kj", "告")), decor(el(doc, "div", "bottom", T.intro.notice)),
    decor(el(doc, "div", "white")), orb, decor(el(doc, "div", "speaker", T.intro.speaker)), ok, card, actions,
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
  const nodes = state.step === "lang" ? langStep(doc, state, act)
    : state.step === "intro" ? intro(doc, act)
    : state.step === "voice" ? voice(doc, state, act)
    : state.step === "name" ? nameStep(doc, state, act)
    : fin(doc);
  root.replaceChildren(...nodes);
  if (state.step === "name") {
    patchName(root, state);
    root.querySelector<HTMLInputElement>("#nom")?.focus();
  } else if (state.step === "voice") {
    root.querySelector<HTMLButtonElement>(".btn.yes")?.focus();
  } else if (state.step === "lang") {
    root.querySelector<HTMLButtonElement>(".langs .btn.sel")?.focus();
  } else if (state.step === "intro") {
    root.querySelector<HTMLButtonElement>(".btn.yes")?.focus();
  }
}

import { t, translate } from "./i18n.js";
import type { Ability } from "./catalogue.js";
import { norm } from "./quick.js";
import { type ModeWord, modeOf } from "./modeWords.js";
import type { AideCode } from "./outputMode.js";
import { AGENTS_QUESTION, COACH_QUESTION, CONFIRMATION_OF, CONFIRMATION_QUESTION, GRANT_OF, LANGUAGE_OF, MENU_CLOSE, MENU_QUESTION, type MenuKey, PROJECT_KEY,
  TRUST_QUESTION, VOIX_QUESTION, allowed, isCoachKey, languageQuestion, menuKey } from "./menu.js";
import { isRoutineCommand, matchRitualCommand } from "./ritualWords.js";
import { projectLine } from "./ritualLines.js";
import type { BrainEvent } from "../brain/events.js";
import { type Line, REPEAT, ackLine, confirmLine, outcomeLine } from "./lines.js";
import { retryLine } from "./retry.js";
import type { GrowthView } from "./growth.js";
import { siteReason } from "./growthLines.js";
import { matchGrowthCommand } from "./memory.js";
import { isPanelClose, matchQuick, quickLine } from "./quick.js";
import { EMPTY_SCENE, sceneAdd, sceneDeny } from "./scene.js";
import type { Effect, Heard, Input, PendingConfirm, Phase, SageState, ToolLine, View } from "./types.js";

export const MAX_TOOLS = 12;
/** French reference retained for existing callers; rendered warnings follow the active language. */
export const API_KEY_WARNING = translate("fr", "state.apiKeyWarning");

export const INITIAL: SageState = {
  phase: "veille", command: "", mode: null, tools: [], scene: EMPTY_SCENE, confirms: [], outcome: null, announceId: null, askedId: null,
  asked: false, celebration: null, warning: null, speakSeq: 0, retry: null, menu: null,
};

type Result = { state: SageState; effects: Effect[] };

/** What the pure reducer needs from the settings. */
export interface ReduceContext {
  shortcuts?: Record<string, string>;
  /** Voice shortcuts of emergent skills (spec compétences §5): normalized phrase → the usual request. */
  phrases?: Record<string, string>;
  /** Aptitudes and activations owned (themes.ts abilities()): the menu entries that need one are hidden without it. */
  abilities?: ReadonlySet<Ability>;
  /** Current mute switch and coding help mode: the menu entries toggle them. */
  muet?: boolean;
  aide?: AideCode;
  /** Names shown on the « projets » page, in order: a project is chosen by voice by its rank or its name. */
  projects?: readonly string[];
  /** Whether « Mettre à jour » would restart the Sage now (absent: yes); read only when it is chosen. */
  updateRestarts?: () => boolean;
}

const ACTIVE = new Set(["reflexion", "travail", "confirmation"]);

function say(s: SageState, line: Line): [SageState, Effect & { type: "say" }] {
  const id = `s${s.speakSeq + 1}`;
  return [{ ...s, speakSeq: s.speakSeq + 1 }, { type: "say", id, jp: line.jp, fr: line.fr }];
}

/** Back to rest, keeping the speech counter and the credential warning. */
const rest = (s: SageState): SageState => ({ ...INITIAL, speakSeq: s.speakSeq, warning: s.warning });

function start(s: SageState, command: string, ctx: ReduceContext, before: Effect[] = []): Result {
  const growth = matchGrowthCommand(command);
  if (growth) { // handled by the app; the orchestrator answers with an "announce" or "siteFound" input
    return { state: { ...rest(s), phase: "reflexion", command }, effects: [...before, { type: "growth", command: growth }] };
  }
  const quick = ctx.shortcuts ? matchQuick(command, ctx.shortcuts) : null;
  if (quick) { // opened at once, no Claude task; the acknowledgement is a short announcement
    const [state, eff] = say({ ...rest(s), phase: "annonce" }, quickLine(quick.name));
    return { state: { ...state, announceId: eff.id }, effects: [...before, { type: "open", target: quick.target }, eff] };
  }
  const key = norm(command);
  const routine = ctx.phrases && Object.hasOwn(ctx.phrases, key) ? ctx.phrases[key] : undefined;
  if (routine) { // the usual request, as an ordinary task: same confirmations, same policy, same retry
    return { state: { ...rest(s), phase: "reflexion", command: routine }, effects: [...before, { type: "startTask", command: routine }] };
  }
  // after shortcuts and routines, so a broad « X est fait » keeps their path; an unknown one goes to Claude from the app
  const ritual = matchRitualCommand(command);
  // the routine phrases exist only with Maître du temps: without it, an ordinary request as before
  if (ritual && (!isRoutineCommand(ritual) || ctx.abilities?.has("routines"))) return { state: { ...rest(s), phase: "reflexion", command }, effects: [...before, { type: "ritual", command: ritual }] };
  return { state: { ...rest(s), phase: "reflexion", command }, effects: [...before, { type: "startTask", command }] };
}

/** The growth panel (« croissance » / « connaissances ») stays until it is closed: no timer ends it. */
/** A done summary without its notion tags (data minimisation: they only feed the progression store). */
function withoutNotions(summary: Extract<BrainEvent, { type: "done" }>["summary"]): typeof summary {
  const kept = { ...summary };
  delete kept.notions;
  return kept;
}

/** A ritual preference question is on screen (spec rituels §5.5): Escape or « stop » leave it unanswered. */
const habitAsked = (s: SageState): boolean => s.phase === "confirmation" && s.confirms[0]?.kind === "habitude";

export const panelPinned = (s: SageState) => s.phase === "annonce" && s.celebration?.kind === "croissance";

/** Escape is only taken from other apps while the user is talking to the Sage, not during a long task. */
export const wantsEscape = (phase: Phase) => phase === "ecoute" || phase === "confirmation" || phase === "annonce" || phase === "menu";

/** The SDK announces a tool call before asking: a refused or denied call marks that line instead of counting as done. */
function markDenied(tools: ToolLine[], detail: string): ToolLine[] | null {
  for (let i = tools.length - 1; i >= 0; i--) {
    if (tools[i].detail === detail && !tools[i].denied) return tools.map((t, k) => (k === i ? { ...t, denied: true } : t));
  }
  return null;
}

/** A mode word counts only as the whole command (D2): after the wake word, or as the whole phrase while listening or in the menu. */
function modeWord(s: SageState, h: Heard): ModeWord | null {
  if (!h.mode || (!h.wake && s.phase !== "ecoute" && s.phase !== "menu")) return null;
  return modeOf(h.wake ? h.command : h.text) === h.mode ? h.mode : null; // re-checked: a stray flag on a longer phrase is no mode word
}

/** A mode word changes how the Sage answers and nothing else: no task stopped, no confirmation answered, no request started. */
function setMode(s: SageState, mode: ModeWord): Result {
  const effect: Effect = { type: "setMode", mode };
  if (s.phase === "ecoute") return { state: rest(s), effects: [{ type: "listenTimer", on: false }, effect] };
  return { state: s.phase === "menu" ? rest(s) : s, effects: [effect] };
}

/** Speak the question for `c`; spoken answers count only once it has been heard in full. */
export function ask(s: SageState, c: PendingConfirm): [SageState, Effect] {
  const [state, eff] = say(s, confirmLine(c));
  return [{ ...state, askedId: eff.id, asked: false }, eff];
}

/** An option of the ring menu (spec: « Grand Sage, menu »). */
function menuPick(s: SageState, key: MenuKey, ctx: ReduceContext): Result {
  const project = PROJECT_KEY.exec(key);
  if (s.menu?.page === "projets" || project) { // a recent project, only on its own page
    return project && s.menu?.page === "projets" ? { state: rest(s), effects: [{ type: "menuAction", action: "projet", index: Number(project[1]) }] }
      : { state: s, effects: [] };
  }
  if (!allowed(key, ctx.abilities)) return { state: s, effects: [] };
  switch (key) {
    case "voix": {
      const [state, eff] = say({ ...s, menu: { page: "voix" } }, VOIX_QUESTION);
      return { state, effects: [eff] };
    }
    case "vitesse":
    case "intonation": // cycles and stays on the page: the new value shows in the node
      return { state: s, effects: [{ type: "menuAction", action: key }] };
    case "agents": {
      const [state, eff] = say({ ...s, menu: { page: "agents" } }, AGENTS_QUESTION);
      return { state, effects: [eff] };
    }
    case "agentClaude":
    case "agentCodex":
    case "agentGenerique":
    case "agentsPause":
    case "surveillance": // stays on the page: the node shows the new state once the action is done
      return { state: s, effects: [{ type: "menuAction", action: "agents", key }] };
    case "confiance": {
      const [state, eff] = say({ ...s, menu: { page: "confiance" } }, TRUST_QUESTION);
      return { state, effects: [eff] };
    }
    case "rechercheLibre":
    case "lectureWebLibre":
    case "sousAgents": // a switch: stays on the page, the node shows its new state
      return { state: s, effects: [{ type: "menuAction", action: "grant", grant: GRANT_OF[key] }] };
    case "coach": {
      const [state, eff] = say({ ...s, menu: { page: "coach" } }, COACH_QUESTION);
      return { state, effects: [eff] };
    }
    case "langue": {
      const [state, eff] = say({ ...s, menu: { page: "langue" } }, languageQuestion());
      return { state, effects: [eff] };
    }
    case "langAuto":
    case "francais":
    case "english": // saved and checked on the page; the texts change at the next view
      return { state: s, effects: [{ type: "menuAction", action: "langue", language: LANGUAGE_OF[key]! }] };
    case "croissance": // the growth announcement, as « montre ta croissance »
      return { state: { ...rest(s), phase: "reflexion", command: "croissance" }, effects: [{ type: "growth", command: { kind: "croissance" } }] };
    case "confirmations": {
      const [state, eff] = say({ ...s, menu: { page: "confirmations" } }, CONFIRMATION_QUESTION);
      return { state, effects: [eff] };
    }
    case "memoire":
    case "amelioration":
    case "intro":
    case "export":
    case "lecture":
    case "theme":
    case "affichage":
    case "fournisseur":
      return { state: rest(s), effects: [{ type: "menuAction", action: key }] };
    case "recharger":
    case "majour": { // both restart the Sage: asked first
      // nothing to install, or only a release page to look for: the answer comes without a question
      if (key === "majour" && ctx.updateRestarts?.() === false) return { state: rest(s), effects: [{ type: "menuAction", action: key }] };
      const c = { id: `menu:${key}`, kind: "action" as const, detail: "",
        reason: key === "recharger" ? t("state.reloadReason", { name: t("app.name") }) : t("state.updateReason", { name: t("app.name") }) };
      const [state, eff] = ask({ ...rest(s), phase: "confirmation", confirms: [c] }, c);
      return { state, effects: [eff] };
    }
    case "muet": // a switch: closes the menu like the theme, the announcement says the new state
      return setMode(s, ctx.muet ? "unmute" : "mute");
    case "aide":
      return setMode(s, ctx.aide === "apprendre" ? "direct" : "learn");
    case "retour":
      return { state: { ...s, menu: { page: "main" } }, effects: [] };
    default: {
      // a coach switch (the orchestrator saves it, the node shows its new state): on its own page and in its list only
      if (isCoachKey(key)) return { state: s, effects: s.menu?.page === "coach" ? [{ type: "menuAction", action: "coach", key }] : [] };
      const value = CONFIRMATION_OF[key];
      return value ? { state: rest(s), effects: [{ type: "menuAction", action: "confirmation", value }] } : { state: s, effects: [] };
    }
  }
}

function answer(s: SageState, ok: boolean, all = false): Result {
  const [current, ...waiting] = s.confirms;
  if (!current) return { state: s, effects: [] };
  if (current.id.startsWith("menu:")) { // Recharger / Mettre à jour chosen in the menu
    if (!ok) return { state: rest(s), effects: [] };
    const effect: Effect = current.id === "menu:recharger" ? { type: "growth", command: { kind: "recharge" } } : { type: "menuAction", action: "majour" };
    return { state: { ...rest(s), phase: "reflexion" }, effects: [effect] };
  }
  if (current.kind === "habitude") { // « Oui pour tout » only where it is offered (a learn file read)
    return { state: { ...rest(s), phase: "reflexion" }, effects: [{ type: "answer", id: current.id, ok, ...(all && current.auto ? { all: true } : {}) }] };
  }
  // Lien de confiance: « oui » to the usual-task question is « tout accepter »; « non » only lets the next question come
  const trust = current.kind === "confiance";
  if (trust && ok) all = true;
  // « tout accepter »: the ordinary questions waiting behind it are answered too; dangerous ones are still asked
  const queued = all ? waiting.filter((c) => !c.auto) : waiting;
  const effects: Effect[] = all
    ? [current, ...waiting.filter((c) => c.auto)].map((c) => ({ type: "answer" as const, id: c.id, ok: true, all: true }))
    : [{ type: "answer", id: current.id, ok }];
  const tools = ok || trust ? s.tools : markDenied(s.tools, current.detail) ?? s.tools;
  const scene = ok || trust ? s.scene : sceneDeny(s.scene, current.detail);
  let state: SageState = {
    ...s, tools, scene, confirms: queued, askedId: null, asked: false,
    // a site confirmation belongs to a growth command: back to thinking until its result is announced
    phase: queued.length ? "confirmation"
      : current.id.startsWith("site:") || current.id.startsWith("sugg:") || current.id === "evolution" ? "reflexion" : "travail",
  };
  if (queued.length) {
    const [next, e] = ask(state, queued[0]);
    state = next;
    effects.push(e);
  }
  return { state, effects };
}

function onBrain(s: SageState, e: BrainEvent): Result {
  const same: Result = { state: s, effects: [] };
  switch (e.type) {
    case "session":
      return { state: { ...s, warning: e.apiKeySource === "none" ? null : t("state.apiKeyWarning") }, effects: [] };
    case "mode": {
      if (s.phase !== "reflexion") return same;
      const [state, eff] = say({ ...s, phase: "travail", mode: e.mode }, ackLine(e.mode));
      return { state, effects: [eff] };
    }
    case "tool":
    case "denied": {
      if (!ACTIVE.has(s.phase)) return same;
      const marked = e.type === "denied" ? markDenied(s.tools, e.detail) : null;
      const tools = marked ?? [...s.tools, { detail: e.detail, denied: e.type === "denied" }].slice(-MAX_TOOLS);
      const scene = e.type === "denied" ? sceneDeny(s.scene, e.detail) : sceneAdd(s.scene, e);
      return { state: { ...s, tools, scene }, effects: [] };
    }
    case "confirm": {
      if (!ACTIVE.has(s.phase)) return same;
      const c = { id: e.id, kind: e.kind, detail: e.detail, reason: e.reason, ...(e.auto ? { auto: true } : {}) };
      const confirms = [...s.confirms, c];
      if (s.phase === "confirmation") return { state: { ...s, confirms }, effects: [] };
      const [state, eff] = ask({ ...s, confirms, phase: "confirmation" }, c);
      return { state, effects: [eff] };
    }
    case "confirmed": {
      const index = s.confirms.findIndex((c) => c.id === e.id);
      if (index < 0) return same; // already answered by the user
      const confirms = s.confirms.filter((c) => c.id !== e.id);
      const tools = e.ok ? s.tools : markDenied(s.tools, s.confirms[index].detail) ?? s.tools;
      const scene = e.ok ? s.scene : sceneDeny(s.scene, s.confirms[index].detail);
      let state: SageState = { ...s, tools, scene, confirms, phase: confirms.length ? "confirmation" : s.phase === "confirmation" ? "travail" : s.phase };
      if (index === 0) state = { ...state, askedId: null, asked: false };
      const effects: Effect[] = [];
      if (index === 0 && confirms.length) {
        const [next, eff] = ask(state, confirms[0]);
        state = next;
        effects.push(eff);
      }
      return { state, effects };
    }
    case "done":
    case "failed":
    case "stopped": {
      const actions = s.tools.filter((t) => !t.denied).length + (s.retry?.actions ?? 0);
      // the notion tags are for the progression store only: never kept in the state nor sent to the screen
      const outcome = e.type === "done" && e.summary.notions ? { ...e, summary: withoutNotions(e.summary) } : e;
      const [state, eff] = say({ ...s, phase: "annonce", confirms: [], outcome, retry: null }, outcomeLine(e, actions, s.retry?.attempt ?? 1));
      return { state: { ...state, announceId: eff.id }, effects: [eff] };
    }
  }
}

export function reduce(s: SageState, input: Input, ctx: ReduceContext = {}): Result {
  const same: Result = { state: s, effects: [] };
  // before everything else, so that a mode word can never read as a stop, an answer, a menu choice or a request
  const mode = input.type === "heard" ? modeWord(s, input.heard) : null;
  if (mode) return setMode(s, mode);
  // the evolution sequence plays to the end: a command waits, « stop » / Escape jump to the emblem (spec 4b §4.2)
  const evolving = s.phase === "annonce" && s.celebration?.kind === "evolution" && s.celebration.step !== "emb" && s.celebration.step !== "notice";
  if (evolving && (input.type === "escape" || (input.type === "heard" && input.heard.wake && input.heard.stop))) {
    return { state: s, effects: [{ type: "skipEvolution" }] };
  }
  if (evolving && (input.type === "heard" || input.type === "hotkey" || input.type === "run" || input.type === "announce"
    || input.type === "suggest" || input.type === "siteFound" || input.type === "evolutionAsk")) return same;
  // a command on the evolution offer wins; the offer comes back at the next rest, not postponed
  const offered = s.phase === "confirmation" && s.confirms[0]?.kind === "evolution";
  const noticing = s.phase === "annonce" && s.celebration?.kind === "evolution" && s.celebration.step === "notice";
  if ((offered || noticing) && input.type === "heard" && input.heard.wake && !input.heard.stop
    && matchGrowthCommand(input.heard.command ?? "")?.kind === "evolution") return same;
  if (offered && (input.type === "hotkey" || (input.type === "heard" && input.heard.wake && !input.heard.stop))) {
    const r = reduce(rest(s), input, ctx);
    return { state: r.state, effects: [{ type: "withdrawEvolution" }, ...r.effects] };
  }
  switch (input.type) {
    case "hotkey":
      if (s.phase === "veille" || s.phase === "annonce") {
        return { state: { ...rest(s), phase: "ecoute" }, effects: [{ type: "listenTimer", on: true }] };
      }
      if (s.phase === "ecoute") return { state: rest(s), effects: [{ type: "listenTimer", on: false }] };
      return same;
    case "escape":
      if (s.phase === "menu" || habitAsked(s)) return { state: rest(s), effects: [] }; // a habit question closes unanswered
      if (ACTIVE.has(s.phase)) return { state: s, effects: [{ type: "stopTask" }] };
      if (s.phase === "ecoute") return { state: rest(s), effects: [{ type: "listenTimer", on: false }] };
      if (s.phase === "annonce") return { state: rest(s), effects: [] };
      return same;
    case "listenTimeout": {
      if (s.phase !== "ecoute") return same;
      const [state, eff] = say(rest(s), REPEAT);
      return { state, effects: [eff] };
    }
    case "click": // the id ties the click to the question the user actually saw
      return s.phase === "confirmation" && s.confirms[0]?.id === input.id ? answer(s, input.ok || input.all === true, input.all === true) : same;
    case "speechEnded":
      if (s.retry?.stage === "failed" && input.id === s.retry.sayId) {
        return { state: { ...s, retry: { ...s.retry, stage: "retrying", sayId: null } }, effects: [{ type: "retryTask", attempt: s.retry.attempt }] };
      }
      if (input.id === s.askedId) return { state: { ...s, asked: true }, effects: [] };
      if (panelPinned(s)) return same; // the phrase is over, the panel is not
      return s.phase === "annonce" && input.id === s.announceId ? { state: rest(s), effects: [] } : same;
    case "brain":
      return onBrain(s, input.event);
    case "announce": {
      if (s.phase === "travail" || s.phase === "confirmation" || s.phase === "ecoute") return same;
      const [state, eff] = say({ ...rest(s), phase: "annonce", celebration: input.celebration }, input.line);
      return { state: { ...state, announceId: eff.id }, effects: [eff] };
    }
    case "siteFound": {
      if (s.phase !== "reflexion") return same;
      const c = { id: `site:${input.name}`, kind: "action" as const, detail: input.url, reason: siteReason(input.name) };
      const [state, eff] = ask({ ...s, phase: "confirmation", confirms: [c] }, c);
      return { state, effects: [eff] };
    }
    case "suggest": {
      if (s.phase !== "veille" && !panelPinned(s)) return same;
      const c = { id: `sugg:${input.id}`, kind: "suggestion" as const, detail: input.titre, reason: t("state.suggestion") };
      const [state, eff] = ask({ ...rest(s), phase: "confirmation", confirms: [c] }, c);
      return { state, effects: [eff] };
    }
    case "habit": {
      if (s.phase !== "veille") return same;
      const c = { id: `habit:${input.question}`, kind: "habitude" as const, detail: input.question, reason: "" };
      const [state, eff] = ask({ ...rest(s), phase: "confirmation", confirms: [c] }, c);
      return { state, effects: [eff] };
    }
    case "projectMenu": {
      if (s.phase !== "veille") return same;
      const [state, eff] = say({ ...rest(s), phase: "menu", menu: { page: "projets" } }, projectLine("choose"));
      return { state, effects: [eff] };
    }
    case "menuOpen": {
      if (!(s.phase === "veille" || s.phase === "annonce" || (s.phase === "reflexion" && !s.mode && !s.confirms.length))) return same;
      const [state, eff] = say({ ...rest(s), phase: "menu", menu: { page: "main" } }, MENU_QUESTION);
      return { state, effects: [eff] };
    }
    case "usualTask": { // asked like a task's question, in its turn
      if (!ACTIVE.has(s.phase)) return same;
      const c: PendingConfirm = { id: input.id, kind: "confiance", detail: "", reason: "" };
      const confirms = [...s.confirms, c];
      if (s.phase === "confirmation") return { state: { ...s, confirms }, effects: [] };
      const [state, eff] = ask({ ...s, confirms, phase: "confirmation" }, c);
      return { state, effects: [eff] };
    }
    case "menuPick":
      return s.phase === "menu" && s.menu ? menuPick(s, input.key, ctx) : same;
    case "menuClose":
      return s.phase === "menu" ? { state: rest(s), effects: [] } : same;
    case "evolutionAsk": {
      if (s.phase !== "veille" && s.phase !== "annonce") return same;
      const c = { id: "evolution", kind: "evolution" as const, detail: "", reason: t("state.evolution") };
      const [state, eff] = ask({ ...rest(s), phase: "confirmation", confirms: [c] }, c);
      return { state, effects: [eff] };
    }
    case "evolutionStep": {
      const base: SageState = { ...rest(s), phase: "annonce", celebration: { kind: "evolution", step: input.step }, announceId: null };
      if (!input.line) return { state: base, effects: [] };
      const [state, eff] = say(base, input.line);
      const effect: Effect = input.voice === "world" ? { ...eff, voice: "world" } : eff;
      return { state: input.last ? { ...state, announceId: eff.id } : state, effects: [effect] };
    }
    case "attemptFailed": {
      if (!ACTIVE.has(s.phase)) return same;
      const [state, eff] = say({ ...s, phase: "travail", tools: [], scene: EMPTY_SCENE, confirms: [], askedId: null, asked: false, outcome: null },
        retryLine(input.attempt, input.max));
      const actions = s.tools.filter((t) => !t.denied).length + (s.retry?.actions ?? 0);
      return { state: { ...state, retry: { attempt: input.attempt, max: input.max, stage: "failed", sayId: eff.id, actions } }, effects: [eff] };
    }
    case "run": {
      const free = s.phase === "veille" || s.phase === "annonce" || (s.phase === "reflexion" && !s.confirms.length && !s.mode);
      if (!free) return same;
      return { state: { ...rest(s), phase: "reflexion", command: input.command },
        effects: [{ type: "startTask", command: input.command, ...(input.prompt ? { prompt: input.prompt } : {}),
          ...(input.workdir ? { workdir: input.workdir } : {}), ...(input.mode ? { mode: input.mode } : {}), ...(input.routine ? { routine: true as const } : {}) }] };
    }
    case "heard": {
      const h = input.heard;
      if (s.phase === "menu" && s.menu) { // the menu listens without the wake word
        if ((h.wake && h.stop) || MENU_CLOSE.test(norm(h.wake ? h.command : h.text))) return { state: rest(s), effects: [] };
        if (h.wake && h.command.trim()) return start(rest(s), h.command.trim(), ctx);
        const key = menuKey(s.menu.page, h.wake ? h.command : h.text, ctx.abilities, ctx.projects);
        return key ? menuPick(s, key, ctx) : same;
      }
      if (ACTIVE.has(s.phase)) {
        if (h.wake && h.stop && habitAsked(s)) return { state: rest(s), effects: [] };
        if (h.wake && h.stop) return { state: s, effects: [{ type: "stopTask" }] };
        if (s.phase === "confirmation" && h.confirm && s.asked) return answer(s, h.confirm !== "no", h.confirm === "all");
        return same; // one task at a time; a stray "oui" approves nothing
      }
      if (s.phase === "ecoute") {
        if (h.wake && h.stop) return { state: rest(s), effects: [{ type: "listenTimer", on: false }] };
        const command = (h.wake ? h.command : h.text).trim();
        return command ? start(s, command, ctx, [{ type: "listenTimer", on: false }]) : same;
      }
      if (panelPinned(s) && isPanelClose(h.wake ? h.command : h.text)) return { state: rest(s), effects: [] };
      if (!h.wake) return same;
      if (h.stop) return s.phase === "annonce" ? { state: rest(s), effects: [] } : same;
      const command = h.command.trim();
      if (command) return start(s, command, ctx);
      return { state: { ...rest(s), phase: "ecoute" }, effects: [{ type: "listenTimer", on: true }] };
    }
  }
}

export const toView = (s: SageState, subtitle: Line | null, voiceOnline: boolean, micOnline: boolean,
  growth: GrowthView | null = null): View => ({
  phase: s.phase, mode: s.mode, command: s.command, tools: s.tools, confirm: s.confirms[0] ?? null, outcome: s.outcome,
  subtitle, warning: s.warning === API_KEY_WARNING || s.warning === translate("en", "state.apiKeyWarning")
    ? t("state.apiKeyWarning") : s.warning, voiceOnline, micOnline, celebration: s.celebration, growth, scene: s.scene,
  retry: s.retry ? { attempt: s.retry.attempt, max: s.retry.max, stage: s.retry.stage } : null,
});

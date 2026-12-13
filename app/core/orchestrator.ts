import { agentLabel, type AgentState, type AgentsPort } from "./agents.js";
import type { WorkPort } from "../electron/workPort.js";
import type { BirthSkillId } from "./onboarding.js";
import { timeSummary } from "./workTime.js";
import { languageMemory, codeReminders } from "./languageSkills.js";
import { UNKNOWN_SKILL, findSkill, howToObtain, reachableLine } from "./skillKnowledge.js";
import type { Answer, Confirmer, PauseGate } from "../brain/confirm.js";
import { type Affichage, type AideCode, type OutputState, autoMuted, nextAffichage, spokenStyle, channelFor, isAideCode, keepNewest, outputOf } from "./outputMode.js";
import type { Category } from "./activity.js";
import type { Moment } from "./moments.js";
import { EMPTY_NOTES, type Note, type NoteStack, closeNote as dropNote, expireNotes, keepConfirms, nextExpiry, pushNote } from "./notes.js";
import type { ModeWord } from "./modeWords.js";
import type { Confirmation } from "../brain/settings.js";
import type { Mode } from "../brain/policy.js";
import type { MemoryContext } from "../brain/prompt.js";
import type { BrainEvent, TaskOutcome } from "../brain/events.js";
import type { ProviderId } from "../brain/provider.js";
import type { SimpleIntent } from "../brain/routeIntents.js";
import type { RouteDecision } from "../brain/router.js";
import { type GrowthData, addShortcut, evolutionOffered, evolve, forget, growthView, learn, postponeEvolution, record,
  grantBirthSkills, settleNow } from "./growth.js";
import { EVOLUTION_POSTPONED, EVOLUTION_STEPS, NOTICE_STEP, REDUCED_STEPS } from "./evolutionSteps.js";
import {
  ALREADY_KNOWN, MEMORISED, NOTHING_TO_FORGET, SAVE_FAILED, SITE_NOT_ADDED, alreadyShortcutLine,
  appAddedLine, appNotFoundLine, corruptLine, forgotLine, knowledgeLine, progressLine, siteAddedLine, siteNotFoundLine,
  acquisitionLine,
  FORGOT_LAST, IMPROVE_DONE, IMPROVE_FAILED, IMPROVE_READY, IMPROVE_STARTED, LINE_ADDED, LINE_IMPOSSIBLE, MEMORY_SAVE_FAILED, SUGGESTION_APPLIED,
  SUGGESTION_FAILED, NARRATION_CANCELLED, NOTHING_RECENT, journalCorruptLine, learnedLine, memoryCorruptLine,
  PROGRESSION_SAVE_FAILED, progressionCorruptLine,
  projectLine, conseilLine,
} from "./growthLines.js";
import { markConseil, nextConseil, phrasesOf, reminders, targetedMemory } from "./emergent.js";
import { GrowthTracker, safely } from "./growthTracker.js";
import { type Line, NEW_CONVERSATION, RELOAD, labelled, timeLine } from "./lines.js";
import type { GrowthCommand } from "./memory.js";
import { norm } from "./quick.js";
import { SUITE_MAX, cleanLine } from "./untrusted.js";
import { nextStepOffer, recentStarts, stepText, taskAptitudes, withReview } from "./afterTask.js";
import type { Aptitudes } from "../brain/task.js";
import { INITIAL, ask, panelPinned, reduce, toView } from "./state.js";
import type { Celebration, Effect, Heard, Input, Phase, SageState, View } from "./types.js";
import { type Bonuses, BASE_BONUSES, bonuses } from "./bonuses.js";
import { MAX_ATTEMPTS, networkRetryPrompt, retryPrompt, retryReason } from "./retry.js";
import { PauseGateController } from "./pauseGate.js";
import { CONFIRMATION_LABELS, GRANT_KEYS, GRANT_OF, SPOKEN_PROVIDER, type CoachKey, allowed, coachPageSpoken, isCoachKey, menuAbilities, spokenCoach, spokenGrant } from "./menu.js";
import { COACH_FUNCTIONS, listedFunctions, type CoachAvailable, type CoachFunction, type CoachSettings } from "./coach/settings.js";
import { asksUsualTask, detectTrust, offersUsualTask, proposedLevel, taskGrants } from "./trust.js";
import { backlogLines, detectSites, nextInChain, sitesIn, toolSite } from "./autonomy.js";
import type { Grants } from "../brain/policy.js";
import { plural, formatCount, getLanguage, translate, t, type LanguageSetting } from "./i18n.js";
import { plainWords } from "./richText.js";
import { type SystemAsk, type SystemInfo, systemLine } from "./systemInfo.js";
import { type Watching, watchingLine } from "./watching.js";
import { heraldMs } from "./ranks.js";
import { DEFAULT_FEEL, INTONATION_CHOICES, SPEED_CHOICES, feelLabel, nextFeel, type VoiceFeel } from "./voiceFeel.js";
import { DEFAULT_THEME, NIGHT_END, NIGHT_START, THEME_LABELS, type ThemeSetting, abilities, activeThemes, captionMs, checkTheme, nextTheme, themeFor } from "./themes.js";
import { owned } from "./obtention.js";
import { NAME_CALL_GAP_MS, type NameCall, wakeLine } from "./nameCall.js";
import { type HeardLogEntry, heardOutcome, understood } from "./voiceLog.js";
import type { SpokenPart } from "./voiceClient.js";
import { habitOfCommand, habitOfTarget, recordHabit } from "./habits.js";
import { type LearnedRecord, type MemoryKind, type MemoryView, forgetAll, forgetClosest, forgetItem, learnFrom, memoryContext,
  memoryView, undoLearning } from "./knowledge.js";
import type { MemoryData } from "./memoryStore.js";
import { EMPTY_PROGRESSION, type ProgressionData, recordNotions } from "./progressionStore.js";
import { type JournalData, addEntry, commandText, dayKey, describeEntry, entriesFor, forgetInJournal, hasRecentProject, localSummary } from "./journal.js";
import { MOOD_LABELS, type Mood, moodOf, stageOf, toneLine } from "./persona.js";
import { noteRemark, pickRemark } from "./remarks.js";
import { type Suggestion, type SuggestionsData, addSuggestion, markProposed, nextToPropose, observe, setEtat, syncBacklog, requestSuggestion } from "./suggestions.js";
import { detectCode, detectFailures, detectSelf, variantFrom } from "./detectors.js";
import type { Summary } from "../brain/events.js";
import type { OpenProject } from "./beats.js";
import { habitsView } from "./habits.js";
import { PENDING_MS, RitualRunner, type RitualPorts, type RoutineQuestion } from "./ritualRunner.js";
import type { HabitQuestion } from "./rituals.js";
import { LearnRunner, type LearnHost, type LearnPorts } from "./learnRunner.js";
import { matchLearnCommand } from "./learnWords.js";
import { coachWord, coachYes } from "./coach/words.js";

export interface VoicePort {
  /** With `onPart`, a long phrase may come in several sounds: `more` says that others follow, until one has `more: false`. */
  speak(id: string, text: string, voice?: "world", onPart?: (p: SpokenPart) => void): Promise<{ path: string; duration: number; more?: boolean } | null>;
  setListening(on: boolean): void;
  readonly online: boolean;
  /** The service is up and its microphone started (spec §7: otherwise the mini core is crossed out). */
  readonly micOnline: boolean;
}

export interface UiPort {
  render(view: View): void;
  /** Play `audioPath` (or only show the subtitle for `ms` when null), then call Orchestrator.speechDone(id). */
  play(id: string, audioPath: string | null, ms: number, more?: boolean): void;
  /** A following sound of the phrase `id` started with `more`; `audioPath` null when the rest could not be made. Absent: one sound per phrase. */
  playNext?(id: string, audioPath: string | null, ms: number, more: boolean): void;
  readonly canConfirm: boolean;
  /** The written notes on screen (mute, game, video), sent only when they change. */
  notes?(visible: Note[]): void;
  /** Stops the phrase playing now (a video came in front); the orchestrator ends it itself. */
  cut?(): void;
  /**
   * False until the screen can play a phrase (main.ts: its page has loaded). A phrase sent before would be lost and its
   * announcement would never end: announcements and rituals wait, then flushAnnouncements() tells them. Absent: always ready.
   */
  ready?(): boolean;
  /** Plays a coach phrase on its own audio channel, then calls Orchestrator.coachSpeechDone(id). */
  coachPlay?(id: string, audioPath: string, ms: number): void;
}

/** The earlier conversation a request continues. */
export interface ConversationContext {
  sessionId: string;
  previous: string;
}

/** What a run passes besides the request: a retry keeps the first attempt's mode and « tout accepter » (spec réessai §3). */
export interface RunExtra {
  mode?: Mode;
  acceptAll?: boolean;
  /** skill bonuses (spec compétences §4): more steps, « continuer ? » later — never the policy */
  facteurs?: { etapes: number; continuer: number };
  /** Suspends the confirmation delay while the output is silent (a video in front); it restarts from zero afterwards. */
  pause?: PauseGate;
  /** How the Sage helps on this task: answer directly or teach (read by the brain, T12/T16). */
  aide?: AideCode;
  /** Who runs the task, read when it started (BrainPort.provider): every attempt keeps it. */
  provider?: ProviderId;
  /** The simple intent of a request the router sent to the local AI; every attempt keeps it. */
  intent?: SimpleIntent;
  /** Time since the last « continuer ? » answer, carried over when this task is retried. */
  longTaskElapsedMs?: number;
  /** Lot B skills owned when the task started (core/afterTask.ts): every attempt keeps them. */
  aptitudes?: Aptitudes;
  /** Trust grants of this attempt (the switch on AND the skill owned, read when it starts); absent: none. */
  grants?: Grants;
}

export interface BrainPort {
  /**
   * Who runs the next task (settings.json brain.provider, read at each task). A conversation is continued and a task
   * retried only with the provider that opened its session: a Claude session never goes to Codex. Absent: one provider.
   */
  provider?(): ProviderId;
  /**
   * Whether the local AI may answer a request just heard (brain/routeGate.ts); null: the main provider. Absent: every
   * request goes to the main provider, at once.
   */
  route?(command: string): Promise<RouteDecision | null>;
  run(command: string, confirmer: Confirmer, onEvent: (e: BrainEvent) => void, preferences?: string[],
    context?: ConversationContext, memory?: MemoryContext, workdir?: string,
    /** A retry keeps the first attempt's mode and « tout accepter » (spec réessai §3). */
    extra?: RunExtra): { stop(): void; shutdown?(): void };
}

export interface MemoryPort {
  load(): MemoryData;
  /** false: the file is locked (cannot be decrypted), nothing was written */
  save(m: MemoryData): boolean | void;
  /** Set when data/memoire.json was unreadable and put aside. */
  readonly warning: string | null;
  /** Folder of the tasks (settings.json brain.projectDir): the project whose summary is kept. */
  readonly projectDir: string;
}

/** Notions met in learning mode (data/progression.json, encrypted); never shown, never put in a prompt. */
export interface ProgressionPort {
  load(): ProgressionData;
  /** false: the file is locked (cannot be decrypted), nothing was written */
  save(d: ProgressionData): boolean | void;
  /** Set when data/progression.json was unreadable and put aside. */
  readonly warning: string | null;
}

export interface JournalPort {
  load(): JournalData;
  /** false: the file is locked (cannot be decrypted), nothing was written */
  save(j: JournalData): boolean | void;
  /** Set when data/journal.json was unreadable and put aside. */
  readonly warning: string | null;
}

export interface SuggestionsPort {
  load(): SuggestionsData;
  save(d: SuggestionsData): void;
  readonly warning: string | null;
}

/** The coach's switches, through the tray's own savers (settings.json coach): the ring menu and the tray always agree. */
export interface CoachSwitches {
  settings(): CoachSettings;
  /** Saves « Activé »; returns the state now saved (unchanged when the save failed). */
  setActif(on: boolean): boolean;
  /** Returns the function's state now saved (unchanged when the save failed). */
  setFunction(f: CoachFunction, on: boolean): boolean;
  /** The personal-use warning gate (answer 1 only); resolves to the level now on. */
  setPersonnel(on: boolean): Promise<boolean>;
  /** The functions the page shows (listedFunctions); absent: the « courant » ones only, as in plan 21. */
  listed?(): readonly CoachAvailable[];
}

/** Reads and writes the Sage's own settings and sources of ideas (spec 3c §3, §5). */
export interface SelfPort {
  readListen(): { silenceMs: number; variants: string[] };
  confirmation(): Confirmation;
  addWakeVariant(v: string): void;
  setSilenceMs(ms: number): void;
  setConfirmation(v: Confirmation): void;
  /** settings.json app.theme and app.themeAuto; absent in tests that do not use themes. */
  theme?(): { theme: string; themeAuto: boolean };
  setTheme?(v: string): void;
  /** Persists app.themeAuto; « défaut » chosen explicitly turns it off (otherwise the night theme would win again). */
  setThemeAuto?(on: boolean): void;
  /** app.language; main resolves Auto against the system locale after a successful save. */
  language?(): LanguageSetting;
  setLanguage?(lang: LanguageSetting): void;
  /** voice_service.voice.speed / intonation (« Voix choisie »); absent in tests that do not use them. */
  voiceFeel?(): VoiceFeel;
  /** Persists and applies a new feel; may throw (the menu keeps the old value then). */
  setVoiceFeel?(feel: Partial<VoiceFeel>): void;
  /** settings.json app.muet / app.aideCode (mode words, menu, tray); absent in tests that do not use them. May throw. */
  muet?(): boolean;
  setMuet?(on: boolean): void;
  aideCode?(): AideCode;
  setAideCode?(v: AideCode): void;
  /** settings.json app.affichage (menu « Affichage »); absent in tests that do not use it. May throw. */
  affichage?(): Affichage;
  setAffichage?(v: Affichage): void;
  provider?(): ProviderId;
  setProvider?(v: "claude" | "codex"): void;
  /** settings.json brain.grants (the user's trust switches, lot C); absent in tests that do not use them. setGrant may throw. */
  grants?(): Grants;
  setGrant?(key: keyof Grants, on: boolean): void;
  readBacklog(): string | null;
  /**
   * Auto-évolution: appends « - [ ] texte » to docs/ameliorations.md and commits it alone on main (so improvements still
   * merge); refused with a reason when the repository is not on main or the file has uncommitted changes. Absent in tests that do not use it.
   */
  appendBacklog?(texte: string): Promise<{ ok: boolean; reason: string }>;
  readLog(): string | null;
}

export interface ImprovePort {
  prepare(id: string): Promise<string>;
  verify(dir: string): Promise<{ ok: boolean; reason: string }>;
  diff(dir: string): Promise<string>;
  accept(dir: string, ligne: string | null): Promise<{ ok: boolean; reason: string }>;
  discard(dir: string): Promise<void>;
  publish(): Promise<{ ok: boolean; reason: string }>;
}

export interface ImprovementView { id: string; titre: string; resume: string; diff: string }

const improvementPrompt = (ligne: string) => [
  t("brain.improve.task", { line: ligne }),
  t("brain.improve.tdd"),
  t("brain.improve.files"),
  t("brain.improve.git"),
].join("\n");

/** How often a mood other than « au repos » is checked again at rest. */
export const MOOD_RECHECK_MS = 5 * 60_000;

/** « oublie ça » takes back what was learned within this delay. */
export const FORGET_WINDOW_MS = 120_000;

/** A request made within this delay after the last task continues its conversation. */
export const CONVERSATION_MS = 15 * 60_000;
/** Safety net above the router's own 200 ms budget: past it, the request goes to the main provider. */
export const ROUTE_WAIT_MS = 1000;

/** A coach phrase synthesised later than this is stale: it is not played. */
export const COACH_VOICE_LATE_MS = 2500;
/** The text waits for its voice so that both start together; a voice slower than this joins a text already shown.
 *  A phrase that is not prepared is usually heard after 0.9 to 1.5 s (measured on an M4 Pro, load 15 to 35). */
export const TEXT_WAIT_MS = 1500;
/** The microphone reopens this long after a coach phrase's duration when the screen never says it ended. */
export const COACH_SPEECH_GRACE_MS = 1000;

export { LONG_SESSION_MS } from "./growthTracker.js";

export interface GrowthPort {
  load(): GrowthData;
  save(d: GrowthData): void;
  readonly objectif: number;
  /** Set when data/croissance.json was unreadable and put aside. */
  readonly warning: string | null;
  /** Proper name of an installed app, or null. */
  findApp(name: string): string | null;
  lookupSite(name: string): Promise<string | null>;
}

export interface OrchestratorOptions {
  listenTimeoutMs: number;
  onPhase?: (phase: Phase) => void;
  /** Quick commands ("lance YouTube") and how to open their target. */
  shortcuts?: Record<string, string>;
  open?: (target: string) => void;
  /** « je regarde quoi ? »: the video open in a browser; absent (Windows): an ordinary request. */
  watching?: () => Promise<Watching>;
  /** Storage, battery, memory of this computer; absent or null: an ordinary request. */
  system?: (ask: SystemAsk) => Promise<SystemInfo | null>;
  growth?: GrowthPort;
  work?: WorkPort;
  onEvolved?: () => void;
  now?: () => number;
  /** Debug ▸ Log voix: every heard phrase, what was understood and what the Sage did. */
  onHeardLog?: (entry: HeardLogEntry) => void;
  /** "Grand Sage, recharge-toi": restart the app once the announcement is over. */
  onReload?: () => void;
  memory?: MemoryPort;
  /** Notions met in learning mode; absent in tests that do not use them. */
  progression?: ProgressionPort;
  /** The memory changed (learned, forgotten): the Mémoire window refreshes. */
  onMemoryChanged?: () => void;
  journal?: JournalPort;
  /** « qu'as-tu vécu … »: Claude's account of the journal, or null (local summary instead). */
  narrate?: (journal: string[], periode: string, ton: string, signal: AbortSignal) => Promise<Line | null>;
  suggestions?: SuggestionsPort;
  self?: SelfPort;
  /** Current Codex availability from detectProviders; only connected or installed Codex can be selected. */
  codexStatus?(): "connecte" | "installe" | "absent";
  improve?: ImprovePort;
  onSuggestionsChanged?: () => void;
  onImprovementReady?: (v: ImprovementView) => void;
  onUpdateRequested?: () => void;
  /** Whether an update would restart the Sage now: the menu asks first only then. Absent: it always asks. */
  updateRestarts?: () => boolean;
  /** A suggestion asked by voice and left unanswered is put off after this delay (30 s by default). */
  suggestTimeoutMs?: number;
  /** settings.json app.animations: "reduit" plays only 了 and the emblem of the evolution. */
  animations?: "complet" | "reduit";
  /** The evolution offer left unanswered is postponed after this delay (30 s by default). */
  evolutionQuestionMs?: number;
  /** A failure line whose end never comes still starts the next attempt after this delay (8 s by default). */
  retryFallbackMs?: number;
  /** Tests: multiplies every evolution step duration (0 = immediate). */
  stepScale?: number;
  /** Factor on the herald's minimum duration (HERALD_MS): 1 on screen; the unit tests pass 0 unless they test the hold. */
  heraldScale?: number;
  onSettingsChanged?: () => void;
  /** Menu « Mémoire » and « Amélioration » open their windows. */
  openMemoire?: () => void;
  /** Menu « Rejouer l'intro » (onboarding window; grants nothing again). */
  openOnboarding?: () => void;
  openImprovements?: () => void;
  /** Menu « Exporter mes données » (native dialogs in main; nothing is exported without the user's choice). */
  openExport?: () => void;
  /** The ring menu closes by itself after this delay without an answer (20 s by default). */
  menuTimeoutMs?: number;
  /** Names an emergent skill (isolated Claude call without tools); null, a failure or a refused name → local name. */
  nameSkill?: (req: { lignes: string[]; consigne: string }) => Promise<unknown>;
  /** The user's name for the greeting when listening starts (birth skill Nom reçu); main reads the protected identity store, nothing else does. */
  nameCall?: () => NameCall;
  /** The « Agents » page of the ring menu (connect, pause, watch); absent: the entry is hidden. */
  agents?: AgentsPort;
  /** A moment of the day (opening, return): recorded only, nothing is said yet. */
  onMoment?: (m: Moment) => void;
  /** Greetings, night and evening rituals, the code resume and the project tasks (plan 17); absent: none of them. */
  rituals?: RitualPorts;
  /** The learn mode (plan 18): announce on /projet, the editor's long wait, explanations; absent: none of it. */
  learn?: LearnPorts;
  /** The League of Legends coach (plan 21): « cache » / « montre » hide or show its overlay while it is active; absent: no coach.
   * `runes` (plan 23): a spoken « oui » while the card offers a rune page accepts it; absent: « oui » is never taken. */
  coach?: { active(): boolean; setHidden(on: boolean): void; switches?: CoachSwitches; runes?: { offered(): boolean; accept(): void } };
}

/** A run waiting for rest; a routine's keeps its mode, never starts during a video and is dropped after PENDING_MS, like a ritual. */
type RunRequest = { command: string; prompt?: string; workdir?: string; mode?: Mode; routine?: true };
type PendingRun = RunRequest & { since: number };

const HABIT_QUESTIONS: readonly string[] = ["meteo", "actus", "soir"];
const PROJECT_KANJI = ["一", "二", "三"];
/** Ritual phrases that carry the user's own words (a task, a city, topics, a routine). */
const PRIVATE_RITUALS: ReadonlySet<string> = new Set(["ajouteTache", "tacheFaite", "supprimeTache", "ville", "actus", "planifie", "supprimeRoutine", "routineExecution"]);

/** Phases where the reducer shows a task's question (state.ts ACTIVE). */
const TASK_PHASES: ReadonlySet<Phase> = new Set<Phase>(["reflexion", "travail", "confirmation"]);
const isEnd = (e: BrainEvent): e is TaskOutcome => e.type === "done" || e.type === "failed" || e.type === "stopped";

/** Phases the user has just answered: they leave the screen at once, even when the reply still waits for its voice. */
const ANSWERED: ReadonlySet<Phase> = new Set<Phase>(["confirmation", "menu", "ecoute"]);

/** Executes the effects of the pure state machine against the voice service, the screen and the brain. */
export class Orchestrator {
  private state: SageState = INITIAL;
  private subtitle: Line | null = null;
  private task: { stop(): void; shutdown?(): void } | null = null;
  private pending = new Map<string, (answer: Answer) => void>();
  private listenTimer: ReturnType<typeof setTimeout> | undefined;
  private lastSayId: string | null = null;
  private growthData: GrowthData | null = null;
  private workSummaryCache: { work: ReturnType<WorkPort["data"]>; day: string; summary: ReturnType<typeof timeSummary> } | null = null;
  /** `ordinary` (skills, remarks, what was learned) may be grouped and capped after a video; everything else is never dropped. */
  private announcements: Array<{ line: Line; celebration: Celebration | null; remark?: boolean; ordinary?: boolean }> = [];
  private taskFiles: string[] = [];
  private pendingSites = new Map<string, { name: string; url: string }>();
  /** Token of the site lookup in flight (0 = none): a cancelled or late lookup is ignored. */
  private siteLookup = 0;
  private lookupSeq = 0;
  /** The gold theme appears with the evolution sequence, not before it. */
  private evolutionShown = false;
  private saveWarned = false;
  /** Last finished task's conversation, kept in memory only (a restart starts afresh). */
  private conversation: (ConversationContext & { at: number; provider?: ProviderId }) | null = null;
  private continued = false;
  private reloadPending = false;
  private memoryData: MemoryData | null = null;
  private lastLearned: { record: LearnedRecord; at: number } | null = null;
  private memoryWarned = false;
  private progressionData: ProgressionData | null = null;
  private progressionWarned = false;
  private journalData: JournalData | null = null;
  private journalWarned = false;
  /** Token of the narration in flight (0 = none): a cancelled or late one is ignored. */
  private narration = 0;
  private narrationSeq = 0;
  private narrationController: AbortController | null = null;
  private moodTimer: ReturnType<typeof setTimeout> | undefined;
  private themeTimer: ReturnType<typeof setTimeout> | undefined;
  private suggestionsData: SuggestionsData | null = null;
  private lastHeard: { text: string; at: number } | null = null;
  private taskStartedAt = 0;
  private lastWasRemark = false;
  private announceEnded = false;
  /** When the Sage last greeted by name (the greeting is never repeated within NAME_CALL_GAP_MS) and the greeting counter. */
  private lastGreetAt: number | null = null;
  private greetSeq = 0;
  /** Reason of each confirmation asked, read when it is answered (the reducer has already removed it). */
  private confirmReasons = new Map<string, string>();
  /** Suggested tasks wait for rest when accepted during another task. */
  private pendingRuns: PendingRun[] = [];
  /** The task being attempted (spec réessai §3): what a new attempt needs. */
  private attempt: { e: Extract<Effect, { type: "startTask" }>; n: number; mode: Mode | null; sessionId: string | null;
    refused: boolean; acceptAll: boolean; reason: string; max: number; netRetries: number; coupure: boolean;
    longue: boolean; testsFailed: boolean; firstFailure: string | null; longTaskAnchorAt: number;
    /** The user stopped it: no question any more, and whatever end comes is a stop. */
    stopped?: boolean;
    /** How the Sage helped when the task started: its retries keep it, and only « apprendre » records notions. */
    aide: AideCode;
    /** Who runs this task (read when it started): its retries go to the same one. */
    provider?: ProviderId;
    /** Set when the router sent it to the local AI: its retries keep it. */
    intent?: SimpleIntent;
    /** Lot B aptitudes asked when it started (none for an improvement): its retries keep them. */
    aptitudes?: Aptitudes;
    /** Lien de confiance: « tout accepter cette fois ? » is due before the first ordinary question, asked, or answered. */
    usual?: "due" | "asked" | "answered" } | null = null;
  /** The request waiting for the router: no task yet. Always ended by settleRoute (its task starts) or dropRoute (stopped). */
  private routing: { start: (decision: RouteDecision | null) => void; timer: ReturnType<typeof setTimeout> } | null = null;
  /** Recent task starts (bounded to the rhythm window, core/afterTask.ts): Empathie's rhythm. */
  private taskStarts: number[] = [];
  /** The suggestion of the next step a report offered: asked once, when the Sage is next at rest. */
  private offerId: string | null = null;
  private improving: { id: string; dir: string; ligne: string | null; titre: string; resume: string; ready?: boolean } | null = null;
  /** « Publier » only right after a successful merge, and only once. */
  private publishable = false;
  private merged = false;
  /** Autocréation: the lines merged in this chain, and the next one offered (its suggestion id). */
  private chain: { done: string[]; count: number; offer: string | null } | null = null;
  /** « Terminer et mettre à jour » asked while a chained improvement was worked: done once it ends without a merge. */
  private updateWanted = false;
  /** Suggested « cause » tasks by command: the suggestion is done when its task ends. */
  private causeRuns = new Map<string, string>();
  private suggestTimer: ReturnType<typeof setTimeout> | undefined;
  /** A voice suggestion answered by Escape, « stop » or silence is put off, not refused. */
  private dismissed = new Set<string>();
  private inputType: Input["type"] | null = null;
  /** The phrase of a skill announcement and when its herald ends (app/ui/heraldMotion.ts: 3.0 s, 6.4 s for an Ultime or the Origine). */
  private hold: { id: string; until: number } | null = null;
  /** Counters, skills and namings earned by use: the orchestrator keeps the data, announces and notes what they bring. */
  private readonly growth: GrowthTracker;
  /** Mute switch (settings app.muet) and what is in front: where the Sage answers (outputMode.ts). */
  private output: OutputState = { manual: false, category: "autre" };
  /** How the Sage helps on code (settings app.aideCode). */
  private aide: AideCode = "direct";
  /** Written notes (mute, game, video) and what the screen last received. */
  private notes: NoteStack = EMPTY_NOTES;
  private sentNotes: Note[] = [];
  private noteTimer: ReturnType<typeof setTimeout> | undefined;
  /** Brain events held while a video is in front, from the first question or failure on, replayed in order at its end. */
  private held: BrainEvent[] = [];
  /** How the current attempt handles a brain event (also used to replay the held ones). */
  private handleEvent: ((event: BrainEvent) => void) | null = null;
  /** The task's questions as the brain asked them: a question on screen when a video starts is hidden and asked again after. */
  private confirmEvents = new Map<string, Extract<BrainEvent, { type: "confirm" }>>();
  private momentSeen: Moment | null = null;
  /** A question that is not the task's (menu, suggestion, evolution, site) hidden during a video, and the state parked meanwhile. */
  private hidden: { state: SageState } | null = null;
  /** Async results (narration, site found) that arrived during a video: run in order at its end. */
  private deferred: Array<() => void> = [];
  /** Length of `announcements` when the video started: only what came after may be grouped and capped. */
  private heldFrom = 0;
  /** The phrase being spoken aloud (synthesis or playback): cut when a video comes in front. */
  private speaking: string | null = null;
  private speakingLine: Line | null = null;
  /** The subtitle that waits for its voice (TEXT_WAIT_MS at most); another subtitle put meanwhile does not wait. */
  private waiting: { text: Line; since: number } | null = null;
  private textTimer: ReturnType<typeof setTimeout> | undefined;
  private shownPhase: Phase = "veille";
  /** The coach phrase being synthesised or played (its own channel, never the state machine). */
  private coachSaying: string | null = null;
  private coachSeq = 0;
  private coachTimer: ReturnType<typeof setTimeout> | undefined;
  private noteDue: number | null = null;
  private noteArmedAt = 0;
  /** What the pause gate last told its listeners. */
  private draining = false;
  private learnReviewLine: Line | null = null;
  /** A phrase heard after « Que veux-tu construire ? », waiting for « oui » (the goal) or anything else (Claude gets it). */
  private learnGoalAsk: { command: string; line: Line; objectif: string } | null = null;
  /** « Je peux lire … ? » (learn mode, T19) while it is asked. */
  private learnReadLine: Line | null = null;
  private habitTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly rituals: RitualRunner | null;
  /** The learn mode (plan 18); named so to keep apart from learn(summary). */
  private readonly learnRunner: LearnRunner | null;
  private learnSeq = 0;
  /** Suspends the refusal delay of a question while a video is in front; never throws. */
  private readonly gate = new PauseGateController(() => this.gatePaused);

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  private cancelNarration(): void {
    this.narration = 0;
    const controller = this.narrationController;
    this.narrationController = null;
    controller?.abort();
  }

  /** The screen can play a phrase now (see UiPort.ready). */
  private get screenReady(): boolean {
    try { return this.ui.ready?.() !== false; } catch { return true; }
  }

  /** A video is in front: nothing is spoken and nothing unsolicited is shown. */
  private get silent(): boolean {
    return outputOf(this.output) === "silence";
  }

  /** A video in front, or a task question still waiting to be shown: its refusal delay does not run. */
  private get gatePaused(): boolean {
    return this.silent || this.held[0]?.type === "confirm";
  }

  /** Tells the gate's listeners when the pause changes (each listener isolated: the gate never throws). */
  private notifyGate(): void {
    this.gate.notify();
  }

  get pauseGate(): PauseGate {
    return this.gate;
  }

  get lastMoment(): Moment | null {
    return this.momentSeen;
  }

  /** Records a moment of the day; the first of the day greets, a return after a while says « rebonjour » (rituals). */
  moment(m: Moment): void {
    this.momentSeen = m;
    safely(() => this.opts.onMoment?.(m));
    safely(() => this.rituals?.moment(m));
  }

  /** The folders offered on the « projets » page now; main.ts lets only these be opened. */
  offeredProjects(): string[] { return this.rituals?.offered() ?? []; }

  /** Every TICK_MS (main.ts): night and evening rituals, and the rituals waiting for rest or for the end of a video. */
  tick(now?: number): void {
    const at = now ?? this.now();
    safely(() => this.rituals?.tick(at));
  }

  /** The editor's « projet ouvert » signal: the current project of the task phrases, and the resume with Ley Lines. */
  projectOpened(p: OpenProject): void {
    safely(() => this.rituals?.projectOpened(p));
    safely(() => this.learnRunner?.projectOpened(p));
  }

  /** The learn mode's handlers for the beatServer's /apprendre/* routes (main.ts, T16); null without the learn option. */
  learnServer(): LearnRunner | null {
    return this.learnRunner;
  }

  /** What the learn mode borrows: clock, output, lines, written notes and the conversation path (never a path in a line). */
  private learnHost(): LearnHost {
    return {
      now: () => this.now(),
      output: () => outputOf(this.output),
      tell: (line) => {
        if (this.silent || !this.screenReady || this.state.phase !== "veille") this.announcements.push({ line, celebration: null });
        else this.reply(line);
      },
      note: (line) => {
        this.notes = pushNote(this.notes, { id: `learn${++this.learnSeq}`, jp: line.jp, fr: line.fr, important: false, at: this.now() });
        this.syncNotes();
      },
      speak: (text) => {
        // the panel plays: the step text as a subtitle at rest only (the Sage's voice speaks Japanese), the microphone kept open
        if (this.state.phase !== "veille" || !this.screenReady || this.silent) return;
        const id = `l${++this.learnSeq}`;
        this.subtitle = { jp: "", fr: text };
        this.lastSayId = id;
        this.hold = null;
        this.refresh();
        this.ui.play(id, null, captionMs(text, this.bonus.sousTitres));
      },
      ask: (question, context) => this.startRun({ command: question, prompt: `${context}\n\n${question}` }),
      askRead: (line) => {
        if (this.silent || !this.screenReady || this.state.phase !== "veille") return false; // never over a task or another question
        this.learnReadLine = line;
        this.showLearnQuestion(this.state, "habit:learn-read", line, true);
        return true;
      },
    };
  }

  /**
   * The phrase right after « Que veux-tu construire ? » (like the ritual's city follow-up): never swallowed silently,
   * « Ton objectif : … ? » is asked; « oui » plans the roadmap, « non », Escape or no answer hand the phrase to Claude.
   */
  private learnGoal(command: string): boolean {
    const r = this.learnRunner;
    if (!r) return false;
    let objectif: string | null = null;
    safely(() => { objectif = r.takeGoal(command); });
    if (objectif === null) return false;
    const line: Line = { jp: "問。これが目標ですか？", fr: t("learn.goal.confirm", { objectif }) };
    this.learnGoalAsk = { command, line, objectif };
    this.showLearnQuestion(this.state, "habit:learn-goal", line);
    return true;
  }

  /** The goal question closed without an answer (Escape, timeout, another question): the phrase goes to Claude. */
  private settleLearnGoal(): void {
    const g = this.learnGoalAsk;
    const id = "habit:learn-goal";
    if (!g || this.state.confirms[0]?.id === id || this.hidden?.state.confirms[0]?.id === id) return;
    this.learnGoalAsk = null;
    this.startRun({ command: g.command });
  }

  /** The read question closed without an answer (Escape, « stop », timeout): counted as « non », the next file is asked. */
  private settleLearnRead(): void {
    const id = "habit:learn-read";
    if (!this.learnReadLine || this.state.confirms[0]?.id === id || this.hidden?.state.confirms[0]?.id === id) return;
    this.learnReadLine = null;
    safely(() => this.learnRunner?.answerRead("non"));
  }

  /** A routine question closed without an answer (Escape, « stop », timeout): nothing saved, or the routine runs in Analyse. */
  private settleRoutines(): void {
    const r = this.rituals;
    if (!r) return;
    for (const key of ["routine-save", "routine-exec"] as RoutineQuestion[]) {
      const id = `habit:${key}`;
      if (this.state.confirms[0]?.id === id || this.hidden?.state.confirms[0]?.id === id) continue;
      safely(() => { if (r.routineAsked(key)) r.dropRoutine(key); });
    }
  }

  /** A phrase heard in learn context (T8: never otherwise, bare words collide with quick.ts); true when it was one. */
  private learnCommand(command: string): boolean {
    const r = this.learnRunner;
    if (!r || !r.listening()) return false;
    const c = matchLearnCommand(command);
    if (!c || !r.accepts(c)) return false;
    let line: Line | null = null;
    safely(() => { line = r.command(c); });
    this.reply(line ?? { jp: "了。", fr: t("orchestrator.understood") });
    return true;
  }

  /** ISO time of the latest task strike of the current project, read from the rituals' store (null: none). */
  private lastTaskStrike(): string | null {
    const dir = this.learnRunner?.currentProject() ?? null;
    if (dir === null || !this.opts.rituals) return null;
    try {
      const d = this.opts.rituals.store.load();
      return Object.hasOwn(d.taches, dir) ? d.taches[dir].rayees.at(-1)?.at ?? null : null;
    } catch { return null; }
  }

  /** What the rituals borrow from the orchestrator: clock, screen and what it knows of the user (never a path in a line). */
  private ritualHost(): ConstructorParameters<typeof RitualRunner>[1] {
    return {
      now: () => this.now(),
      learnReview: () => {
        const line = this.learnRunner?.offerReview();
        if (!line) return;
        this.learnReviewLine = line;
        this.showLearnReview(this.state);
      },
      free: () => this.screenReady && !this.silent && !this.evolving && this.state.phase === "veille" && !this.task,
      silent: () => this.silent,
      category: () => this.output.category,
      abilities: () => abilities(this.ownedNow),
      tell: (line) => {
        if (this.silent || !this.screenReady || this.state.phase !== "veille") this.announcements.push({ line, celebration: null });
        else this.reply(line);
      },
      answer: (line) => this.reply(line),
      showProjects: () => this.dispatch({ type: "projectMenu" }),
      yesterday: () => this.journalData
        ? entriesFor(this.journalData, "hier", new Date(this.now())).filter((e) => e.type === "tache").map((e) => e.texte) : [],
      habits: () => this.memoryData ? habitsView(this.memoryData.habitudes, new Date(this.now())).slice(0, 5).map((h) => h.libelle) : [],
      tone: () => toneLine(this.stage),
      name: () => {
        const c = this.opts.nameCall?.();
        return c?.name && c.sayName === true && abilities(this.ownedNow).has("nom-dit") ? { name: c.name, reading: c.reading ?? null } : null;
      },
      summaries: () => this.memoryData?.projets ?? {},
      beatDirs: () => [...(this.opts.work?.data().battements ?? [])].sort((a, b) => b.time - a.time).map((b) => b.project),
      ask: (key, line) => this.showLearnQuestion(this.state, `habit:${key}`, line),
      run: (r) => this.startRun({ ...r, routine: true }),
    };
  }

  /** Relays the cached offer through the habit yes/no channel, including written notes. */
  private showLearnReview(s: SageState): void {
    const line = this.learnReviewLine;
    if (line) this.showLearnQuestion(s, "habit:learn-review", line);
  }

  /** A learn mode question (review, goal, file read) on the habit channel, including written notes; `all` adds « Oui pour tout ». */
  private showLearnQuestion(s: SageState, confirmId: string, line: Line, all = false): void {
    const id = `s${s.speakSeq + 1}`;
    this.state = { ...s, phase: "confirmation", speakSeq: s.speakSeq + 1, askedId: id, asked: false,
      confirms: [{ id: confirmId, kind: "habitude", detail: line.fr, reason: "", ...(all ? { auto: true } : {}) }] };
    void this.say(id, line);
    this.armQuestionTimer(confirmId);
    this.opts.onPhase?.(this.state.phase); // the shell registers Escape from the phase
    this.refresh();
  }

  /** The one entry of the context watcher. Leaving a video replays the held events, then the newest announcements. */
  setCategory(c: Category): void {
    const before = outputOf(this.output);
    const was = this.silent;
    this.output = { ...this.output, category: c };
    if (this.silent !== was) {
      if (this.silent) {
        this.heldFrom = this.announcements.length;
        this.hideQuestions();
        this.cutSpeech();
      }
      this.notifyGate();
      if (!this.silent) {
        this.showQuestions();
        this.drainHeld();
        this.notifyGate();
        const later = this.deferred;
        this.deferred = [];
        for (const run of later) safely(run);
        this.regroupAnnouncements();
      }
      this.syncNotes();
      if (!this.silent && this.state.phase === "veille") this.flushAnnouncements();
    }
    if (outputOf(this.output) !== before) this.refresh();
    safely(() => this.rituals?.categoryChanged(c)); // a greeting held by a video, or a resume waiting for the editor
    safely(() => this.learnRunner?.resume()); // an announce or a proposal held by a video
  }

  /** Runs `run` now, or at the end of the video when one is in front (an async result is not shown over it). */
  private whenSeen(run: () => void): void {
    if (this.silent) this.deferred.push(run);
    else run();
  }

  /** An async answer (an improvement's result): told now, or after the video, never dropped. */
  private replyLater(line: Line): void {
    if (this.silent) this.announcements.push({ line, celebration: null });
    else this.reply(line);
  }

  /** After a video: errors and answers kept in order and first; ordinary announcements of the video grouped, at most HELD_MAX. */
  private regroupAnnouncements(): void {
    const all = this.announcements;
    const from = Math.min(this.heldFrom, all.length);
    const during = all.slice(from);
    const kept = keepNewest(during.filter((a) => a.ordinary));
    const grouped = kept.length > 1 ? [{
      line: { jp: kept.map((a) => a.line.jp).join(" "), fr: kept.map((a) => a.line.fr).join(" ") },
      celebration: [...kept].reverse().find((a) => a.celebration)?.celebration ?? null, ordinary: true,
    }] : kept;
    this.announcements = [...all.slice(0, from), ...during.filter((a) => !a.ordinary), ...grouped];
    this.heldFrom = 0;
  }

  /** Replays the held events in order; a question waits until a task phase can show it (never dropped by the reducer). */
  private drainHeld(): void {
    if (this.draining || this.silent) return;
    this.draining = true;
    try {
      while (this.held.length) {
        const next = this.held[0];
        if (next.type === "confirm" && !TASK_PHASES.has(this.state.phase)) {
          if (this.state.phase !== "veille" || !this.attempt) break; // a menu or a phrase first: asked once it is over
          this.state = { ...this.state, phase: "travail", command: this.attempt.e.command }; // the task's screen was left: back to it
        }
        this.held.shift();
        this.handleEvent?.(next);
      }
    } finally {
      this.draining = false;
    }
  }

  /** Stops current speech; a video replays the line later, while mute/stop must not replay it aloud. */
  private cutSpeech(replay = true, keepCaption = false): void {
    const id = this.speaking;
    if (!id) return;
    const evolving = this.evolving;
    this.speaking = null;
    const s = this.state;
    if (replay && !evolving && s.phase === "annonce" && s.announceId === id && this.speakingLine) {
      this.announcements.unshift({ line: this.speakingLine, celebration: s.celebration?.kind === "skill" ? s.celebration : null });
      this.heldFrom++;
    }
    safely(() => this.ui.cut?.());
    if (this.hold?.id === id) this.hold = null; // the herald card leaves with its phrase
    this.dropWait();
    if (keepCaption && !evolving && this.speakingLine && s.phase !== "veille") {
      if (id === this.lastSayId) this.voice.setListening(true);
      this.refresh(); // its text may still have been waiting for the voice
      this.ui.play(id, null, captionMs(this.speakingLine.fr, this.bonus.sousTitres));
      return;
    }
    this.speechDone(id);
  }

  /** Every question on screen when a video starts waits behind it, its delay suspended (pause gate or its own timer). */
  private hideQuestions(): void {
    const s = this.state;
    if (s.phase !== "confirmation" || !s.confirms.length) return;
    // the task's questions are held (asked again from their events, delay paused); only offers are parked and may be dropped
    const taskAsked = this.attempt ? s.confirms.flatMap((c) => this.confirmEvents.get(c.id) ?? []) : [];
    // « tout accepter cette fois ? » is the task's too: asked again with the question it came with (asksUsualTask)
    const offers = s.confirms.filter((c) => c.kind !== "confiance" && !taskAsked.some((e) => e.id === c.id));
    if (taskAsked.length) this.held = [...taskAsked, ...this.held];
    if (offers.length) { // menu, suggestion, evolution, site, habit question
      this.hidden = { state: { ...s, confirms: offers } };
      clearTimeout(this.suggestTimer);
      clearTimeout(this.evolutionTimer);
      clearTimeout(this.habitTimer);
    }
    // a running task stays on screen (busy rules apply); otherwise the Sage waits at rest, requests and « stop » still work
    this.state = this.attempt ? { ...s, phase: "travail", confirms: [], askedId: null, asked: false }
      : { ...INITIAL, speakSeq: s.speakSeq, warning: s.warning };
    this.subtitle = null;
    this.opts.onPhase?.(this.state.phase);
  }

  /** The user started something during the video: the parked offer gives way, as when a command takes over. */
  private dropHidden(): void {
    const c = this.hidden?.state.confirms[0];
    this.hidden = null;
    if (c?.id === "evolution") this.evolutionActive = false; // offered again at a later rest
    else if (c?.id.startsWith("site:")) this.pendingSites.delete(c.id); // not added
    // a suggestion stays proposed and comes back in its turn; a menu question simply closes
  }

  /** The parked question comes back with a full delay, unless something else took the screen meanwhile. */
  private showQuestions(): void {
    const h = this.hidden;
    this.hidden = null;
    if (!h) return;
    const c = h.state.confirms[0];
    const s = this.state;
    // still at rest (no task, no other question took its place): the same question comes back, whatever else changed
    const free = s.phase === "veille" && !s.confirms.length && !this.attempt && !this.task;
    if (!free || !c) {
      if (c?.id === "evolution") this.evolutionActive = false; // offered again at a later rest
      return;
    }
    if (c.id === "habit:learn-review") {
      this.showLearnReview({ ...h.state, speakSeq: Math.max(s.speakSeq, h.state.speakSeq), warning: s.warning });
      return;
    }
    if (c.id === "habit:learn-read" && this.learnReadLine) {
      this.showLearnQuestion({ ...h.state, speakSeq: Math.max(s.speakSeq, h.state.speakSeq), warning: s.warning }, c.id, this.learnReadLine, true);
      return;
    }
    if (c.id === "habit:learn-goal" && this.learnGoalAsk) {
      this.showLearnQuestion({ ...h.state, speakSeq: Math.max(s.speakSeq, h.state.speakSeq), warning: s.warning }, c.id, this.learnGoalAsk.line);
      return;
    }
    const [state, effect] = ask({ ...h.state, speakSeq: Math.max(s.speakSeq, h.state.speakSeq), warning: s.warning }, c);
    this.state = state;
    this.run(effect);
    this.armQuestionTimer(c.id);
    this.opts.onPhase?.(this.state.phase);
  }

  /** Only an ordinary note closes this way: a question stays open until it is answered. */
  closeNote(id: string): void {
    const n = [...this.notes.visible, ...this.notes.waiting].find((x) => x.id === id);
    if (!n || n.confirm) return;
    this.notes = dropNote(this.notes, id, this.now());
    this.syncNotes();
  }

  /** Drops answered questions and expired notes, sends the visible ones when they changed, arms one timer. */
  private syncNotes(fired = false): void {
    const now = this.now();
    this.notes = expireNotes(keepConfirms(this.notes, new Set(this.state.confirms.map((c) => c.id)), now), now);
    const visible = this.notes.visible;
    if (visible.length !== this.sentNotes.length || visible.some((n, i) => n !== this.sentNotes[i])) {
      this.sentNotes = visible;
      this.ui.notes?.(visible);
    }
    const next = nextExpiry(this.notes);
    if (!fired && next === this.noteDue && this.noteTimer !== undefined) return; // already armed for it
    clearTimeout(this.noteTimer);
    this.noteTimer = undefined;
    // fired and nothing expired (the clock did not move): not armed again until the notes change
    // fired and nothing expired: armed again only if the clock moved (an early timer), not under a frozen clock
    this.noteDue = fired && next === this.noteDue && now <= this.noteArmedAt ? null : next;
    this.noteArmedAt = now;
    if (this.noteDue !== null) this.noteTimer = setTimeout(() => { this.noteTimer = undefined; this.syncNotes(true); }, Math.max(0, this.noteDue - now));
  }

  /**
   * Stops every timer of the orchestrator and the running task (app quitting, tests). The task is detached first (its
   * late events change nothing), then shut down synchronously when its handle can (Codex: killed before app.exit, it
   * runs detached and would outlive the app), otherwise stopped (Claude).
   */
  dispose(): void {
    this.dropRoute();
    for (const timer of [this.noteTimer, this.menuTimer, this.moodTimer, this.themeTimer, this.suggestTimer, this.evolutionTimer, this.listenTimer, this.habitTimer, this.coachTimer, this.textTimer]) clearTimeout(timer);
    this.coachSaying = null;
    this.noteTimer = undefined;
    this.noteDue = null;
    const task = this.task;
    this.task = null;
    this.attempt = null;
    this.handleEvent = null;
    this.dropQuestions();
    if (task) safely(() => (task.shutdown ? task.shutdown() : task.stop()));
  }

  /** A phrase as a written note: no voice, the microphone stays open; questions and failures are important. */
  private write(id: string, line: Line): void {
    this.subtitle = null;
    const s = this.state;
    const confirm = s.phase === "confirmation" && id === s.askedId ? s.confirms[0] : undefined; // only the question itself
    const important = confirm !== undefined || s.outcome?.type === "failed" || s.retry?.stage === "failed";
    this.notes = pushNote(this.notes, { id: confirm?.id ?? id, jp: line.jp, fr: line.fr, important, at: this.now(),
      ...(confirm ? { confirm: { kind: confirm.kind, allowAll: confirm.auto === true } } : {}) });
    this.syncNotes();
    this.refresh();
    this.ui.play(id, null, captionMs(line.fr, this.bonus.sousTitres));
  }

  /** Numeric skill bonuses (spec compétences §4); the base values without a progression. */
  private get bonus(): Bonuses {
    return this.growthData ? bonuses(this.growthData) : BASE_BONUSES;
  }

  /** What a user's task passes to the brain; an improvement of the Sage's own code gets no bonus. */
  private factors(e: { workdir?: string }): { facteurs: { etapes: number; continuer: number } } | undefined {
    if (e.workdir !== undefined) return undefined;
    const b = this.bonus;
    return b.etapes === 1 && b.continuer === 1 ? undefined : { facteurs: { etapes: b.etapes, continuer: b.continuer } };
  }

  constructor(private readonly voice: VoicePort, private readonly ui: UiPort, private readonly brain: BrainPort,
    private readonly opts: OrchestratorOptions) {
    safely(() => { this.output = { ...this.output, manual: opts.self?.muet?.() === true }; });
    safely(() => { const a = opts.self?.aideCode?.(); if (isAideCode(a)) this.aide = a; });
    this.growth = new GrowthTracker({
      growth: opts.growth,
      nameSkill: opts.nameSkill,
      now: () => this.now(),
      data: () => this.growthData,
      work: () => this.opts.work?.data() ?? null,
      keep: (d) => {
        this.growthData = d;
        this.save(d);
      },
      earned: (unlocked, facts) => {
        if (facts) this.opts.onMemoryChanged?.(); // the Mémoire window lists the facts
        for (const u of unlocked) {
          this.announcements.push({ line: acquisitionLine(u), celebration: { kind: "skill", nom: u.nom, rang: u.rang, motif: u.motif,
            ...(u.emergente ? { emergente: true } : {}), ...(u.aVenir ? { aVenir: true } : {}) }, ordinary: true });
          this.note({ type: "competence", texte: u.nom });
        }
        // earned outside a dispatch (heartbeat): the panel gives way once the current input is done
        if (unlocked.length) queueMicrotask(() => { if (!this.silent && this.announcements.length && panelPinned(this.state)) this.dispatch({ type: "escape" }); });
      },
      phraseTaken: this.phraseTaken,
      named: () => {
        if (this.state.phase === "veille") this.flushAnnouncements();
      },
    });
    if (opts.growth) {
      this.growthData = opts.growth.load();
      this.evolutionShown = this.growthData.evolution !== null;
      if (opts.growth.warning) this.announcements.push({ line: corruptLine(opts.growth.warning), celebration: null });
    }
    if (opts.memory) {
      this.memoryData = opts.memory.load();
      if (opts.memory.warning) this.announcements.push({ line: memoryCorruptLine(opts.memory.warning), celebration: null });
    }
    if (opts.progression) {
      this.progressionData = opts.progression.load();
      if (opts.progression.warning) this.announcements.push({ line: progressionCorruptLine(opts.progression.warning), celebration: null });
    }
    if (opts.suggestions) {
      this.suggestionsData = opts.suggestions.load();
      if (opts.suggestions.warning) this.announcements.push({ line: { jp: "告。提案データを初期化しました。", fr: opts.suggestions.warning }, celebration: null });
      // work accepted before a restart (a task, an improvement copy) did not survive it
      const stale = this.suggestionsData.items.filter((x) => x.etat === "acceptee");
      if (stale.length) {
        let d = this.suggestionsData;
        for (const x of stale) d = setEtat(d, x.id, "echouee", new Date(this.now()));
        this.suggestionsData = d;
        safely(() => opts.suggestions?.save(d));
      }
    }
    if (opts.journal) {
      this.journalData = opts.journal.load();
      if (opts.journal.warning) this.announcements.push({ line: journalCorruptLine(opts.journal.warning), celebration: null });
    }
    const rp = opts.rituals;
    // D14: the ritual's git snapshot also strikes the roadmap steps its commits name (same commits, no second git read)
    this.rituals = rp ? new RitualRunner({ ...rp, snapshot: async (dir) => {
      const snap = await rp.snapshot(dir);
      if (snap?.commits.length) safely(() => this.learnRunner?.commits(dir, snap.commits));
      return snap;
    } }, this.ritualHost()) : null;
    this.learnRunner = opts.learn ? new LearnRunner(opts.learn, this.learnHost()) : null;
    if (opts.growth && this.growthData) { // the catalogue is checked at start-up too (spec compétences §3)
      const g = opts.growth, d = this.growthData;
      safely(() => this.growth.apply(settleNow(d, g.objectif, new Date(this.now()).toISOString())));
    }
  }

  get evolved(): boolean {
    return this.evolutionShown;
  }

  /** settings.json wins: a voice shortcut is dropped when its name (ignoring case and spaces) is already there. */
  private get shortcuts(): Record<string, string> {
    const fixed = this.opts.shortcuts ?? {};
    const taken = new Set(Object.keys(fixed).map(nameKey));
    const voice = Object.entries(this.growthData?.raccourcis ?? {}).filter(([name]) => !taken.has(nameKey(name)));
    return { ...Object.fromEntries(voice), ...fixed };
  }

  private isFixedShortcut(name: string): boolean {
    return Object.keys(this.opts.shortcuts ?? {}).some((n) => nameKey(n) === nameKey(name));
  }

  private get growthViewNow() {
    if (!this.growthData || !this.opts.growth) return null;
    const v = growthView(this.growthData, this.opts.growth.objectif, this.workSummary());
    return v.evolved && !this.evolutionShown ? { ...v, evolved: false, stage: 3 as const } : v;
  }

  /** Plays queued announcements (skills, evolution, warnings) one by one, only while the Sage is at rest. */
  flushAnnouncements(): void {
    if (this.state.phase !== "veille" || !this.screenReady) return; // main.ts calls it again once the page has loaded
    this.flushOnce();
    // whatever path the flush took, a ritual held (screen not ready, a task, a video) may start if the Sage is still at rest
    if (this.state.phase === "veille" && this.screenReady) safely(() => this.rituals?.resume());
    // an entry file the Sage could not ask while busy (spoken announce, a task, a question) is asked now
    if (this.state.phase === "veille" && this.screenReady && !this.silent) safely(() => this.learnRunner?.retryEntries());
  }

  private flushOnce(): void {
    if (this.silent) { // a video in front: announcements wait, the user's own queued requests do not (a routine does)
      const waiting = this.nextRun();
      if (waiting) this.dispatch({ type: "run", ...waiting });
      return;
    }
    const next = this.announcements.shift();
    if (!next) {
      const waiting = this.nextRun();
      if (waiting) return this.dispatch({ type: "run", ...waiting });
      let question: HabitQuestion | null = null;
      safely(() => { question = this.rituals?.dueQuestion() ?? null; });
      if (this.state.phase !== "veille") return; // the learning review uses the same yes/no channel
      const offer = this.offerId ? this.suggestionsData?.items.find((x) => x.id === this.offerId && x.etat === "nouvelle") : undefined;
      this.offerId = null;
      if (offer) { // the next step a report offered, once, right after it (never over a video: flushOnce waits above)
        this.dispatch({ type: "suggest", id: offer.id, titre: offer.titre });
        clearTimeout(this.suggestTimer);
        this.armQuestionTimer(`sugg:${offer.id}`);
        return;
      }
      if (question) { // the habit question of the day, right after the greeting (never over a video or a game)
        this.dispatch({ type: "habit", question });
        this.armQuestionTimer(`habit:${question}`);
        return;
      }
      const g = this.opts.growth;
      if (g && this.growthData && !this.evolutionActive && evolutionOffered(this.growthData, g.objectif, new Date(this.now()))) {
        void this.offerEvolution();
        return;
      }
      // at most one proposal when an announcement ends, never right after a remark: a suggestion, else a skill's advice
      const due = this.announceEnded && !this.lastWasRemark;
      this.announceEnded = false;
      if (due && this.suggestionsData) {
        const s = nextToPropose(this.suggestionsData, new Date(this.now()));
        if (s) {
          this.saveSuggestions(markProposed(this.suggestionsData, s.id, new Date(this.now())));
          this.dispatch({ type: "suggest", id: s.id, titre: s.titre });
          clearTimeout(this.suggestTimer);
          this.armQuestionTimer(`sugg:${s.id}`);
          return;
        }
      }
      const projet = this.opts.memory?.projectDir;
      if (due && this.growthData && projet !== undefined) {
        const now = new Date(this.now());
        const c = nextConseil(this.growthData, projet, now);
        if (c) { // spoken advice only (spec compétences §5), at most one a day: never an action
          this.growthData = markConseil(this.growthData, now);
          this.save(this.growthData);
          this.dispatch({ type: "announce", line: conseilLine(c.texte), celebration: null });
          return;
        }
      }
      this.lastWasRemark = false;
      return;
    }
    this.lastWasRemark = next.remark === true;
    this.dispatch({ type: "announce", line: next.line, celebration: next.celebration });
  }

  private saveSuggestions(d: SuggestionsData): void {
    this.suggestionsData = d;
    safely(() => this.opts.suggestions?.save(d));
    this.opts.onSuggestionsChanged?.();
  }

  suggestionsSnapshot(): Suggestion[] {
    return [...(this.suggestionsData?.items ?? [])].reverse();
  }

  /** Runs every detector and records new suggestions (end of task, start-up). */
  detectAll(): void {
    const d = this.suggestionsData, self = this.opts.self;
    if (!d || !self) return;
    const now = new Date(this.now());
    const can = abilities(this.ownedNow);
    const base = [
      ...detectSelf(d.observations, now, { ...self.readListen(), confirmation: self.confirmation(), seuilVariante: this.bonus.variantes }),
      ...detectTrust(d.observations, now, { confirmation: self.confirmation() }, can),
      ...(this.journalData ? detectFailures(this.journalData, now) : []),
      ...detectCode(self.readBacklog(), self.readLog()),
    ];
    const found = [...base, // Guide suprême and Auto-évolution: their own proposals
      ...(can.has("raccourcis-proposes") ? detectSites(d.observations, now, { ...this.opts.shortcuts, ...this.growthData?.raccourcis }) : []),
      ...(can.has("ameliorations-proposees") ? backlogLines(base) : [])];
    let next = syncBacklog(d, self.readBacklog(), now); // lines ticked or removed: their suggestions are done
    for (const s of found) next = addSuggestion(next, s, now);
    if (next !== d) this.saveSuggestions(next);
  }

  private dismissSuggestion(confirmId: string): void {
    if (this.state.phase !== "confirmation" || this.state.confirms[0]?.id !== confirmId) return;
    clearTimeout(this.suggestTimer);
    this.dismissed.add(confirmId);
    this.dispatch({ type: "click", id: confirmId, ok: false });
  }

  /** Guide suprême: the sites the user's tasks opened are counted (nothing is recorded without the skill). */
  private observeSites(hosts: string[]): void {
    if (!hosts.length || !this.suggestionsData || !abilities(this.ownedNow).has("raccourcis-proposes")) return;
    const now = new Date(this.now());
    this.saveSuggestions(hosts.reduce((d, site) => observe(d, { site }, now), this.suggestionsData));
  }

  private startRun(r: RunRequest): void {
    const s = this.state;
    // same rule as the reducer: at rest, or right after a « oui » that left the Sage thinking with nothing to do
    const free = !this.evolving && (s.phase === "veille" || s.phase === "annonce" || (s.phase === "reflexion" && !s.confirms.length && !s.mode && !this.task && !this.routing));
    if (free && !(r.routine && this.silent)) this.dispatch({ type: "run", ...r });
    else this.pendingRuns.push({ ...r, since: this.now() });
  }

  /** The next queued run that may start now: a routine waits for the end of a video, and is dropped after PENDING_MS. */
  private nextRun(): RunRequest | undefined {
    const now = this.now();
    this.pendingRuns = this.pendingRuns.filter((r) => !r.routine || now - r.since < PENDING_MS);
    const i = this.pendingRuns.findIndex((r) => !r.routine || !this.silent);
    if (i < 0) return undefined;
    const { since: _since, ...run } = this.pendingRuns.splice(i, 1)[0];
    return run;
  }

  private maybeReload(): void {
    if (this.state.phase !== "veille" || !this.reloadPending || this.pendingRuns.length || this.improving) return;
    this.reloadPending = false;
    this.opts.onReload?.();
  }

  acceptSuggestion(id: string, proposed = true): void {
    const d = this.suggestionsData, self = this.opts.self;
    const s = d?.items.find((x) => x.id === id);
    if (!d || !s || s.etat !== "nouvelle") return;
    if (proposed) this.growth.bump("suggestions");
    const now = new Date(this.now());
    const done = (etat: "faite" | "echouee" | "acceptee") => this.saveSuggestions(setEtat(this.suggestionsData!, id, etat, now));
    const a = s.action;
    try {
      if (a.type === "variante" || a.type === "silence" || a.type === "confirmation") {
        if (!self) throw new Error(t("orchestrator.settingsUnavailable"));
        if (a.type === "variante") self.addWakeVariant(a.texte);
        else if (a.type === "silence") self.setSilenceMs(a.ms);
        else self.setConfirmation(proposedLevel(a.niveau));
        done("faite");
        this.reply(SUGGESTION_APPLIED);
        if (a.type === "confirmation") this.opts.onSettingsChanged?.();
        else this.reloadPending = true; // the voice service reads its settings at start-up
        return;
      }
      if (a.type === "suite") { // the same conversation continues (finishTask kept it)
        const command = cleanLine(a.commande, SUITE_MAX);
        if (!command) throw new Error(t("orchestrator.taskUnfinished"));
        done("faite");
        this.startRun({ command, prompt: command }); // a prompt: never read as a learning request
        return;
      }
      if (a.type === "cause") {
        const command = t("orchestrator.investigate", { command: a.commande });
        done("acceptee");
        this.causeRuns.set(command, id);
        this.startRun({ command });
        return;
      }
      if (a.type === "raccourci") { // Guide suprême: the usual shortcut path (counters, portal skill)
        const g = this.opts.growth;
        if (!g || !this.growthData) throw new Error(t("orchestrator.settingsUnavailable"));
        if (this.isFixedShortcut(a.nom)) {
          done("faite");
          return this.reply(alreadyShortcutLine(a.nom));
        }
        this.growth.apply(addShortcut(this.growthData, a.nom, a.url, g.objectif, now.toISOString()));
        done("faite");
        return this.reply(siteAddedLine(a.nom));
      }
      if (a.type === "ligne") { // Auto-évolution: one more line in docs/ameliorations.md
        if (!self?.appendBacklog) throw new Error(t("orchestrator.settingsUnavailable"));
        // a commit on main now would move it ahead of the copy's base and break its fast-forward merge: wait, still « nouvelle »
        if (this.improving) return this.reply(SUGGESTION_FAILED(t("orchestrator.alreadyImproving")));
        done("acceptee"); // taken at once: a second « oui » meanwhile does nothing
        const failed = (reason: string) => {
          this.saveSuggestions(setEtat(this.suggestionsData!, id, "echouee", new Date(this.now())));
          this.replyLater(LINE_IMPOSSIBLE(reason));
        };
        void self.appendBacklog(a.texte).then((r) => {
          if (!r.ok) return failed(r.reason);
          this.saveSuggestions(setEtat(this.suggestionsData!, id, "faite", new Date(this.now())));
          this.replyLater(LINE_ADDED);
        }, (e: unknown) => failed(e instanceof Error ? e.message : String(e)));
        return;
      }
      if (!this.opts.improve || this.improving) throw new Error(this.improving ? t("orchestrator.alreadyImproving") : t("orchestrator.improvementUnavailable"));
      if (a.type !== "code") throw new Error(t("orchestrator.improvementUnavailable"));
      const chained = this.chain !== null && this.chain.offer === id;
      this.chain = chained ? { ...this.chain!, offer: null } : null; // an improvement outside the chain ends it
      done("acceptee");
      const ligne = a.source === "backlog" ? a.ligne : null;
      const improving = { id, dir: "", ligne, titre: s.titre, resume: "" };
      this.improving = improving; // taken at once: a second acceptance meanwhile is refused
      if (!chained) { // a chained step keeps the earlier merges to update and publish
        this.publishable = false;
        this.merged = false;
      }
      this.updateWanted = false;
      this.reply(IMPROVE_STARTED);
      void this.opts.improve.prepare(id).then((dir) => {
        if (this.improving !== improving) return;
        this.improving = { ...improving, dir };
        this.startRun({ command: t("orchestrator.improvementTask", { line: a.ligne }), prompt: improvementPrompt(a.ligne), workdir: dir });
      }).catch((e: unknown) => {
        if (this.improving === improving) this.improving = null;
        this.saveSuggestions(setEtat(this.suggestionsData!, id, "echouee", new Date(this.now())));
        this.replyLater(IMPROVE_FAILED(e instanceof Error ? e.message : String(e)));
        this.endedWithoutMerge();
      });
    } catch (e) {
      done("echouee");
      this.reply(SUGGESTION_FAILED(e instanceof Error ? e.message : String(e)));
    }
  }

  /** « améliore-toi »: the next unchecked line of docs/ameliorations.md, through the usual safe improvement. */
  improveNext(): void {
    const self = this.opts.self, d = this.suggestionsData;
    const line = self ? [...(self.readBacklog() ?? "").matchAll(/^- \[ \] (.+)$/gm)][0]?.[1].trim() : undefined;
    if (!d || !line) return this.reply({ jp: "解。改善する項目はありません。", fr: t("orchestrator.noImprovement") });
    const r = requestSuggestion(d, { cle: `code:backlog:${norm(line)}`, famille: "code", titre: t("orchestrator.improveTitle", { line: line }),
      detail: t("orchestrator.voiceRequested"), action: { type: "code", source: "backlog", ligne: line } }, new Date(this.now()));
    this.saveSuggestions(r.data);
    this.acceptSuggestion(r.id, false); // « améliore-toi » is asked, not a proposal accepted
  }

  refuseSuggestion(id: string): void {
    if (this.chain?.offer === id) this.chain = null; // « non »: the chain stops
    const d = this.suggestionsData;
    if (d?.items.find((x) => x.id === id)?.etat === "nouvelle") this.saveSuggestions(setEtat(d, id, "refusee", new Date(this.now())));
  }

  /**
   * After the improvement task: the app runs the checks itself, then shows the result — nothing is merged yet. `refused`:
   * the user said no to a permission or stopped the task; the suggestion is then « refusee », as when « Refuser » is clicked.
   */
  private async finishImprovement(success: boolean, resume: string, refused: boolean): Promise<void> {
    const imp = this.improving, port = this.opts.improve;
    if (!imp || !port) return;
    const fail = async (reason: string) => {
      this.improving = null;
      this.chain = null;
      await port.discard(imp.dir).catch(() => {});
      this.saveSuggestions(setEtat(this.suggestionsData!, imp.id, refused ? "refusee" : "echouee", new Date(this.now())));
      this.announcements.push({ line: IMPROVE_FAILED(reason), celebration: null });
      this.flushAnnouncements();
      this.endedWithoutMerge();
    };
    if (!success) return fail(t("orchestrator.taskUnfinished"));
    const v = await port.verify(imp.dir);
    if (!v.ok) return fail(v.reason);
    const diff = await port.diff(imp.dir);
    this.improving = { ...imp, resume, ready: true };
    this.announcements.push({ line: IMPROVE_READY, celebration: null });
    this.flushAnnouncements();
    this.opts.onImprovementReady?.({ id: imp.id, titre: imp.titre, resume, diff });
  }

  /** Merges the verified copy. The update waits for « Terminer » so that « Publier » stays reachable. */
  async acceptImprovement(id: string): Promise<{ ok: boolean; reason: string }> {
    const imp = this.improving, port = this.opts.improve;
    if (!imp || imp.id !== id || !imp.ready || !port) return { ok: false, reason: t("orchestrator.noneReady") };
    const r = await port.accept(imp.dir, imp.ligne);
    this.improving = null;
    if (!r.ok) {
      this.chain = null;
      await port.discard(imp.dir).catch(() => {});
      this.saveSuggestions(setEtat(this.suggestionsData!, id, "echouee", new Date(this.now())));
      this.replyLater(IMPROVE_FAILED(r.reason));
      this.endedWithoutMerge();
      this.maybeReload();
      return r;
    }
    this.growth.bump("ameliorations");
    this.publishable = true;
    this.merged = true;
    this.updateWanted = false;
    this.saveSuggestions(setEtat(this.suggestionsData!, id, "faite", new Date(this.now())));
    this.replyLater(IMPROVE_DONE);
    this.offerNextInChain(imp.ligne);
    return r;
  }

  /** Autocréation: after a merge, the next open backlog line is offered once at rest (each one validated in the window, CHAIN_MAX at most). */
  private offerNextInChain(merged: string | null): void {
    const self = this.opts.self, d = this.suggestionsData;
    if (!self || !d || !abilities(this.ownedNow).has("enchainement")) return void (this.chain = null);
    const done = [...(this.chain?.done ?? []), ...(merged === null ? [] : [merged])];
    const count = (this.chain?.count ?? 0) + 1; // every improvement of the chain, the first included (CHAIN_MAX in a row)
    const line = nextInChain(self.readBacklog(), done, count);
    if (line === null) return void (this.chain = null);
    const r = requestSuggestion(d, { cle: `chaine:${norm(line)}`, famille: "code", titre: t("autonomy.chainTitle", { line }),
      detail: t("autonomy.chainDetail"), action: { type: "code", source: "backlog", ligne: line } }, new Date(this.now()));
    this.saveSuggestions(r.data);
    this.chain = { done, count, offer: r.id };
    this.offerId = r.id;
  }

  /** « Terminer et mettre à jour » (or closing the window) after a successful merge. */
  updateAfterImprovement(): void {
    if (!this.merged) return;
    if (this.improving) { // a chained improvement is being worked: the update comes when it ends without a merge
      this.updateWanted = true;
      return;
    }
    this.updateWanted = false;
    this.merged = false;
    this.publishable = false;
    this.opts.onUpdateRequested?.();
  }

  async rejectImprovement(id: string): Promise<void> {
    const imp = this.improving, port = this.opts.improve;
    if (!imp || imp.id !== id || !port) return;
    this.improving = null;
    this.chain = null;
    await port.discard(imp.dir).catch(() => {});
    this.saveSuggestions(setEtat(this.suggestionsData!, id, "refusee", new Date(this.now())));
    this.endedWithoutMerge();
    this.maybeReload();
  }

  /** A chained improvement ended without a merge: the update asked meanwhile for the earlier merges is done now. */
  private endedWithoutMerge(): void {
    if (this.updateWanted && !this.improving) this.updateAfterImprovement();
  }

  /** git push of main: only on a click, right after this improvement was merged. */
  async publishImprovement(): Promise<{ ok: boolean; reason: string }> {
    if (!this.opts.improve || !this.publishable) return { ok: false, reason: t("orchestrator.nothingToPublish") };
    this.publishable = false;
    const r = await this.opts.improve.publish();
    if (!r.ok) this.publishable = true; // nothing left: it can be tried again
    return r;
  }

  /** Menu entry « Croissance » (menu.growth). */
  showGrowth(): void {
    if (this.evolving) return;
    if (this.state.phase === "veille" || this.state.phase === "annonce") this.growthCommand({ kind: "croissance" });
  }

  /** Onboarding end: the birth skills are kept and saved through the growth holder (idempotent, no announcement: the final card tells it). */
  grantBirth(ids: readonly BirthSkillId[], now: string): void {
    const d = this.growthData;
    if (d) this.growth.apply({ data: grantBirthSkills(d, ids, now), unlocked: [] });
  }

  /** An encrypted backup succeeded (app/electron/main.ts): Résistance à la perte. */
  countBackup(): void {
    this.growth.bump("sauvegardes");
    if (this.state.phase === "veille") this.flushAnnouncements(); // hourly, often at rest: no need to wait for the next task
  }

  /** A phrase already said to open a shortcut (settings.json or voice) is never an emergent phrase. */
  private readonly phraseTaken = (k: string): boolean => Object.keys(this.shortcuts).some((n) => norm(n) === k);

  /** A failed save (full disk, locked folder) is announced once and never blocks the Sage. */
  private save(d: GrowthData): void {
    try {
      this.opts.growth?.save(d);
    } catch {
      if (!this.saveWarned) {
        this.saveWarned = true;
        this.announcements.push({ line: SAVE_FAILED, celebration: null });
      }
    }
  }

  private get stage() {
    return stageOf(this.growthViewNow);
  }

  private get mood(): Mood {
    return this.journalData ? moodOf(this.journalData, this.growthData?.journal ?? [], new Date(this.now())) : "repos";
  }

  /** What was forgotten leaves the journal, which then only notes the kind of thing forgotten. False: the journal is locked. */
  private forgetInJournal(texts: string[] | "tout", kind: string): boolean {
    if (!this.journalData) return true;
    this.journalData = forgetInJournal(this.journalData, texts);
    return this.note({ type: "oubli", texte: kind });
  }

  /** Never blocks: a failed write is announced once (like the progression and the memory). False: the journal is locked. */
  private note(e: Parameters<typeof addEntry>[1]): boolean {
    const j = this.journalData;
    if (!j) return true;
    this.journalData = addEntry(j, e, new Date(this.now()));
    return this.saveJournal();
  }

  private saveJournal(): boolean {
    try {
      if (this.journalData) return this.opts.journal?.save(this.journalData) !== false;
    } catch {
      if (!this.journalWarned) {
        this.journalWarned = true;
        this.announcements.push({ line: { jp: "告。日誌を保存できませんでした。", fr: t("orchestrator.journalSaveFailed") }, celebration: null });
      }
    }
    return true; // a failed write is not a lock
  }

  /** End of a task: journal, first time on the project, then at most one rare remark queued after the others. */
  private live(command: string, issue: "reussie" | "echouee" | "arretee", attempts = 1, toutAccepte = false, startedAt?: number): void {
    let journal = this.journalData;
    if (!journal) return;
    const now = new Date(this.now());
    const projet = this.opts.memory?.projectDir ?? null;
    if (projet && !hasRecentProject(journal, projet, now)) journal = addEntry(journal, { type: "projet", texte: projet }, now);
    journal = addEntry(journal, { type: "tache", texte: commandText(command), issue, ...(projet ? { projet } : {}),
      ...(startedAt !== undefined && Number.isFinite(startedAt) && startedAt <= now.getTime() ? { debut: new Date(startedAt).toISOString() } : {}),
      ...(attempts > 1 ? { tentatives: attempts } : {}), ...(toutAccepte ? { toutAccepte: true as const } : {}) }, now);
    const { remark, journal: withRemark } = pickRemark(journal, { now, projet, command, success: issue === "reussie",
      tachesReussies: this.growthData?.compteurs.taches ?? 0 }, this.stage);
    journal = withRemark;
    if (remark) {
      journal = addEntry(noteRemark(journal, remark.type, now), { type: "remarque", texte: remark.type }, now);
      this.announcements.push({ line: remark.line, celebration: null, remark: true, ordinary: true });
    }
    this.journalData = journal;
    this.saveJournal();
  }

  /** A failed save is announced once and never blocks the Sage (same rule as the progression). False: the file is locked. */
  private saveMemory(m: MemoryData): boolean {
    this.memoryData = m;
    let written = true;
    try {
      written = this.opts.memory?.save(m) !== false;
    } catch {
      if (!this.memoryWarned) {
        this.memoryWarned = true;
        this.announcements.push({ line: MEMORY_SAVE_FAILED, celebration: null });
      }
    }
    this.opts.onMemoryChanged?.();
    return written;
  }

  /** Same rule as the memory: a failed write is announced once and never blocks. False: the file is locked. */
  private saveProgression(d: ProgressionData): boolean {
    const port = this.opts.progression;
    if (!port) return true;
    this.progressionData = d;
    try {
      return port.save(d) !== false;
    } catch {
      if (!this.progressionWarned) {
        this.progressionWarned = true;
        this.announcements.push({ line: PROGRESSION_SAVE_FAILED, celebration: null });
      }
      return true;
    }
  }

  private observe(habit: { key: string; libelle: string }): void {
    const m = this.memoryData;
    if (m) safely(() => this.saveMemory({ ...m, habitudes: recordHabit(m.habitudes, habit.key, habit.libelle, new Date(this.now())) }));
  }

  /** What Claude noted at the end of the task (only its lesson when the task failed). */
  private learn(summary: Summary): void {
    const m = this.memoryData, g = this.opts.growth, port = this.opts.memory;
    if (!m || !g || !this.growthData || !port || !summary.apprentissages) return;
    const raw = summary.status === "success" ? summary.apprentissages : { faits: [], projet: null, lecon: summary.apprentissages.lecon };
    const r = learnFrom(m, this.growthData, raw, port.projectDir, g.objectif, new Date(this.now()).toISOString(),
      { faits: this.bonus.faits, lecons: this.bonus.lecons });
    if (!r.record) return;
    this.growth.apply(r.gain);
    this.saveMemory(r.memory);
    this.lastLearned = { record: r.record, at: this.now() };
    this.announcements.push({ line: learnedLine(r.record), celebration: null, ordinary: true });
    this.note({ type: "appris", texte: [...r.record.faits, ...(r.record.lecon ? [r.record.lecon] : []),
      ...(r.record.projet ? [t("orchestrator.projectUpdated")] : [])].join(" ; ") });
  }

  private workSummary() {
    const work = this.opts.work?.data();
    if (!work) { this.workSummaryCache = null; return undefined; }
    const now = new Date(this.now());
    const day = dayKey(now);
    // WorkHolder replaces its data whenever beats, restored totals or dependencies change.
    if (this.workSummaryCache?.work !== work || this.workSummaryCache.day !== day) {
      this.workSummaryCache = { work, day, summary: timeSummary(work.anciens, work.battements, now, work.dependances) };
    }
    return this.workSummaryCache.summary;
  }

  workChanged(): void {
    if (!this.growth.observeWork(this.state.phase === "veille")) return;
    this.refresh();
    if (this.state.phase === "veille") this.flushAnnouncements();
  }

  /** Menu ◇ → Mémoire… */
  memorySnapshot(): MemoryView | null {
    return this.memoryData && this.growthData
      ? { ...memoryView(this.memoryData, this.growthData, new Date(this.now())), etat: MOOD_LABELS[this.mood] } : null;
  }

  forgetMemoryItem(kind: MemoryKind, id: string): void {
    if (!this.memoryData || !this.growthData) return;
    // values come from a window: anything unexpected changes nothing
    if (!["fait", "projet", "lecon", "habitude"].includes(kind) || typeof id !== "string" || !id) return;
    const r = forgetItem(this.memoryData, this.growthData, kind, id);
    if (r.memory !== this.memoryData || r.growth !== this.growthData) {
      const kinds = { fait: t("orchestrator.fact"), projet: t("orchestrator.project"), lecon: t("orchestrator.lesson"), habitude: t("orchestrator.habit") };
      this.forgetInJournal(kind === "fait" || kind === "lecon" ? [id] : [], kinds[kind]);
    }
    if (r.growth !== this.growthData) {
      this.growthData = r.growth;
      this.save(r.growth);
    }
    this.saveMemory(r.memory);
  }

  /**
   * Returns null, or a French warning (also announced) when a file is locked: it cannot be decrypted, so nothing was erased
   * from it on disk and the user must not believe otherwise.
   */
  forgetAllMemory(): string | null {
    if (!this.memoryData || !this.growthData) return null;
    const r = forgetAll(this.memoryData, this.growthData);
    const journalOk = this.forgetInJournal("tout", "tout");
    this.growthData = r.growth;
    this.save(r.growth);
    this.lastLearned = null;
    this.conversation = null; // Claude's session still holds what was said: the next request starts afresh
    const memoryOk = this.saveMemory(r.memory);
    const progressionOk = this.saveProgression(structuredClone(EMPTY_PROGRESSION));
    let ritualsOk = true;
    safely(() => { ritualsOk = this.rituals?.forgetAll() ?? true; });
    let learnOk = true;
    safely(() => { learnOk = this.learnRunner?.forgetAll() ?? true; });
    const locked = [...(memoryOk ? [] : [t("orchestrator.memoryFile")]), ...(journalOk ? [] : [t("orchestrator.journalFile")]),
      ...(progressionOk ? [] : [t("orchestrator.progressionFile")]), ...(ritualsOk ? [] : [t("orchestrator.ritualsFile")]),
      ...(learnOk ? [] : [t("learn.file")])];
    if (!locked.length) return null;
    const files = locked.length > 1 ? `${locked.slice(0, -1).join(", ")}${t("orchestrator.and")}${locked.at(-1)}` : locked[0];
    const warning = t("orchestrator.forgetLocked", { files, locked: plural(locked.length, { one: t("orchestrator.lockedOne"), other: t("orchestrator.lockedOther") }), name: t("app.name") });
    this.reply({ jp: "告。記憶を消去できませんでした。", fr: warning });
    return warning;
  }

  /** The app's own messages (a failed update or backup): unsolicited, they wait while a video is in front. */
  announce(line: Line, celebration: Celebration | null = null, opts: { ordinary?: boolean } = {}): void {
    if (this.silent) {
      this.announcements.push({ line, celebration, ...(opts.ordinary ? { ordinary: true } : {}) });
      return;
    }
    this.reply(line, celebration);
  }

  /** What « Mettre à jour » found: the user asked, so it is said over a video; during a task or a question it waits for rest. */
  updateAnswer(line: Line): void {
    const { phase, command } = this.state;
    // « reflexion » without a command is the confirmed update itself: only this answer ends it
    if (phase === "veille" || phase === "menu" || (phase === "reflexion" && !command)) this.reply(line);
    else this.announcements.push({ line, celebration: null });
  }

  /** The Sage answers what the user just did or asked (written over a video). */
  private reply(line: Line, celebration: Celebration | null = null): void {
    if (this.evolving || !this.screenReady) { // the sequence plays to the end, or the page is not loaded yet: it waits for rest
      this.announcements.push({ line, celebration });
      return;
    }
    this.dispatch({ type: "announce", line, celebration });
  }

  /** The evolution sequence is playing (after the 告 card): nothing may cut it (spec 4b §4.2). */
  private get evolving(): boolean {
    const c = this.state.celebration;
    return this.state.phase === "annonce" && c?.kind === "evolution" && c.step !== "notice" && c.step !== "emb";
  }

  /** The menu's « Affichage » or « style cinéma »: the answer is already drawn in the new style. */
  private setDisplay(next: Affichage): void {
    let line: Line = { jp: "了。表示を変更しました。", fr: t("orchestrator.displayChanged", { mode: t(`menu.display.${next}`) }) };
    try { this.opts.self!.setAffichage!(next); } catch { line = { jp: "告。設定を保存できませんでした。", fr: t("orchestrator.mode.saveFailed") }; }
    this.reply(line);
  }

  private growthCommand(cmd: GrowthCommand): void {
    const g = this.opts.growth;
    if (cmd.kind === "heure") {
      this.growth.bump("heure");
      return this.reply(timeLine(new Date(this.now())));
    }
    if (cmd.kind === "style") {
      if (this.opts.self?.setAffichage) return this.setDisplay(cmd.style);
      return this.run({ type: "startTask", command: this.state.command });
    }
    if (cmd.kind === "video" || cmd.kind === "systeme") {
      const command = this.state.command;
      const waiting = () => !this.task && !this.routing && this.state.phase === "reflexion" && this.state.command === command;
      if (cmd.kind === "systeme") {
        const toAi = () => { if (waiting()) this.run({ type: "startTask", command }); };
        if (!this.opts.system) return toAi();
        void this.opts.system(cmd.quoi).then((i) => { if (!i) toAi(); else if (waiting()) this.reply(systemLine(i)); }, toAi);
        return;
      }
      if (!this.opts.watching) return this.run({ type: "startTask", command });
      const answer = (w: Watching) => { if (waiting()) this.reply(watchingLine(w)); }; // a newer request took over: nothing to say
      void this.opts.watching().then(answer, () => answer({ kind: "rien" }));
      return;
    }
    if (cmd.kind === "ameliore") return this.improveNext();
    if (cmd.kind === "menu") return this.dispatch({ type: "menuOpen" });
    if (cmd.kind === "recharge") {
      this.reloadPending = true;
      return this.reply(RELOAD);
    }
    if (cmd.kind === "nouvelle") {
      this.conversation = null;
      return this.reply(NEW_CONVERSATION);
    }
    if (cmd.kind === "oublieCa") {
      const last = this.lastLearned;
      if (!last || this.now() - last.at > FORGET_WINDOW_MS || !this.memoryData || !this.growthData) return this.reply(NOTHING_RECENT);
      const back = undoLearning(this.memoryData, this.growthData, last.record);
      this.lastLearned = null;
      this.growthData = back.growth;
      this.save(back.growth);
      this.saveMemory(back.memory);
      this.forgetInJournal([...last.record.faits, ...(last.record.lecon ? [last.record.lecon] : [])], t("orchestrator.forgotRecent"));
      this.growth.bump("oublis");
      return this.reply(FORGOT_LAST);
    }
    if (cmd.kind === "vecu") {
      this.growth.bump("recits");
      const j = this.journalData;
      const entries = j ? entriesFor(j, cmd.periode, new Date(this.now())) : [];
      const periode = cmd.periode === "aujourdhui" ? t("journal.today") : cmd.periode === "hier" ? t("journal.yesterday") : t("journal.week");
      if (!entries.length || !this.opts.narrate) return this.reply(localSummary(entries, cmd.periode));
      this.cancelNarration();
      const token = ++this.narrationSeq;
      this.narration = token;
      const controller = new AbortController();
      this.narrationController = controller;
      void this.opts.narrate(entries.map(describeEntry), periode, toneLine(this.stage), controller.signal).catch(() => null).then((line) => this.whenSeen(() => {
        if (this.narration !== token) return; // cancelled by Escape / "stop", or superseded
        this.narration = 0;
        this.narrationController = null;
        this.reply(line ?? localSummary(entries, cmd.periode));
      }));
      return;
    }
    if (cmd.kind === "projetSais") {
      return this.reply(projectLine(this.memoryData && this.opts.memory ? this.memoryData.projets[this.opts.memory.projectDir]?.resume : undefined));
    }
    if (!g || !this.growthData) return this.reply(knowledgeLine([]));
    const now = new Date().toISOString();
    const d = this.growthData;
    switch (cmd.kind) {
      case "retiens": {
        const r = learn(d, cmd.texte, g.objectif, now);
        this.growth.apply(r);
        return this.reply(r.added ? MEMORISED(cmd.texte) : ALREADY_KNOWN);
      }
      case "oublie": {
        if (!this.memoryData) { // no memory file: preferences only, as before
          const r = forget(d, cmd.texte);
          if (r.removed) {
            this.growthData = r.data;
            this.save(r.data);
            this.growth.bump("oublis");
          }
          return this.reply(r.removed ? forgotLine(r.removed) : NOTHING_TO_FORGET);
        }
        const r = forgetClosest(this.memoryData, d, cmd.texte); // facts and lessons compared together
        if (!r.removed) return this.reply(NOTHING_TO_FORGET);
        if (r.growth !== d) {
          this.growthData = r.growth;
          this.save(r.growth);
        }
        this.saveMemory(r.memory);
        this.forgetInJournal([r.removed], r.growth !== d ? t("orchestrator.fact") : t("orchestrator.lesson"));
        this.growth.bump("oublis");
        return this.reply(forgotLine(r.removed));
      }
      case "sais":
        return this.reply(knowledgeLine(d.preferences.map((p) => p.texte)), { kind: "croissance" });
      case "obtenir": { // spec §3 bis: what the Sage can see at his level; the words heard are never repeated
        const s = findSkill(cmd.texte);
        return this.reply(s ? howToObtain(s, d) : UNKNOWN_SKILL);
      }
      case "obtenables":
        return this.reply(reachableLine(d));
      case "croissance":
        return this.reply(progressLine(growthView(d, g.objectif, this.workSummary())), { kind: "croissance" });
      case "evolution": { // asked by voice: offered now, even within the 24 h after a « non »
        if (d.evolution) return this.reply({ jp: "解。すでに進化しています。", fr: t("orchestrator.alreadyEvolved") });
        if (d.points < g.objectif) return this.reply(progressLine(growthView(d, g.objectif, this.workSummary())), { kind: "croissance" });
        if (d.evolutionReportee) {
          this.growthData = { ...d, evolutionReportee: null };
          this.save(this.growthData);
        }
        void this.offerEvolution();
        return;
      }
      case "ajouteApp": {
        if (this.isFixedShortcut(cmd.name)) return this.reply(alreadyShortcutLine(cmd.name));
        const app = g.findApp(cmd.name);
        if (!app) return this.reply(appNotFoundLine(cmd.name));
        this.growth.apply(addShortcut(d, app, `app:${app}`, g.objectif, now));
        return this.reply(appAddedLine(app));
      }
      case "ajouteSite": {
        if (this.isFixedShortcut(cmd.name)) return this.reply(alreadyShortcutLine(cmd.name));
        const token = ++this.lookupSeq;
        this.siteLookup = token;
        void g.lookupSite(cmd.name).then((url) => this.whenSeen(() => {
          if (this.siteLookup !== token) return; // cancelled by Escape / "stop", or superseded
          this.siteLookup = 0;
          if (!url) return this.reply(siteNotFoundLine(cmd.name));
          this.pendingSites.set(`site:${cmd.name}`, { name: cmd.name, url });
          this.dispatch({ type: "siteFound", name: cmd.name, url });
        }));
        return;
      }
    }
  }

  get phase(): Phase {
    return this.state.phase;
  }

  refresh(): void {
    const waits = this.waiting !== null && this.subtitle === this.waiting.text;
    const shown = this.state.celebration?.kind;
    // an announcement comes on screen as a whole with its voice (title, card, text); a question, the panel and the evolution
    // are shown at once, without their subtitle
    const held = waits && this.state.phase === "annonce" && (shown === undefined || shown === "skill");
    if (held && !ANSWERED.has(this.shownPhase)) return;
    this.shownPhase = this.state.phase;
    this.ui.render({ ...toView(held ? { ...this.state, celebration: null } : this.state, waits || this.state.phase === "veille" ? null : this.subtitle, this.voice.online,
      this.voice.micOnline, this.growthViewNow), continued: this.continued, mood: this.mood, menu: this.menuView(),
      skin: this.skin, lang: getLanguage(), output: outputOf(this.output), manualMute: this.output.manual, aide: this.aide,
      affichage: this.opts.self?.affichage?.() ?? "discret", lineId: this.lastSayId,
      ...(this.bonus.annonce !== 1 ? { heraldFactor: this.bonus.annonce } : {}) });
    // a mood fades by itself after its 2-hour window: check again while it is not at rest
    clearTimeout(this.moodTimer);
    if (this.journalData && this.mood !== "repos") this.moodTimer = setTimeout(() => this.refresh(), MOOD_RECHECK_MS);
    clearTimeout(this.themeTimer);
    const settings = this.opts.self?.theme?.();
    if (settings?.themeAuto && activeThemes(this.ownedNow).includes("nuit")) {
      const now = new Date(this.now());
      const boundary = new Date(now);
      const hour = now.getHours();
      const nextHour = hour >= NIGHT_START || hour < NIGHT_END ? NIGHT_END : NIGHT_START;
      boundary.setHours(nextHour, 0, 0, 50);
      if (boundary <= now) boundary.setDate(boundary.getDate() + 1);
      this.themeTimer = setTimeout(() => this.refresh(), Math.max(0, boundary.getTime() - now.getTime()));
    }
  }

  /** Skills owned now; themes and abilities come from them (none without a progression). */
  private get ownedNow(): ReadonlySet<string> {
    return this.growthData ? owned(this.growthData) : new Set<string>();
  }

  /** « Voix choisie » is owned and the app can change the voice: the menu entry exists. */
  private get voiceFeelOwned(): boolean {
    return !!this.opts.self?.setVoiceFeel && abilities(this.ownedNow).has("reglages-voix");
  }

  /** The look to show now (spec onboarding §5 « Effets réels »). */
  private get skin(): ThemeSetting {
    const t = this.opts.self?.theme?.();
    return t ? themeFor(new Date(this.now()), t, this.ownedNow) : DEFAULT_THEME;
  }

  /** Theme choices for the tray; the ring menu and tray use the same saved settings and unlocked themes. */
  trayTheme(): { current: ThemeSetting; choices: ThemeSetting[]; auto: boolean } | null {
    const self = this.opts.self;
    if (!self?.theme || !self.setTheme) return null;
    const saved = self.theme();
    const choices: ThemeSetting[] = [DEFAULT_THEME, ...activeThemes(this.ownedNow)];
    const current = checkTheme(saved.theme, this.ownedNow) ?? DEFAULT_THEME;
    return { current, choices, auto: saved.themeAuto };
  }

  setTrayTheme(theme: ThemeSetting): void {
    const self = this.opts.self;
    if (!self?.setTheme) return;
    const checked = checkTheme(theme, this.ownedNow);
    if (!checked) return;
    safely(() => self.setTheme!(checked));
    if (checked === DEFAULT_THEME) safely(() => self.setThemeAuto?.(false));
    this.opts.onSettingsChanged?.();
    this.refresh();
  }

  setTrayThemeAuto(on: boolean): void {
    safely(() => this.opts.self?.setThemeAuto?.(on));
    this.opts.onSettingsChanged?.();
    this.refresh();
  }

  /** Options of the ring menu with what they currently are. */
  private menuView(): View["menu"] {
    const m = this.state.menu;
    if (!m) return null;
    const current = this.opts.self?.confirmation();
    const language = this.opts.self?.language?.() ?? "auto";
    const languageLabel = (l: LanguageSetting): string => l === "auto" ? t("menu.language.auto") : translate(l, "language.name");
    if (m.page === "langue") {
      return { page: m.page, items: [
        ...([ ["langAuto", "auto", "自動"], ["francais", "fr", "仏"], ["english", "en", "英"] ] as const)
          .map(([key, l, k]) => ({ key, k, fr: languageLabel(l), ...(language === l ? { v: "✓", sel: true } : {}) })),
        { key: "retour", k: "戻る", fr: t("menu.back") },
      ] };
    }
    if (m.page === "projets") { // names only (last segment of the folder, cleaned), never the path
      return { page: m.page, items: (this.rituals?.projectNames() ?? []).map((fr, i) => ({ key: `projet:${i as 0 | 1 | 2}` as const, k: PROJECT_KANJI[i], fr })) };
    }
    if (m.page === "confirmations") {
      const KANJI = { toujours: "毎回", risque: "危険", auto: "自動" } as const;
      return { page: m.page, items: [...(["toujours", "risque", "auto"] as const).map((key) => ({ key, k: KANJI[key], fr: CONFIRMATION_LABELS[key],
        ...(current === key ? { v: "✓", sel: true } : {}) })), { key: "retour" as const, k: "戻る", fr: t("menu.back") }] };
    }
    if (m.page === "agents") {
      const st = this.opts.agents?.status();
      const state = (v: AgentState | undefined): string => (v === "manuel" ? t("ui.agents.status.manuel")
        : v === "rafraichir" ? t("ui.agents.status.rafraichir")
        : v === null || v === undefined ? t("menu.agents.absent") : v ? t("menu.agents.connected") : t("menu.agents.disconnected"));
      const name = (p: string): string => p.slice(p.lastIndexOf("/") + 1);
      return { page: m.page, items: [
        { key: "agentClaude", k: "接", fr: agentLabel("claude-code"), v: state(st?.claude) },
        { key: "agentCodex", k: "接", fr: agentLabel("codex"), v: state(st?.codex) },
        { key: "agentGenerique", k: "汎", fr: t("menu.agents.generic") },
        { key: "agentsPause", k: "休", fr: t("menu.agents.pause"), ...(st?.pause ? { v: "✓", sel: true } : {}) },
        ...(st?.surveillance ? [{ key: "surveillance" as const, k: "監", fr: t("menu.agents.watch", { project: name(st.surveillance.projet) }),
          ...(st.surveillance.actif ? { v: "✓", sel: true } : {}) }] : []),
        { key: "retour", k: "戻る", fr: t("menu.back") },
      ] };
    }
    if (m.page === "coach") { // as the tray's submenu: the functions and the personal level only while the coach is on
      const c = this.coachSettings();
      const sw = (key: CoachKey, k: string, fr: string, on: boolean) => ({ key, k, fr, v: t(on ? "menu.on" : "menu.off"), on });
      const KANJI: Record<CoachAvailable, string> = { objectifs: "目標", duel: "対面", objets: "装備", bilans: "総括",
        plan: "作戦", runes: "符文", profils: "戦歴", apresPartie: "戦評", pourcentage: "勝率", surnombre: "数的" };
      const shown = c?.actif ? this.coachListed(c) : [];
      const fn = (f: CoachAvailable) => sw(`coach:${f}`, KANJI[f], t(`tray.coach.fn.${f}`), c!.fonctions[f]);
      return { page: m.page, items: [sw("coachActif", "起動", t("tray.coach.on"), c?.actif === true),
        ...(c?.actif ? [...shown.filter((f) => COACH_FUNCTIONS[f] === "courant").map(fn),
          sw("coachPersonnel", "個人", t("tray.coach.personal"), c.personnel),
          ...shown.filter((f) => COACH_FUNCTIONS[f] === "personnel").map(fn)] : []),
        { key: "retour" as const, k: "戻る", fr: t("menu.back") }] };
    }
    if (m.page === "confiance") { // only the switches whose skill is owned; each off unless brain.grants says a strict true
      const can = abilities(this.ownedNow);
      let saved: Grants | undefined;
      safely(() => { saved = this.opts.self?.grants?.(); });
      const KANJI = { rechercheLibre: "天眼", lectureWebLibre: "天網", sousAgents: "並列" } as const;
      return { page: m.page, items: [...GRANT_KEYS.filter((key) => allowed(key, can)).map((key) => {
        const on = saved?.[GRANT_OF[key]] === true;
        return { key, k: KANJI[key], fr: t(`menu.grant.${GRANT_OF[key]}`), v: on ? t("menu.on") : t("menu.off"), on };
      }), { key: "retour" as const, k: "戻る", fr: t("menu.back") }] };
    }
    const feel = this.opts.self?.voiceFeel?.() ?? DEFAULT_FEEL;
    if (m.page === "voix") {
      return { page: m.page, items: [
        { key: "vitesse", k: "速", fr: t("menu.speed"), v: feelLabel(SPEED_CHOICES, feel.speed) },
        { key: "intonation", k: "抑", fr: t("menu.intonation"), v: feelLabel(INTONATION_CHOICES, feel.intonation) },
        { key: "retour", k: "戻る", fr: t("menu.back") },
      ] };
    }
    const g = this.opts.growth && this.growthData ? growthView(this.growthData, this.opts.growth.objectif, this.workSummary()) : null;
    const open = [...(this.opts.self?.readBacklog() ?? "").matchAll(/^- \[ \] /gm)].length;
    return { page: m.page, items: [
      { key: "croissance", k: "成長", fr: t("menu.growth"), ...(g ? { v: g.evolved ? "Raphael" : t("orchestrator.percent", { percent: Math.floor(g.ratio * 100) }) } : {}) },
      { key: "confirmations", k: "確認", fr: t("menu.confirmations"), ...(current ? { v: CONFIRMATION_LABELS[current] } : {}) },
      { key: "memoire", k: "記憶", fr: t("menu.memory"), ...(this.growthData ? { v: plural(this.growthData.preferences.length, { one: t("orchestrator.factsOne", { n: formatCount(this.growthData.preferences.length) }), other: t("orchestrator.facts", { n: formatCount(this.growthData.preferences.length) }) }) } : {}) },
      { key: "amelioration", k: "改善", fr: t("menu.improvement"), ...(this.opts.self ? { v: t("orchestrator.pending", { open: formatCount(open) }) } : {}) },
      { key: "intro", k: "序", fr: t("menu.intro") },
      { key: "export", k: "出", fr: t("menu.export") },
      { key: "muet", k: "黙", fr: t("menu.mute"), v: this.output.manual ? t("menu.on") : t("menu.off") },
      { key: "aide", k: "学", fr: t("menu.aide"), v: t(this.aide === "apprendre" ? "menu.aide.apprendre" : "menu.aide.direct") },
      ...(this.opts.self?.setProvider ? [{ key: "fournisseur" as const, k: "脳", fr: t("menu.provider"), v: this.opts.self.provider?.() === "codex" ? "Codex" : "Claude" }] : []),
      ...(this.learnRunner?.readsAll() ? [{ key: "lecture" as const, k: "読", fr: t("menu.lecture"), v: t("menu.on") }] : []),
      ...(this.opts.self?.setLanguage ? [{ key: "langue" as const, k: "言語", fr: t("menu.language"), v: languageLabel(language) }] : []),
      ...(this.opts.agents ? [{ key: "agents" as const, k: "代理", fr: t("menu.agents") }] : []),
      ...(activeThemes(this.ownedNow).length && this.opts.self?.setTheme
        ? [{ key: "theme" as const, k: "色", fr: t("menu.theme"), v: THEME_LABELS[checkTheme(this.opts.self.theme?.().theme, this.ownedNow) ?? DEFAULT_THEME] }] : []),
      ...(this.opts.self?.setAffichage ? [{ key: "affichage" as const, k: "画面", fr: t("menu.display"),
        v: t(`menu.display.${this.opts.self.affichage?.() ?? "discret"}`) }] : []),
      ...(this.voiceFeelOwned ? [{ key: "voix" as const, k: "声", fr: t("menu.voice"), v: feelLabel(SPEED_CHOICES, feel.speed) }] : []),
      ...(this.opts.self?.setGrant && allowed("confiance", abilities(this.ownedNow)) ? [{ key: "confiance" as const, k: "信頼", fr: t("menu.trust") }] : []),
      ...(this.opts.coach?.switches ? [{ key: "coach" as const, k: "指南", fr: t("tray.coach"), v: t(this.coachSettings()?.actif ? "menu.on" : "menu.off") }] : []),
      { key: "recharger", k: "再起動", fr: t("menu.reload") },
      { key: "majour", k: "更新", fr: t("menu.update") },
    ] };
  }

  private menuTimer: ReturnType<typeof setTimeout> | undefined;

  /** Mute / unmute / learn / direct from the tray (same as the mode words and the ring menu). */
  setMode(mode: ModeWord): void {
    this.applyMode(mode);
    this.refresh();
  }

  /** Switches the mode in memory first (kept for the session if saving fails), saves it, says so. Never touches the task. */
  private applyMode(mode: ModeWord): void {
    const self = this.opts.self;
    let line: Line;
    let saved = true;
    const save = (write: () => void): void => {
      try { write(); } catch { saved = false; } // kept for the session; the line says it was not saved
    };
    if (mode === "mute" || mode === "unmute") {
      const on = mode === "mute";
      this.output = { ...this.output, manual: on };
      if (on) this.cutSpeech(false, true);
      if (self?.setMuet) save(() => self.setMuet!(on));
      line = { jp: "了。", fr: t(on ? "orchestrator.mute.on" : autoMuted(this.output) ? "orchestrator.mute.stillAuto" : "orchestrator.mute.off") };
    } else {
      const aide: AideCode = mode === "learn" ? "apprendre" : "direct";
      this.aide = aide;
      if (self?.setAideCode) save(() => self.setAideCode!(aide));
      line = { jp: "了。", fr: t(aide === "apprendre" ? "orchestrator.aide.apprendre" : "orchestrator.aide.direct") };
      safely(() => this.learnRunner?.modeWord(mode === "learn" ? "learn" : "direct")); // D13: the current project's mode too
    }
    if (!saved) line = { jp: "告。設定を保存できませんでした。", fr: t("orchestrator.mode.saveFailed") };
    this.opts.onSettingsChanged?.();
    // anywhere but rest the reducer would drop the line or replace what is on screen (a task, a result being read): it waits for rest
    if (this.state.phase !== "veille" && this.state.phase !== "menu") this.announcements.push({ line, celebration: null });
    else this.reply(line);
  }

  /** A trust switch (menu « Confiance » or voice): saved in brain.grants; only a phrase gets an answer (the node shows it). */
  private setGrant(key: keyof Grants, on: boolean, spoken: boolean): void {
    const self = this.opts.self;
    if (!self?.setGrant) return;
    // said during a task: the answer waits for rest (an announce now would be dropped, or replace the task's screen)
    const answer = (line: Line) => {
      if (this.state.phase !== "veille" && this.state.phase !== "menu") this.announcements.push({ line, celebration: null });
      else this.reply(line);
    };
    try { self.setGrant(key, on); }
    catch { answer({ jp: "告。", fr: t("orchestrator.grant.saveFailed") }); return; }
    this.opts.onSettingsChanged?.();
    if (spoken) answer({ jp: "了。", fr: t(on ? "orchestrator.grantOn" : "orchestrator.grantOff", { name: t(`menu.grant.${key}`) }) });
  }

  private coachSettings(): CoachSettings | null {
    let c: CoachSettings | null = null;
    safely(() => { c = this.opts.coach?.switches?.settings() ?? null; });
    return c;
  }

  /**
   * The functions the coach page lists: the port's listed() (absent: the « courant » ones only), never more than the settings
   * allow (a « personnel » one only while the level is on, a withdrawn one never). A broken listed() lists the « courant » ones.
   */
  private coachListed(c: CoachSettings): CoachAvailable[] {
    const sw = this.opts.coach?.switches;
    let listed: unknown = null;
    if (sw?.listed) safely(() => { listed = sw.listed!(); });
    const want = Array.isArray(listed) ? (listed as readonly unknown[]) : null;
    return listedFunctions(c, { modelReady: true }).filter((f) => (want ? want.includes(f) : COACH_FUNCTIONS[f] === "courant"));
  }

  /** A coach answer; said during a task it waits for rest (an announce now would replace the task's screen). */
  private coachAnswer(line: Line): void {
    if (this.state.phase !== "veille" && this.state.phase !== "menu") this.announcements.push({ line, celebration: null });
    else this.reply(line);
  }

  /** The spoken shortcut (« active le coach »): saved as the tray saves it, answered as the tray answers. */
  private setCoachActif(on: boolean): void {
    const sw = this.opts.coach?.switches;
    if (!sw) return;
    let now = !on;
    safely(() => { now = sw.setActif(on); });
    this.coachAnswer(now !== on ? { jp: "告。", fr: t("orchestrator.grant.saveFailed") } : { jp: "了。", fr: t(on ? "coach.enabled" : "coach.disabled") });
  }

  /**
   * A switch of the « Coach League » page, set (said) or toggled (`on` absent: a click). Silent, the page stays and shows it;
   * only a failed save answers. The functions and the personal level change only while the coach is on.
   */
  private coachSwitch(key: CoachKey, on?: boolean): void {
    const sw = this.opts.coach?.switches;
    const c = this.coachSettings();
    if (!sw || !c || !isCoachKey(key)) return;
    const failed = () => this.coachAnswer({ jp: "告。", fr: t("orchestrator.grant.saveFailed") });
    if (key === "coachActif") {
      const want = on ?? !c.actif;
      if (want === c.actif) return;
      let now = c.actif;
      safely(() => { now = sw.setActif(want); });
      if (now !== want) failed();
      return;
    }
    if (!c.actif) return;
    if (key === "coachPersonnel") { // the warning gate decides: never a direct save
      const want = on ?? !c.personnel;
      if (want !== c.personnel) void sw.setPersonnel(want).catch(() => false).then(() => this.refresh());
      return;
    }
    const f = key.slice("coach:".length) as CoachAvailable;
    if (!this.coachListed(c).includes(f)) return; // a word heard or a key forged for a function not listed writes nothing
    const want = on ?? !c.fonctions[f];
    if (want === c.fonctions[f]) return;
    let now = c.fonctions[f];
    safely(() => { now = sw.setFunction(f, want); });
    if (now !== want) failed();
  }

  private switchProvider(target?: "claude" | "codex"): void {
    const self = this.opts.self;
    if (!self?.setProvider) return;
    const raw = self.provider?.(); // a hand-written « local » is not Claude: « utilise Claude » must still write claude
    const next = target ?? (raw === "codex" ? "claude" : "codex");
    if (this.task) {
      const line = { jp: "告。", fr: t("orchestrator.provider.busy") };
      if (this.state.phase !== "veille" && this.state.phase !== "menu") this.announcements.push({ line, celebration: null });
      else this.reply(line);
      return;
    }
    if (next === "codex" && !["connecte", "installe"].includes(this.opts.codexStatus?.() ?? "absent")) {
      this.reply({ jp: "告。", fr: t("orchestrator.provider.codexUnavailable") });
      return;
    }
    if (next === raw) {
      this.reply({ jp: "了。", fr: t("orchestrator.provider.already", { provider: next === "codex" ? "Codex" : "Claude" }) });
      return;
    }
    try { self.setProvider(next); }
    catch { this.reply({ jp: "告。", fr: t("orchestrator.grant.saveFailed") }); return; } // nothing was switched
    this.opts.onSettingsChanged?.();
    this.reply({ jp: "了。", fr: t("orchestrator.provider.changed", { provider: next === "codex" ? "Codex" : "Claude" }) });
  }

  /** « cache » / « montre » while the coach is active (with the wake word, or while listening): handled here, never by the reducer or the brain. */
  private coachWordHeard(h: Heard): boolean {
    const coach = this.opts.coach;
    if (!coach || h.stop || !(h.wake || this.state.phase === "ecoute")) return false;
    const word = coachWord(h.wake ? h.command : h.text);
    if (!word) return false;
    try { if (!coach.active()) return false; } catch { return false; }
    if (this.state.phase === "ecoute") this.dispatch({ type: "escape" }); // answered: the Sage stops listening
    safely(() => coach.setHidden(word === "hide"));
    const line = { jp: "了。", fr: t(word === "hide" ? "coach.hidden" : "coach.shown") };
    // said during a task: the answer waits for rest, like a trust switch's
    if (this.state.phase !== "veille" && this.state.phase !== "menu") this.announcements.push({ line, celebration: null });
    else this.reply(line);
    return true;
  }

  /**
   * « oui » to the card's rune offer (with the wake word, or while listening), only at rest or listening: a « oui » that answers
   * the Sage's own confirmation, or said in the ring menu, is never taken. No answer here: the card and the coach's phrase say the
   * outcome. Without an open offer the phrase goes on exactly as before.
   */
  private coachYesHeard(h: Heard): boolean {
    const runes = this.opts.coach?.runes;
    const phase = this.state.phase;
    if (!runes || h.stop || !(h.wake || phase === "ecoute") || (phase !== "veille" && phase !== "ecoute")) return false;
    if (!coachYes(h.wake ? h.command : h.text)) return false;
    let offered = false;
    safely(() => { offered = runes.offered() === true; });
    if (!offered) return false;
    if (phase === "ecoute") this.dispatch({ type: "escape" }); // answered: the Sage stops listening
    safely(() => runes.accept());
    return true;
  }

  /** A coach phrase that may not be spoken now: muted by hand, a video, the Sage speaking or listening, no coach channel. */
  private get coachBlocked(): boolean {
    return this.output.manual || this.silent || this.speaking !== null || this.state.phase === "ecoute" || !this.ui.coachPlay;
  }

  /** A coach phrase in the Sage's voice, whatever the in-game auto-mute; never through the state machine. False when not spoken. */
  async coachSpeak(jp: string): Promise<boolean> {
    if (this.coachBlocked || this.coachSaying) return false;
    const id = `coach${++this.coachSeq}`;
    this.coachSaying = id;
    this.voice.setListening(false); // the Sage must not hear itself
    const started = this.now();
    const spoken = await this.voice.speak(id, jp).catch(() => null);
    if (this.coachSaying !== id) return false; // disposed meanwhile
    if (!spoken || this.now() - started > COACH_VOICE_LATE_MS || this.coachBlocked) {
      this.coachSpeechDone(id); // failed, stale, or the Sage took the floor meanwhile: nothing is played
      return false;
    }
    const ms = Math.round(spoken.duration * 1000);
    this.coachTimer = setTimeout(() => this.coachSpeechDone(id), ms + COACH_SPEECH_GRACE_MS); // a screen that never answers
    safely(() => this.ui.coachPlay!(id, spoken.path, ms));
    return true;
  }

  /** Called by the screen when a coach phrase ended: the microphone reopens unless the Sage is speaking. */
  coachSpeechDone(id: string): void {
    if (this.coachSaying !== id) return;
    this.coachSaying = null;
    clearTimeout(this.coachTimer);
    this.coachTimer = undefined;
    if (this.speaking === null) this.voice.setListening(true);
  }

  dispatch(input: Input): void {
    if (this.routing && this.overtakes(input)) this.settleRoute(null);
    if (input.type === "heard" && this.coachWordHeard(input.heard)) { this.refresh(); return; }
    if (input.type === "heard" && this.coachYesHeard(input.heard)) { this.refresh(); return; }
    if (input.type === "heard" && input.heard.wake && !input.heard.stop) {
      const spokenProvider = SPOKEN_PROVIDER.exec(norm(input.heard.command));
      if (spokenProvider) { this.switchProvider(spokenProvider[1]!.toLowerCase() as "claude" | "codex"); this.refresh(); return; }
      const grant = this.opts.self?.setGrant ? spokenGrant(input.heard.command, abilities(this.ownedNow)) : null;
      if (grant) { this.setGrant(grant.key, grant.on, true); this.refresh(); return; }
      const coachOn = this.opts.coach?.switches ? spokenCoach(input.heard.command) : null;
      if (coachOn !== null) { this.setCoachActif(coachOn); this.refresh(); return; }
    }
    if (input.type === "heard" && !input.heard.wake && this.state.phase === "menu") { // « désactive … » sets, never toggles
      const grant = this.opts.self?.setGrant ? spokenGrant(input.heard.text, abilities(this.ownedNow)) : null;
      if (grant) { this.setGrant(grant.key, grant.on, false); this.refresh(); return; }
      const coachOn = this.opts.coach?.switches ? spokenCoach(input.heard.text) : null;
      if (coachOn !== null) { this.coachSwitch("coachActif", coachOn); this.refresh(); return; } // in the menu: the node shows it
      const said = this.state.menu?.page === "coach" && this.opts.coach?.switches ? coachPageSpoken(input.heard.text) : null;
      if (said) { this.coachSwitch(said.key, said.on); this.refresh(); return; }
    }
    if (input.type === "heard" && !input.heard.wake && this.state.phase === "menu" && this.state.menu?.page === "main") {
      const style = this.opts.self?.setAffichage ? spokenStyle(norm(input.heard.text)) : null; // « affichage cinéma » names one, « affichage » goes to the next
      if (style) { this.setDisplay(style); this.refresh(); return; }
      const spokenProvider = SPOKEN_PROVIDER.exec(norm(input.heard.text));
      if (spokenProvider) { this.switchProvider(spokenProvider[1]!.toLowerCase() as "claude" | "codex"); this.refresh(); return; }
    }
    // a held or hidden question must find the task on screen when the video ends: no menu over it meanwhile
    if (this.hidden && ((input.type === "heard" && input.heard.wake && !input.heard.mode) || input.type === "hotkey"
      || input.type === "escape" || input.type === "run" || input.type === "menuOpen")) this.dropHidden();
    if (input.type === "menuOpen" && this.silent && this.attempt) {
      this.write("menu-video", { jp: "告。", fr: t("orchestrator.menu.video") });
      return;
    }
    if (input.type === "menuOpen" && this.held.length) return;
    const previous = this.state;
    const before = previous.phase;
    if (input.type === "heard" && this.suggestionsData) {
      const h = input.heard, now = this.now();
      let d = this.suggestionsData;
      if (h.wake && h.command && this.lastHeard && now - this.lastHeard.at <= 10_000) {
        const v = variantFrom(this.lastHeard.text, h.command);
        if (v) d = observe(d, { variante: v }, new Date(now));
      }
      if ((before === "reflexion" || before === "travail") && now - this.taskStartedAt < 2000
        && input.heard.wake && !input.heard.mode && (input.heard.command.trim() || input.heard.stop)
        && this.attempt?.e.workdir === undefined) d = observe(d, { coupure: true }, new Date(now));
      if (d !== this.suggestionsData) this.saveSuggestions(d);
      this.lastHeard = h.wake ? null : { text: h.text, at: now };
    }
    this.inputType = input.type;
    if (!this.routing) this.growth.input(input); // the request being routed is counted as it was made
    const { state, effects } = reduce(this.state, input, { shortcuts: this.shortcuts, phrases: this.growthData ? phrasesOf(this.growthData) : undefined,
      abilities: menuAbilities(abilities(this.ownedNow), { voice: this.voiceFeelOwned, grants: !!this.opts.self?.setGrant }), muet: this.output.manual, aide: this.aide, updateRestarts: this.opts.updateRestarts,
      ...(this.state.menu?.page === "projets" && this.rituals ? { projects: this.rituals.projectNames() } : {}) });
    this.state = state;
    if (input.type === "heard" && input.heard.wake && input.heard.stop && before === "annonce"
      && previous.celebration?.kind !== "evolution") this.cutSpeech(false);
    if (state.phase === "menu" && before !== "menu") this.growth.bump("menu");
    if (input.type === "listenTimeout" && before === "ecoute") this.growth.bump("repetitions");
    if (before === "annonce" && state.phase === "veille") this.announceEnded = true;
    if (input.type === "heard" && this.opts.onHeardLog) {
      const h = input.heard;
      // dictated tasks, a city or topics never reach the debug log: only the kind of the phrase
      const ritual = effects.find((x): x is Extract<Effect, { type: "ritual" }> => x.type === "ritual")?.command;
      const masked = ritual && PRIVATE_RITUALS.has(ritual.kind) && !(ritual.kind === "tacheFaite" && ritual.texte === null) ? `[ritual:${ritual.kind}]` : null;
      this.opts.onHeardLog({ at: this.now(), text: masked ?? h.text, understood: masked ?? understood(h), outcome: heardOutcome(h, previous, state, effects) });
    }
    // A new conversation (listening or a new request) must not show the previous answer's subtitle.
    if (state.phase !== before && (state.phase === "ecoute" || state.phase === "reflexion")) {
      this.subtitle = null;
      this.continued = false;
    }
    for (const e of effects) this.run(e);
    this.settleLearnGoal();
    this.settleLearnRead();
    this.settleRoutines();
    // the one place where listening starts (wake word or hotkey): the greeting by name, when allowed
    if (state.phase === "ecoute" && before !== "ecoute" && (input.type === "heard" || input.type === "hotkey")) this.greet();
    // the ring menu closes by itself after a while without an answer
    clearTimeout(this.menuTimer);
    if (this.state.phase === "menu") {
      this.menuTimer = setTimeout(() => this.dispatch({ type: "menuClose" }), this.opts.menuTimeoutMs ?? 20_000);
    }
    this.refresh();
    if (this.state.phase !== before) this.opts.onPhase?.(this.state.phase);
    if (this.state.phase === "veille" && this.reloadPending && !this.pendingRuns.length && !this.improving) {
      this.reloadPending = false;
      this.opts.onReload?.();
      return;
    }
    this.drainHeld();
    this.notifyGate();
    this.syncNotes();
    if (this.state.phase === "veille") this.flushAnnouncements();
    if (this.state.phase === "veille" && before !== "veille") safely(() => this.rituals?.resume()); // a ritual held by a task or a phrase
    else if (!this.silent && this.announcements.length && panelPinned(this.state)) this.dispatch({ type: "escape" }); // a skill or a warning takes over the panel
  }

  /** Called by the screen when a phrase finished playing (or its subtitle time elapsed). */
  speechDone(id: string): void {
    if (this.speaking === id) this.speaking = null;
    // an older phrase ending must not reopen the mic, nor a Sage phrase while a coach phrase plays
    if (id === this.lastSayId && !this.coachSaying) this.voice.setListening(true);
    const wait = this.hold?.id === id ? this.hold.until - this.now() : 0;
    if (wait > 0) { // the herald plays to its end even when the line is shorter; « stop » still ends the announcement at once
      setTimeout(() => this.dispatch({ type: "speechEnded", id }), wait); // late, it only ends this very announcement (announceId)
      return;
    }
    this.dispatch({ type: "speechEnded", id });
  }

  /** Monotonic cancellation token, separate from whether an offer or sequence is active. */
  private evolutionRun = 0;
  private evolutionActive = false;
  private evolutionTimer: ReturnType<typeof setTimeout> | undefined;

  private sleep(ms: number, run: number): Promise<boolean> {
    return new Promise((r) => setTimeout(() => r(this.evolutionActive && this.evolutionRun === run), ms * (this.opts.stepScale ?? 1)));
  }

  /** The 告 Notice card, then the Sage offers the evolution himself (spec 4b §4.1). */
  private async offerEvolution(): Promise<void> {
    const run = ++this.evolutionRun;
    this.evolutionActive = true;
    this.dispatch({ type: "evolutionStep", step: "notice", line: NOTICE_STEP.line, voice: "sage", last: false });
    if (!(await this.sleep(NOTICE_STEP.ms, run))) return;
    if (this.state.phase !== "annonce" || this.state.celebration?.kind !== "evolution") { // a command took over: offered again later
      this.evolutionActive = false;
      return;
    }
    if (this.silent) { // a video came in front: the offer waits for a later rest
      this.evolutionActive = false;
      this.dispatch({ type: "escape" });
      return;
    }
    this.dispatch({ type: "evolutionAsk" });
    this.armQuestionTimer("evolution");
  }

  /** A suggestion or the evolution offer left unanswered is put off after its delay (a full delay again after a video). */
  private armQuestionTimer(id: string): void {
    if (id === "evolution") {
      clearTimeout(this.evolutionTimer);
      this.evolutionTimer = setTimeout(() => {
        if (this.state.phase === "confirmation" && this.state.confirms[0]?.id === "evolution") this.dispatch({ type: "click", id: "evolution", ok: false });
      }, this.opts.evolutionQuestionMs ?? 30_000);
    } else if (id.startsWith("sugg:")) {
      clearTimeout(this.suggestTimer);
      this.suggestTimer = setTimeout(() => this.dismissSuggestion(id), this.opts.suggestTimeoutMs ?? 30_000);
    } else if (id.startsWith("habit:")) { // left unanswered: closed, asked again another day
      clearTimeout(this.habitTimer);
      this.habitTimer = setTimeout(() => {
        if (this.state.phase === "confirmation" && this.state.confirms[0]?.id === id) this.dispatch({ type: "escape" });
      }, this.opts.suggestTimeoutMs ?? 30_000);
    }
  }

  private answerEvolution(ok: boolean): void {
    clearTimeout(this.evolutionTimer);
    if (!this.growthData) return;
    const now = new Date(this.now()).toISOString();
    if (!ok) {
      this.evolutionActive = false;
      this.growthData = postponeEvolution(this.growthData, now);
      this.save(this.growthData);
      this.reply(EVOLUTION_POSTPONED);
      return;
    }
    const evolved = evolve(this.growthData, now);
    this.growthData = evolved; // saved at « oui »: a crash keeps the evolution
    this.save(evolved);
    const g = this.opts.growth;
    if (g) safely(() => this.growth.apply(settleNow(evolved, g.objectif, now))); // Ultimes and the Origine waited for Raphael (spec §3)
    this.note({ type: "evolution", texte: "智慧之王 · Raphael" });
    this.evolutionActive = true;
    void this.playEvolution(this.evolutionRun);
  }

  private async playEvolution(run: number): Promise<void> {
    const steps = this.opts.animations === "reduit" ? REDUCED_STEPS : EVOLUTION_STEPS;
    for (let i = 0; i < steps.length; i++) {
      if (!this.evolutionActive || this.evolutionRun !== run) return;
      const s = steps[i];
      const last = i === steps.length - 1;
      if (last) this.reveal();
      if (!s.line) this.subtitle = null; // a silent step shows no old line
      this.dispatch({ type: "evolutionStep", step: s.name, line: s.line, voice: s.voice, last });
      if (last) { this.evolutionActive = false; return; }
      if (!(await this.sleep(s.ms, run))) return;
    }
  }

  private skipEvolution(): void {
    ++this.evolutionRun; // cancels the running timers
    const final = EVOLUTION_STEPS.at(-1)!;
    this.reveal();
    this.dispatch({ type: "evolutionStep", step: final.name, line: final.line, voice: final.voice, last: true });
    this.evolutionActive = false;
  }

  /** The gold theme appears with the emblem. */
  private reveal(): void {
    if (this.evolutionShown) return;
    this.evolutionShown = true;
    this.opts.onEvolved?.();
  }

  /** End of a task (its last attempt, or a stop between attempts): conversation, growth, journal, suggestions. */
  private finishTask(a: NonNullable<Orchestrator["attempt"]>, event: TaskOutcome): void {
    const e = a.e;
    const mine = e.workdir === undefined; // an improvement of the Sage's own code is not one of the user's tasks
    if (!mine) {
      this.growth.endTask();
      // no conversation to continue, no points, no journal entry: only its own result
    } else if (e.routine) {
      // a routine started fresh and is not the user's conversation: the one the user may continue is left as it was
    } else if (event.type === "done" || event.type === "stopped") {
      this.conversation = a.sessionId ? { sessionId: a.sessionId, previous: e.command, at: this.now(), provider: a.provider } : null;
    } else {
      this.conversation = null; // a broken session is not resumed
    }
    const g = this.opts.growth;
    const success = event.type === "done" && event.summary.status === "success";
    const issue = success ? "reussie" : event.type === "stopped" ? "arretee" : "echouee";
    if (mine && this.growthData && g) {
      this.growth.finishTask({ event, success, mode: (event.type === "done" ? event.mode : a.mode ?? this.state.mode) ?? null,
        command: e.command, files: this.taskFiles, projet: this.opts.memory?.projectDir, attempts: a.n, netRetries: a.netRetries,
        longue: a.longue, testsFailed: a.testsFailed, firstFailure: a.firstFailure });
      if (event.type === "done") safely(() => this.learn(event.summary));
    }
    if (mine && a.aide === "apprendre" && event.type === "done" && event.summary.notions?.length) {
      const notions = event.summary.notions;
      safely(() => this.saveProgression(recordNotions(this.progressionData ?? EMPTY_PROGRESSION, notions, new Date(this.now()))));
    }
    if (mine) safely(() => this.live(e.command, issue, a.n, a.acceptAll, this.taskStartedAt));
    const suite = event.type === "done" ? nextStepOffer(event.summary, abilities(this.ownedNow), mine) : null;
    if (suite && this.suggestionsData) {
      const r = requestSuggestion(this.suggestionsData, { cle: `suite:${norm(suite)}`, famille: "projet", titre: t("afterTask.offer", { suite }),
        detail: e.command, action: { type: "suite", commande: suite } }, new Date(this.now()));
      this.saveSuggestions(r.data);
      this.offerId = r.id;
    }
    const cause = this.causeRuns.get(e.command);
    if (cause && this.suggestionsData) {
      this.causeRuns.delete(e.command);
      this.saveSuggestions(setEtat(this.suggestionsData, cause, "faite", new Date(this.now())));
    }
    if (e.workdir && this.improving?.dir === e.workdir) {
      const ok = event.type === "done" && event.summary.status === "success";
      void this.finishImprovement(ok, event.type === "done" ? event.summary.fr : "", !ok && (event.type === "stopped" || (a.refused && event.type === "done")));
    } else {
      safely(() => this.detectAll());
    }
    this.task = null;
    this.attempt = null;
    this.dropQuestions();
  }

  /** An attempt is over, or another one takes its place: its questions are refused and never shown. */
  private dropQuestions(): void {
    this.held = [];
    this.confirmEvents.clear();
    for (const resolve of this.pending.values()) resolve(false);
    this.pending.clear();
  }

  /** Runs one attempt of the current task; the end of the last attempt closes the task. */
  private launch(prompt: string, context: ConversationContext | undefined, extra?: RunExtra): void {
    const a = this.attempt!;
    const e = a.e;
    this.dropQuestions(); // an older task the menu left behind may still have some, numbered like the new ones
    let ended = false; // this attempt already ended (finished or waiting for its retry): its handle is not kept
    const confirmer: Confirmer = (req) => {
      if (this.attempt !== a || ended || a.stopped) return Promise.resolve(false); // never in place of the current attempt's question
      if (!this.ui.canConfirm && !this.voice.online) return Promise.resolve(false);
      return new Promise<Answer>((resolve) => this.pending.set(req.id, resolve));
    };
    const projet = this.opts.memory?.projectDir;
    const mine = e.workdir === undefined && projet !== undefined && this.growthData ? this.growthData : null; // never for an improvement
    const notes = mine && projet !== undefined ? targetedMemory(mine, projet, e.command) : [];
    const work = this.opts.work?.data();
    const languages = mine && work && projet !== undefined ? languageMemory(mine, work, projet, e.command, new Date(this.now())) : [];
    const checks = mine && projet !== undefined ? [...new Set([...reminders(mine, projet), ...(work ? codeReminders(mine, work, projet, new Date(this.now())) : [])])].slice(0,3) : [];
    const skills = { ...(languages.length ? { langages: languages } : {}), ...(notes.length ? { competences: notes } : {}), ...(checks.length ? { verifications: checks } : {}) };
    // read at each attempt from the settings now and the skills owned now: a switch turned off or a skill lost counts at once
    let saved: Grants | undefined;
    safely(() => { saved = this.opts.self?.grants?.(); });
    const grants = e.workdir === undefined ? taskGrants(saved, abilities(this.ownedNow)) : undefined;
    const handle = (came: BrainEvent): void => {
      if (this.attempt !== a || ended || (a.stopped && came.type === "confirm")) return; // a stopped task's late events
      const raw: BrainEvent = a.stopped && isEnd(came) ? { type: "stopped" } : came;
      const can = abilities(this.ownedNow);
      const event: BrainEvent = raw.type === "done" ? { ...raw, summary: withReview(raw.summary, can) } : raw;
      const step = event.type === "tool" ? stepText(can, event.step) : null;
      if (step) this.subtitle = { jp: "", fr: step };
      if (event.type === "confirm") this.confirmEvents.set(event.id, event);
      if (event.type === "confirmed" && event.ok && this.confirmEvents.get(event.id)?.kind === "continue") a.longTaskAnchorAt = this.now();
      if (event.type === "session" && event.sessionId) a.sessionId = event.sessionId;
      if (event.type === "mode") a.mode = event.mode;
      if (event.type === "confirm") this.confirmReasons.set(event.id, event.reason);
      if (event.type === "confirmed" && !event.ok) a.refused = true;
      if (event.type === "tool" && event.file) this.taskFiles.push(event.file);
      if (event.type === "tool") this.growth.tool({ tool: event.tool, detail: event.detail, ...(event.target ? { target: event.target } : {}) });
      if (event.type === "tool" && e.workdir === undefined) { const site = toolSite(event); if (site) this.observeSites([site]); }
      if (event.type === "confirm" && event.kind === "continue") a.longue = true;
      if (event.type === "done" || event.type === "failed") {
        const network = { allowed: e.workdir !== undefined ? 0 : this.bonus.reprisesReseau, used: a.netRetries };
        const reason = retryReason(event, { attempt: a.n, refused: a.refused, improvement: e.workdir !== undefined, sessionId: a.sessionId,
          max: a.max, network });
        a.coupure = reason !== null && event.type === "failed" && event.retryable !== true; // retried thanks to a skill
        if (a.coupure) a.netRetries++;
        if (reason !== null) {
          a.firstFailure ??= reason;
          if (/\btests?\b|vitest|jest|pytest/i.test(reason)) a.testsFailed = true;
        }
        if (reason !== null) this.dispatch({ type: "attemptFailed", attempt: a.n + 1, max: a.max });
        if (reason !== null && this.state.retry) { // otherwise (not accepted now) the task ends normally below
          ended = true;
          a.reason = reason;
          this.task = null;
          this.dropQuestions();
          const sayId = this.state.retry.sayId;
          if (sayId) setTimeout(() => { // the end of the line may never come (a replaced phrase): start anyway
            if (this.state.retry?.stage === "failed" && this.state.retry.sayId === sayId) this.dispatch({ type: "speechEnded", id: sayId });
          }, this.opts.retryFallbackMs ?? 8000);
          return;
        }
      }
      if (event.type === "done" || event.type === "failed" || event.type === "stopped") {
        ended = true;
        this.finishTask(a, event);
      }
      // Lien de confiance (trust.ts asksUsualTask)
      if (event.type === "confirm" && asksUsualTask(event, a, this.state.confirms.some((c) => c.kind === "confiance"))) {
        a.usual = "asked";
        this.dispatch({ type: "usualTask", id: `trust:${event.id}` });
      }
      this.dispatch({ type: "brain", event });
    };
    this.handleEvent = handle;
    const task = this.brain.run(prompt, confirmer, (event) => {
      if (this.attempt !== a) return;
      if (isEnd(event)) this.held = this.held.filter((x) => x.type !== "confirm"); // its questions end with it
      // during a video, from the first question or failure on, everything waits in order for its end
      if (!a.stopped && (this.held.length || (this.silent && (event.type === "confirm" || event.type === "failed")))) {
        this.held.push(event);
        this.drainHeld(); // a menu kept them waiting for a question that an end has just taken away
        this.notifyGate();
        return;
      }
      handle(event);
    }, this.growthData?.preferences.map((p) => p.texte) ?? [], context,
    this.memoryData && this.opts.memory
      ? { ...memoryContext(this.memoryData, this.opts.memory.projectDir, new Date(this.now())), ton: toneLine(this.stage), ...skills }
      : { ton: toneLine(this.stage), ...skills }, e.workdir,
    { ...extra, aide: a.aide, pause: this.gate, ...(a.provider !== undefined ? { provider: a.provider } : {}),
      ...(a.intent !== undefined ? { intent: a.intent } : {}), ...(a.aptitudes ? { aptitudes: a.aptitudes } : {}), ...(grants ? { grants } : {}) });
    if (!ended) this.task = task; // a runner that ended before returning (synchronous) leaves no stale task
  }

  /** Starts a request with the router's decision; null or « main »: the provider read when it was asked. */
  private startTask(e: Extract<Effect, { type: "startTask" }>, heard: boolean, provider: ProviderId | undefined,
    context: ConversationContext | undefined, decision: RouteDecision | null): void {
    const local = decision?.target === "local" ? decision : null;
    // a routine was dictated once, not asked now: no habit, no site, never a heard phrase
    const habit = e.workdir || e.routine ? null : habitOfCommand(e.command);
    if (habit) this.observe(habit);
    if (!e.workdir && !e.routine) this.observeSites(sitesIn(e.command));
    this.taskFiles = [];
    this.growth.startTask(!e.workdir, heard, context !== undefined);
    const startedAt = this.now();
    this.taskStartedAt = startedAt;
    this.taskStarts = recentStarts(this.taskStarts, startedAt);
    this.offerId = null; // a new request: an earlier offer is stale
    const aptitudes = e.workdir ? undefined
      : taskAptitudes(abilities(this.ownedNow), this.taskStarts, this.suggestionsData?.observations.coupures ?? [], new Date(this.now()));
    this.attempt = { e, n: 1, mode: null, sessionId: context?.sessionId ?? null, refused: false, acceptAll: false, reason: "",
      max: e.workdir ? MAX_ATTEMPTS : this.bonus.tentatives, netRetries: 0, coupure: false,
      longue: false, testsFailed: false, firstFailure: null, longTaskAnchorAt: startedAt, aide: e.workdir ? "direct" : this.aide,
      ...(local ? { provider: "local" as const, intent: local.intent } : provider !== undefined ? { provider } : {}), ...(aptitudes ? { aptitudes } : {}),
      ...(!e.workdir && offersUsualTask(this.journalData, e.command, new Date(this.now()), abilities(this.ownedNow)) ? { usual: "due" as const } : {}) };
    this.launch(e.prompt ?? e.command, context, e.mode ? { ...this.factors(e), mode: e.mode } : this.factors(e)); // a routine's mode
  }

  /**
   * An input that takes the screen from a request still being routed, or an order to the Sage himself: the request starts
   * first, with the main provider, and everything goes on as without a router. A stop is not one (see `stopTask`).
   */
  private overtakes(input: Input): boolean {
    if (input.type === "heard" && input.heard.wake) return !input.heard.stop;
    return reduce(this.state, input).state !== this.state;
  }

  /**
   * Asks the router, then starts the request once: with its answer, or without one after ROUTE_WAIT_MS. An older task the
   * menu left behind is let go now, as when the new task starts: its late events and questions are not for this request.
   */
  private askRoute(command: string, start: (decision: RouteDecision | null) => void): void {
    this.task = null;
    this.attempt = null;
    this.dropQuestions();
    this.growth.endTask();
    const routing = { start, timer: setTimeout(() => settle(null), ROUTE_WAIT_MS) };
    const settle = (decision: RouteDecision | null) => { if (this.routing === routing) this.settleRoute(decision); }; // a late answer is dropped
    this.routing = routing;
    let answer: Promise<RouteDecision | null>;
    try {
      answer = this.brain.route!(command);
    } catch {
      settle(null);
      return;
    }
    void answer.catch(() => null).then(settle);
  }

  private settleRoute(decision: RouteDecision | null): void {
    const routing = this.routing;
    if (!routing) return;
    this.dropRoute();
    routing.start(decision);
  }

  private dropRoute(): void {
    clearTimeout(this.routing?.timer);
    this.routing = null;
  }

  private run(e: Effect): void {
    switch (e.type) {
      case "startTask": {
        this.cancelNarration();
        // a heard phrase only, after shortcuts, routines and rituals (the reducer's order): never a suggestion or a question
        if (this.inputType === "heard" && !e.routine && e.workdir === undefined && e.prompt === undefined
          && (this.learnGoal(e.command) || this.learnCommand(e.command))) return;
        // an improvement edits the Sage's own code: always Claude (Codex is read-only)
        const provider = e.workdir !== undefined && this.brain.provider ? "claude" : this.brain.provider?.();
        const c = e.workdir || e.routine ? null : this.conversation; // an improvement or a routine never resumes a conversation
        const context = c && c.provider === provider // a session of another provider is never resumed (Claude ≠ Codex)
          && this.now() - c.at <= CONVERSATION_MS * this.bonus.conversation ? { sessionId: c.sessionId, previous: c.previous } : undefined;
        this.continued = context !== undefined;
        const heard = this.inputType === "heard" && !e.routine;
        const start = (decision: RouteDecision | null) => this.startTask(e, heard, provider, context, decision);
        // a fresh request the user just said or typed; one that continues a conversation needs its context. No heard request
        // carries a workdir, a prompt or a mode today: checked all the same, the router reads only the phrase
        if (this.brain.route && heard && e.workdir === undefined && e.prompt === undefined && e.mode === undefined && context === undefined) {
          this.askRoute(e.command, start);
        } else start(null);
        return;
      }
      case "retryTask": {
        const a = this.attempt;
        if (!a) return;
        if (!a.sessionId) {
          this.finishTask(a, { type: "stopped" });
          this.dispatch({ type: "brain", event: { type: "stopped" } });
          return;
        }
        a.n = e.attempt;
        a.refused = false;
        this.launch(a.coupure ? networkRetryPrompt(a.n, a.max) : retryPrompt(a.reason, a.n, a.max), { sessionId: a.sessionId, previous: a.e.command },
          { mode: a.mode ?? undefined, acceptAll: a.acceptAll, longTaskElapsedMs: Math.max(0, this.now() - a.longTaskAnchorAt), ...this.factors(a.e) });
        return;
      }
      case "stopTask":
        if (this.routing) { // Escape / « stop » before any task: nothing ran, the request ends here
          this.dropRoute();
          this.dispatch({ type: "brain", event: { type: "stopped" } });
          return;
        }
        if (!this.task && this.state.confirms[0]?.id === "evolution") { // Escape / « stop » on the offer: postponed
          this.dispatch({ type: "click", id: "evolution", ok: false });
          return;
        }
        if (!this.task && this.attempt && this.state.retry) { // Escape / « stop » between two attempts
          this.finishTask(this.attempt, { type: "stopped" }); // the attempt that failed was the last one
          this.dispatch({ type: "brain", event: { type: "stopped" } });
          return;
        }
        if (this.task) {
          if (this.attempt) this.attempt.stopped = true;
          const held = this.held;
          this.held = [];
          for (const event of held) this.handleEvent?.(event); // never its questions; an end held is its end, no « stopped » will come
          this.task?.stop();
        } else if (this.narration) { // Escape / "stop" while narrating
          this.cancelNarration();
          this.reply(NARRATION_CANCELLED);
        } else if (this.siteLookup) { // Escape / "stop" while looking a site up
          this.siteLookup = 0;
          this.reply(SITE_NOT_ADDED);
        } else if (this.state.phase === "confirmation"
          && (this.state.confirms[0]?.id.startsWith("site:") || this.state.confirms[0]?.id.startsWith("sugg:"))) {
          const id = this.state.confirms[0].id;
          if (id.startsWith("sugg:")) this.dismissSuggestion(id);
          else this.dispatch({ type: "click", id, ok: false });
        }
        return;
      case "skipEvolution":
        this.skipEvolution();
        return;
      case "setMode":
        this.applyMode(e.mode);
        return;
      case "withdrawEvolution": // a command took over the offer: offered again at the next rest, not postponed
        clearTimeout(this.evolutionTimer);
        this.evolutionActive = false;
        return;
      case "answer": {
        if (e.id === "evolution") {
          this.answerEvolution(e.ok);
          return;
        }
        if (e.id.startsWith("habit:")) {
          clearTimeout(this.habitTimer);
          const q = e.id.slice(6);
          if (q === "learn-goal") {
            const g = this.learnGoalAsk;
            this.learnGoalAsk = null;
            if (!g) return;
            if (e.ok) {
              safely(() => this.learnRunner?.acceptGoal(g.objectif));
              this.reply({ jp: "了。", fr: t("orchestrator.understood") });
            } else this.startRun({ command: g.command }); // not a goal: the request Claude would have had
            return;
          }
          if (q === "learn-read") {
            this.learnReadLine = null;
            safely(() => this.learnRunner?.answerRead(e.all ? "tout" : e.ok ? "oui" : "non"));
            this.reply({ jp: "了。", fr: t("orchestrator.understood") });
            return;
          }
          if (q === "routine-save" || q === "routine-exec") {
            safely(() => this.rituals?.answerRoutine(q, e.ok));
            return;
          }
          if (q === "learn-review") {
            this.learnRunner?.answerReview(e.ok);
            this.learnReviewLine = null;
            this.reply({ jp: "了。", fr: t("orchestrator.understood") });
          } else if (this.rituals && HABIT_QUESTIONS.includes(q)) this.rituals.answer(q as HabitQuestion, e.ok);
          else this.reply({ jp: "了。", fr: t("orchestrator.understood") });
          return;
        }
        if (e.id.startsWith("sugg:")) {
          const id = e.id.slice(5);
          clearTimeout(this.suggestTimer);
          if (this.dismissed.delete(e.id)) this.reply({ jp: "了。", fr: t("orchestrator.later") });
          else if (e.ok) this.acceptSuggestion(id);
          else {
            this.refuseSuggestion(id);
            this.reply({ jp: "了。", fr: t("orchestrator.understood") });
          }
          return;
        }
        const site = this.pendingSites.get(e.id);
        if (site) {
          this.pendingSites.delete(e.id);
          if (e.ok && this.growthData && this.opts.growth) {
            this.growth.apply(addShortcut(this.growthData, site.name, site.url, this.opts.growth.objectif, new Date().toISOString()));
            this.reply(siteAddedLine(site.name));
          } else {
            this.reply(SITE_NOT_ADDED);
          }
          return;
        }
        if (e.id.startsWith("trust:")) { // the usual-task question: « oui » came as « tout accepter » for the questions behind it
          const a = this.attempt;
          if (a) a.usual = "answered";
          if (a && e.all && !a.acceptAll && a.e.workdir === undefined) {
            this.growth.bump("toutAccepter");
            a.acceptAll = true;
          }
          return;
        }
        const resolve = this.pending.get(e.id);
        const mine = this.attempt?.e.workdir === undefined; // an improvement's confirmations are not the user's habits
        if (resolve && mine && e.all && this.attempt && !this.attempt.acceptAll) this.growth.bump("toutAccepter"); // once per task
        if (resolve && mine && !e.ok && !e.all) this.growth.bump("refus");
        if (resolve && e.all && this.attempt) this.attempt.acceptAll = true;
        this.pending.delete(e.id);
        const reason = this.confirmReasons.get(e.id);
        this.confirmReasons.delete(e.id);
        if (resolve && mine && this.suggestionsData && reason === "modification de fichier") {
          this.saveSuggestions(observe(this.suggestionsData, { confirmation: e.ok }, new Date(this.now())));
        }
        const g = this.opts.growth;
        const data = this.growthData;
        if (resolve && mine && data && g) {
          safely(() => this.growth.apply(record(data, { type: "confirmation" }, g.objectif, new Date().toISOString())));
        }
        resolve?.(e.all ? "all" : e.ok);
        return;
      }
      case "ritual": { // tasks and ritual preferences; an unknown « X est fait » becomes an ordinary request
        if (e.command.kind === "pasFinie" && this.learnRunner) { // D15: a step struck after the latest task comes back first
          const r = this.learnRunner;
          let line: Line | null = null;
          safely(() => { line = r.undoLastStep(this.lastTaskStrike()); });
          if (line) { this.reply(line); return; }
        }
        const command = this.state.command;
        const toClaude = () => {
          if (!this.task && !this.routing && this.state.phase === "reflexion" && this.state.command === command) this.run({ type: "startTask", command });
        };
        if (!this.rituals) return toClaude();
        // a failure never leaves the Sage thinking: still in « reflexion » on this phrase, it goes to Claude (otherwise it was answered)
        void this.rituals.command(e.command).then((handled) => { if (!handled) toClaude(); }, toClaude);
        return;
      }
      case "listenTimer":
        clearTimeout(this.listenTimer);
        if (e.on) this.listenTimer = setTimeout(() => this.dispatch({ type: "listenTimeout" }), this.opts.listenTimeoutMs);
        return;
      case "say":
        void this.say(e.id, { jp: e.jp, fr: e.fr }, e.voice);
        return;
      case "open":
        this.opts.open?.(e.target);
        this.observe(habitOfTarget(e.target));
        this.growth.bump("raccourcisOuverts");
        return;
      case "growth":
        this.growthCommand(e.command);
        return;
      case "menuAction":
        if (e.action === "fournisseur") this.switchProvider();
        else if (e.action === "memoire") this.opts.openMemoire?.();
        else if (e.action === "amelioration") this.opts.openImprovements?.();
        else if (e.action === "intro") this.opts.openOnboarding?.();
        else if (e.action === "export") this.opts.openExport?.();
        else if (e.action === "lecture") { // revokes « Oui pour tout » for the current project
          let line: Line | null = null;
          safely(() => { line = this.learnRunner?.stopReadingAll() ?? null; });
          this.reply(line ?? { jp: "了。", fr: t("orchestrator.understood") });
        }
        else if (e.action === "majour") {
          if (this.opts.onUpdateRequested) this.opts.onUpdateRequested();
          else this.reply(RELOAD);
        } else if (e.action === "theme" && this.opts.self?.setTheme) {
          const self = this.opts.self;
          const current = checkTheme(self.theme?.().theme, this.ownedNow) ?? DEFAULT_THEME; // a locked saved value counts as « défaut »
          const next = nextTheme(current, this.ownedNow);
          safely(() => self.setTheme!(next));
          if (next === DEFAULT_THEME) safely(() => self.setThemeAuto?.(false));
          this.opts.onSettingsChanged?.();
          this.reply({ jp: "了。テーマを変更しました。", fr: t("orchestrator.themeChanged", { theme: THEME_LABELS[next] }) });
        } else if (e.action === "affichage" && this.opts.self?.setAffichage) {
          this.setDisplay(nextAffichage(this.opts.self.affichage?.() ?? "discret"));
        } else if ((e.action === "vitesse" || e.action === "intonation") && this.voiceFeelOwned) {
          const self = this.opts.self!;
          const feel = self.voiceFeel?.() ?? DEFAULT_FEEL;
          const next = e.action === "vitesse"
            ? { speed: nextFeel(SPEED_CHOICES, feel.speed) } : { intonation: nextFeel(INTONATION_CHOICES, feel.intonation) };
          safely(() => self.setVoiceFeel!(next)); // no announcement: the node shows the new value and the next phrase uses it
          this.opts.onSettingsChanged?.();
        } else if (e.action === "langue" && this.opts.self?.setLanguage) {
          safely(() => this.opts.self!.setLanguage!(e.language));
          this.opts.onSettingsChanged?.();
        } else if (e.action === "agents" && this.opts.agents) {
          const agents = this.opts.agents;
          safely(() => agents.act(e.key));
          this.refresh();
        } else if (e.action === "grant") {
          let now: Grants | undefined;
          safely(() => { now = this.opts.self?.grants?.(); });
          this.setGrant(e.grant, now?.[e.grant] !== true, false);
        } else if (e.action === "coach") {
          this.coachSwitch(e.key);
        } else if (e.action === "projet") {
          const index = e.index;
          safely(() => this.rituals?.pickProject(index));
        } else if (e.action === "confirmation" && e.value && this.opts.self) {
          const value = e.value;
          safely(() => this.opts.self!.setConfirmation(value));
          this.opts.onSettingsChanged?.();
          this.reply({ jp: "了。確認方法を変更しました。", fr: t("orchestrator.confirmationChanged", { mode: CONFIRMATION_LABELS[value] }) });
        }
        return;
    }
  }

  /** « Je t'écoute, <nom>. » as a subtitle, and spoken in Japanese when the user gave a katakana reading. Never throws, never logs. */
  private greet(): void {
    const get = this.opts.nameCall;
    if (!get) return;
    const t = this.now();
    if (this.lastGreetAt !== null && t - this.lastGreetAt < NAME_CALL_GAP_MS) return;
    let line: ReturnType<typeof wakeLine> = null;
    try {
      line = wakeLine(get(), this.ownedNow);
    } catch {
      return;
    }
    if (!line) return;
    this.lastGreetAt = t;
    const id = `n${++this.greetSeq}`;
    if (line.jp || channelFor(outputOf(this.output), true) !== "voix") {
      void this.say(id, { jp: line.jp ?? "", fr: line.fr });
      return;
    }
    this.subtitle = { jp: "", fr: line.fr }; // no voice: the subtitle alone, the microphone stays open
    this.lastSayId = id;
    this.hold = null;
    this.ui.play(id, null, captionMs(line.fr, this.bonus.sousTitres));
  }

  /** The text just set waits for its voice, but never longer than TEXT_WAIT_MS: after that it is shown alone. */
  private holdText(): void {
    this.dropWait();
    if (!this.voice.online || !this.subtitle) return;
    this.waiting = { text: this.subtitle, since: this.now() };
    this.textTimer = setTimeout(() => this.showText(), TEXT_WAIT_MS);
  }

  private dropWait(): void {
    clearTimeout(this.textTimer);
    this.waiting = null;
  }

  /** Shows the waiting text; when it is already on screen, nothing changes there. */
  private showText(): void {
    if (this.waiting && this.hold) this.hold.until += this.now() - this.waiting.since; // the herald only starts now
    this.dropWait();
    this.refresh();
  }

  private async say(id: string, line: Line, voice?: "world"): Promise<void> {
    this.subtitle = labelled(line);
    this.lastSayId = id;
    const c = this.state.phase === "annonce" ? this.state.celebration : null; // the reducer has already moved to this phrase's phase
    this.hold = c?.kind === "skill" ? { id, until: this.now() + heraldMs(c.rang, this.bonus.annonce) * (this.opts.heraldScale ?? 1) } : null;
    if (channelFor(outputOf(this.output), true) !== "voix") return this.write(id, line);
    this.voice.setListening(false); // the Sage must not hear itself
    this.speaking = id;
    this.speakingLine = line;
    this.holdText();
    const onPart = this.ui.playNext && ((p: SpokenPart) => {
      if (this.speaking === id) this.ui.playNext!(id, p.path, Math.round(p.duration * 1000), p.more); // not once cut or replaced
    });
    const spoken = await this.voice.speak(id, plainWords(line.jp), voice, onPart).catch(() => null);
    if (this.lastSayId !== id) { // a newer phrase is already on screen: this one is over, it never replaces it
      if (this.speaking === id) this.speaking = null;
      this.dispatch({ type: "speechEnded", id });
      return;
    }
    if (this.speaking !== id) return; // cut by a video while it was being synthesized: already ended
    const ms = spoken ? Math.round(spoken.duration * 1000) : captionMs(line.fr, this.bonus.sousTitres);
    this.showText();
    this.ui.play(id, spoken?.path ?? null, ms, spoken?.more);
  }
}

/** Shortcut names compare without case, accents or spaces ("YouTube" = "youtube" = "You Tube"). */
const nameKey = (name: string) => norm(name).replace(/ /g, "");

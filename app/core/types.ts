import type { ModeWord } from "./modeWords.js";
import type { AgentMenuKey } from "./agents.js";
import type { CoachKey, MenuKey, MenuPage } from "./menu.js";
import type { Language, LanguageSetting } from "./i18n.js";
import type { ThemeSetting } from "./themes.js";
import type { Confirmation } from "../brain/settings.js";
import type { EvoStepName } from "./evolutionSteps.js";
import type { BrainEvent, TaskOutcome } from "../brain/events.js";
import type { Grants, Mode } from "../brain/policy.js";
import type { GrowthView } from "./growth.js";
import type { Line } from "./lines.js";
import type { GrowthCommand } from "./memory.js";
import type { Scene } from "./scene.js";
import type { Mood } from "./persona.js";
import type { Affichage, AideCode, Output } from "./outputMode.js";
import type { Motif, Rank } from "./ranks.js";
import type { HabitQuestion } from "./rituals.js";
import type { RitualCommand } from "./ritualWords.js";

/** A phrase heard by the voice service (voice/README.md). */
export interface Heard {
  text: string;
  wake: boolean;
  command: string;
  stop: boolean;
  confirm: "yes" | "no" | "all" | null;
  mode?: ModeWord | null;
}

export type Phase = "veille" | "ecoute" | "reflexion" | "travail" | "confirmation" | "annonce" | "menu";

export interface ToolLine {
  detail: string;
  denied: boolean;
}

export interface PendingConfirm {
  id: string;
  /** "confiance": Lien de confiance's « Tâche habituelle : tout accepter cette fois ? » before a repeated task's first question. */
  kind: "action" | "continue" | "suggestion" | "evolution" | "habitude" | "confiance";
  detail: string;
  reason: string;
  /** « tout accepter » answers it too (an ordinary action of the task). */
  auto?: boolean;
}

/** What an announcement shows besides the subtitle; a skill says its rank and how it was obtained (spec compétences §2). */
export type Celebration =
  | { kind: "skill"; nom: string; rang?: Rank; motif?: Motif; emergente?: boolean; aVenir?: boolean }
  | { kind: "evolution"; step: EvoStepName }
  | { kind: "croissance" };

/** Between two attempts of the same task (spec réessai §3). */
export interface RetryState { attempt: number; max: number; stage: "failed" | "retrying"; sayId: string | null;
  /** actions performed by the earlier attempts (a stop reports them all) */
  actions: number }

export interface SageState {
  phase: Phase;
  command: string;
  mode: Mode | null;
  tools: ToolLine[];
  /** What the work scene draws (spec animations §2). */
  scene: Scene;
  /** confirms[0] is the one on screen; the others wait their turn. */
  confirms: PendingConfirm[];
  outcome: TaskOutcome | null;
  announceId: string | null;
  /** Speech id of the confirmation question on screen, and whether it has been fully spoken. */
  askedId: string | null;
  asked: boolean;
  celebration: Celebration | null;
  warning: string | null;
  speakSeq: number;
  retry: RetryState | null;
  /** The ring menu is open on this page (« Grand Sage, menu »). */
  menu: { page: MenuPage } | null;
}

export type Input =
  | { type: "heard"; heard: Heard }
  | { type: "hotkey" }
  | { type: "escape" }
  | { type: "click"; id: string; ok: boolean; all?: boolean }
  | { type: "brain"; event: BrainEvent }
  | { type: "speechEnded"; id: string }
  | { type: "listenTimeout" }
  | { type: "announce"; line: Line; celebration: Celebration | null }
  | { type: "siteFound"; name: string; url: string }
  | { type: "suggest"; id: string; titre: string }
  | { type: "run"; command: string; prompt?: string; workdir?: string; /** a scheduled routine: never classified */ mode?: Mode; routine?: true }
  | { type: "attemptFailed"; attempt: number; max: number }
  | { type: "evolutionAsk" }
  | { type: "menuOpen" }
  | { type: "menuPick"; key: MenuKey }
  | { type: "menuClose" }
  /** A ritual preference question (spec rituels §5.5), asked from rest after the greeting. */
  | { type: "habit"; question: HabitQuestion }
  /** « Tu veux commencer quel projet ? »: the ring menu opens on the recent projects. */
  | { type: "projectMenu" }
  /** Lien de confiance: a repeated task asks « tout accepter cette fois ? » before its first ordinary question. */
  | { type: "usualTask"; id: string }
  | { type: "evolutionStep"; step: EvoStepName; line: Line | null; voice: "sage" | "world" | null; last: boolean };

export type Effect =
  | { type: "startTask"; command: string; prompt?: string; workdir?: string; mode?: Mode; /** a scheduled routine, not a heard phrase */ routine?: true }
  | { type: "stopTask" }
  | { type: "answer"; id: string; ok: boolean; all?: boolean }
  | { type: "say"; id: string; jp: string; fr: string; voice?: "world" }
  | { type: "listenTimer"; on: boolean }
  | { type: "open"; target: string }
  | { type: "growth"; command: GrowthCommand }
  | { type: "retryTask"; attempt: number }
  | { type: "skipEvolution" }
  | { type: "withdrawEvolution" }
  /** A mode word (« tais-toi », « mode apprendre »…) or the menu: changes how the Sage answers, never the task. */
  | { type: "setMode"; mode: ModeWord }
  | { type: "menuAction"; action: "memoire" | "amelioration" | "intro" | "export" | "majour" | "confirmation" | "theme" | "vitesse" | "intonation" | "lecture" | "fournisseur" | "affichage";
      value?: Confirmation }
  | { type: "menuAction"; action: "langue"; language: LanguageSetting }
  | { type: "menuAction"; action: "agents"; key: AgentMenuKey }
  | { type: "menuAction"; action: "projet"; index: number }
  /** A trust switch of the « Confiance » page (lot C): flips brain.grants[grant]. */
  | { type: "menuAction"; action: "grant"; grant: keyof Grants }
  /** A switch of the « Coach League » page: flips it in settings.json coach, as the tray does. */
  | { type: "menuAction"; action: "coach"; key: CoachKey }
  /** A ritual or task phrase (« ajoute une tâche : … »), handled by the app. */
  | { type: "ritual"; command: RitualCommand };

/** Everything the screen needs. */
export interface View {
  /** Resolved interface language, carried from main to the renderer on every refresh. */
  lang?: Language;
  phase: Phase;
  mode: Mode | null;
  command: string;
  tools: ToolLine[];
  confirm: PendingConfirm | null;
  outcome: TaskOutcome | null;
  subtitle: { jp: string; fr: string } | null;
  warning: string | null;
  voiceOnline: boolean;
  micOnline: boolean;
  celebration: Celebration | null;
  growth: GrowthView | null;
  /** The request continues the previous conversation (續 · suite). */
  continued?: boolean;
  scene?: Scene;
  /** settings.json app.animations; "reduit" draws the scene still. */
  animations?: "complet" | "reduit";
  /** Where the Sage answers now: voice, written only (mute mark on the orb) or silence. */
  output?: Output;
  /** Manual mute remains visible while video silence takes precedence over the output channel. */
  manualMute?: boolean;
  /** settings.json app.aideCode: answer directly or teach (menu « Aide au code »). */
  aide?: AideCode;
  /** settings.json app.affichage: the card beside the orb or a style of the big scene (menu « Affichage »). */
  affichage?: Affichage;
  /** Id of the last phrase said or written: a note with this id is the phrase of this very screen. */
  lineId?: string | null;
  /** Inner state, shown on the orb only (spec conscience §5). */
  mood?: Mood;
  /** Failure of an attempt, then the new attempt (panels in app/ui/panels.ts). */
  retry?: { attempt: number; max: number; stage: "failed" | "retrying" } | null;
  /** The look resolved for now (themes.ts themeFor): drives `#sage[data-theme-skin]`. */
  skin?: ThemeSetting;
  /** The `annonce` bonus (Éveil éclair 0.75): the herald's CSS duration follows it; absent = 1. */
  heraldFactor?: number;
  /** The ring menu: its page and options with their current value (« 64 % », « Automatique »…). */
  /** `sel`: the current choice (a mode, a language); `on`: a switch's state (« Confiance », « Coach League »). */
  menu?: { page: MenuPage; items: Array<{ key: MenuKey; k: string; fr: string; v?: string; sel?: boolean; on?: boolean }> } | null;
}

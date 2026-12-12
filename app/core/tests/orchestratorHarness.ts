/** Shared test doubles of the orchestrator (extracted from orchestrator.test.ts). */
import type { Confirmer } from "../../brain/confirm.js";
import type { BrainEvent } from "../../brain/events.js";
import { EMPTY_GROWTH, type GrowthData } from "../growth.js";
import { type BrainPort, type ConversationContext, type GrowthPort, type ImprovePort, type JournalPort,
  type MemoryPort, Orchestrator, type OrchestratorOptions, type RunExtra, type SelfPort, type UiPort, type VoicePort } from "../orchestrator.js";
import type { Heard, View } from "../types.js";
import type { Note } from "../notes.js";
import type { MemoryContext } from "../../brain/prompt.js";
import { EMPTY_MEMORY } from "../memoryStore.js";
import { EMPTY_JOURNAL, type JournalData } from "../journal.js";
import type { Mode } from "../../brain/policy.js";
import type { ProviderId } from "../../brain/provider.js";
export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
export const SUMMARY = { status: "success" as const, jp: "解。二つです。", fr: "Il y en a deux.", chips: [] };

export type T = ReturnType<typeof setup>;
export const emptyMemory = (): MemoryPort => ({ load: () => EMPTY_MEMORY, save: () => {}, warning: null, projectDir: "/p" });
export const selfPort = (over: Partial<SelfPort> = {}, written: string[] = []): SelfPort => ({
  readListen: () => ({ silenceMs: 700, variants: [] }), confirmation: () => "toujours",
  addWakeVariant: (v) => { written.push(`variante:${v}`); }, setSilenceMs: (ms) => { written.push(`silence:${ms}`); },
  setConfirmation: (v) => { written.push(`confirmation:${v}`); }, readBacklog: () => null, readLog: () => null, ...over });
export const improvePort = (over: Partial<ImprovePort> = {}): ImprovePort => ({
  prepare: async (id) => `/copies/${id}`, verify: async () => ({ ok: true, reason: "" }), diff: async () => "app/a.ts | 2 +-",
  accept: async () => ({ ok: true, reason: "" }), discard: async () => {}, publish: async () => ({ ok: true, reason: "" }), ...over });
/** A journal port over an in-memory store (`.data`). */
export function journalPort(seed: Partial<JournalData> = {}, over: Partial<JournalPort> = {}): JournalPort & { data: JournalData } {
  const p: JournalPort & { data: JournalData } = { data: { ...EMPTY_JOURNAL, ...seed } as JournalData, warning: null as string | null,
    load: () => p.data, save: (j: JournalData) => { p.data = j; }, ...over };
  return p;
}
/** A growth port over an in-memory store (`.data`); `over` replaces any member (objectif, save, findApp, lookupSite...). */
export function growthPort(seed: Partial<GrowthData> = {}, over: Partial<GrowthPort> = {}): GrowthPort & { data: GrowthData } {
  const p: GrowthPort & { data: GrowthData } = {
    data: { ...EMPTY_GROWTH, ...seed } as GrowthData, objectif: 100_000, warning: null as string | null,
    load: () => p.data, save: (d: GrowthData) => { p.data = d; },
    findApp: () => null, lookupSite: async () => null as string | null, ...over,
  };
  return p;
}
/** The task ends (after its mode was announced unless `withMode` is false) and the announcement is synthesized. */
export const finishTask = async (t: T, mode: Mode = "analyse", summary: Extract<BrainEvent, { type: "done" }>["summary"] = SUMMARY, withMode = true) => {
  if (withMode) t.task.emit({ type: "mode", mode });
  t.task.emit({ type: "done", mode, summary, estimatedCostUsd: 0 });
  await tick();
};
/** The user wakes the Sage with a command; the reaction is synthesized. */
export const say = async (t: T, command: string) => { t.hear({ wake: true, command }); await tick(); };
/** The phrase being played ends, and the next announcement (if any) is synthesized. */
export const endSpeech = async (t: T) => { t.orch.speechDone(t.plays.at(-1)!.id); await tick(); };
/** The brain asks for a confirmation; the screen shows it. Resolves with the confirmer's answer. */
export const askConfirm = (t: T, id = "c1", over: { kind?: "action" | "continue"; tool?: string; detail?: string; reason?: string; auto?: boolean } = {}) => {
  const q = { id, kind: over.kind ?? "action", tool: over.tool ?? "Edit", detail: over.detail ?? `Edit ${id}.ts`, reason: over.reason ?? "modification de fichier" };
  const answer = t.task.confirmer!(q, new AbortController().signal);
  t.task.emit({ type: "confirm", ...q, ...(over.auto === undefined ? {} : { auto: over.auto }) });
  return answer;
};

export function setup(opts: Partial<OrchestratorOptions> & { online?: boolean; canConfirm?: boolean;
  /** The brain's chosen provider, read at each task (settings brain.provider); absent: one provider only. */
  provider?: () => ProviderId;
  /** The handle has stop() only, like the Claude runner (no synchronous shutdown). */
  stopOnly?: boolean;
  /** The semantic router in front of heard requests; absent: none, as in the installed app. */
  route?: BrainPort["route"] } = {}) {
  const spoken: string[] = [];
  const listening: boolean[] = [];
  const voice: VoicePort = {
    online: opts.online ?? true,
    micOnline: opts.online ?? true,
    speak: async (id, text, v) => { spoken.push(v === "world" ? `world:${text}` : text); return voice.online ? { path: `/tmp/${id}.wav`, duration: 1.5 } : null; },
    setListening: (on) => { listening.push(on); },
  };
  const views: View[] = [];
  const plays: Array<{ id: string; path: string | null; ms: number; more?: boolean }> = [];
  /** The following sounds of a long phrase. */
  const parts: Array<{ id: string; path: string | null; ms: number; more: boolean }> = [];
  const cuts: string[] = [];
  /** Every list of visible written notes sent to the screen (only when it changed). */
  const notes: Note[][] = [];
  /** Every coach phrase sent to its own audio channel. */
  const coachPlays: Array<{ id: string; path: string; ms: number }> = [];
  const ui: UiPort = { canConfirm: opts.canConfirm ?? true, render: (v) => views.push(v), play: (id, path, ms, more) => plays.push({ id, path, ms, ...(more ? { more } : {}) }),
    playNext: (id, path, ms, more) => parts.push({ id, path, ms, more }),
    notes: (visible) => notes.push(visible), cut: () => cuts.push("cut"), coachPlay: (id, path, ms) => coachPlays.push({ id, path, ms }) };
  const task = { command: "", confirmer: null as Confirmer | null, emit: (_e: BrainEvent) => {}, stopped: false, shutdown: false,
    preferences: undefined as string[] | undefined, context: undefined as ConversationContext | undefined,
    memory: undefined as MemoryContext | undefined, workdir: undefined as string | undefined,
    extra: undefined as RunExtra | undefined, runs: 0 };
  const brain: BrainPort = {
    ...(opts.provider ? { provider: opts.provider } : {}),
    ...(opts.route ? { route: opts.route } : {}),
    run: (command, confirmer, onEvent, preferences, context, memory, workdir, extra) => {
      Object.assign(task, { command, confirmer, emit: onEvent, preferences, context, memory, workdir, extra, stopped: false, shutdown: false,
        runs: task.runs + 1 });
      return { stop: () => { task.stopped = true; }, ...(opts.stopOnly ? {} : { shutdown: () => { task.shutdown = true; } }) };
    },
  };
  const phases: string[] = [];
  const opened: string[] = [];
  const orch = new Orchestrator(voice, ui, brain, { ...opts, listenTimeoutMs: opts.listenTimeoutMs ?? 50, onPhase: (p) => phases.push(p),
    shortcuts: { YouTube: "https://www.youtube.com" }, open: (target) => { opened.push(target); }, heraldScale: opts.heraldScale ?? 0 });
  const hear = (h: Partial<Heard>) => orch.dispatch({ type: "heard", heard: { text: "", wake: false, command: "", stop: false, confirm: null, ...h } });
  return { orch, voice, ui, task, spoken, listening, views, plays, parts, cuts, coachPlays, phases, hear, opened, notes };
}

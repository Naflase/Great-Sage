import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { trancheOf } from "../core/emergent.js";
import type { ProviderId } from "../brain/provider.js";
import { recommend, type ProviderReport, type ProviderStatus } from "../core/providers.js";
import { isLanguage, type Language } from "../core/i18n.js";
import { awardBirthSkills, cleanName, cleanReading, type BirthSkillId, type OnboardingParams } from "../core/onboarding.js";
import type { Identity } from "../core/identityStore.js";
import { finishOnboarding, type OnboardingData } from "../core/onboardingStore.js";

interface SenderEvent { sender: unknown; senderFrame: unknown }
interface OnboardingWindow { isDestroyed(): boolean; webContents: { mainFrame: unknown } }
interface OnboardingIpcMain {
  handle(channel: string, listener: (event: SenderEvent, ...args: unknown[]) => unknown): unknown;
}
interface VoiceState { connected: boolean; voicevox: boolean; rvc: boolean }
export interface OnboardingDeps {
  /** Project root: the voice folder must stay inside it. */
  root: string;
  /** `voice_service.rvc_dir` from settings.json (raw); default voices/rvc, as in voice/config.py. */
  rvcDir?: string;
  store: { path: string; get(): OnboardingData; set(data: OnboardingData): void };
  voice: { readonly status: VoiceState; rescan(): Promise<VoiceState> };
  /** Writes the name to the private identity file; the path is fixed in main, never from the renderer. False when it could not be written. */
  saveIdentity(identity: Identity): boolean;
  /** grantBirthSkills + save of the growth data (idempotent). */
  grant(ids: readonly BirthSkillId[], now: string): void;
  /** shell.openPath in the real wiring. */
  openPath(path: string): Promise<string>;
  /** The end animation is over: close the window. */
  onDone(): void;
  /** Reduced motion asked for in settings.json (app.animations « reduit ») or by the system, decided in main. */
  reduced?(): boolean;
  /** Absent: French, no language step. */
  language?: {
    /** A first launch: the language step is shown and onboarding:setLanguage accepted (never for a replayed intro). */
    ask: boolean;
    /** The language the interface shows now. */
    current(): Language;
    /** The system's language (app.language « auto »), preselected on the step. */
    system(): Language;
    /** saveLanguage + apply in main; false (or a throw) when it could not be saved. */
    save(lang: Language): boolean;
  };
  /** Absent: the provider step shows nothing detected and nothing is saved. */
  provider?: {
    /** Runs in main (never in the renderer): which providers are found and signed in. */
    detect(): Promise<ProviderReport>;
    /** saveProvider on the settings file chosen in main; the value was already checked. May throw. */
    save(provider: ProviderId): void;
  };
  /** « provider »: the one-time offer to an existing install (only that step is shown). */
  only?: "provider";
  now?: () => Date;
}

const RESCAN_GAP_MS = 500;
/** The input field caps at 40; anything far longer is not typed by a person. */
const MAX_RAW_NAME = 400;

/** Every measure behind the birth skills is taken here, in main; the renderer only says whether it skipped the intro. */
export class MeasureSession {
  private startedAt: Date | null = null;
  private refreshes = 0;
  private voiceFound = false;
  private nameGiven = false;
  constructor(private readonly clock: () => Date = () => new Date()) {}
  get started(): boolean { return this.startedAt !== null; }
  start(): void { this.startedAt ??= this.clock(); }
  refresh(): void { this.refreshes++; }
  voice(status: VoiceState): void { if (status.connected) this.voiceFound = status.rvc; }
  named(): void { this.nameGiven = true; }
  params(introSkipped: boolean): OnboardingParams | null {
    if (!this.startedAt) return null;
    return { durationMs: Math.max(0, this.clock().getTime() - this.startedAt.getTime()), tranche: trancheOf(this.startedAt),
      voiceFound: this.voiceFound, nameGiven: this.nameGiven, refreshes: this.refreshes, introSkipped };
  }
}

export function rvcFolder(root: string, rvcDir: string | undefined): string {
  return resolve(root, typeof rvcDir === "string" && rvcDir.trim() ? rvcDir : join("voices", "rvc"));
}

/** Path of `target` below `root`, or null when it leaves it. */
function inside(root: string, target: string): string | null {
  const rel = relative(root, target);
  return rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel : null;
}

/** Creates the folder one level at a time, refusing any symlink on the way, then checks the real path. */
function safeFolder(root: string, rvcDir: string | undefined): string | null {
  const rel = inside(resolve(root), rvcFolder(root, rvcDir));
  if (!rel) return null;
  const realRoot = realpathSync(root);
  let at = realRoot;
  for (const part of rel.split(sep)) {
    at = join(at, part);
    try {
      if (lstatSync(at).isSymbolicLink()) return null;
    } catch {
      mkdirSync(at);
    }
  }
  if (!lstatSync(at).isDirectory()) return null;
  return inside(realRoot, realpathSync(at)) ? at : null;
}

const voiceOf = (s: VoiceState) => ({ voicevox: s.voicevox === true, rvc: s.rvc === true });
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Onboarding-window IPC, kept independent of Electron so the boundary is testable (like overlayInput.ts). */
export function installOnboardingIpc(ipc: OnboardingIpcMain, win: OnboardingWindow, deps: OnboardingDeps): void {
  const now = deps.now ?? (() => new Date());
  const session = new MeasureSession(now);
  const trusted = (event: SenderEvent) => !win.isDestroyed() && event.sender === win.webContents
    && event.senderFrame != null && event.senderFrame === win.webContents.mainFrame;
  const guard = <T>(refused: () => T, fn: (...args: unknown[]) => T | Promise<T>) =>
    async (event: SenderEvent, ...args: unknown[]): Promise<T> => {
      if (!trusted(event)) return refused();
      try {
        return await fn(...args);
      } catch {
        return refused(); // no detail (paths, errors) ever goes back to the renderer
      }
    };

  let last = voiceOf(deps.voice.status);
  let rescanning = false;
  let lastRescan = -Infinity;
  let result: string[] | null = null;
  let closed = false;
  const noVoice = () => ({ voicevox: false, rvc: false });

  const noLanguage = { lang: "fr" as Language, systemLang: "fr" as Language, askLanguage: false };
  ipc.handle("onboarding:state", guard(() => ({ voice: noVoice(), folder: "", reduced: false, ...noLanguage }), () => {
    session.start();
    session.voice(deps.voice.status);
    last = voiceOf(deps.voice.status);
    const rel = inside(resolve(deps.root), rvcFolder(deps.root, deps.rvcDir));
    const l = deps.language;
    const language = l ? { lang: l.current(), systemLang: l.system(), askLanguage: l.ask } : noLanguage;
    return { voice: last, folder: rel ? rel.split(sep).join("/") : "", reduced: deps.reduced?.() === true, ...language, ...(deps.only === "provider" ? { only: "provider" as const } : {}) };
  }));

  // The first-launch language choice: "fr" or "en" only, on a first launch only, before the end; main saves and applies it.
  ipc.handle("onboarding:setLanguage", guard(() => ({ ok: false, lang: null as Language | null }), (lang) => {
    const l = deps.language;
    if (!l?.ask || result || !isLanguage(lang)) return { ok: false, lang: null };
    return l.save(lang) ? { ok: true, lang } : { ok: false, lang: null };
  }));

  // First-launch provider choice. The detection runs here; the renderer only gets the statuses and the recommendation.
  const nothingFound = () => ({ report: { claude: "absent", codex: "absent" } as ProviderReport, recommended: "claude" as "claude" | "codex" });
  const status = (v: unknown): ProviderStatus | null => (v === "connecte" || v === "installe" || v === "absent" ? v : null);
  ipc.handle("onboarding:providers", guard(nothingFound, async () => {
    if (!deps.provider) return nothingFound();
    const raw: unknown = await deps.provider.detect();
    const claude = isObject(raw) ? status(raw.claude) : null;
    const codex = isObject(raw) ? status(raw.codex) : null;
    if (!claude || !codex) return nothingFound();
    const report: ProviderReport = { claude, codex }; // rebuilt: nothing else of the detection crosses the boundary
    return { report, recommended: recommend(report) };
  }));

  // Only "claude" and "codex": « local » is not available yet, and anything else is refused (false, never an exception).
  ipc.handle("onboarding:setProvider", guard(() => false, (provider) => {
    if (!deps.provider || result || (provider !== "claude" && provider !== "codex")) return false;
    deps.provider.save(provider);
    return true;
  }));

  ipc.handle("onboarding:rescan", async (event: SenderEvent) => {
    if (!trusted(event)) return noVoice();
    const t = now().getTime();
    if (rescanning || t - lastRescan < RESCAN_GAP_MS) return last;
    rescanning = true;
    lastRescan = t;
    session.refresh();
    try {
      const status = await deps.voice.rescan();
      session.voice(status);
      last = voiceOf(status);
    } catch {
      // keep the last known status
    } finally {
      rescanning = false;
    }
    return last;
  });

  ipc.handle("onboarding:openFolder", guard(() => undefined, async () => {
    const folder = safeFolder(deps.root, deps.rvcDir); // never a path from the renderer
    if (folder) await deps.openPath(folder);
    return undefined;
  }));

  ipc.handle("onboarding:setName", guard(() => ({ ok: false, name: null as string | null }), (name, say, reading) => {
    if (typeof name !== "string" || name.length > MAX_RAW_NAME || typeof say !== "boolean") return { ok: false, name: null };
    const clean = cleanName(name);
    if (!clean) return { ok: false, name: null };
    // the reading is optional (absent or empty); anything else must pass the same katakana rule or the whole call is refused
    const given = reading !== undefined && reading !== null && reading !== "";
    const spoken = given ? cleanReading(reading) : null;
    if (given && spoken === null) return { ok: false, name: null };
    if (!deps.saveIdentity({ name: clean, sayName: say, ...(spoken ? { reading: spoken } : {}) })) return { ok: false, name: null };
    session.named();
    return { ok: true, name: clean };
  }));

  ipc.handle("onboarding:finish", guard(() => ({ skills: [] as string[] }), (info) => {
    if (result) return { skills: [...result] };
    // only introSkipped is read; every other key (skills, durationMs…) is ignored
    if (!isObject(info) || typeof info.introSkipped !== "boolean") return { skills: [] };
    const params = session.params(info.introSkipped);
    if (!params) return { skills: [] }; // finish before state
    const current = deps.store.get();
    const at = now();
    if (current.finishedAt !== null) { // replayed intro: the first awards stand, nothing is granted again
      deps.store.set(finishOnboarding(deps.store.path, current, null, null, at));
      result = [...current.skills];
      return { skills: [...result] };
    }
    const ids = awardBirthSkills(params);
    deps.grant(ids, at.toISOString());
    const data = finishOnboarding(deps.store.path, current, params, ids, at);
    deps.store.set(data);
    result = [...data.skills];
    return { skills: [...result] };
  }));

  ipc.handle("onboarding:done", guard(() => false, () => {
    if (closed || !session.started) return false;
    closed = true;
    deps.onDone();
    return true;
  }));
}

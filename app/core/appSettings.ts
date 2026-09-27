import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Confirmation, ROOT } from "../brain/settings.js";

export interface AppSettings {
  hotkey: string;
  listenTimeoutMs: number;
  python: string;
  voicePort: number;
  speaker: number;
  /** Quick commands: display name → "https://…" or "app:<Name>" (settings.json app.raccourcis). */
  shortcuts: Record<string, string>;
  /** Points needed to evolve into Raphael (settings.json croissance.objectif). */
  objectif: number;
  /** settings.json app.animations: "reduit" keeps the work scene and the orb still. */
  animations: "complet" | "reduit";
}

export const APP_DEFAULTS: AppSettings = {
  hotkey: "CommandOrControl+Shift+Space",
  listenTimeoutMs: 8000,
  python: resolve(ROOT, "runtime/rvc-venv/bin/python"),
  voicePort: 8765,
  speaker: 30,
  shortcuts: { YouTube: "https://www.youtube.com", Discord: "app:Discord" },
  objectif: 100_000,
  animations: "complet",
};

const VALID_TARGET = /^https:\/\/\S+$|^app:[\w .-]+$/;

const SETTINGS = resolve(ROOT, "settings.json");

function readLoose(path: string): Record<string, any> {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return {};
  }
}

export function loadAppSettings(path: string = SETTINGS): AppSettings {
  const data = readLoose(path);
  const a = data.app ?? {};
  const vs = data.voice_service ?? {};
  const s: AppSettings = { ...APP_DEFAULTS };
  if (typeof a.hotkey === "string" && a.hotkey) s.hotkey = a.hotkey;
  if (typeof a.listenTimeoutMs === "number" && a.listenTimeoutMs > 0) s.listenTimeoutMs = a.listenTimeoutMs;
  if (typeof a.python === "string" && a.python) s.python = resolve(ROOT, a.python);
  if (typeof vs.port === "number") s.voicePort = vs.port;
  if (typeof vs.voice?.speaker === "number") s.speaker = vs.voice.speaker;
  if (a.raccourcis && typeof a.raccourcis === "object") {
    s.shortcuts = Object.fromEntries(Object.entries(a.raccourcis as Record<string, unknown>)
      .filter((e): e is [string, string] => typeof e[1] === "string" && VALID_TARGET.test(e[1])));
  }
  if (a.animations === "complet" || a.animations === "reduit") s.animations = a.animations;
  const c = data.croissance ?? {};
  if (typeof c.objectif === "number" && c.objectif > 0) s.objectif = c.objectif;
  return s;
}

/** Changes only brain.confirmation; throws (and writes nothing) if the file is not valid JSON. */
export function saveConfirmation(value: Confirmation, path: string = SETTINGS): void {
  update(path, (data) => { data.brain = { ...(data.brain ?? {}), confirmation: value }; });
}

/** Read, change and write settings.json atomically; throws (and writes nothing) on invalid JSON. */
function update(path: string, change: (data: Record<string, any>) => void): void {
  const data = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  change(data);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}

const listen = (data: Record<string, any>) => {
  data.voice_service = { ...(data.voice_service ?? {}) };
  data.voice_service.listen = { ...(data.voice_service.listen ?? {}) };
  return data.voice_service.listen as Record<string, any>;
};

export function readListen(path: string = SETTINGS): { silenceMs: number; variants: string[] } {
  const l = readLoose(path).voice_service?.listen ?? {};
  return {
    silenceMs: typeof l.silence_ms === "number" ? l.silence_ms : 700,
    variants: Array.isArray(l.wake_variants) ? l.wake_variants.filter((v: unknown): v is string => typeof v === "string") : [],
  };
}

/** Spec 3c §3: a learned mis-hearing of "Grand Sage", read by the voice service after a reload. */
export function addWakeVariant(variant: string, path: string = SETTINGS): void {
  update(path, (data) => {
    const l = listen(data);
    const list: string[] = Array.isArray(l.wake_variants) ? l.wake_variants : [];
    if (!list.includes(variant)) l.wake_variants = [...list, variant];
  });
}

export function setSilenceMs(ms: number, path: string = SETTINGS): void {
  update(path, (data) => { listen(data).silence_ms = ms; });
}

const VOICE_NAMES: Record<number, string> = { 30: "No.7", 14: "冥鳴ひまり", 65: "波音リツ", 2: "四国めたん", 47: "ナースロボ＿タイプＴ" };

/** VOICEVOX voices require crediting "VOICEVOX:<name>". */
export const voiceCredit = (speaker: number) => `VOICEVOX:${VOICE_NAMES[speaker] ?? `speaker ${speaker}`}`;

/** « Réduire les animations »: the app setting, or macOS's own (Accessibilité ▸ Affichage). */
export function effectiveAnimations(setting: "complet" | "reduit", osReduced: boolean): "complet" | "reduit" {
  return setting === "reduit" || osReduced ? "reduit" : "complet";
}

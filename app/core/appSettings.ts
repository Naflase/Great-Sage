import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Confirmation, ROOT } from "../brain/settings.js";

export interface AppSettings {
  hotkey: string;
  listenTimeoutMs: number;
  python: string;
  voicePort: number;
  speaker: number;
}

export const APP_DEFAULTS: AppSettings = {
  hotkey: "CommandOrControl+Shift+Space",
  listenTimeoutMs: 8000,
  python: resolve(ROOT, "runtime/rvc-venv/bin/python"),
  voicePort: 8765,
  speaker: 30,
};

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
  return s;
}

/** Changes only brain.confirmation; throws (and writes nothing) if the file is not valid JSON. */
export function saveConfirmation(value: Confirmation, path: string = SETTINGS): void {
  const data = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  data.brain = { ...(data.brain ?? {}), confirmation: value };
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
}

const VOICE_NAMES: Record<number, string> = { 30: "No.7", 14: "冥鳴ひまり", 65: "波音リツ", 2: "四国めたん", 47: "ナースロボ＿タイプＴ" };

/** VOICEVOX voices require crediting "VOICEVOX:<name>". */
export const voiceCredit = (speaker: number) => `VOICEVOX:${VOICE_NAMES[speaker] ?? `speaker ${speaker}`}`;

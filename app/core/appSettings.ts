import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Confirmation, ROOT } from "../brain/settings.js";
import { type ProviderId } from "../brain/provider.js";
import type { Grants } from "../brain/policy.js";
import { safeProject } from "./beatRules.js";
import { isLanguageSetting, type LanguageSetting } from "./i18n.js";
import { DEFAULT_FEEL, type VoiceFeel, validIntonation, validSpeed } from "./voiceFeel.js";
import { isCategory, type ContextRules } from "./activity.js";
import { cleanRuleKey } from "./untrusted.js";
import { isAffichage, isAideCode, orbPlace, type Affichage, type AideCode, type OrbPlace } from "./outputMode.js";
import { validateOrder } from "./learnProtocol.js";
import { readCoach, isCoachFunction, COACH_DEFAULTS, type CoachFunction, type CoachPosition, type CoachSettings } from "./coach/settings.js";
import { PROJECTS_MAX, ROADMAP_FILES_MAX, type Niveau } from "./learnTypes.js";

export interface AppSettings {
  hotkey: string;
  listenTimeoutMs: number;
  python: string;
  voicePort: number;
  speaker: number;
  /** settings.json voice_service.voice.speed / intonation (the « Voix choisie » menu changes them). */
  speed: number;
  intonation: number;
  /** Quick commands: display name → "https://…" or "app:<Name>" (settings.json app.raccourcis). */
  shortcuts: Record<string, string>;
  /** Points needed to evolve into Raphael (settings.json croissance.objectif). */
  objectif: number;
  /** settings.json app.animations: "reduit" keeps the work scene and the orb still. */
  animations: "complet" | "reduit";
  /** settings.json app.theme: "defaut" or a theme id; whether it is unlocked is checked by themeFor/checkTheme. */
  theme: string;
  /** settings.json app.themeAuto: the nuit theme by itself between 21:00 and 07:00 once unlocked. */
  themeAuto: boolean;
  /** settings.json app.language: "auto" (the system's language, French otherwise), "fr" or "en". */
  language: LanguageSetting;
  /** settings.json app.agents.pause: agent beats are dropped on arrival. */
  agentsPause: boolean;
  /** settings.json app.agents.surveillance: projects whose files are watched (off by default, at most 50 safe projects). */
  surveillance: string[];
  muet: boolean;
  aideCode: AideCode;
  /** settings.json app.affichage: a small card beside the orb (default) or a style of the full-screen scene. */
  affichage: Affichage;
  /** settings.json app.orbe: where the user put the orb; null is the default corner. */
  orbe: OrbPlace | null;
  contexte: Partial<ContextRules>;
  titresNavigateur: "oui" | "non" | null;
  /** settings.json rituels: the evening review (on by default) and the projects the rituals leave alone (absolute paths, at most 30). */
  rituels: { soir: boolean; exclus: string[] };
  apprentissage: { auto: boolean; niveau: Niveau; testsAuto: string[]; fichiersFeuille: string[] };
  /** settings.json coach: the League coach, off by default. */
  coach: CoachSettings;
}

export const APP_DEFAULTS: AppSettings = {
  hotkey: "CommandOrControl+Shift+Space",
  listenTimeoutMs: 8000,
  python: resolve(ROOT, "runtime/rvc-venv/bin/python"),
  voicePort: 8765,
  speaker: 30,
  speed: DEFAULT_FEEL.speed,
  intonation: DEFAULT_FEEL.intonation,
  shortcuts: { YouTube: "https://www.youtube.com", Discord: "app:Discord" },
  objectif: 100_000,
  animations: "complet",
  theme: "defaut",
  themeAuto: true,
  language: "auto",
  agentsPause: false,
  surveillance: [],
  muet: false,
  aideCode: "direct",
  affichage: "discret",
  orbe: null,
  contexte: {},
  titresNavigateur: null,
  rituels: { soir: true, exclus: [] },
  apprentissage: { auto: true, niveau: "debutant", testsAuto: [], fichiersFeuille: [] },
  coach: COACH_DEFAULTS,
};

const VALID_TARGET = /^https:\/\/\S+$|^app:[\w .-]+$/;

const SETTINGS = resolve(ROOT, "settings.json");

function readLoose(path: string, strict = false): Record<string, any> {
  if (!existsSync(path)) return {};
  try {
    const data: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (strict && (!data || typeof data !== "object" || Array.isArray(data))) throw new SyntaxError("settings.json: not an object");
    return data !== null && typeof data === "object" && !Array.isArray(data)
      ? data as Record<string, any>
      : {};
  } catch (e) {
    if (strict) throw e;
    return {};
  }
}

const RULES_READ = 500;

/** `strict`: a settings.json that cannot be read or is not a JSON object throws instead of giving the defaults. */
export function loadAppSettings(path: string = SETTINGS, opts: { strict?: boolean } = {}): AppSettings {
  const data = readLoose(path, opts.strict === true);
  const a = data.app ?? {};
  const vs = data.voice_service ?? {};
  const s: AppSettings = { ...APP_DEFAULTS, contexte: {}, rituels: { soir: true, exclus: [] },
    apprentissage: { auto: true, niveau: "debutant", testsAuto: [], fichiersFeuille: [] },
    coach: readCoach(data.coach) };
  const learning = plain(data.apprentissage);
  if (typeof learning.auto === "boolean") s.apprentissage.auto = learning.auto;
  if (learning.niveau === "debutant" || learning.niveau === "intermediaire") s.apprentissage.niveau = learning.niveau;
  s.apprentissage.testsAuto = testProjects(learning.testsAuto);
  if (Array.isArray(learning.fichiersFeuille)) {
    // Reuse the protocol's exact pattern rule, including secret and sensitive paths.
    s.apprentissage.fichiersFeuille = learning.fichiersFeuille.filter((p: unknown): p is string =>
      validateOrder({ type: "feuille", fichiers: [p] }) !== null).slice(0, ROADMAP_FILES_MAX);
  }
  const r = data.rituels;
  if (r && typeof r === "object" && !Array.isArray(r)) {
    if (typeof r.soir === "boolean") s.rituels.soir = r.soir;
    if (Array.isArray(r.projetsExclus)) {
      s.rituels.exclus = r.projetsExclus.filter((p: unknown): p is string => typeof p === "string" && safeProject(p)).slice(0, 30);
    }
  }
  if (typeof a.muet === "boolean") s.muet = a.muet;
  if (isAideCode(a.aideCode)) s.aideCode = a.aideCode;
  if (isAffichage(a.affichage)) s.affichage = a.affichage;
  s.orbe = orbPlace(a.orbe);
  const contexte = data.contexte;
  if (contexte && typeof contexte === "object" && !Array.isArray(contexte)) {
    if (contexte.titresNavigateur === "oui" || contexte.titresNavigateur === "non") s.titresNavigateur = contexte.titresNavigateur;
    for (const field of ["applications", "titres"] as const) {
      const raw: unknown = contexte[field];
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const rules: ContextRules[typeof field] = {};
      let count = 0;
      let read = 0;
      for (const [rawKey, value] of Object.entries(raw)) {
        if (++read > RULES_READ) break;
        const key = cleanRuleKey(rawKey);
        if (key === null || !isCategory(value)) continue;
        if (!Object.hasOwn(rules, key)) count++;
        rules[key] = value;
        if (count === 100) break;
      }
      s.contexte[field] = rules;
    }
  }
  if (typeof a.hotkey === "string" && a.hotkey) s.hotkey = a.hotkey;
  if (typeof a.listenTimeoutMs === "number" && a.listenTimeoutMs > 0) s.listenTimeoutMs = a.listenTimeoutMs;
  if (typeof a.python === "string" && a.python) s.python = resolve(ROOT, a.python);
  if (typeof vs.port === "number") s.voicePort = vs.port;
  if (typeof vs.voice?.speaker === "number") s.speaker = vs.voice.speaker;
  if (validSpeed(vs.voice?.speed)) s.speed = vs.voice.speed;
  if (validIntonation(vs.voice?.intonation)) s.intonation = vs.voice.intonation;
  if (a.raccourcis && typeof a.raccourcis === "object") {
    s.shortcuts = Object.fromEntries(Object.entries(a.raccourcis as Record<string, unknown>)
      .filter((e): e is [string, string] => typeof e[1] === "string" && VALID_TARGET.test(e[1])));
  }
  if (a.animations === "complet" || a.animations === "reduit") s.animations = a.animations;
  if (typeof a.theme === "string" && /^[a-z-]{1,20}$/.test(a.theme)) s.theme = a.theme;
  if (typeof a.themeAuto === "boolean") s.themeAuto = a.themeAuto;
  if (isLanguageSetting(a.language)) s.language = a.language;
  const ag = a.agents ?? {};
  if (typeof ag.pause === "boolean") s.agentsPause = ag.pause;
  if (Array.isArray(ag.surveillance)) s.surveillance = ag.surveillance.filter((p: unknown): p is string => typeof p === "string" && safeProject(p)).slice(0, 50);
  const c = data.croissance ?? {};
  if (typeof c.objectif === "number" && c.objectif > 0) s.objectif = c.objectif;
  return s;
}

/** Changes only brain.confirmation; throws (and writes nothing) if the file is not valid JSON. */
export function saveConfirmation(value: Confirmation, path: string = SETTINGS): void {
  update(path, (data) => { data.brain = { ...plain(data.brain), confirmation: value }; });
}

/** Changes only brain.grants[key] (a trust switch, lot C); atomic, writes nothing on invalid JSON or an unknown switch. */
export function saveGrant(key: keyof Grants, on: boolean, path: string = SETTINGS): void {
  if (!(key === "webSearch" || key === "webFetch" || key === "subagents") || typeof on !== "boolean") throw new RangeError("grant: unknown switch");
  update(path, (data) => {
    const brain = { ...plain(data.brain) };
    brain.grants = { ...plain(brain.grants), [key]: on };
    data.brain = brain;
  });
}

/** Changes only brain.provider, preserving the rest of the brain section and settings file. */
export function saveProvider(path: string, provider: ProviderId): void {
  update(path, (data) => { data.brain = { ...plain(data.brain), provider }; });
}

/** Changes only app.theme (a theme the caller has checked with checkTheme); atomic, writes nothing on invalid JSON. */
export function saveTheme(value: string, path: string = SETTINGS): void {
  update(path, (data) => { data.app = { ...plain(data.app), theme: value }; });
}

/**
 * Changes only voice_service.voice.speed and/or intonation (other keys of voice and of the file stay as they are).
 * Throws RangeError, and writes nothing, for a value outside speed 0.5..1.5 / intonation 0..2 or when nothing is given.
 */
export function saveVoiceFeel(feel: Partial<VoiceFeel>, path: string = SETTINGS): void {
  if (feel.speed === undefined && feel.intonation === undefined) throw new RangeError("voice feel: nothing to save");
  if (feel.speed !== undefined && !validSpeed(feel.speed)) throw new RangeError("voice feel: speed must be within 0.5..1.5");
  if (feel.intonation !== undefined && !validIntonation(feel.intonation)) throw new RangeError("voice feel: intonation must be within 0..2");
  update(path, (data) => {
    const service = { ...plain(data.voice_service) };
    const voice = { ...plain(service.voice) };
    if (feel.speed !== undefined) voice.speed = feel.speed;
    if (feel.intonation !== undefined) voice.intonation = feel.intonation;
    data.voice_service = { ...service, voice };
  });
}

/** Changes only app.language; throws RangeError (and writes nothing) for anything but "auto", "fr" or "en". */
export function saveLanguage(value: LanguageSetting, path: string = SETTINGS): void {
  if (!isLanguageSetting(value)) throw new RangeError("language: must be auto, fr or en");
  update(path, (data) => { data.app = { ...plain(data.app), language: value }; });
}

/** Changes only app.agents.pause and/or app.agents.surveillance; RangeError (nothing written) for an unsafe project or more than 50. */
export function saveAgents(value: { pause?: boolean; surveillance?: string[] }, path: string = SETTINGS): void {
  if (value.surveillance && (value.surveillance.length > 50 || !value.surveillance.every(safeProject))) throw new RangeError("agents: unsafe watched project");
  update(path, (data) => {
    const app = plain(data.app);
    data.app = { ...app, agents: { ...(plain(app.agents)), ...(value.pause !== undefined ? { pause: value.pause === true } : {}),
      ...(value.surveillance ? { surveillance: [...value.surveillance] } : {}) } };
  });
}

/** The night theme switching on by itself (app.themeAuto); chosen « défaut » turns it off so the look really changes. */
export function saveThemeAuto(value: boolean, path: string = SETTINGS): void {
  update(path, (data) => { data.app = { ...plain(data.app), themeAuto: value === true }; });
}

/** Changes only app.muet using the atomic settings writer. */
export function saveMuet(on: boolean, path: string = SETTINGS): void {
  update(path, (data) => { data.app = { ...plain(data.app), muet: on === true }; });
}

/** Changes only app.affichage; an unknown value throws before reading or writing the file. */
export function saveAffichage(value: Affichage, path: string = SETTINGS): void {
  if (!isAffichage(value)) throw new RangeError("affichage: unknown value");
  update(path, (data) => { data.app = { ...plain(data.app), affichage: value }; });
}

/** Changes only app.orbe; null forgets the place (default corner). RangeError, and nothing written, for anything else. */
export function saveOrbe(value: OrbPlace | null, path: string = SETTINGS): void {
  const orbe = orbPlace(value);
  if (value !== null && !orbe) throw new RangeError("orbe: x and y must be within 0..1");
  update(path, (data) => {
    const app = { ...plain(data.app) };
    delete app.orbe;
    data.app = orbe ? { ...app, orbe } : app;
  });
}

function coachSection(data: Record<string, any>, change: Record<string, unknown>): void {
  data.coach = { ...plain(data.coach), ...change };
}

export function saveCoachActif(on: boolean, path: string = SETTINGS): void {
  update(path, (data) => coachSection(data, { actif: on === true }));
}

/** RangeError, and nothing written, for a function the coach does not know. */
export function saveCoachFunction(f: CoachFunction, on: boolean, path: string = SETTINGS): void {
  if (!isCoachFunction(f)) throw new RangeError("coach: unknown function");
  update(path, (data) => coachSection(data, { fonctions: { ...plain(plain(data.coach).fonctions), [f]: on === true } }));
}

/** Writes personnel and personnelAverti together: the flag is the proof the warning dialog was answered. */
export function saveCoachPersonnel(on: boolean, path: string = SETTINGS): void {
  update(path, (data) => coachSection(data, { personnel: on === true, personnelAverti: on === true }));
}

export function saveCoachPosition(p: CoachPosition, path: string = SETTINGS): void {
  update(path, (data) => coachSection(data, { position: { droite: p.droite, haut: p.haut } }));
}

/** Unknown coding help modes throw before reading or writing the file. */
export function saveAideCode(value: AideCode, path: string = SETTINGS): void {
  if (!isAideCode(value)) throw new RangeError("aideCode: must be direct or apprendre");
  update(path, (data) => { data.app = { ...plain(data.app), aideCode: value }; });
}

function testProjects(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((p): p is string => typeof p === "string" && safeProject(p)))].slice(0, PROJECTS_MAX) : [];
}

/** Changes only this project's test permission; invalid paths or a full list leave settings untouched. */
export function saveTestsAuto(projet: string, on: boolean, path: string = SETTINGS): void {
  if (typeof projet !== "string" || !safeProject(projet)) throw new RangeError("learning: unsafe project");
  update(path, (data) => {
    const learning = plain(data.apprentissage);
    const list = testProjects(learning.testsAuto).filter((p) => p !== projet);
    if (on) {
      if (list.length >= PROJECTS_MAX) throw new RangeError("learning: too many projects");
      list.push(projet);
    }
    data.apprentissage = { ...learning, testsAuto: list };
  });
}

/** Changes only the remembered browser title permission. */
export function saveTitresNavigateur(value: "oui" | "non", path: string = SETTINGS): void {
  if (value !== "oui" && value !== "non") throw new RangeError("titresNavigateur: must be oui or non");
  update(path, (data) => { data.contexte = { ...plain(data.contexte), titresNavigateur: value }; });
}

/** Read, change and write settings.json atomically; throws (and writes nothing) on invalid JSON. */
/** A plain object or an empty one: arrays and strings must never be spread into index keys. */
function plain(x: unknown): Record<string, any> {
  return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, any>) : {};
}

function update(path: string, change: (data: Record<string, any>) => void): void {
  const data = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  change(data);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}

const listen = (data: Record<string, any>) => {
  data.voice_service = { ...plain(data.voice_service) };
  data.voice_service.listen = { ...(plain(data.voice_service.listen)) };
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

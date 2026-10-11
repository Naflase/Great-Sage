import { BrowserWindow, Menu, Tray, app, clipboard, dialog, globalShortcut, ipcMain, nativeImage, screen, shell, systemPreferences } from "electron";
import { execFile, spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type Confirmation, ROOT, applyFactors, loadBrainSettings } from "../brain/settings.js";
import { runTask } from "../brain/task.js";
import { effectiveAnimations, loadAppSettings, saveConfirmation, saveTheme, saveThemeAuto, voiceCredit, addWakeVariant, readListen, setSilenceMs } from "../core/appSettings.js";
import { type BrainPort, type GrowthPort, type ImprovementView, type JournalPort, type MemoryPort, Orchestrator,
  type SelfPort, type SuggestionsPort, type UiPort } from "../core/orchestrator.js";
import { wantsEscape } from "../core/state.js";
import type { Heard, Phase } from "../core/types.js";
import { installOverlayInput } from "./overlayInput.js";
import type { HeardLogEntry } from "../core/voiceLog.js";
import { VoiceClient } from "../core/voiceClient.js";
import { PREPARED_PHRASES } from "../core/phrases.js";
import { WORLD_PHRASES } from "../core/evolutionSteps.js";
import { UPDATE_FAILED } from "../core/lines.js";
import { FakeVoice, fakeBrain, fakeLookupSite, fakeNameSkill, fakeNarrate } from "./fake.js";
import { openTarget } from "./open.js";
import { startVoiceService } from "./voiceProcess.js";
import { appendFileSync, copyFileSync, mkdirSync, openSync, existsSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { lookupSite } from "../brain/lookup.js";
import { loadGrowth, saveGrowth } from "../core/growthStore.js";
import { bonuses } from "../core/bonuses.js";
import { loadMemory, saveMemory } from "../core/memoryStore.js";
import { loadJournal, saveJournal } from "../core/journalStore.js";
import { loadSuggestions, saveSuggestions } from "../core/suggestionsStore.js";
import { makeImprover } from "./improve.js";
import { migrateLegacy, saveIdentity } from "../core/identityStore.js";
import { type OnboardingData, replayOnboarding, shouldOpenOnboarding, startOnboarding } from "../core/onboardingStore.js";
import { installOnboardingIpc } from "./onboardingIpc.js";
import type { MenuKey } from "../core/menu.js";
import { BACKUP_EVERY_MS, backup, backupDue, keychainKey, loadBackupConfig, restore, saveBackupConfig } from "./backup.js";
import { narrate } from "../brain/narrate.js";
import { nameSkill } from "../brain/nameSkill.js";
import type { MemoryKind } from "../core/knowledge.js";
import { findApp } from "./apps.js";
import { withToolPaths } from "./macos.js";
import { sendTo } from "./send.js";
import { goldCrystalPng } from "./trayIcon.js";
import { TOKEN_PATH, startBeatServer } from "./beatServer.js";
import { WorkHolder, startBeatsSafely } from "./workPort.js";

const here = dirname(fileURLToPath(import.meta.url));
const FAKE = process.env.SAGE_FAKE === "1";
// Opened from the Finder, the app has neither the Terminal's PATH (ffmpeg, Homebrew) nor a visible stderr.
process.env.PATH = withToolPaths(process.env.PATH, homedir());
const LOG_DIR = join(homedir(), "Library", "Logs", "Grand Sage");
function log(line: string): void {
  if (!app.isPackaged) return void process.stderr.write(line);
  try {
    mkdirSync(LOG_DIR, { recursive: true });
    appendFileSync(join(LOG_DIR, "sage.log"), line);
  } catch {
    // logging must never stop the Sage
  }
}

// Module scope: a Tray held only by a local variable is garbage-collected and vanishes from the menu bar.
let tray: (Tray & { refreshMenu(): void }) | null = null;

/** The desktop orb stays hidden while the onboarding is open; it appears once the intro is done. */
let overlayHeld = false;
function createOverlay(): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay();
  const win = new BrowserWindow({
    ...workArea, transparent: true, frame: false, hasShadow: false, resizable: false, movable: false, alwaysOnTop: true,
    skipTaskbar: true, show: false, backgroundColor: "#00000000",
    acceptFirstMouse: true, // macOS: the first click on Oui/Non must reach the button, not just activate the window
    webPreferences: { preload: join(here, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true }); // clicks go to the apps underneath
  void win.loadFile(join(here, "../ui/index.html"));
  win.once("ready-to-show", () => { if (!overlayHeld) win.showInactive(); });
  return win;
}

/** Debug ▸ Log voix: a plain window, only alive while open; nothing heard is kept once it is closed. */
let voiceLogWin: BrowserWindow | null = null;
function openVoiceLog(): void {
  if (voiceLogWin) {
    voiceLogWin.show();
    voiceLogWin.focus();
    return;
  }
  voiceLogWin = new BrowserWindow({
    width: 980, height: 520, title: "Log voix — Grand Sage", backgroundColor: "#0a1220",
    webPreferences: { preload: join(here, "voicelogPreload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  voiceLogWin.on("closed", () => { voiceLogWin = null; });
  void voiceLogWin.loadFile(join(here, "../ui/voicelog.html"));
  app.focus({ steal: true }); // menu-bar app: bring the window to the front
}

/**
 * First launch and Menu ◇ → Rejouer l'intro : a window of its own (the Sage's window lets clicks through). Single instance.
 * Its IPC is installed per window, so a replay starts a fresh measure session. Escape and close are handled by the renderer;
 * the window is closed only by "onboarding:done", never at "finish" (the end animation is still playing).
 */
let onboardingWin: BrowserWindow | null = null;
let startOnboardingWindow: (() => void) | null = null;
function openOnboarding(): void {
  if (onboardingWin) {
    onboardingWin.show();
    onboardingWin.focus();
    return;
  }
  startOnboardingWindow?.();
}

/** Menu ◇ → Mémoire… : what the Sage remembers, each item can be forgotten. */
let memoireWin: BrowserWindow | null = null;
let memorySource: { snapshot(): unknown } | null = null;
function openMemoire(): void {
  if (memoireWin) {
    memoireWin.show();
    memoireWin.focus();
    return;
  }
  memoireWin = new BrowserWindow({
    width: 860, height: 640, title: "Mémoire — Grand Sage", backgroundColor: "#0a1220",
    webPreferences: { preload: join(here, "memoirePreload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  memoireWin.on("closed", () => { memoireWin = null; });
  memoireWin.webContents.once("did-finish-load", () => sendMemory());
  void memoireWin.loadFile(join(here, "../ui/memoire.html"));
  app.focus({ steal: true });
}
/** Menu ◇ → Suggestions… : everything the Sage proposes; nothing is applied without « Accepter ». */
let suggestionsWin: BrowserWindow | null = null;
let suggestionsSource: { snapshot(): unknown } | null = null;
function openSuggestions(): void {
  if (suggestionsWin) {
    suggestionsWin.show();
    suggestionsWin.focus();
    return;
  }
  suggestionsWin = new BrowserWindow({
    width: 760, height: 620, title: "Amélioration — Grand Sage", backgroundColor: "#0a1220",
    webPreferences: { preload: join(here, "suggestionsPreload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  suggestionsWin.on("closed", () => { suggestionsWin = null; });
  suggestionsWin.webContents.once("did-finish-load", () => sendSuggestions());
  void suggestionsWin.loadFile(join(here, "../ui/suggestions.html"));
  app.focus({ steal: true });
}
function sendSuggestions(): void {
  const items = suggestionsSource?.snapshot();
  if (items) sendTo(suggestionsWin, "suggestions-view", items);
}

/** The verified improvement, shown before anything is merged (spec 3c §5). */
let improvementWin: BrowserWindow | null = null;
type ImprovementState = "pret" | "applique" | "publie" | "nonpublie" | "echec";
let improvementShown: { view: ImprovementView; state: ImprovementState } | null = null;
/** Closing the window refuses a ready improvement, or finishes (updates) a merged one. */
let onImprovementClosed: ((state: ImprovementState, id: string) => void) | null = null;
function openImprovement(view: ImprovementView, state: ImprovementState): void {
  improvementShown = { view, state };
  if (improvementWin) {
    sendTo(improvementWin, "amelioration-view", view, state);
    improvementWin.show();
    return;
  }
  improvementWin = new BrowserWindow({
    width: 960, height: 720, title: "Amélioration prête — Grand Sage", backgroundColor: "#0a1220",
    webPreferences: { preload: join(here, "ameliorationPreload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  improvementWin.on("closed", () => {
    improvementWin = null;
    const shown = improvementShown;
    improvementShown = null;
    if (shown) onImprovementClosed?.(shown.state, shown.view.id);
  });
  improvementWin.webContents.once("did-finish-load", () => {
    if (improvementShown) sendTo(improvementWin, "amelioration-view", improvementShown.view, improvementShown.state);
  });
  void improvementWin.loadFile(join(here, "../ui/amelioration.html"));
  app.focus({ steal: true });
}
function setImprovementState(state: ImprovementState): void {
  if (improvementShown) openImprovement(improvementShown.view, state);
}

function sendMemory(): void {
  const view = memorySource?.snapshot();
  if (view) sendTo(memoireWin, "memoire-view", view);
}

function logHeard(entry: HeardLogEntry): void {
  sendTo(voiceLogWin, "heard-log", entry);
}

/** Restart with the current settings.json (menu "Recharger" or "Grand Sage, recharge-toi"). */
function reload(): void {
  app.relaunch();
  app.quit();
}

/**
 * Menu "Mettre à jour": rebuilds Grand Sage.app from the project while the Sage keeps running; on success a detached
 * helper waits for this app to quit, installs the new version and reopens it. On failure nothing is replaced.
 */
let updating = false;
function update(onFailed: () => void, refresh: () => void): void {
  if (updating) return;
  updating = true;
  refresh();
  const appDir = join(ROOT, "app");
  mkdirSync(LOG_DIR, { recursive: true });
  const logFd = openSync(join(LOG_DIR, "sage.log"), "a");
  log("[update] construction de la nouvelle version…\n");
  const build = spawn("npm", ["run", "package", "--", "--no-install"], { cwd: appDir, stdio: ["ignore", logFd, logFd] });
  const done = (ok: boolean) => {
    if (!ok) {
      updating = false;
      refresh();
      log("[update] échec, version actuelle conservée\n");
      return onFailed();
    }
    const helper = spawn("npx", ["tsx", "scripts/package.ts", "--install-only", "--wait-pid", String(process.pid), "--open"],
      { cwd: appDir, detached: true, stdio: ["ignore", logFd, logFd] });
    helper.unref();
    app.quit();
  };
  build.once("error", () => done(false));
  build.once("exit", (code) => done(code === 0));
}

/** Encrypted backup of the memory (menu ◇ ▸ Sauvegarde); null when not configured or in fake mode. */
let backupActions: { now(): void; restore(): void } | null = null;

function buildTray(onQuit: () => void, speaker: number, onGrowth: () => void, evolved: () => boolean,
  onUpdateFailed: () => void): Tray & { refreshMenu(): void } {
  const tray = new Tray(nativeImage.createEmpty());
  const refresh = () => {
    if (evolved()) {
      tray.setImage(nativeImage.createFromBuffer(goldCrystalPng(18), { scaleFactor: 1 }));
      tray.setTitle("");
    } else {
      tray.setImage(nativeImage.createEmpty());
      tray.setTitle("◇");
    }
    const current = loadBrainSettings().confirmation;
    const choose = (value: Confirmation) => () => {
      saveConfirmation(value);
      refresh();
    };
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Grand Sage", enabled: false },
      { type: "separator" },
      { label: "Croissance", click: onGrowth },
      { label: "Confirmation", submenu: [
        { label: "Toujours demander", type: "radio", checked: current === "toujours", click: choose("toujours") },
        { label: "Seulement les actions risquées", type: "radio", checked: current === "risque", click: choose("risque") },
        { label: "Automatique (sauf actions dangereuses)", type: "radio", checked: current === "auto", click: choose("auto") },
      ] },
      { label: "Mémoire…", click: openMemoire },
      { label: "Rejouer l'intro", click: openOnboarding },
      { label: "Amélioration…", click: openSuggestions },
      ...(backupActions ? [{ label: "Sauvegarde", submenu: [
        { label: "Sauvegarder maintenant", click: () => backupActions?.now() },
        { label: "Restaurer la mémoire…", click: () => backupActions?.restore() },
      ] }] : []),
      { label: "Debug", submenu: [{ label: "Log voix", click: openVoiceLog }] },
      { type: "separator" },
      { label: "Recharger", click: reload },
      ...(app.isPackaged ? [{ // rebuilds from the project folder: only meaningful for the installed app
        label: updating ? "Mise à jour en cours…" : "Mettre à jour", enabled: !updating,
        click: () => update(onUpdateFailed, refresh),
      }] : []),
      { type: "separator" },
      { label: `Voix : ${voiceCredit(speaker)}`, enabled: false },
      ...(app.isPackaged ? [{ // only the installed Grand Sage.app can be a login item, not the development build
        label: "Ouvrir au démarrage", type: "checkbox" as const, checked: app.getLoginItemSettings().openAtLogin,
        click: (item: Electron.MenuItem) => {
          app.setLoginItemSettings({ openAtLogin: item.checked });
          refresh();
        },
      }] : []),
      { type: "separator" },
      { label: "Quitter", click: onQuit },
    ]));
  };
  refresh();
  return Object.assign(tray, { refreshMenu: refresh });
}

async function main(): Promise<void> {
  // A second copy would share the voice service and run every command (and every "oui") twice.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  await app.whenReady();
  app.dock?.hide();
  const settings = loadAppSettings();
  // Fake mode (demos, end-to-end tests) never touches the user's real progression.
  const growthFile = FAKE ? process.env.SAGE_GROWTH_FILE ?? join(tmpdir(), "sage-fake-croissance.json")
    : join(ROOT, "data", "croissance.json");
  // First launch: decided before the overlay exists, so the desktop orb is never shown under the onboarding.
  const onboardingFile = FAKE ? process.env.SAGE_ONBOARDING_FILE ?? join(dirname(growthFile), "onboarding.json")
    : join(ROOT, "data", "onboarding.json");
  // The name lives outside the project tree (userData), where no Claude task works and no backup walks.
  const identityFile = FAKE ? process.env.SAGE_IDENTITY_FILE ?? join(dirname(growthFile), "identite.json")
    : join(app.getPath("userData"), "identite.json");
  let onboarding: OnboardingData = startOnboarding(onboardingFile,
    { fake: FAKE, force: FAKE && process.env.SAGE_ONBOARDING === "1", migrate: migrateLegacy(identityFile) });
  let onboardingActive = shouldOpenOnboarding(onboarding);
  overlayHeld = onboardingActive;
  const win = createOverlay();
  if (FAKE && process.env.SAGE_VOICELOG === "1") openVoiceLog(); // end-to-end test of Debug ▸ Log voix

  const service = FAKE ? null : startVoiceService({
    command: settings.python, args: ["-m", "voice"], cwd: ROOT, log,
  });
  const fakeVoice = FAKE ? new FakeVoice() : null;
  const realVoice = FAKE ? null : new VoiceClient(`ws://127.0.0.1:${settings.voicePort}`, { prepare: PREPARED_PHRASES, prepareWorld: WORLD_PHRASES });
  const voice = fakeVoice ?? realVoice!;

  let confirmationPending = false;
  let typingOpen = false;
  const ui: UiPort = {
    canConfirm: true,
    render: (view) => {
      confirmationPending = view.confirm !== null;
      if (confirmationPending) typingOpen = false;
      sendTo(win, "view", { ...view, animations: settings.animations });
    },
    play: (id, audioPath, ms) => sendTo(win, "play", { id, url: audioPath ? pathToFileURL(audioPath).href : null, ms }),
  };
  const brain: BrainPort = FAKE ? fakeBrain : {
    run: (command, confirmer, onEvent, preferences, context, memory, workdir, extra) =>
      runTask({ command, settings: applyFactors({ ...loadBrainSettings(), ...(workdir ? { projectDir: workdir } : {}) }, extra?.facteurs), confirmer, onEvent,
        preferences, resume: context, memory, restricted: workdir !== undefined, mode: extra?.mode, acceptAll: extra?.acceptAll }),
  };

  let escapeOn = false;
  const onPhase = (phase: Phase) => {
    const want = wantsEscape(phase); // never steal Escape from other apps during a long task
    if (want && !escapeOn) escapeOn = globalShortcut.register("Escape", () => {
      if (typingOpen) sendTo(win, "close-typed");
      else orch.dispatch({ type: "escape" });
    });
    if (!want && escapeOn) {
      globalShortcut.unregister("Escape");
      escapeOn = false;
    }
  };
  const openDeps = {
    openUrl: (url: string) => shell.openExternal(url),
    openApp: (name: string) => new Promise<void>((resolve, reject) =>
      execFile("open", ["-a", name], (err) => (err ? reject(err) : resolve()))), // no shell: the name is one argument
  };
  const loaded = loadGrowth(growthFile);
  const growth: GrowthPort = {
    load: () => loaded.data,
    save: (d) => saveGrowth(growthFile, d),
    objectif: FAKE && process.env.SAGE_OBJECTIF ? Number(process.env.SAGE_OBJECTIF) : settings.objectif,
    warning: loaded.warning,
    findApp: (name) => findApp(name),
    lookupSite: FAKE ? fakeLookupSite : (name) => lookupSite(name),
  };
  // Fake mode never touches the user's real memory.
  const memoryFile = FAKE ? process.env.SAGE_MEMORY_FILE ?? join(tmpdir(), "sage-fake-memoire.json")
    : join(ROOT, "data", "memoire.json");
  const loadedMemory = loadMemory(memoryFile, new Date(), bonuses(loaded.data));
  const memory: MemoryPort = {
    load: () => loadedMemory.data,
    save: (m) => saveMemory(memoryFile, m),
    warning: loadedMemory.warning,
    // fake mode only: the end-to-end tests pick the project folder their emergent signatures belong to
    get projectDir() { return FAKE && process.env.SAGE_PROJECT_DIR ? process.env.SAGE_PROJECT_DIR : loadBrainSettings().projectDir; },
  };
  const journalFile = FAKE ? process.env.SAGE_JOURNAL_FILE ?? join(tmpdir(), "sage-fake-journal.json")
    : join(ROOT, "data", "journal.json");
  const loadedJournal = loadJournal(journalFile);
  const journal: JournalPort = { load: () => loadedJournal.data, save: (j) => saveJournal(journalFile, j), warning: loadedJournal.warning };
  const suggestionsFile = FAKE ? process.env.SAGE_SUGGESTIONS_FILE ?? join(tmpdir(), "sage-fake-suggestions.json")
    : join(ROOT, "data", "suggestions.json");
  const loadedSuggestions = loadSuggestions(suggestionsFile);
  const suggestions: SuggestionsPort = { load: () => loadedSuggestions.data, save: (d) => saveSuggestions(suggestionsFile, d),
    warning: loadedSuggestions.warning };
  // Editor heartbeats (plan 12): kept in data/travail.json, saved at most 30 s after a change and on quit.
  const workFile = FAKE ? process.env.SAGE_WORK_FILE ?? join(tmpdir(), "sage-fake-travail.json") : join(ROOT, "data", "travail.json");
  let orchRef: Orchestrator | undefined;
  const work = new WorkHolder(workFile, {
    onChanged: () => orchRef?.workChanged(),
    onError: () => log("[battements] enregistrement impossible\n"),
  });
  if (work.warning) log("[battements] données indisponibles ou mises de côté\n"); // announced from plan 13 on (F10)
  // The token file lives outside data/: it never goes into the backup. Fake mode starts the server only when asked.
  const beatTokenFile = FAKE ? process.env.SAGE_BEAT_TOKEN_FILE ?? join(tmpdir(), "sage-fake-battements.json") : TOKEN_PATH;
  const beatServer = !FAKE || process.env.SAGE_BEATS === "1"
    ? await startBeatsSafely(() => startBeatServer({ tokenFile: beatTokenFile, now: () => Date.now(),
      onBeats: (b) => void work.beats(b), onDependencies: (d) => work.dependencies(d), log }), log)
    : null;
  const readIf = (p: string) => { try { return existsSync(p) ? readFileSync(p, "utf8") : null; } catch { return null; } };
  // Fake mode never writes the real settings.json: it works on a temporary copy.
  const settingsFile = FAKE ? process.env.SAGE_SETTINGS_FILE ?? join(tmpdir(), "sage-fake-settings.json") : undefined;
  if (settingsFile && !existsSync(settingsFile)) copyFileSync(join(ROOT, "settings.json"), settingsFile);
  let themeNow = { theme: settings.theme, themeAuto: settings.themeAuto }; // read once; the menu keeps it current
  const self: SelfPort = {
    theme: () => themeNow,
    setTheme: (v) => { saveTheme(v, settingsFile); themeNow = { ...themeNow, theme: v }; },
    setThemeAuto: (on) => { saveThemeAuto(on, settingsFile); themeNow = { ...themeNow, themeAuto: on }; },
    readListen: () => readListen(settingsFile),
    confirmation: () => loadBrainSettings(settingsFile).confirmation,
    addWakeVariant: (v) => addWakeVariant(v, settingsFile),
    setSilenceMs: (ms) => setSilenceMs(ms, settingsFile),
    setConfirmation: (v) => saveConfirmation(v, settingsFile),
    readBacklog: () => (FAKE ? null : readIf(join(ROOT, "docs", "ameliorations.md"))),
    readLog: () => (FAKE ? null : readIf(join(LOG_DIR, "sage.log"))),
  };
  const improve = makeImprover({ repo: ROOT, base: join(app.getPath("userData"), "ameliorations") });
  if (!FAKE) await improve.cleanupAll().catch((e) => log(`[amelioration] nettoyage impossible : ${e}\n`)); // copies left by a crash or a quit
  const orch = new Orchestrator(voice, ui, brain, {
    listenTimeoutMs: settings.listenTimeoutMs, onPhase, shortcuts: settings.shortcuts,
    animations: effectiveAnimations(settings.animations, systemPreferences.getAnimationSettings().prefersReducedMotion),
    open: (target) => void openTarget(target, openDeps),
    growth, work, onEvolved: () => tray?.refreshMenu(), onHeardLog: logHeard, onReload: reload,
    memory, onMemoryChanged: () => sendMemory(),
    journal, narrate: FAKE ? fakeNarrate : (j, p, t) => narrate(j, p, t),
    nameSkill: FAKE ? fakeNameSkill : (req) => nameSkill(req.lignes, req.consigne),
    suggestions, self, improve: FAKE ? undefined : improve, onSuggestionsChanged: () => sendSuggestions(),
    onImprovementReady: (v) => openImprovement(v, "pret"),
    // the installed app rebuilds itself; the development app (npm run app) only needs to reload the merged code
    onUpdateRequested: () => (app.isPackaged ? update(() => orch.announce(UPDATE_FAILED), () => tray?.refreshMenu()) : reload()),
    onSettingsChanged: () => tray?.refreshMenu(),
    openMemoire, openImprovements: openSuggestions, openOnboarding,
  });

  orchRef = orch;
  // Onboarding window (first launch and « Rejouer l'intro »): real parts behind installOnboardingIpc, fake voice status in fake mode.
  // The microphone as it was when the window opened (first launch: on). A replay closed while the Sage speaks must not reopen it.
  let micBeforeOnboarding = true;
  const release = () => { // the intro is over (or its window is gone): the desktop orb appears and listening resumes
    if (!onboardingActive) return;
    onboardingActive = false;
    overlayHeld = false;
    if (!win.isDestroyed() && !win.isVisible()) win.showInactive();
    if (micBeforeOnboarding) voice.setListening(true);
  };
  const ONBOARDING_CHANNELS = ["state", "rescan", "openFolder", "setName", "finish", "done"].map((c) => `onboarding:${c}`);
  let fakeRvc = FAKE && process.env.SAGE_FAKE_RVC === "1";
  const onboardingVoice = realVoice ?? {
    get status() { return { connected: true, voicevox: true, rvc: fakeRvc, listening: false }; },
    rescan: async () => { fakeRvc = true; return { connected: true, voicevox: true, rvc: true, listening: false }; },
  };
  const rvcDirSetting = (): string | undefined => {
    try {
      const text = readIf(settingsFile ?? join(ROOT, "settings.json"));
      const v = text ? (JSON.parse(text) as { voice_service?: { rvc_dir?: unknown } }).voice_service?.rvc_dir : undefined;
      return typeof v === "string" ? v : undefined;
    } catch {
      return undefined;
    }
  };
  startOnboardingWindow = () => {
    onboarding = replayOnboarding(onboarding); // in memory only: nothing deleted, skills never granted twice
    if (!onboardingActive) micBeforeOnboarding = !realVoice?.status.connected || realVoice.status.listening;
    onboardingActive = true;
    const w = new BrowserWindow({
      width: 1100, height: 760, title: "Grand Sage", backgroundColor: "#000000",
      webPreferences: { preload: join(here, "onboardingPreload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    onboardingWin = w;
    installOnboardingIpc(ipcMain, w, {
      root: FAKE ? dirname(onboardingFile) : ROOT, rvcDir: rvcDirSetting(),
      store: { path: onboardingFile, get: () => onboarding, set: (d) => { onboarding = d; } },
      voice: onboardingVoice,
      saveIdentity: (identity) => saveIdentity(identityFile, identity),
      grant: (ids, now) => orch.grantBirth(ids, now),
      openPath: (p) => (FAKE ? Promise.resolve("") : shell.openPath(p)),
      onDone: () => { if (!w.isDestroyed()) w.close(); },
      reduced: () => effectiveAnimations(settings.animations, systemPreferences.getAnimationSettings().prefersReducedMotion) === "reduit",
    });
    w.on("closed", () => {
      for (const c of ONBOARDING_CHANNELS) ipcMain.removeHandler(c);
      if (onboardingWin === w) onboardingWin = null;
      release();
    });
    void w.loadFile(join(here, "../ui/onboarding.html"));
    app.focus({ steal: true });
  };
  if (onboardingActive) openOnboarding();
  memorySource = { snapshot: () => orch.memorySnapshot() };
  suggestionsSource = { snapshot: () => orch.suggestionsSnapshot() };
  orch.detectAll(); // suggestions from what was observed before this start

  // encrypted backup of data/*.json to the private repository, once a day (key in the macOS Keychain)
  const backupDir = join(app.getPath("userData"), "sauvegarde");
  const backupOpts = (remote: string) => ({ dataDir: join(ROOT, "data"), workDir: join(backupDir, "depot"), remote,
    sshKey: join(backupDir, "cle_github"), key: keychainKey() });
  let backingUp = false;
  const runBackup = async (asked: boolean) => {
    const c = loadBackupConfig(backupDir);
    if (!c || backingUp) return;
    backingUp = true;
    work.flush(); // the working time waiting for its 30 s save goes into this backup
    const r = await backup(backupOpts(c.remote));
    backingUp = false;
    log(`[sauvegarde] ${r.ok ? `ok : ${r.files.join(", ")}` : `échec : ${r.reason}`}\n`);
    if (r.ok) saveBackupConfig(backupDir, { ...c, derniere: new Date().toISOString() });
    if (r.ok) orch.countBackup();
    if (r.ok && asked) orch.announce({ jp: "了。記憶を保存しました。", fr: "Mémoire sauvegardée, chiffrée, sur GitHub." });
    if (!r.ok) orch.announce({ jp: "告。記憶の保存に失敗しました。", fr: `Sauvegarde impossible : ${r.reason}` });
  };
  if (!FAKE && loadBackupConfig(backupDir)) {
    const check = () => { const c = loadBackupConfig(backupDir); if (c && backupDue(c.derniere, new Date())) void runBackup(false); };
    setTimeout(check, 60_000); // not during start-up
    setInterval(check, Math.min(BACKUP_EVERY_MS, 60 * 60_000)); // hourly check: a Mac asleep at the due time catches up
    backupActions = {
      now: () => void runBackup(true),
      restore: async () => {
        const c = loadBackupConfig(backupDir);
        if (!c) return;
        const { response } = await dialog.showMessageBox({ type: "warning", buttons: ["Restaurer", "Annuler"], defaultId: 1, cancelId: 1,
          message: "Restaurer la mémoire depuis la sauvegarde ?",
          detail: "La mémoire actuelle est d'abord mise de côté dans data/avant-restauration-…, puis le Sage se recharge." });
        if (response !== 0) return;
        work.flush(); // the current working time is put aside with the rest
        const r = await restore(backupOpts(c.remote));
        log(`[sauvegarde] restauration ${r.ok ? `ok : ${r.files.join(", ")}` : `échec : ${r.reason}`}\n`);
        if (r.ok) {
          // neither a late beat nor the quit may write the old working time over the restored file (F4)
          work.discard();
          void beatServer?.close();
          reload();
        } else orch.announce({ jp: "告。復元に失敗しました。", fr: `Restauration impossible : ${r.reason}` });
      },
    };
    tray?.refreshMenu();
  }
  if (FAKE && process.env.SAGE_SUGGESTIONS === "1") openSuggestions(); // end-to-end test of the Suggestions window
  if (FAKE && process.env.SAGE_MEMOIRE === "1") openMemoire(); // end-to-end test of the Mémoire window
  const onHeard = (heard: Heard) => {
    if (!onboardingActive) orch.dispatch({ type: "heard", heard }); // nothing starts a task while the intro is open
  };
  installOverlayInput(ipcMain, win, {
    phase: () => orch.phase, confirmationPending: () => confirmationPending,
    onHeard, setTypingOpen: (on) => { typingOpen = on; },
  });
  fakeVoice?.onHeard(onHeard);
  realVoice?.onHeard(onHeard);
  realVoice?.onStatus(() => {
    if (onboardingActive) realVoice.setListening(false);
    orch.refresh();
  });
  realVoice?.start();
  fakeVoice?.start();

  ipcMain.on("speech-ended", (_e, id) => orch.speechDone(String(id)));
  ipcMain.on("click", (_e, id, ok, all) => orch.dispatch({ type: "click", id: String(id), ok: ok === true, all: all === true }));
  ipcMain.on("memoire-forget", (_e, kind, id) => orch.forgetMemoryItem(String(kind) as MemoryKind, String(id)));
  ipcMain.on("memoire-forget-all", () => orch.forgetAllMemory());
  ipcMain.on("suggestions-accept", (_e, id) => orch.acceptSuggestion(String(id)));
  ipcMain.on("suggestions-refuse", (_e, id) => orch.refuseSuggestion(String(id)));
  ipcMain.on("ameliore-prochaine", () => orch.improveNext());
  ipcMain.on("menu-pick", (_e, key) => orch.dispatch({ type: "menuPick", key: String(key) as MenuKey })); // unknown keys change nothing
  ipcMain.on("amelioration-accept", (_e, id) => void orch.acceptImprovement(String(id)).then((r) => setImprovementState(r.ok ? "applique" : "echec")));
  ipcMain.on("amelioration-refuse", (_e, id) => void orch.rejectImprovement(String(id)).then(() => improvementWin?.close()));
  ipcMain.on("amelioration-publish", () => void orch.publishImprovement().then((r) => setImprovementState(r.ok ? "publie" : "nonpublie")));
  ipcMain.on("amelioration-finish", () => improvementWin?.close()); // closing finishes: see onImprovementClosed
  onImprovementClosed = (state, id) => {
    if (state === "pret") void orch.rejectImprovement(id);
    else if (state !== "echec") orch.updateAfterImprovement();
  };
  ipcMain.on("voicelog-copy", (_e, text) => clipboard.writeText(String(text)));

  if (!globalShortcut.register(settings.hotkey, () => { if (!onboardingActive) orch.dispatch({ type: "hotkey" }); })) {
    log(`[app] raccourci ${settings.hotkey} indisponible\n`);
  }

  let quitting = false;
  const quit = () => app.quit();
  app.on("will-quit", (event) => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    void beatServer?.close(); // first: stops accepting beats (token file rewritten with port 0 synchronously)
    work.flush(); // then saves, synchronously, before app.exit
    globalShortcut.unregisterAll();
    realVoice?.stop();
    void (service?.stop() ?? Promise.resolve()).finally(() => app.exit(0));
  });
  tray = buildTray(quit, settings.speaker, () => orch.showGrowth(), () => orch.evolved, () => orch.announce(UPDATE_FAILED));

  win.webContents.once("did-finish-load", () => {
    orch.refresh();
    orch.flushAnnouncements();
    const demo = process.env.SAGE_DEMO;
    if (fakeVoice && demo) {
      setTimeout(() => fakeVoice.emit({ text: `Grand Sage, ${demo}`, wake: true, command: demo }), 500);
    }
  });
}

void main();

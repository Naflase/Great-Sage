// First: decides the project folder before brain/settings.ts computes ROOT (folder picked at first launch, public build).
import { pickedRootFile, rootFound } from "./rootBoot.js";
import { BrowserWindow, Menu, Tray, app, clipboard, dialog, globalShortcut, ipcMain, nativeImage, powerMonitor, safeStorage, screen, shell, systemPreferences } from "electron";
import { execFile, spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type Confirmation, ROOT, applyFactors, loadBrainSettings } from "../brain/settings.js";
import { runTask } from "../brain/task.js";
import { runCodexTask } from "../brain/codex.js";
import { chosenProvider, loadBrainSettingsSafely, pickRunner } from "../brain/provider.js";
import { effectiveAnimations, loadAppSettings, saveCoachActif, saveCoachFunction, saveCoachPersonnel, saveCoachPosition, saveAgents, saveTestsAuto, saveAffichage, saveAideCode, saveOrbe, saveConfirmation, saveMuet, saveTheme, saveThemeAuto, saveTitresNavigateur, saveVoiceFeel, saveLanguage, saveProvider, saveGrant, voiceCredit, addWakeVariant, readListen, setSilenceMs } from "../core/appSettings.js";
import { installQuietMode, isQuiet } from "./quietMode.js";
import { getLanguage, languageOf, setLanguage, t } from "../core/i18n.js";
import { type BrainPort, type GrowthPort, type ImprovementView, type JournalPort, type MemoryPort, Orchestrator,
  type ProgressionPort, type SelfPort, type SuggestionsPort, type UiPort } from "../core/orchestrator.js";
import { wantsEscape } from "../core/state.js";
import type { Heard, Phase } from "../core/types.js";
import { installOverlayInput } from "./overlayInput.js";
import { makeAgentConfirm } from "./agentConfirm.js";
import type { HeardLogEntry } from "../core/voiceLog.js";
import { VoiceClient } from "../core/voiceClient.js";
import { PREPARED_PHRASES } from "../core/phrases.js";
import { WORLD_PHRASES } from "../core/evolutionSteps.js";
import { checkUpdate, latestRelease, makeUpdater, readStamp, sourceFingerprint } from "./updateCheck.js";
import { FakeVoice, fakeBrainFor, fakeLookupSite, fakeNameSkill, fakeNarrate } from "./fake.js";
import { openTarget } from "./open.js";
import { startVoiceService } from "./voiceProcess.js";
import { rvcPaths } from "./rvcPaths.js";
import { appendFileSync, copyFileSync, mkdirSync, openSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { lookupSite } from "../brain/lookup.js";
import { loadGrowth, saveGrowth } from "../core/growthStore.js";
import { bonuses } from "../core/bonuses.js";
import { loadMemory, saveMemory } from "../core/memoryStore.js";
import { loadProgression, saveProgression } from "../core/progressionStore.js";
import { RitualStore } from "../core/ritualStore.js";
import { CacheStore, LearnStore } from "../core/learnStore.js";
import type { LearnPorts, LearnRunner } from "../core/learnRunner.js";
import * as learnBrain from "../brain/learn.js";
import { validateEvent, validateExplain, validateRoadmapRequest, validateVerify, validateWait } from "../core/learnProtocol.js";
import { WAIT_MS } from "../core/learnTypes.js";
import { TICK_MS, type RitualPorts } from "../core/ritualRunner.js";
import { searchMorning, writeRitual } from "../brain/ritual.js";
import { snapshot as projectSnapshot } from "./projectState.js";
import { activityTimes, fakeRitualPorts, makeOpenProject, openExec } from "./ritualWiring.js";
import { loadJournal, saveJournal } from "../core/journalStore.js";
import { loadSuggestions, saveSuggestions } from "../core/suggestionsStore.js";
import { makeImprover } from "./improve.js";
import { loadIdentity, migrateLegacy, saveIdentity } from "../core/identityStore.js";
import { markProviderAsked, type OnboardingData, replayOnboarding, shouldOfferProvider, shouldOpenOnboarding, startOnboarding } from "../core/onboardingStore.js";
import { detectProviders, fakeProviderReport, realDetectDeps } from "../core/providers.js";
import { installOnboardingIpc } from "./onboardingIpc.js";
import type { MenuKey } from "../core/menu.js";
import { writeExport } from "./dataExport.js";
import { BACKUP_EVERY_MS, backup, backupDue, keychainKey, loadBackupConfig, restore, saveBackupConfig } from "./backup.js";
import { type DataKeyDeps, type DataKeyPlan, defaultRunner, prepareDataKey } from "../core/dataKey.js";
import { encryptAtRest, makeCodec, setDataCodec } from "../core/secureFile.js";
import { RECOVERY_CHANNEL, installRecoveryIpc, recoverFromPhrase } from "./recoveryIpc.js";
import { ROOT_PICK_CHANNEL, installRootPickerIpc, savePickedRoot } from "./rootPicker.js";
import { looksLikeRoot } from "../core/sageRoot.js";
import { narrate } from "../brain/narrate.js";
import { nameSkill } from "../brain/nameSkill.js";
import type { MemoryKind } from "../core/knowledge.js";
import { findApp } from "./apps.js";
import { withToolPaths } from "./macos.js";
import { sendTo } from "./send.js";
import { goldCrystalPng } from "./trayIcon.js";
import { dropPausedAgents } from "../core/agents.js";
import { defaultAgentFiles, makeIngestGate } from "./agentInstaller.js";
import { makeAgentsPort, makePickGuard } from "./agentsMenu.js";
import { TOKEN_PATH, startBeatServer } from "./beatServer.js";
import { FallbackWatcher, fsWatch } from "./fileWatcher.js";
import { HookRecency, watchable } from "../core/fallbackBeats.js";
import { WorkHolder, startBeatsSafely } from "./workPort.js";
import { MomentGate, type MomentKind } from "../core/moments.js";
import type { ModeWord } from "../core/modeWords.js";
import type { AideCode, OrbPlace } from "../core/outputMode.js";
import { THEME_LABELS, type ThemeSetting } from "../core/themes.js";
import { ContextWatcher, execRunner } from "./frontApp.js";
import { readSystem } from "./systemInfo.js";
import { readWatching } from "./watching.js";
import { appendBacklog as appendBacklogLine } from "./backlog.js";
import type { Category } from "../core/activity.js";
import { createLiveClient, type LiveClient } from "./coach/liveClient.js";
import { createWatcher } from "./coach/watcher.js";
import { readWindowMode } from "./coach/windowMode.js";
import { createCoachWindow, type CoachWindowPort } from "./coachWindow.js";
import { attachWinModel, coachDefs, coachEndedHandler, coachMenuItem, coachVoice, devFakeRun, lcuNotice, listedOnly, makeCoach, makePersonalGate, makePregame,
  makeReport, riotKeyActions, tlsNotice, winModelOf, type Coach, type Pregame, type Report } from "./coachWiring.js";
import { createLcuClient, readLockfile } from "./coach/lcuClient.js";
import { createLcuWatcher } from "./coach/lcuWatcher.js";
import { createProfiles, PROFILES_LIMITS } from "./coach/profiles.js";
import { createRiotKeyStore } from "./coach/riotKey.js";
import { createSafeStorageRunner } from "./safeStorageRunner.js";
import { createRiotWeb, fetchRiotWebHttp } from "./coach/riotWeb.js";
import { createRuneWriter, ownedPageFile } from "./coach/runeWriter.js";
import { lessonFile, LESSONS_FILE } from "./coach/lessonFile.js";
import { createCoachCard, type CoachCardPort } from "./coachCard.js";
import { createCoachReport, type CoachReportPort } from "./coachReport.js";
import { EMPTY_BUILDS, loadBuilds } from "../core/coach/buildTable.js";
import { BUILDS } from "../core/coach/builds.js";
import type { CardView } from "../core/coach/card.js";
import { dayOf } from "../core/coach/lessons.js";
import type { ReportView } from "../core/coach/report.js";
import { createLimiter } from "../core/coach/limiter.js";
import type { Line } from "../core/lines.js";
import { RIOT_ROOT_CA_PEM } from "../core/coach/riotRootCa.js";
import { createEngine, type Engine } from "../core/coach/engine.js";
import { DEFAULT_POSITION, nudge } from "../core/coach/placement.js";
import { effective, listedFunctions } from "../core/coach/settings.js";
import { WIN_WEIGHTS } from "../core/coach/winWeights.js";
import { fakeFrontEntry, loadLatch, makeMoments, makeRulesSource, makeTitleAccess, modeMenuItems, readContextRules, noteCloseHandler, sessionSetting, taskModes } from "./contextWiring.js";

const here = dirname(fileURLToPath(import.meta.url));
const credentialRunner = () => process.platform === "win32"
  ? createSafeStorageRunner(safeStorage, join(app.getPath("userData"), "credentials.json"))
  : defaultRunner;
const FAKE = process.env.SAGE_FAKE === "1";
// Opened from Finder, the app has neither the Terminal's PATH (ffmpeg, Homebrew) nor a visible stderr.
if (process.platform === "darwin") process.env.PATH = withToolPaths(process.env.PATH, homedir());
const LOG_DIR = process.platform === "darwin"
  ? join(homedir(), "Library", "Logs", "Grand Sage")
  : join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Grand Sage", "logs");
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
    width: 980, height: 520, title: t("window.voiceLog", { name: t("app.name") }), backgroundColor: "#0a1220",
    webPreferences: { preload: join(here, "voicelogPreload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  voiceLogWin.on("closed", () => { voiceLogWin = null; });
  void voiceLogWin.loadFile(join(here, "../ui/voicelog.html"), { query: { lang: getLanguage() } });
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

/** Menu ◇ → Exporter mes données : set once the data paths are known; the folder is chosen in a native dialog, never by the renderer. */
let exportAction: (() => void) | null = null;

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
    width: 860, height: 640, title: t("window.memory", { name: t("app.name") }), backgroundColor: "#0a1220",
    webPreferences: { preload: join(here, "memoirePreload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  memoireWin.on("closed", () => { memoireWin = null; });
  memoireWin.webContents.once("did-finish-load", () => sendMemory());
  void memoireWin.loadFile(join(here, "../ui/memoire.html"), { query: { lang: getLanguage() } });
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
    width: 760, height: 620, title: t("window.improvement", { name: t("app.name") }), backgroundColor: "#0a1220",
    webPreferences: { preload: join(here, "suggestionsPreload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  suggestionsWin.on("closed", () => { suggestionsWin = null; });
  suggestionsWin.webContents.once("did-finish-load", () => sendSuggestions());
  void suggestionsWin.loadFile(join(here, "../ui/suggestions.html"), { query: { lang: getLanguage() } });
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
    width: 960, height: 720, title: t("window.improvementReady", { name: t("app.name") }), backgroundColor: "#0a1220",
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
  void improvementWin.loadFile(join(here, "../ui/amelioration.html"), { query: { lang: getLanguage() } });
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

/** The personal build carries its project folder; the public one is downloaded from GitHub. */
const PERSONAL = existsSync(join(here, "../..", "sage-root.json"));
/** Read at start: a build installed meanwhile does not change what is running. */
const RUNNING_STAMP = readStamp(join(here, "../.."));
const isCurrent = () => RUNNING_STAMP !== null && RUNNING_STAMP === sourceFingerprint(join(ROOT, "app"));

/** Menu "Mettre à jour": looks for an update first; nothing to install, or an answer to give, leaves the Sage running. */
const updater = makeUpdater({ rebuild, log, check: () => checkUpdate({ personal: PERSONAL, version: app.getVersion(), isCurrent,
  latest: () => latestRelease(), openPage: (url) => shell.openExternal(url) }) });

/**
 * Rebuilds Grand Sage.app from the project while the Sage keeps running; on success a detached
 * helper waits for this app to quit, installs the new version and reopens it. On failure nothing is replaced.
 */
function rebuild(onFailed: () => void): void {
  const appDir = join(ROOT, "app");
  mkdirSync(LOG_DIR, { recursive: true });
  const logFd = openSync(join(LOG_DIR, "sage.log"), "a");
  log("[update] construction de la nouvelle version…\n");
  const build = spawn("npm", ["run", "package", "--", "--no-install"], { cwd: appDir, stdio: ["ignore", logFd, logFd] });
  const done = (ok: boolean) => {
    if (!ok) {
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
  onUpdate: (line: Line) => void, modes: { now(): { muet: boolean; aide: AideCode }; set(mode: ModeWord): void },
  coachItem: () => Electron.MenuItemConstructorOptions, onOrbReset: () => void,
  theme: { now(): { current: ThemeSetting; choices: ThemeSetting[]; auto: boolean } | null; set(theme: ThemeSetting): void; setAuto(on: boolean): void }): Tray & { refreshMenu(): void } {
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
      { label: t("app.name"), enabled: false },
      { type: "separator" },
      { label: t("tray.growth"), click: onGrowth },
      { label: t("tray.confirmation"), submenu: [
        { label: t("tray.confirmation.always"), type: "radio", checked: current === "toujours", click: choose("toujours") },
        { label: t("tray.confirmation.risky"), type: "radio", checked: current === "risque", click: choose("risque") },
        { label: t("tray.confirmation.auto"), type: "radio", checked: current === "auto", click: choose("auto") },
      ] },
      ...(() => {
        const now = theme.now();
        if (!now || now.choices.length <= 1) return [];
        return [{ label: t("menu.theme"), submenu: [
          ...now.choices.map((value): Electron.MenuItemConstructorOptions => ({
            label: THEME_LABELS[value],
            type: "radio",
            checked: now.current === value,
            click: () => { theme.set(value); refresh(); },
          })),
          { type: "separator" },
          { label: t("tray.themeAuto"), type: "checkbox", checked: now.auto, click: (item) => { theme.setAuto(item.checked); refresh(); } },
        ] }] as Electron.MenuItemConstructorOptions[];
      })(),
      ...modeMenuItems(modes.now(), modes.set),
      coachItem(),
      { label: t("tray.orbReset"), click: onOrbReset },
      { label: t("tray.memory"), click: openMemoire },
      { label: t("tray.replayIntro"), click: openOnboarding },
      { label: t("tray.export"), click: () => exportAction?.() },
      { label: t("tray.improvement"), click: openSuggestions },
      ...(backupActions ? [{ label: t("tray.backup"), submenu: [
        { label: t("tray.backup.now"), click: () => backupActions?.now() },
        { label: t("tray.backup.restore"), click: () => backupActions?.restore() },
      ] }] : []),
      { label: t("tray.debug"), submenu: [{ label: t("tray.voiceLog"), click: openVoiceLog }] },
      { type: "separator" },
      { label: t("tray.reload"), click: reload },
      ...(app.isPackaged ? [{ // the development app has nothing to update: only meaningful for the installed app
        label: updater.running() ? t("tray.updating") : t("tray.update"), enabled: !updater.running(),
        click: () => void updater.run(onUpdate, refresh),
      }] : []),
      { type: "separator" },
      { label: t("tray.voice", { credit: voiceCredit(speaker) }), enabled: false },
      ...(app.isPackaged ? [{ // only the installed Grand Sage.app can be a login item, not the development build
        label: t("tray.openAtLogin"), type: "checkbox" as const, checked: app.getLoginItemSettings().openAtLogin,
        click: (item: Electron.MenuItem) => {
          app.setLoginItemSettings({ openAtLogin: item.checked });
          refresh();
        },
      }] : []),
      { type: "separator" },
      { label: t("tray.quit"), click: onQuit },
    ]));
  };
  refresh();
  return Object.assign(tray, { refreshMenu: refresh });
}

/**
 * Encryption at rest (secureFile.ts): the data key must be known before any personal-data store is read or written.
 * Fake mode (demos, end-to-end tests) never touches the Keychain: SAGE_DATA_KEY_HEX or a fixed test key.
 * Returns false when the Sage must not go on (it then exits, or waits in the recovery window).
 */
const FAKE_DATA_KEY = Buffer.alloc(32, 0x5a);
async function unlockData(protectedFiles: readonly string[]): Promise<boolean> {
  if (FAKE) {
    const hex = process.env.SAGE_DATA_KEY_HEX;
    if (hex !== undefined && !/^[0-9a-fA-F]{64}$/.test(hex)) {
      log("[chiffrement] SAGE_DATA_KEY_HEX invalide (64 caractères hexadécimaux attendus)\n");
      app.exit(1);
      return false;
    }
    setDataCodec(makeCodec(hex ? Buffer.from(hex, "hex") : FAKE_DATA_KEY));
    return true;
  }
  const userData = app.getPath("userData");
  const deps: DataKeyDeps = { run: credentialRunner(), recoveryFile: join(userData, "cle-secours.json") };
  const noted = join(userData, "cle-secours-notee");
  let plan: DataKeyPlan;
  try {
    plan = await prepareDataKey({ ...deps, dataFiles: protectedFiles, notedMarker: noted });
  } catch (e) {
    // locked or refused Keychain, lost key without a recovery file, key mismatch without a recovery file, recovery file not
    // writable: never a replacement key, the Sage stops with a message (never a window-less app)
    await dialog.showMessageBox({ type: "error", buttons: [t("dialog.encrypted.quit")], noLink: true,
      message: t("dialog.encrypted.message", { name: t("app.name") }),
      detail: t("dialog.encrypted.detail", { reason: e instanceof Error ? e.message : t("dialog.encrypted.unknownError"), name: t("app.name") }) });
    app.exit(1);
    return false;
  }
  if (plan.kind === "recover") {
    if (plan.reason === "differente") log("[chiffrement] la clé du Trousseau n'ouvre pas les données présentes : phrase de secours demandée\n");
    openRecovery(deps, protectedFiles, plan.reason);
    return false;
  }
  setDataCodec(makeCodec(plan.key));
  plan.key.fill(0);
  if (plan.phrase) {
    await showRecoveryPhrase(plan.phrase, plan.replaced);
    try {
      writeFileSync(noted, "", { mode: 0o600 });
    } catch {
      // shown again (with a new phrase) at the next start: harmless
    }
  }
  return true;
}

/** Shown once, never logged. Only « J'ai noté la phrase » closes it; « Copier » (and Escape) copy and show it again. */
async function showRecoveryPhrase(phrase: string, replaced: boolean): Promise<void> {
  let copied = false;
  for (;;) {
    const { response } = await dialog.showMessageBox({
      type: "warning", title: t("app.name"), noLink: true, buttons: [t("dialog.phrase.copy"), t("dialog.phrase.noted")], defaultId: 1, cancelId: 0,
      message: t("dialog.phrase.message"),
      detail: t("dialog.phrase.detail", { phrase, replaced: replaced ? t("dialog.phrase.replaced") : "", copied: copied ? t("dialog.phrase.copied") : "" }),
    });
    if (response === 1) return;
    clipboard.writeText(phrase);
    copied = true;
    setTimeout(() => { void Promise.resolve(clipboard.readText()).then((t) => { if (t === phrase) clipboard.clear(); }, () => undefined); }, 120_000);
  }
}

/**
 * Ask the phrase in a dedicated window: the Keychain item is gone ("perdue") or holds a key that opens none of the data here
 * ("differente"); the recovery file is here in both cases. On success the key goes back into the Keychain and the app relaunches;
 * closing the window quits without touching any data.
 */
function openRecovery(deps: DataKeyDeps, protectedFiles: readonly string[], reason: "perdue" | "differente"): void {
  let recovered = false;
  const w = new BrowserWindow({
    width: 520, height: 360, show: !isQuiet(), resizable: false, title: t("app.name"), backgroundColor: "#0b0d12",
    webPreferences: { preload: join(here, "recuperationPreload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  installRecoveryIpc(ipcMain, w, {
    recover: (phrase) => recoverFromPhrase(phrase, deps, protectedFiles),
    onRecovered: () => {
      recovered = true;
      log("[chiffrement] clé des données retrouvée\n");
      setTimeout(() => { app.relaunch(); app.exit(0); }, 800);
    },
  });
  w.on("closed", () => {
    ipcMain.removeHandler(RECOVERY_CHANNEL);
    if (!recovered) app.exit(0);
  });
  void w.loadFile(join(here, "../ui/recuperation.html"), { query: { cas: reason, lang: getLanguage() } });
  app.focus({ steal: true });
}

/**
 * Public build, first launch: no project folder yet (no SAGE_ROOT, no sage-root.json, nothing picked). A window in the
 * onboarding style asks for the cloned Great-Sage folder (native dialog, checked for voice/ and settings.json), stores it
 * in userData and relaunches on it; closing the window quits. Nothing reads or writes the project tree before that.
 * Fake mode (e2e): SAGE_FAKE_PICK_FOLDER stands in for the dialog, and the app quits instead of relaunching.
 */
function openRootPicker(): void {
  let chosen = false;
  const w = new BrowserWindow({
    width: 760, height: 520, show: !isQuiet(), resizable: false, title: t("ui.root.title", { name: t("app.name") }), backgroundColor: "#04080f",
    webPreferences: { preload: join(here, "rootPickerPreload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  installRootPickerIpc(ipcMain, w, {
    choose: async () => {
      if (FAKE) return process.env.SAGE_FAKE_PICK_FOLDER || null;
      const r = await dialog.showOpenDialog(w, { title: t("ui.root.heading"), message: t("ui.root.dialogMessage"),
        buttonLabel: t("ui.root.dialogButton"), defaultPath: homedir(), properties: ["openDirectory"] });
      return r.canceled ? null : r.filePaths[0] ?? null;
    },
    isRoot: (dir) => looksLikeRoot(dir),
    save: (dir) => savePickedRoot(pickedRootFile, dir),
    onChosen: (dir) => {
      chosen = true;
      log(`[racine] dossier du projet choisi : ${dir}\n`);
      setTimeout(() => { if (!FAKE) app.relaunch(); app.exit(0); }, 800);
    },
  });
  w.on("closed", () => {
    ipcMain.removeHandler(ROOT_PICK_CHANNEL);
    if (!chosen) app.exit(0);
  });
  void w.loadFile(join(here, "../ui/rootPicker.html"), { query: { lang: getLanguage() } });
  app.focus({ steal: true });
}

/**
 * The brain of the app. The real one has no `route` until the local AI exists; a fake one gets it only in a development run
 * that asks for it. The settings are read at each task, so the menu and the first-launch screen take effect at once; a
 * broken file keeps Claude.
 */
export function createBrain(fake: boolean, { isPackaged }: { isPackaged: boolean }, routerFake: string | undefined, settingsFile: string | undefined): BrainPort {
  if (fake) return fakeBrainFor(devFakeRun(fake, isPackaged), routerFake, () => loadBrainSettingsSafely(() => loadBrainSettings(settingsFile)));
  return {
    provider: () => chosenProvider(),
    run: (command, confirmer, onEvent, preferences, context, memory, workdir, extra) => {
      const s = loadBrainSettingsSafely(); // one read for the whole launch: the defaults when settings.json is broken
      // the provider read when the task started (its retries keep it), else the setting now
      return pickRunner(extra?.provider ?? s.provider, { claude: runTask, codex: runCodexTask })({ command,
        settings: applyFactors({ ...s, ...(workdir ? { projectDir: workdir } : {}) }, extra?.facteurs), confirmer, onEvent,
        preferences, resume: context, memory, restricted: workdir !== undefined,
        ...(extra?.longTaskElapsedMs !== undefined ? { longTaskElapsedMs: extra.longTaskElapsedMs } : {}), ...taskModes(extra) });
    },
  };
}

/** The same encrypted stores and settings in real and fake mode; only the brain changes. */
export function createLearnPorts(o: { learnFile: string; explainFile: string; settingsFile?: string; fake: boolean; paused(): unknown }): LearnPorts {
  const brain: LearnPorts["brain"] = o.fake ? {
    planRoadmap: async (i) => ({ objectif: i.objectif ?? t("learn.level1"), validee: false, maj: new Date().toISOString(),
      etapes: (["learn.level1", "learn.level2", "learn.level3", "learn.zoom.path", "learn.zoom.map"] as const).map((key, n) => ({
        id: `step-${n + 1}`, titre: t(key), minutes: 10, fichiers: ["src/app.ts"], symbole: null, etat: n === 0 ? "en_cours" : "a_faire",
      })) }),
    planTrajet: async (e) => ({ cle: e.cle, empreinte: e.empreinte, notions: ["variable"],
      etapes: Array.from({ length: 3 }, (_, n) => ({ ligne: Math.min(n + 1, e.lignes.length), variables: [{ nom: "total", valeur: String(n) }], appel: null })) }),
    writeSteps: async (e, plan) => ({ cle: e.cle, empreinte: e.empreinte, titre: t("learn.level1"),
      etapes: plan.etapes.map((step) => ({ ...step, texte: t("learn.level2") })),
      recap: t("learn.level1"), idee: t("learn.level1"), surTonCode: t("learn.level2"), notions: plan.notions, exemple: true }),
    verifyStep: async () => ({ tient: true, raison: "" }),
    showCode: async () => ["const total = 1 + 2;", "return total;"],
  } : learnBrain;
  return {
    store: new LearnStore(o.learnFile), cache: new CacheStore(o.explainFile), brain,
    settings: () => loadAppSettings(o.settingsFile).apprentissage,
    saveTestsAuto: (projet, on) => saveTestsAuto(projet, on, o.settingsFile),
    language: getLanguage,
    // A missing, asynchronous or throwing pause gate must never allow a learn request.
    paused: () => { try { return o.paused() !== false; } catch { return true; } },
  };
}

/** Installed only in fake mode: drive the real runner without any network or project disk read. */
export function fakeLearnHooks(runner: LearnRunner) {
  const call = async (route: "attente" | "expliquer" | "feuille" | "verifier" | "evenement", body: unknown): Promise<unknown> => {
    if (runner.paused()) return null;
    switch (route) {
      case "attente": {
        const r = validateWait(body);
        if (!r) return null;
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(), WAIT_MS);
        try { return { ordres: await runner.wait(r, stop.signal), ...runner.context(r.projet) }; }
        finally { clearTimeout(timer); }
      }
      case "expliquer": { const r = validateExplain(body); return r ? runner.explain(r) : null; }
      case "feuille": { const r = validateRoadmapRequest(body, runner.allowedFiles(
        typeof body === "object" && body !== null && typeof (body as { projet?: unknown }).projet === "string" ? (body as { projet: string }).projet : null)); return r ? runner.roadmap(r) : null; }
      case "verifier": { const r = validateVerify(body); return r ? runner.verify(r) : null; }
      case "evenement": { const e = validateEvent(body); if (!e) return null; runner.event(e); return { ok: true }; }
      default: return null;
    }
  };
  return {
    __sageLearn: (body: unknown) => { const e = validateEvent(body); if (e && !runner.paused()) runner.event(e); },
    // a live wait takes what is queued at once; aborted right after, it gives [] when nothing is (never a held slot)
    __sageLearnOrders: () => {
      const ac = new AbortController();
      const orders = runner.wait({ fenetre: "0123456789abcdef", projet: runner.currentProject() }, ac.signal);
      ac.abort();
      return orders;
    },
    __sageLearnCall: call,
  };
}

async function main(): Promise<void> {
  // A second copy would share the voice service and run every command (and every "oui") twice.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  await app.whenReady();
  installQuietMode();
  app.dock?.hide();
  if (!rootFound) {
    setLanguage(languageOf("auto", app.getLocale()));
    openRootPicker();
    return;
  }
  // Fake mode reads and writes its temporary settings; real mode uses the existing atomic settings path.
  const settingsFile = FAKE ? process.env.SAGE_SETTINGS_FILE ?? join(tmpdir(), "sage-fake-settings.json") : undefined;
  if (settingsFile && !existsSync(settingsFile)) copyFileSync(join(ROOT, "settings.json"), settingsFile);
  const settings = loadAppSettings(settingsFile);
  const configuredRvcDir = (() => {
    try {
      const data = JSON.parse(readFileSync(settingsFile ?? join(ROOT, "settings.json"), "utf8"));
      const value = data?.voice_service?.rvc_dir;
      return typeof value === "string" ? value : undefined;
    } catch {
      return undefined;
    }
  })();
  const systemLang = languageOf("auto", app.getLocale());
  setLanguage(languageOf(settings.language, app.getLocale()));
  // Fake mode (demos, end-to-end tests) never touches the user's real progression.
  const growthFile = FAKE ? process.env.SAGE_GROWTH_FILE ?? join(tmpdir(), "sage-fake-croissance.json")
    : join(ROOT, "data", "croissance.json");
  // First launch: decided before the overlay exists, so the desktop orb is never shown under the onboarding.
  const onboardingFile = FAKE ? process.env.SAGE_ONBOARDING_FILE ?? join(dirname(growthFile), "onboarding.json")
    : join(ROOT, "data", "onboarding.json");
  const modelPaths = rvcPaths(FAKE ? dirname(onboardingFile) : ROOT, app.getPath("userData"), app.isPackaged && !FAKE, configuredRvcDir);
  // The name lives outside the project tree (userData), where no Claude task works and no backup walks.
  const identityFile = FAKE ? process.env.SAGE_IDENTITY_FILE ?? join(dirname(growthFile), "identite.json")
    : join(app.getPath("userData"), "identite.json");
  // Fake mode never touches the user's real memory.
  const memoryFile = FAKE ? process.env.SAGE_MEMORY_FILE ?? join(tmpdir(), "sage-fake-memoire.json")
    : join(ROOT, "data", "memoire.json");
  const journalFile = FAKE ? process.env.SAGE_JOURNAL_FILE ?? join(tmpdir(), "sage-fake-journal.json")
    : join(ROOT, "data", "journal.json");
  const suggestionsFile = FAKE ? process.env.SAGE_SUGGESTIONS_FILE ?? join(tmpdir(), "sage-fake-suggestions.json")
    : join(ROOT, "data", "suggestions.json");
  // Editor heartbeats (plan 12): kept in data/travail.json, saved at most 30 s after a change and on quit.
  const workFile = FAKE ? process.env.SAGE_WORK_FILE ?? join(tmpdir(), "sage-fake-travail.json") : join(ROOT, "data", "travail.json");
  // Notions met in learning mode (plan 16): never shown, erased with the memory, encrypted like it.
  const progressionFile = FAKE ? process.env.SAGE_PROGRESSION_FILE ?? join(tmpdir(), "sage-fake-progression.json")
    : join(ROOT, "data", "progression.json");
  // Greetings, preferences and project tasks (plan 17): encrypted, erased with the memory, never in the project tree.
  const ritualsFile = FAKE ? process.env.SAGE_RITUALS_FILE ?? join(tmpdir(), "sage-fake-rituels.json")
    : join(ROOT, "data", "rituels.json");
  const learnFile = FAKE ? process.env.SAGE_LEARN_FILE ?? join(tmpdir(), "sage-fake-apprentissage.json")
    : join(ROOT, "data", "apprentissage.json");
  const explainFile = FAKE ? process.env.SAGE_EXPLAIN_FILE ?? join(tmpdir(), "sage-fake-explications.json")
    : join(ROOT, "data", "explications.json");
  // Encryption at rest of exactly these files: key first, then the one-time migration, then the first read.
  const protectedFiles = [memoryFile, journalFile, workFile, suggestionsFile, identityFile, progressionFile, ritualsFile, learnFile, explainFile];
  if (!(await unlockData(protectedFiles))) return;
  const migration = encryptAtRest(protectedFiles);
  if (migration.encrypted || migration.failed || migration.left) {
    log(`[chiffrement] ${migration.encrypted} chiffré(s), ${migration.failed} échec(s) (laissés intacts), ${migration.left} illisible(s) laissé(s) tels quels\n`);
  }
  let onboarding: OnboardingData = startOnboarding(onboardingFile,
    { fake: FAKE, force: FAKE && process.env.SAGE_ONBOARDING === "1", providerOffer: process.env.SAGE_PROVIDER_OFFER === "1", migrate: migrateLegacy(identityFile) });
  const firstLaunch = !onboarding.done; // a replay must never turn an existing user into a first launch
  // An existing install gets the provider choice once (provider step only); never in fake mode without SAGE_ONBOARDING=1 nor in quiet e2e runs.
  let providerOnly = shouldOfferProvider(onboarding, { fake: FAKE, force: FAKE && process.env.SAGE_ONBOARDING === "1", quiet: process.env.SAGE_E2E_QUIET === "1", providerOffer: process.env.SAGE_PROVIDER_OFFER === "1" });
  // The provider-only offer holds nothing back: the orb, the microphone, the hotkey and voice tasks stay available behind it.
  let onboardingActive = shouldOpenOnboarding(onboarding);
  overlayHeld = onboardingActive;
  const win = createOverlay();
  // the orb's place: sent at each load of the page, which moves the orb by itself afterwards; the tray puts it back
  let orbNow = settings.orbe;
  const moveOrb = (place: OrbPlace | null) => {
    orbNow = place;
    try { saveOrbe(place, settingsFile); } catch { log("[app] settings.json : orb-place\n"); } // kept for the session
  };
  win.webContents.on("did-finish-load", () => sendTo(win, "orb", orbNow));
  const fitOverlay = () => { if (!win.isDestroyed()) win.setBounds(screen.getPrimaryDisplay().workArea); };
  screen.on("display-metrics-changed", fitOverlay);
  screen.on("display-added", fitOverlay);
  screen.on("display-removed", fitOverlay);
  const page = loadLatch(win.webContents); // at once: the page may finish loading during the awaits below
  // The question before an agent is connected or disconnected, in the overlay page. The overlay is shown without focus and
  // may be hidden: it comes to the front with the keyboard, or Escape and Tab would go to the app underneath.
  const agentConfirm = makeAgentConfirm({ ipc: ipcMain, win, cancelLabel: () => t("agents.dialog.cancel"),
    front: () => { app.focus({ steal: true }); win.show(); win.focus(); } });
  if (FAKE && process.env.SAGE_VOICELOG === "1") openVoiceLog(); // end-to-end test of Debug ▸ Log voix

  const service = FAKE ? null : startVoiceService({
    command: settings.python, args: ["-m", "voice"], cwd: ROOT, log,
    ...(modelPaths.serviceDir ? { env: { SAGE_RVC_DIR: modelPaths.serviceDir } } : {}),
  });
  const fakeVoice = FAKE ? new FakeVoice() : null;
  const realVoice = FAKE ? null : new VoiceClient(`ws://127.0.0.1:${settings.voicePort}`, {
    prepare: PREPARED_PHRASES, prepareWorld: WORLD_PHRASES, // the coach's phrases are in it, whenever the coach is turned on
  });
  realVoice?.setListeningLanguage(getLanguage());
  const voice = fakeVoice ?? realVoice!;

  let confirmationPending = false;
  let typingOpen = false;
  const ui: UiPort = {
    canConfirm: true,
    ready: () => page.loaded, // a phrase sent before the page listens is lost: its announcement would never end
    render: (view) => {
      confirmationPending = view.confirm !== null;
      if (confirmationPending) typingOpen = false;
      sendTo(win, "view", { ...view, animations: effectiveAnimations(settings.animations, systemPreferences.getAnimationSettings().prefersReducedMotion) });
    },
    play: (id, audioPath, ms, more) => sendTo(win, "play", { id, url: audioPath ? pathToFileURL(audioPath).href : null, ms, more: more === true }),
    playNext: (id, audioPath, ms, more) => sendTo(win, "play-next", { id, url: audioPath ? pathToFileURL(audioPath).href : null, ms, more }),
    notes: (visible) => sendTo(win, "notes", visible),
    cut: () => sendTo(win, "cut"), // a video came in front: the screen stops the phrase now
    coachPlay: (id, audioPath, ms) => sendTo(win, "coach-play", { id, url: pathToFileURL(audioPath).href, ms }), // its own channel
  };
  const brain = createBrain(FAKE, app, process.env.SAGE_ROUTER_FAKE, settingsFile);

  let escapeOn = false;
  const onPhase = (phase: Phase) => {
    const want = wantsEscape(phase); // never steal Escape from other apps during a long task
    if (want && !escapeOn) escapeOn = globalShortcut.register("Escape", () => {
      if (agentConfirm.refuse()) return; // this shortcut takes the key before the dialog sees it (the menu is still open behind)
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
  const loadedMemory = loadMemory(memoryFile, new Date(), bonuses(loaded.data));
  const memory: MemoryPort = {
    load: () => loadedMemory.data,
    save: (m) => saveMemory(memoryFile, m),
    warning: loadedMemory.warning,
    // fake mode only: the end-to-end tests pick the project folder their emergent signatures belong to
    get projectDir() { return FAKE && process.env.SAGE_PROJECT_DIR ? process.env.SAGE_PROJECT_DIR : loadBrainSettings().projectDir; },
  };
  const loadedProgression = loadProgression(progressionFile);
  const progression: ProgressionPort = { load: () => loadedProgression.data, save: (d) => saveProgression(progressionFile, d),
    warning: loadedProgression.warning };
  const loadedJournal = loadJournal(journalFile);
  let journalNow = loadedJournal.data; // the rituals read the habits from the entries the orchestrator last saved
  const journal: JournalPort = { load: () => loadedJournal.data, save: (j) => { journalNow = j; return saveJournal(journalFile, j); }, warning: loadedJournal.warning };
  const loadedSuggestions = loadSuggestions(suggestionsFile);
  const suggestions: SuggestionsPort = { load: () => loadedSuggestions.data, save: (d) => saveSuggestions(suggestionsFile, d),
    warning: loadedSuggestions.warning };
  let orchRef: Orchestrator | undefined;
  const work = new WorkHolder(workFile, {
    onChanged: () => orchRef?.workChanged(),
    onError: () => log("[battements] enregistrement impossible\n"),
  });
  if (work.warning) log("[battements] données indisponibles ou mises de côté\n"); // announced from plan 13 on (F10)
  // The token file lives outside data/: it never goes into the backup. Fake mode starts the server only when asked.
  const beatTokenFile = FAKE ? process.env.SAGE_BEAT_TOKEN_FILE ?? join(tmpdir(), "sage-fake-battements.json") : TOKEN_PATH;
  let agentsNow = { agentsPause: settings.agentsPause, surveillance: settings.surveillance };
  // Fake mode never touches the user's ~/.claude or ~/.codex: the e2e give their own home.
  const agentsHome = FAKE ? process.env.SAGE_AGENTS_HOME ?? join(tmpdir(), "sage-fake-agents") : homedir();
  const agentFiles = defaultAgentFiles(agentsHome, dirname(beatTokenFile));
  // Disconnect revokes ingestion: Claude Code / Codex beats are dropped once their hooks left the real config (read every 3 s at most).
  const connectedOnly = makeIngestGate(agentFiles);
  // The only caller of recency.note is onBeats (hooks): the watcher's sink goes straight to work.beats, so no chain of attributions.
  const recency = new HookRecency();
  const watcher = new FallbackWatcher({ watch: fsWatch, now: Date.now, sink: (b) => { const kept = connectedOnly(b); if (kept.length) void work.beats(kept); }, recency,
    paused: () => agentsNow.agentsPause });
  const readIf = (p: string) => { try { return existsSync(p) ? readFileSync(p, "utf8") : null; } catch { return null; } };
  let themeNow = { theme: settings.theme, themeAuto: settings.themeAuto }; // read once; the menu keeps it current
  let feelNow = { speed: settings.speed, intonation: settings.intonation };
  let languageNow = settings.language;
  // the session value changes even when the save fails, as in the orchestrator: the tray shows what the Sage really does
  const muetNow = sessionSetting(settings.muet, (on) => saveMuet(on, settingsFile));
  const affichageNow = sessionSetting(settings.affichage, (v) => saveAffichage(v, settingsFile));
  const aideNow = sessionSetting(settings.aideCode, (v) => saveAideCode(v, settingsFile));
  // one permission for the activity context and for « je regarde quoi ? »
  const titleAccess = makeTitleAccess({
    initial: settings.titresNavigateur,
    show: async () => {
      app.focus({ steal: true }); // menu-bar app: the question must not open behind the browser
      return (await dialog.showMessageBox({ type: "question", title: t("app.name"), message: t("dialog.titles.message"),
        detail: t("dialog.titles.detail", { name: t("app.name") }), buttons: [t("dialog.titles.allow"), t("dialog.titles.deny")],
        defaultId: 1, cancelId: 1, noLink: true })).response; // « Pas maintenant » by default: never accepted by a stray Enter
    },
    save: (v) => saveTitresNavigateur(v, settingsFile),
  });
  let codexStatus: "connecte" | "installe" | "absent" = "absent";
  const self: SelfPort = {
    language: () => languageNow,
    setLanguage: (lang) => { saveLanguage(lang, settingsFile); languageNow = lang; setLanguage(languageOf(lang, app.getLocale())); realVoice?.setListeningLanguage(getLanguage());
      tray?.refreshMenu(); // the tray labels follow the new language at once
    },
    theme: () => themeNow,
    setTheme: (v) => { saveTheme(v, settingsFile); themeNow = { ...themeNow, theme: v }; },
    setThemeAuto: (on) => { saveThemeAuto(on, settingsFile); themeNow = { ...themeNow, themeAuto: on }; },
    voiceFeel: () => feelNow,
    // saved first (a refused value throws before anything changes), then applied live: no restart of the voice service
    setVoiceFeel: (f) => { saveVoiceFeel(f, settingsFile); feelNow = { ...feelNow, ...f }; realVoice?.setFeel(f); },
    readListen: () => readListen(settingsFile),
    confirmation: () => loadBrainSettingsSafely(() => loadBrainSettings(settingsFile)).confirmation, // read at each menu render: never throws
    addWakeVariant: (v) => addWakeVariant(v, settingsFile),
    setSilenceMs: (ms) => setSilenceMs(ms, settingsFile),
    setConfirmation: (v) => saveConfirmation(v, settingsFile),
    muet: muetNow.get,
    setMuet: muetNow.set, // a failed write throws: the orchestrator says it was not saved
    aideCode: aideNow.get,
    setAideCode: aideNow.set,
    affichage: affichageNow.get,
    setAffichage: affichageNow.set,
    provider: () => chosenProvider(() => loadBrainSettings(settingsFile)), // a broken settings.json keeps Claude: the menu still opens
    setProvider: (provider) => saveProvider(settingsFile ?? join(ROOT, "settings.json"), provider),
    // the user's trust switches, read at each menu render and each task (a broken settings.json reads as all off)
    grants: () => loadBrainSettingsSafely(() => loadBrainSettings(settingsFile)).grants,
    setGrant: (key, on) => saveGrant(key, on, settingsFile), // atomic (temp file + rename); a failed write throws
    readBacklog: () => (FAKE ? null : readIf(join(ROOT, "docs", "ameliorations.md"))),
    // Auto-évolution: the same file readBacklog reads (temp file + rename); the fake mode never touches the repository
    appendBacklog: (texte) => (FAKE ? Promise.resolve({ ok: true, reason: "" }) : appendBacklogLine(ROOT, texte)),
    readLog: () => (FAKE ? null : readIf(join(LOG_DIR, "sage.log"))),
  };
  const improve = makeImprover({ repo: ROOT, base: join(app.getPath("userData"), "ameliorations") });
  if (!FAKE) await improve.cleanupAll().catch((e) => log(`[amelioration] nettoyage impossible : ${e}\n`)); // copies left by a crash or a quit
  const agents = makeAgentsPort({
    files: agentFiles,
    runtime: process.execPath, script: join(app.getAppPath(), "dist", "bin", "grand-sage-beat.cjs"),
    confirm: (q) => agentConfirm.confirm(q),
    inform: (message, detail) => {
      app.focus({ steal: true });
      void dialog.showMessageBox(win, { type: "info", title: t("app.name"), message, detail, buttons: ["OK"], noLink: true });
    },
    settings: () => agentsNow,
    onSurveillance: (list) => watcher.set(watchable(list, work.data())),
    saveAgents: (v) => { saveAgents(v, settingsFile); agentsNow = { agentsPause: v.pause ?? agentsNow.agentsPause, surveillance: v.surveillance ?? agentsNow.surveillance }; },
    currentProject: () => work.data().battements.at(-1)?.project ?? null,
    refresh: () => orchRef?.refresh(),
  });
  // Rituals (plan 17): the folders offered on the « projets » page are the recent ones (memory summaries, heartbeats); never logged.
  const knownProjects = (): string[] => orchRef?.offeredProjects() ?? [];
  const ritualStore = new RitualStore(ritualsFile);
  const ritualBase = {
    store: ritualStore,
    openProject: makeOpenProject({ known: knownProjects, exec: openExec }),
    activity: () => activityTimes(work.data().battements, journalNow.entries, Date.now()),
  };
  const ritualPorts: RitualPorts = FAKE ? fakeRitualPorts(ritualBase, () => loadAppSettings(settingsFile).rituels) : {
    ...ritualBase,
    snapshot: (dir) => projectSnapshot(dir),
    write: (i) => writeRitual(i),
    search: (p) => searchMorning(p),
    settings: () => loadAppSettings(settingsFile).rituels,
  };
  let coachRef: Coach | null = null; // built just below, once the orchestrator it speaks through exists
  let pregameRef: Pregame | null = null; // plan 23: the pre-game coach, built with it
  let reportRef: Report | null = null; // plan 24: the post-game report, built after the pre-game coach
  const orch = new Orchestrator(voice, ui, brain, {
    agents, rituals: ritualPorts,
    // « cache » / « montre » reach an open report too, shown or hidden (plan 24 R1); said with only the report up, « cache »
    // hides that report alone (R22)
    coach: { ...coachVoice({ coach: () => coachRef, pregame: () => pregameRef, report: () => reportRef }),
      // « oui » to the card's rune offer: offered() is read at once, accept() never waits for the write
      runes: { offered: () => pregameRef?.offered() ?? false, accept: () => pregameRef?.accept() },
      // the ring menu's « Coach League » page: the tray's own savers, defined below (called only once the app runs)
      switches: { settings: () => coachNow, setActif: (on) => setCoachActif(on), setFunction: (f, on) => setCoachFunction(f, on),
        setPersonnel: (on) => setCoachPersonnel(on), listed: () => coachListed() } },
    // The Sage has no global pause yet: only an orchestrator not built yet refuses (fail-closed). « pause une heure »,
    // auto: false and a video in front are handled by the runner itself and leave the user's clicks working.
    learn: createLearnPorts({ learnFile, explainFile, settingsFile, fake: FAKE, paused: () => orchRef === undefined }),
    listenTimeoutMs: settings.listenTimeoutMs, onPhase, shortcuts: settings.shortcuts,
    animations: effectiveAnimations(settings.animations, systemPreferences.getAnimationSettings().prefersReducedMotion),
    open: (target) => void openTarget(target, openDeps),
    ...(FAKE || process.platform !== "darwin" ? {} : { watching: () => readWatching(execRunner, titleAccess), system: (ask) => readSystem(ask) }),
    growth, work, onEvolved: () => tray?.refreshMenu(), onHeardLog: logHeard, onReload: reload,
    memory, progression, onMemoryChanged: () => sendMemory(),
    journal, narrate: FAKE ? fakeNarrate : (j, p, t, signal) => narrate(j, p, t, undefined, undefined, undefined, signal),
    nameSkill: FAKE ? fakeNameSkill : (req) => nameSkill(req.lignes, req.consigne),
    // read through the protected store at the moment of the greeting (at most every 5 min); the name is never logged
    nameCall: () => loadIdentity(identityFile).identity,
    suggestions, self, improve: FAKE ? undefined : improve, onSuggestionsChanged: () => sendSuggestions(),
    onImprovementReady: (v) => openImprovement(v, "pret"),
    // the installed app rebuilds itself; the development app (npm run app) only needs to reload the merged code
    onUpdateRequested: () => (app.isPackaged ? void updater.run((line) => orch.updateAnswer(line), () => tray?.refreshMenu()) : reload()),
    updateRestarts: () => !app.isPackaged || (PERSONAL && !isCurrent()),
    onSettingsChanged: () => tray?.refreshMenu(),
    codexStatus: () => codexStatus,
    openMemoire, openImprovements: openSuggestions, openOnboarding, openExport: () => exportAction?.(),
  });

  orchRef = orch;

  // League coach (plan 21): off by default. Its settings live in a session copy, read again after each change from the tray.
  // Real mode reads only the game's local API, verified with Riot's root; fake mode needs the test server's port and CA, or has no coach.
  let coachNow = settings.coach;
  const coachLog = (line: string) => log(`[coach] ${line}\n`); // codes and counts only
  // The coach's fake mode (another CA for both local APIs, a lockfile anywhere, a builds file, the e2e hooks, the memory
  // key store) only in a fake run of a development build: the installed app always reads the real client with Riot's root.
  const COACH_FAKE = devFakeRun(FAKE, app.isPackaged);
  const coachPort = COACH_FAKE ? Number(process.env.SAGE_COACH_PORT) : NaN;
  const coachCa = COACH_FAKE && process.env.SAGE_COACH_CA_FILE ? readIf(process.env.SAGE_COACH_CA_FILE) : null;
  const liveClient: LiveClient | null = !COACH_FAKE ? createLiveClient({ ca: RIOT_ROOT_CA_PEM })
    : Number.isInteger(coachPort) && coachPort > 0 && coachPort < 65536 && coachCa ? createLiveClient({ ca: coachCa, port: coachPort }) : null;
  const coachWatcher = liveClient ? createWatcher({ client: liveClient, wanted: () => coachNow.actif, now: Date.now,
    onTlsFailure: tlsNotice({ announce: (l) => orch.announce(l), log }), log: coachLog }) : null;
  const fakeCoachLines: string[] = [];
  // Plan 22: the win model. The placeholder weights are « no model » outside fake mode: no chip, no message 2 or 3, no curve
  // (the post-game report is shown without it).
  const winModel = winModelOf({ weights: WIN_WEIGHTS, fake: FAKE, packaged: app.isPackaged, log: coachLog });
  const coachListed = () => listedFunctions(coachNow, { modelReady: winModel !== null });
  const realEngine = createEngine({ defs: coachDefs(winModel),
    enabled: (f) => effective(coachNow, f), plan: () => pregameRef?.matchPlan() ?? null, log: coachLog }); // plan 23's match plan
  const coachEngine: Engine = FAKE ? { handle: (e, now) => { const l = realEngine.handle(e, now); if (l) fakeCoachLines.push(l.fr); return l; } } : realEngine;
  let coachWin: CoachWindowPort | null = null; // created at the first game only
  const coachWindow = () => coachWin ??= createCoachWindow({ BrowserWindow, display: () => screen.getPrimaryDisplay().bounds,
    preload: join(here, "coachPreload.cjs"), page: join(here, "../ui/coach.html") });
  const fakeSaid: string[] = []; // e2e only: the coach's Japanese phrases, in order
  const coachSpeak = (jp: string) => { if (FAKE) fakeSaid.push(jp); void orch.coachSpeak(jp).catch(() => undefined); };
  const coach = coachWatcher ? makeCoach({ settings: () => coachNow, watcher: coachWatcher, engine: coachEngine, window: coachWindow,
    speak: coachSpeak, announce: (l) => orch.announce(l),
    windowMode: FAKE ? () => null : () => readWindowMode(), now: Date.now }) : null;
  coachRef = coach;
  // Plan 23: the pre-game coach. The builds table is the committed one (empty until it is built from public games); a
  // fake run may name its own file. The League client is found from its lockfile only and verified with Riot's root; a
  // fake run needs its lockfile and the test CA, or has no pre-game coach.
  let buildsRaw: unknown = BUILDS;
  const buildsFile = COACH_FAKE ? process.env.SAGE_COACH_BUILDS_FILE : undefined;
  if (buildsFile) {
    try { buildsRaw = JSON.parse(readIf(buildsFile) ?? "null"); } catch { buildsRaw = null; }
  }
  const loadedBuilds = loadBuilds(buildsRaw);
  if (loadedBuilds === null) coachLog("builds-refused");
  const builds = loadedBuilds ?? EMPTY_BUILDS;
  const lcuLockfile = COACH_FAKE ? process.env.SAGE_COACH_LCU_LOCKFILE : undefined;
  const lcuCa = !COACH_FAKE ? RIOT_ROOT_CA_PEM : lcuLockfile && coachCa ? coachCa : null;
  const fakeNotices: string[] = []; // e2e only: the pre-game notices said
  const noticeLine = (l: Line) => { if (COACH_FAKE) fakeNotices.push(l.fr); orch.announce(l); };
  const lcuWatcher = lcuCa ? createLcuWatcher({
    lockfile: lcuLockfile ? () => readLockfile(undefined, lcuLockfile) : () => readLockfile(),
    connect: (auth) => createLcuClient({ ca: lcuCa, auth }),
    wanted: () => coachNow.actif && (["plan", "runes", "profils", "pourcentage", "apresPartie"] as const).some((f) => effective(coachNow, f)),
    wantsIdentity: () => effective(coachNow, "profils"), // the puuid and the region: only for the profiles
    // plan 24: asked again before each end-of-game read; only while the report has a use for them (R24): no read after an
    // ARAM, a TFT game, a remake, or once the open report has its stats
    wantsEog: () => coachNow.actif && effective(coachNow, "apresPartie") && (reportRef?.wantsStats() ?? false),
    now: Date.now, onNotice: lcuNotice({ announce: noticeLine, log }), log: coachLog,
  }) : null;
  // The user's Riot key: the Keychain in the real app, memory only in a fake run (the real Keychain is never touched there).
  const riotKeys = createRiotKeyStore(COACH_FAKE ? { memory: true } : { run: credentialRunner() });
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  // No web call at all in a fake run; the profiles stop as soon as the coach or profils is switched off (A-I1), and keep
  // to Riot's ten calls every ten seconds for a development key (A-M7).
  const profiles = FAKE ? null : createProfiles({
    web: createRiotWeb({ key: () => riotKeys.get(), http: fetchRiotWebHttp(), limiter: createLimiter({ now: Date.now, sleep }, PROFILES_LIMITS), log: coachLog }),
    now: Date.now, sleep, log: coachLog, wanted: () => effective(coachNow, "profils"),
  });
  // One writer per launch, the only writer of the client; the id of the Sage's own page in userData (a temporary one in e2e).
  const runeWriter = createRuneWriter({ client: () => lcuWatcher?.client() ?? null,
    owned: ownedPageFile(join(app.getPath("userData"), "coach-runes.json")), log: coachLog, runesOn: () => effective(coachNow, "runes") });
  let cardPort: CoachCardPort | null = null; // created at the first card only
  let lastCard: CardView | null = null;
  const cardWindow = (): CoachCardPort => {
    if (!cardPort) {
      const real = createCoachCard({ BrowserWindow, display: () => screen.getPrimaryDisplay().bounds,
        preload: join(here, "coachCardPreload.cjs"), page: join(here, "../ui/coachCard.html") });
      cardPort = { ...real, card: (v) => { lastCard = v; real.card(v); } };
    }
    return cardPort;
  };
  // Plan 24: the points to work on, one small file in userData (a temporary one in e2e), read once per launch at its first use.
  const lessons = lessonFile(join(app.getPath("userData"), LESSONS_FILE));
  const pregame = lcuWatcher ? makePregame({ settings: () => coachNow, watcher: lcuWatcher, coach, card: cardWindow, builds, model: winModel,
    speak: coachSpeak, writer: runeWriter, profiles, riotKey: riotKeys, announce: noticeLine, log: coachLog,
    lessons: (c) => lessons.read(c, dayOf(new Date())) }) : null;
  pregameRef = pregame;
  // Plan 24: the post-game report, built after the pre-game coach so that its coach listener runs after that one's (the
  // plan of the game is read at the game's start). Its window is made at its first report only.
  let reportPort: CoachReportPort | null = null;
  let lastReport: ReportView | null = null; // e2e hook: the last view sent
  let reportShown = false; // e2e hook: the window's last show or hide (a hidden test run never puts it on screen)
  const reportWindow = (): CoachReportPort => {
    if (!reportPort) {
      const real = createCoachReport({ BrowserWindow, display: () => screen.getPrimaryDisplay().bounds,
        preload: join(here, "coachReportPreload.cjs"), page: join(here, "../ui/coachReport.html") });
      reportPort = { ...real, report: (v) => { lastReport = v; real.report(v); },
        show: () => { reportShown = true; real.show(); }, hide: () => { reportShown = false; real.hide(); } };
    }
    return reportPort;
  };
  const report = coach ? makeReport({ settings: () => coachNow, coach, model: winModel, plan: () => pregameRef?.matchPlan() ?? null,
    lcu: lcuWatcher, window: reportWindow, lessons, speak: coachSpeak, today: () => dayOf(new Date()), log: coachLog }) : null;
  reportRef = report;
  // The tray's Riot key; the key read once from the Keychain when profils is effective (no network): known after a relaunch.
  const riotKeyMenu = riotKeyActions({ store: riotKeys, clipboard: { read: () => clipboard.readText(), clear: () => clipboard.clear() }, profiles,
    announce: (l) => orch.announce(l), changed: () => tray?.refreshMenu(), wanted: () => effective(coachNow, "profils") });
  riotKeyMenu.readOnce();
  // the chip feed is unsubscribed by coach.dispose(); the curve is the report's, disposed with it at quit
  attachWinModel(coach, winModel, { log: coachLog });
  const coachChanged = () => {
    coachNow = loadAppSettings(settingsFile).coach;
    coach?.settingsChanged();
    pregame?.settingsChanged();
    report?.settingsChanged();
    riotKeyMenu.readOnce();
    tray?.refreshMenu();
    orch.refresh(); // the ring menu's coach page shows the same switches as the tray
  };
  const coachSave = (save: () => void) => {
    try { save(); } catch { coachLog("save-failed"); }
    coachChanged();
  };
  const personalGate = makePersonalGate({
    // fake mode answers without a dialog: « Activer à mes risques » only when the test says so
    show: COACH_FAKE ? async () => (process.env.SAGE_COACH_WARN === "accept" ? 1 : 0) : async () => {
      app.focus({ steal: true }); // menu-bar app: the warning must not open behind the game
      return (await dialog.showMessageBox({ type: "warning", title: t("app.name"), message: t("dialog.coach.personal.message"),
        detail: t("dialog.coach.personal.detail"), buttons: [t("dialog.coach.personal.keepOff"), t("dialog.coach.personal.enable")],
        defaultId: 0, cancelId: 0, noLink: true })).response; // « Laisser éteint » by default: never turned on by a stray Enter
    },
    save: (on) => saveCoachPersonnel(on, settingsFile),
  });
  const setCoachPersonnel = async (on: boolean): Promise<boolean> => {
    const level = await personalGate(on);
    coachChanged();
    return level;
  };
  // one path for the tray and the ring menu: returns « Activé » as now saved
  const setCoachActif = (on: boolean): boolean => { coachSave(() => saveCoachActif(on, settingsFile)); return coachNow.actif; };
  // a function not listed right now (a stale tray menu after the personal level went off) writes nothing
  const setCoachFunction = listedOnly({ listed: coachListed, current: (f) => coachNow.fonctions[f],
    save: (f, on) => coachSave(() => saveCoachFunction(f, on, settingsFile)) });
  const coachTrayItem = () => coachMenuItem(coachNow, {
    setActif: (on) => { if (setCoachActif(on) && on) orch.announce({ jp: "了。", fr: t("coach.enabled") }); },
    setFunction: (f, on) => { setCoachFunction(f, on); },
    setPersonnel: (on) => void setCoachPersonnel(on),
    move: (dir) => coachSave(() => saveCoachPosition(dir === "reset" ? DEFAULT_POSITION : nudge(coachNow.position, dir), settingsFile)),
  }, coachListed(), riotKeyMenu.menu());
  if (COACH_FAKE) (globalThis as { __sageCoach?: unknown }).__sageCoach = { // e2e only
    lines: fakeCoachLines, phase: () => coachWatcher?.phase() ?? "idle", setPersonnel: setCoachPersonnel,
    curve: () => report?.curve() ?? null,
    // plan 23: the last card sent, the phrases said, the pre-game notices, and a « oui » as the voice would hear it
    card: () => lastCard, said: fakeSaid, notices: fakeNotices,
    // plan 24: the last report view sent, and whether its window was last shown or hidden
    report: () => lastReport, reportShown: () => reportShown,
    hear: (text: string) => orch.dispatch({ type: "heard", heard: { text, command: text, wake: true, stop: false, confirm: null } }),
  };
  const onCategory = (c: Category) => { orch.setCategory(c); coach?.onCategory(c); pregame?.onCategory(c); report?.onCategory(c); lcuWatcher?.setFront(c); };
  // Fake mode never runs the host's claude/codex: a fixed report (SAGE_FAKE_PROVIDERS overrides it).
  const detect = () => (FAKE ? Promise.resolve(fakeProviderReport(process.env.SAGE_FAKE_PROVIDERS)) : detectProviders(realDetectDeps()));
  void detect().then((providers) => { codexStatus = providers.codex; orch.refresh(); });
  const learnRunner = orch.learnServer();
  if (FAKE && learnRunner) Object.assign(globalThis, fakeLearnHooks(learnRunner));
  const beatServer = !FAKE || process.env.SAGE_BEATS === "1"
    ? await startBeatsSafely(() => startBeatServer({ tokenFile: beatTokenFile, now: () => Date.now(),
      onBeats: (b) => { const kept = connectedOnly(dropPausedAgents(b, agentsNow.agentsPause)); recency.note(kept, Date.now()); if (kept.length) void work.beats(kept); },
      onProject: (p) => orchRef?.projectOpened(p), onDependencies: (d) => work.dependencies(d), learn: learnRunner ?? undefined, log }), log)
    : null;

  // Moments of the day (D11): the opening at start (or at the end of the intro), then a return after a sleep or a lock.
  const fakeMoments: MomentKind[] = [];
  if (FAKE) (globalThis as { __sageMoments?: MomentKind[] }).__sageMoments = fakeMoments; // read by the e2e only
  const moments = makeMoments(new MomentGate({ startLocked: !FAKE && powerMonitor.getSystemIdleState(1) === "locked" }), (m) => {
    orch.moment(m);
    log(`[moments] ${m.kind}\n`); // the kind only: nothing personal
    if (FAKE) fakeMoments.push(m.kind);
  });
  powerMonitor.on("resume", () => moments.wake());
  powerMonitor.on("unlock-screen", () => moments.wake());
  powerMonitor.on("suspend", () => moments.sleep());
  powerMonitor.on("lock-screen", () => moments.sleep());
  const ritualTimer = setInterval(() => orch.tick(), TICK_MS);
  app.on("before-quit", () => clearInterval(ritualTimer));
  if (FAKE) (globalThis as { __sageTick?: unknown }).__sageTick = (at: number) => orch.tick(at); // e2e only: a routine's minute without waiting for it
  if (FAKE) (globalThis as { __sageProject?: unknown }).__sageProject = (p: Parameters<Orchestrator["projectOpened"]>[0]) => orch.projectOpened(p); // e2e only

  // Activity context (spec §5.2): only a category leaves frontApp.ts; never in fake mode (no lsappinfo, osascript or permission).
  const contextWatcher = FAKE || process.platform !== "darwin" ? null : new ContextWatcher({
    exec: execRunner, // execFile without a shell, 1.5 s deadline, clean environment
    // settings.json contexte, read again whenever the file changed on disk (by hand too)
    rules: makeRulesSource(() => statSync(settingsFile ?? join(ROOT, "settings.json")).mtimeMs,
      () => readContextRules(settingsFile)), // damaged or unreadable: the last good rules stay
    titles: titleAccess,
    onCategory,
    selfNames: [app.getName(), "Grand Sage", "Great Sage", "Electron"], // the Sage in front keeps the category (D4)
    mayAsk: () => !onboardingActive, // never before the intro is over
  });
  if (FAKE) (globalThis as { __sageFakeFront?: unknown }).__sageFakeFront = fakeFrontEntry(onCategory);
  watcher.set(watchable(agentsNow.surveillance, work.data())); // off by default: the list is empty until the user opts a project in
  // Onboarding window (first launch and « Rejouer l'intro »): real parts behind installOnboardingIpc, fake voice status in fake mode.
  // The microphone as it was when the window opened (first launch: on). A replay closed while the Sage speaks must not reopen it.
  let micBeforeOnboarding = true;
  const release = () => { // the intro is over (or its window is gone): the desktop orb appears and listening resumes
    if (!onboardingActive) return;
    onboardingActive = false;
    overlayHeld = false;
    if (!win.isDestroyed() && !win.isVisible()) win.showInactive();
    if (micBeforeOnboarding) voice.setListening(true);
    moments.open(); // the first end of the intro only: the gate opens once
    contextWatcher?.start();
  };
  const ONBOARDING_CHANNELS = ["state", "setLanguage", "providers", "setProvider", "rescan", "openFolder", "setName", "finish", "done"].map((c) => `onboarding:${c}`);
  let fakeRvc = FAKE && process.env.SAGE_FAKE_RVC === "1";
  const onboardingVoice = realVoice ?? {
    get status() { return { connected: true, voicevox: true, rvc: fakeRvc, listening: false }; },
    rescan: async () => { fakeRvc = true; return { connected: true, voicevox: true, rvc: true, listening: false }; },
  };
  startOnboardingWindow = () => {
    const askLanguage = firstLaunch && !onboarding.finishedAt;
    const only = providerOnly; // the one-time offer: the file stays done, and the flag is written now so it is never offered twice
    providerOnly = false;
    if (only) onboarding = markProviderAsked(onboardingFile, onboarding);
    else onboarding = replayOnboarding(onboarding); // in memory only: nothing deleted, skills never granted twice
    if (!only) { // the provider-only offer never holds the Sage back (and never steals the focus)
      if (!onboardingActive) micBeforeOnboarding = !realVoice?.status.connected || realVoice.status.listening;
      onboardingActive = true;
    }
    let w: BrowserWindow | undefined;
    try {
      w = new BrowserWindow({
        width: 1100, height: 760, show: !isQuiet() && !only, title: t("onboarding.title", { name: t("app.name") }), backgroundColor: "#000000",
        webPreferences: { preload: join(here, "onboardingPreload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
      });
      const obWin = w;
      if (only) obWin.once("ready-to-show", () => { if (!obWin.isDestroyed()) obWin.showInactive(); });
      onboardingWin = obWin;
      installOnboardingIpc(ipcMain, obWin, {
        root: modelPaths.onboardingRoot, rvcDir: modelPaths.onboardingDir,
        store: { path: onboardingFile, get: () => onboarding, set: (d) => { onboarding = d; } },
        voice: onboardingVoice,
        ...(only ? { only: "provider" as const } : {}),
        language: {
          ask: askLanguage, current: getLanguage, system: () => systemLang,
          save: (lang) => {
            self.setLanguage!(lang);
            obWin.setTitle(t("onboarding.title", { name: t("app.name") }));
            orch.refresh();
            return true;
          },
        },
        provider: {
          detect,
          save: (p) => saveProvider(settingsFile ?? join(ROOT, "settings.json"), p),
        },
        saveIdentity: (identity) => saveIdentity(identityFile, identity),
        grant: (ids, now) => orch.grantBirth(ids, now),
        openPath: (p) => (FAKE ? Promise.resolve("") : shell.openPath(p)),
        onDone: () => { if (!obWin.isDestroyed()) obWin.close(); },
        reduced: () => effectiveAnimations(settings.animations, systemPreferences.getAnimationSettings().prefersReducedMotion) === "reduit",
      });
      obWin.on("closed", () => {
        for (const c of ONBOARDING_CHANNELS) ipcMain.removeHandler(c);
        if (onboardingWin === obWin) onboardingWin = null;
        release();
      });
      void obWin.loadFile(join(here, "../ui/onboarding.html"));
    } catch (e) { // no window: the Sage stays usable (never blocked behind an intro that cannot show)
      log(`[intro] window not created: ${e instanceof Error ? e.name : "error"}\n`);
      for (const c of ONBOARDING_CHANNELS) ipcMain.removeHandler(c);
      if (w && !w.isDestroyed()) w.destroy();
      if (onboardingWin === w) onboardingWin = null;
      release();
      return;
    }
    if (!only) app.focus({ steal: true });
  };
  if (onboardingActive) openOnboarding();
  else {
    moments.open();
    contextWatcher?.start();
    if (providerOnly) openOnboarding(); // the one-time offer, beside a Sage that already listens
  }
  memorySource = { snapshot: () => orch.memorySnapshot() };
  suggestionsSource = { snapshot: () => orch.suggestionsSnapshot() };
  orch.detectAll(); // suggestions from what was observed before this start

  // « Exporter mes données » (GDPR access and portability): explicit, one file, plaintext, in a folder chosen in the native dialog.
  // Only the data files below go in; never the Keychain key, the recovery file, the backup config or the beat token.
  const exportSources = [
    { name: "memoire.json", path: memoryFile, protected: true },
    { name: "journal.json", path: journalFile, protected: true },
    { name: "travail.json", path: workFile, protected: true },
    { name: "suggestions.json", path: suggestionsFile, protected: true },
    { name: "identite.json", path: identityFile, protected: true },
    { name: "progression.json", path: progressionFile, protected: true },
    { name: "rituels.json", path: ritualsFile, protected: true },
    { name: "apprentissage.json", path: learnFile, protected: true },
    { name: "explications.json", path: explainFile, protected: true },
    { name: "croissance.json", path: growthFile, protected: false },
    { name: "onboarding.json", path: onboardingFile, protected: false },
  ];
  let exporting = false;
  exportAction = () => {
    if (exporting) return;
    exporting = true;
    void (async () => {
      try {
        const ask = await dialog.showMessageBox({ type: "warning", buttons: [t("dialog.export.pickFolder"), t("dialog.export.cancel")], defaultId: 1, cancelId: 1,
          message: t("dialog.export.message"),
          detail: t("dialog.export.warning") });
        if (ask.response !== 0) return;
        const pick = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
        const dir = pick.filePaths[0];
        if (pick.canceled || !dir) return;
        work.flush(); // the working time waiting for its 30 s save goes into the export
        const r = writeExport(dir, { sources: exportSources, settingsPath: join(ROOT, "settings.json"), root: ROOT });
        if (!r.ok) {
          log("[export] échec\n");
          await dialog.showMessageBox({ type: "error", buttons: [t("dialog.export.close")], message: t("dialog.export.failed"),
            detail: r.reason === "destination" ? t("dialog.export.badDestination") : t("dialog.export.writeFailed") });
          return;
        }
        log(`[export] ok : ${r.count} éléments, ${r.unreadable.length} illisible(s)\n`);
        const note = r.unreadable.length ? t("dialog.export.unreadable", { files: r.unreadable.join(", ") }) : "";
        const done = await dialog.showMessageBox({ type: "info", buttons: [t("dialog.export.showInFinder"), t("dialog.export.close")], defaultId: 1, cancelId: 1,
          message: t("dialog.export.done"),
          detail: t("dialog.export.doneDetail", { file: r.file, note }) });
        if (done.response === 0) shell.showItemInFolder(r.file);
      } finally {
        exporting = false;
      }
    })();
  };

  // encrypted backup of data/*.json to the private repository, once a day (key in the macOS Keychain)
  const backupDir = join(app.getPath("userData"), "sauvegarde");
  const backupOpts = (remote: string) => ({ dataDir: join(ROOT, "data"), workDir: join(backupDir, "depot"), remote,
    sshKey: join(backupDir, "cle_github"), key: keychainKey(credentialRunner()) });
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
    if (r.ok && asked) orch.announce({ jp: "了。記憶を保存しました。", fr: t("backup.announce.ok") });
    if (!r.ok) orch.announce({ jp: "告。記憶の保存に失敗しました。", fr: t("backup.announce.failed", { reason: r.reason }) });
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
        const { response } = await dialog.showMessageBox({ type: "warning", buttons: [t("dialog.restore.confirm"), t("dialog.restore.cancel")], defaultId: 1, cancelId: 1,
          message: t("dialog.restore.message"),
          detail: t("dialog.restore.detail") });
        if (response !== 0) return;
        work.flush(); // the current working time is put aside with the rest
        const r = await restore(backupOpts(c.remote));
        log(`[sauvegarde] restauration ${r.ok ? `ok : ${r.files.join(", ")}` : `échec : ${r.reason}`}\n`);
        if (r.ok) {
          // neither a late beat nor the quit may write the old working time over the restored file (F4)
          work.discard();
          watcher.close();
          void beatServer?.close();
          reload();
        } else orch.announce({ jp: "告。復元に失敗しました。", fr: t("backup.announce.restoreFailed", { reason: r.reason }) });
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
    onHeard, setTypingOpen: (on) => { typingOpen = on; }, onOrb: moveOrb,
  });
  fakeVoice?.onHeard(onHeard);
  realVoice?.onHeard(onHeard);
  realVoice?.onStatus((status) => {
    if (onboardingWin && !onboardingWin.isDestroyed()) {
      onboardingWin.webContents.send("onboarding:voiceStatus", { voicevox: status.voicevox, rvc: status.rvc });
    }
    if (onboardingActive) realVoice.setListening(false);
    orch.refresh();
  });
  realVoice?.start();
  fakeVoice?.start();

  ipcMain.on("speech-ended", (_e, id) => orch.speechDone(String(id)));
  ipcMain.on("coach-ended", coachEndedHandler(win, (id) => orch.coachSpeechDone(id))); // the overlay only, a coach id only
  ipcMain.on("click", (_e, id, ok, all) => {
    // the evolution's « Passer » button is the Escape of the sequence (the reducer jumps to the emblem)
    if (id === "evo-skip") orch.dispatch({ type: "escape" });
    else orch.dispatch({ type: "click", id: String(id), ok: ok === true, all: all === true });
  });
  ipcMain.on("memoire-forget", (_e, kind, id) => orch.forgetMemoryItem(String(kind) as MemoryKind, String(id)));
  ipcMain.on("memoire-forget-all", () => orch.forgetAllMemory()); // memory, journal, progression and both learn stores (including corrupt copies)
  ipcMain.on("note-close", noteCloseHandler(win, (id) => orch.closeNote(id))); // main window, a note id only
  ipcMain.on("suggestions-accept", (_e, id) => orch.acceptSuggestion(String(id)));
  ipcMain.on("suggestions-refuse", (_e, id) => orch.refuseSuggestion(String(id)));
  ipcMain.on("ameliore-prochaine", () => orch.improveNext());
  const agentPickOk = makePickGuard(win); // agent keys: main window only, rate-limited
  ipcMain.on("menu-pick", (e, key) => { // sender and key checked before any use; unknown keys change nothing
    const picked = agentPickOk(e, key);
    if (picked !== null) orch.dispatch({ type: "menuPick", key: picked as MenuKey });
  });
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
    orch.dispose(); // first: kills a running Codex task now (it runs detached and would outlive the app), see TaskHandle.shutdown
    report?.dispose(); // its curve and its window with it
    pregame?.dispose(); // the client's watcher and the card window with it
    coach?.dispose();
    liveClient?.close();
    contextWatcher?.stop();
    watcher.close();
    void beatServer?.close(); // first: stops accepting beats (token file rewritten with port 0 synchronously)
    work.flush(); // then saves, synchronously, before app.exit
    globalShortcut.unregisterAll();
    realVoice?.stop();
    void (service?.stop() ?? Promise.resolve()).finally(() => app.exit(0));
  });
  tray = buildTray(quit, settings.speaker, () => orch.showGrowth(), () => orch.evolved, (line) => orch.updateAnswer(line),
    { now: () => ({ muet: muetNow.get(), aide: aideNow.get() }), set: (mode) => { orch.setMode(mode); tray?.refreshMenu(); } }, // the tray shows the mode in use
    coachTrayItem, () => { moveOrb(null); sendTo(win, "orb", null); },
    { now: () => orch.trayTheme(), set: (theme) => orch.setTrayTheme(theme), setAuto: (on) => orch.setTrayThemeAuto(on) });

  page.whenLoaded(() => { // now if the page loaded during the start-up awaits, otherwise at its load; once either way
    orch.refresh();
    orch.flushAnnouncements();
    const demo = process.env.SAGE_DEMO;
    if (fakeVoice && demo) {
      setTimeout(() => fakeVoice.emit({ text: `${t("app.name")}, ${demo}`, wake: true, command: demo }), 500);
    }
  });
}

void main();

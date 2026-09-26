import { BrowserWindow, Menu, Tray, app, clipboard, globalShortcut, ipcMain, nativeImage, screen, shell } from "electron";
import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ROOT, loadBrainSettings } from "../brain/settings.js";
import { runTask } from "../brain/task.js";
import { loadAppSettings, saveConfirmation, voiceCredit } from "../core/appSettings.js";
import { type BrainPort, type GrowthPort, Orchestrator, type UiPort } from "../core/orchestrator.js";
import { wantsEscape } from "../core/state.js";
import type { Heard, Phase } from "../core/types.js";
import type { HeardLogEntry } from "../core/voiceLog.js";
import { VoiceClient } from "../core/voiceClient.js";
import { FakeVoice, fakeBrain, fakeLookupSite } from "./fake.js";
import { openTarget } from "./open.js";
import { startVoiceService } from "./voiceProcess.js";
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { lookupSite } from "../brain/lookup.js";
import { loadGrowth, saveGrowth } from "../core/growthStore.js";
import { findApp } from "./apps.js";
import { withToolPaths } from "./macos.js";
import { goldCrystalPng } from "./trayIcon.js";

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
  win.once("ready-to-show", () => win.showInactive());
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

function logHeard(entry: HeardLogEntry): void {
  if (voiceLogWin && !voiceLogWin.isDestroyed()) voiceLogWin.webContents.send("heard-log", entry);
}

function buildTray(onQuit: () => void, speaker: number, onGrowth: () => void, evolved: () => boolean): Tray & { refreshMenu(): void } {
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
    const choose = (value: "toujours" | "risque") => () => {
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
      ] },
      { label: "Debug", submenu: [{ label: "Log voix", click: openVoiceLog }] },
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
  const win = createOverlay();
  if (FAKE && process.env.SAGE_VOICELOG === "1") openVoiceLog(); // end-to-end test of Debug ▸ Log voix

  const service = FAKE ? null : startVoiceService({
    command: settings.python, args: ["-m", "voice"], cwd: ROOT, log,
  });
  const fakeVoice = FAKE ? new FakeVoice() : null;
  const realVoice = FAKE ? null : new VoiceClient(`ws://127.0.0.1:${settings.voicePort}`);
  const voice = fakeVoice ?? realVoice!;

  const ui: UiPort = {
    canConfirm: true,
    render: (view) => win.webContents.send("view", view),
    play: (id, audioPath, ms) => win.webContents.send("play", { id, url: audioPath ? pathToFileURL(audioPath).href : null, ms }),
  };
  const brain: BrainPort = FAKE ? fakeBrain : {
    run: (command, confirmer, onEvent, preferences, context) =>
      runTask({ command, settings: loadBrainSettings(), confirmer, onEvent, preferences, resume: context }),
  };

  let escapeOn = false;
  const onPhase = (phase: Phase) => {
    const want = wantsEscape(phase); // never steal Escape from other apps during a long task
    if (want && !escapeOn) escapeOn = globalShortcut.register("Escape", () => orch.dispatch({ type: "escape" }));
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
  // Fake mode (demos, end-to-end tests) never touches the user's real progression.
  const growthFile = FAKE ? process.env.SAGE_GROWTH_FILE ?? join(tmpdir(), "sage-fake-croissance.json")
    : join(ROOT, "data", "croissance.json");
  const loaded = loadGrowth(growthFile);
  const growth: GrowthPort = {
    load: () => loaded.data,
    save: (d) => saveGrowth(growthFile, d),
    objectif: FAKE && process.env.SAGE_OBJECTIF ? Number(process.env.SAGE_OBJECTIF) : settings.objectif,
    warning: loaded.warning,
    findApp: (name) => findApp(name),
    lookupSite: FAKE ? fakeLookupSite : (name) => lookupSite(name),
  };
  const orch = new Orchestrator(voice, ui, brain, {
    listenTimeoutMs: settings.listenTimeoutMs, onPhase, shortcuts: settings.shortcuts,
    open: (target) => void openTarget(target, openDeps),
    growth, onEvolved: () => tray?.refreshMenu(), onHeardLog: logHeard,
  });

  const onHeard = (heard: Heard) => orch.dispatch({ type: "heard", heard });
  fakeVoice?.onHeard(onHeard);
  realVoice?.onHeard(onHeard);
  realVoice?.onStatus(() => orch.refresh());
  realVoice?.start();
  fakeVoice?.start();

  ipcMain.on("speech-ended", (_e, id) => orch.speechDone(String(id)));
  ipcMain.on("click", (_e, id, ok) => orch.dispatch({ type: "click", id: String(id), ok: ok === true }));
  ipcMain.on("voicelog-copy", (_e, text) => clipboard.writeText(String(text)));
  ipcMain.on("interactive", (_e, on) => win.setIgnoreMouseEvents(on !== true, { forward: true }));

  if (!globalShortcut.register(settings.hotkey, () => orch.dispatch({ type: "hotkey" }))) {
    log(`[app] raccourci ${settings.hotkey} indisponible\n`);
  }

  let quitting = false;
  const quit = () => app.quit();
  app.on("will-quit", (event) => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    globalShortcut.unregisterAll();
    realVoice?.stop();
    void (service?.stop() ?? Promise.resolve()).finally(() => app.exit(0));
  });
  tray = buildTray(quit, settings.speaker, () => orch.showGrowth(), () => orch.evolved);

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

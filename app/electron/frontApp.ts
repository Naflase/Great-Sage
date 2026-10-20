// Reads which app is in front, and the active tab title of a known browser, to tell the Sage when to keep quiet.
// Privacy boundary: the app name, its bundle path and the tab title never leave this module (no log, no console, no
// disk, no IPC, no exception): only the Category does. Every child process runs without a shell, with a fixed argv
// (the untrusted name is never interpolated into a script), a clean environment and a deadline.
import { execFile } from "node:child_process";
import { BROWSERS, classifyFront, type BrowserKind, type Category, type ContextRules } from "../core/activity.js";
import { cleanAppName, cleanTitle, type CleanFront } from "../core/untrusted.js";

export const FRONT_POLL_MS = 2000;
export const EXEC_TIMEOUT_MS = 1500;
/** The Sage's own windows (orb click, input bar): they keep the previous category (D4). */
export const SELF_NAMES: readonly string[] = ["Grand Sage", "Great Sage", "Electron"];

const LSAPPINFO = "/usr/bin/lsappinfo";
const OSASCRIPT = "/usr/bin/osascript";
/** Rejects on error; err.code / err.stderr / err.message carry -1743 when Apple events are refused. */
export type Exec = (cmd: "/usr/bin/lsappinfo" | "/usr/bin/osascript", args: string[], timeoutMs: number) => Promise<string>;

type BrowserApp = "Safari" | "Google Chrome" | "Brave Browser" | "Arc" | "Microsoft Edge";

/**
 * One fixed script per browser: nothing read from the system is ever put into it. The `is running` guard keeps
 * `tell application` from relaunching a browser that quit between lsappinfo and osascript (it then returns nothing).
 */
const SCRIPTS: Readonly<Record<BrowserApp, { kind: BrowserKind; script: readonly string[] }>> = {
  Safari: { kind: "safari", script: ['if application "Safari" is running then', 'tell application "Safari" to return name of current tab of front window', "end if"] },
  "Google Chrome": { kind: "chromium", script: ['if application "Google Chrome" is running then', 'tell application "Google Chrome" to return title of active tab of front window', "end if"] },
  "Brave Browser": { kind: "chromium", script: ['if application "Brave Browser" is running then', 'tell application "Brave Browser" to return title of active tab of front window', "end if"] },
  Arc: { kind: "chromium", script: ['if application "Arc" is running then', 'tell application "Arc" to return title of active tab of front window', "end if"] },
  "Microsoft Edge": { kind: "chromium", script: ['if application "Microsoft Edge" is running then', 'tell application "Microsoft Edge" to return title of active tab of front window', "end if"] },
};

/** Lowercased BROWSERS key -> the fixed application name of our own table. */
const BROWSER_APP: Readonly<Record<string, BrowserApp>> = {
  safari: "Safari",
  "google chrome": "Google Chrome",
  "brave browser": "Brave Browser",
  arc: "Arc",
  "microsoft edge": "Microsoft Edge",
};

/** `["-e", <line>, …]` of the fixed script, or [] when the kind does not match the browser (never a script built from input). */
export function titleArgs(kind: BrowserKind, app: BrowserApp): string[] {
  const entry = Object.hasOwn(SCRIPTS, app) ? SCRIPTS[app] : undefined;
  return entry && entry.kind === kind ? entry.script.flatMap((line) => ["-e", line]) : [];
}

const ASN = /^ASN:0x[0-9a-f]+-0x[0-9a-f]+:$/;
const NAME_LINE = /^"(.*)" ASN:0x[0-9a-f]+-0x[0-9a-f]+:/;
const BUNDLE_LINE = /^\s*bundle path="(.*)"\s*$/m;

/** First line `"Name" ASN:…`, then a line `bundle path="…"`; anything else gives nulls. */
export function parseFront(info: string): { name: string | null; bundlePath: string | null } {
  if (typeof info !== "string") return { name: null, bundlePath: null };
  const first = info.trimStart().split("\n", 1)[0] ?? "";
  const name = NAME_LINE.exec(first)?.[1] ?? null;
  const bundlePath = BUNDLE_LINE.exec(info)?.[1] ?? null;
  return { name, bundlePath };
}

export interface TitleAccess { state(): "oui" | "non" | null; ask(): Promise<"oui" | "non"> }

export interface WatcherOptions {
  exec: Exec;
  rules: () => ContextRules;
  titles: TitleAccess;
  onCategory: (c: Category) => void;
  selfNames: readonly string[];
  mayAsk: () => boolean;
  intervalMs?: number;
}

const refusedByMacOS = (err: unknown): boolean => {
  try {
    if (typeof err !== "object" || err === null) return false;
    const e = err as { code?: unknown; stderr?: unknown; message?: unknown };
    return [e.code, e.stderr, e.message].some((v) => (typeof v === "string" || typeof v === "number") && String(v).includes("-1743"));
  } catch {
    return false;
  }
};

export class ContextWatcher {
  private readonly o: WatcherOptions;
  private readonly interval: number;
  private readonly self: Set<string>;
  private last: Category | null = null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private active = false;
  /** Bumped by start() and stop(): a timer chain or a poll from an older generation stops or stays silent. */
  private generation = 0;
  /** Asked once per session at most; a -1743 refusal is kept for the session. */
  private asked = false;
  private denied = false;

  constructor(o: WatcherOptions) {
    this.o = o;
    this.interval = Math.max(o.intervalMs ?? FRONT_POLL_MS, FRONT_POLL_MS);
    this.self = new Set(o.selfNames.map((n) => n.toLowerCase()));
  }

  /** Polls every FRONT_POLL_MS after the previous read has ended: never faster, never two reads at once. */
  start(): void {
    if (this.active) return;
    this.active = true;
    this.generation++;
    this.schedule(this.generation);
  }

  /** Clears the timer; a poll still running when stop() is called never reports. */
  stop(): void {
    this.active = false;
    this.generation++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** One poll (tests and the timer). Never rejects; a poll already running is joined, not doubled. */
  tick(): Promise<void> {
    if (!this.running) this.running = this.poll(this.generation).finally(() => { this.running = null; });
    return this.running;
  }

  private schedule(gen: number): void {
    if (!this.active || gen !== this.generation) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.tick().then(() => this.schedule(gen));
    }, this.interval);
  }

  private async poll(gen: number): Promise<void> {
    try {
      const front = await this.read();
      if (gen !== this.generation || front === "self") return;
      const category = classifyFront(front, this.o.rules());
      if (category === this.last) return;
      this.last = category;
      this.o.onCategory(category);
    } catch {
      /* nothing leaves this module but a category */
    }
  }

  /** The cleaned front app, "self" for the Sage's own window, null when it cannot be read. */
  private async read(): Promise<CleanFront | "self" | null> {
    const asn = (await this.run(LSAPPINFO, ["front"]))?.trim();
    if (!asn || !ASN.test(asn)) return null;
    const parsed = parseFront((await this.run(LSAPPINFO, ["info", asn])) ?? "");
    const name = cleanAppName(parsed.name);
    if (name === null) return null;
    const key = name.toLowerCase();
    if (this.self.has(key)) return "self";
    const steamGame = parsed.bundlePath?.includes("/steamapps/common/") ?? false;
    const title = Object.hasOwn(BROWSERS, key) && Object.hasOwn(BROWSER_APP, key) ? await this.title(BROWSERS[key], BROWSER_APP[key]) : null;
    return { name, title, steamGame };
  }

  private async title(kind: BrowserKind, app: BrowserApp): Promise<string | null> {
    if (this.denied) return null;
    let state = this.o.titles.state();
    if (state === null && !this.asked && this.o.mayAsk()) {
      this.asked = true;
      state = await this.o.titles.ask();
    }
    if (state !== "oui") return null;
    const args = titleArgs(kind, app);
    if (args.length === 0) return null;
    try {
      return cleanTitle(await this.o.exec(OSASCRIPT, args, EXEC_TIMEOUT_MS));
    } catch (err) {
      if (refusedByMacOS(err)) this.denied = true;
      return null;
    }
  }

  private async run(cmd: typeof LSAPPINFO, args: string[]): Promise<string | null> {
    try {
      const out = await this.o.exec(cmd, args, EXEC_TIMEOUT_MS);
      return typeof out === "string" ? out : null;
    } catch {
      return null;
    }
  }
}

/** Only what lsappinfo and osascript need: no inherited variable can change how they run. */
const CLEAN_ENV: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", LANG: "en_US.UTF-8" };
const MAX_OUTPUT = 64 * 1024;

/** The real runner: execFile without a shell, a deadline (then SIGKILL) and bounded output. */
export const execRunner: Exec = (cmd, args, timeoutMs) => new Promise((resolve, reject) => {
  try {
    execFile(cmd, args, { shell: false, timeout: timeoutMs, killSignal: "SIGKILL", maxBuffer: MAX_OUTPUT, env: CLEAN_ENV, windowsHide: true, encoding: "utf8" },
      (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve(stdout)));
  } catch (err) {
    reject(err);
  }
});

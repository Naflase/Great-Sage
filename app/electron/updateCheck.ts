// « Mettre à jour » looks before it acts. Personal build: a fingerprint of the sources, written in dist/ when the build
// starts (scripts/stampBuild.ts), compared with the project's current one. Public build: the latest GitHub release.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { type Line, UPDATE_CHECK_FAILED, UPDATE_FAILED, updateAvailable, upToDate } from "../core/lines.js";

/** The fingerprint of a build, relative to the app folder (dist/ is packaged whole). */
export const STAMP_FILE = join("dist", "build-fingerprint.txt");

/** Compiled or copied into the app; voice/ stays in the project, but the running Sage loaded it when it started. */
const SOURCE_DIRS = ["brain", "core", "electron", "ui", "../voice"];
const SOURCE_FILES = ["package.json", "package-lock.json", "tsconfig.json", "tsconfig.build.json", "scripts/package.ts", "scripts/copyUiAssets.ts"];
/** What npm really installed: an `npm install` changes the packaged modules without touching the project's files. */
const INSTALLED_MODULES = "node_modules/.package-lock.json";
const SKIPPED = /^\.|^tests$|^__pycache__$|\.md$/;

/** SHA-256 of the names and contents of what makes the app (no git: uncommitted files count), or null when unreadable. */
export function sourceFingerprint(appDir: string): string | null {
  const hash = createHash("sha256");
  const add = (path: string) => {
    const content = readFileSync(join(appDir, path));
    hash.update(`${path}\0${content.length}\0`).update(content);
  };
  const walk = (dir: string) => {
    for (const name of readdirSync(join(appDir, dir)).sort()) {
      if (SKIPPED.test(name)) continue;
      const path = `${dir}/${name}`;
      if (statSync(join(appDir, path)).isDirectory()) walk(path);
      else add(path);
    }
  };
  try {
    SOURCE_DIRS.forEach(walk);
    SOURCE_FILES.forEach(add);
    if (existsSync(join(appDir, INSTALLED_MODULES))) add(INSTALLED_MODULES);
    return hash.digest("hex");
  } catch {
    return null;
  }
}

/** The fingerprint a build carries, or null (a build older than the fingerprint). */
export function readStamp(appDir: string): string | null {
  try {
    const stamp = readFileSync(join(appDir, STAMP_FILE), "utf8").trim();
    return /^[0-9a-f]{64}$/.test(stamp) ? stamp : null;
  } catch {
    return null;
  }
}

const REPOSITORY = "Naflase/Great-Sage";
export const LATEST_RELEASE_URL = `https://api.github.com/repos/${REPOSITORY}/releases/latest`;
export const RELEASE_TIMEOUT_MS = 8_000;
export const RELEASE_MAX_BYTES = 256 * 1024;
const VERSION = /^(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){2}$/;

/** The page of a release: constants and a version that passed VERSION, nothing from GitHub's answer. */
export const releasePage = (version: string): string => `https://github.com/${REPOSITORY}/releases/tag/v${version}`;

/** The whole body, or an error past `max` bytes (the rest is then never read). */
async function boundedText(r: Response, max: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (r.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > max) throw new Error("answer too big");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The version of the latest published release (x.y.z); throws on anything else. No token, nothing about the user. */
export async function latestRelease(fetchImpl: typeof fetch = fetch): Promise<string> {
  const r = await fetchImpl(LATEST_RELEASE_URL, {
    headers: { accept: "application/vnd.github+json", "user-agent": "great-sage-app" },
    redirect: "error", signal: AbortSignal.timeout(RELEASE_TIMEOUT_MS),
  });
  if (r.status !== 200) throw new Error(`GitHub ${r.status}`);
  const release = JSON.parse(await boundedText(r, RELEASE_MAX_BYTES)) as { tag_name?: unknown; draft?: unknown; prerelease?: unknown } | null;
  const tag = release?.tag_name;
  if (typeof tag !== "string" || !tag.startsWith("v") || !VERSION.test(tag.slice(1)) || release?.draft !== false || release.prerelease !== false) {
    throw new Error("unexpected release");
  }
  return tag.slice(1);
}

/** Both versions are x.y.z; throws when the current one is not. */
export function isNewer(latest: string, current: string): boolean {
  if (!VERSION.test(latest) || !VERSION.test(current)) throw new Error("unexpected version");
  const a = latest.split(".").map(Number), b = current.split(".").map(Number);
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
}

export interface UpdateCheck {
  /** built from this project folder (sage-root.json): it rebuilds itself; otherwise a downloaded app */
  personal: boolean;
  version: string;
  /** personal build only: the running build was made from the project's current code */
  isCurrent(): boolean;
  latest(): Promise<string>;
  openPage(url: string): Promise<unknown>;
}

/** What to tell the user, or null: the app has to be rebuilt. Never throws. */
export async function checkUpdate(c: UpdateCheck): Promise<Line | null> {
  if (c.personal) return c.isCurrent() ? upToDate(c.version) : null;
  try {
    const latest = await c.latest();
    if (!isNewer(latest, c.version)) return upToDate(c.version);
    await c.openPage(releasePage(latest)).catch(() => undefined); // the line names the version and the page anyway
    return updateAvailable(latest);
  } catch {
    return UPDATE_CHECK_FAILED;
  }
}

/**
 * One update at a time, whoever asked (tray, ring menu, voice). `rebuild` quits the app when it works; every other end
 * gives the state back, refreshes the tray and answers.
 */
export function makeUpdater(o: { check(): Promise<Line | null>; rebuild(onFailed: () => void): void; log(line: string): void }) {
  let running = false;
  return {
    running: () => running,
    async run(answer: (line: Line) => void, refresh: () => void): Promise<void> {
      if (running) return;
      running = true;
      refresh();
      const end = (line: Line) => {
        running = false;
        refresh();
        answer(line);
      };
      let line: Line | null;
      try {
        line = await o.check();
        if (!line) return o.rebuild(() => end(UPDATE_FAILED));
      } catch (e) {
        o.log(`[update] ${e instanceof Error ? e.message : String(e)}\n`);
        line = UPDATE_FAILED;
      }
      end(line);
    },
  };
}

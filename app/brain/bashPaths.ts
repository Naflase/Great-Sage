import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import type { MessageKey } from "../core/i18n.js";
import { mentionsPrivateFile, privateFilePaths } from "../core/privateFiles.js";
import { SENSITIVE_FILE } from "../core/sensitiveFiles.js";

// Where the paths of a shell command really lead, from the folder the command runs in.

export type Reason = MessageKey | null;
export const OUTSIDE: MessageKey = "policy.reason.pathOutside";
export const PRIVATE: MessageKey = "policy.reason.sensitive";

/** The project and the folders a command may run in: several when a « cd » before it may have failed. */
export interface Place {
  root: string;
  cwds: string[];
  /** The app's private files that exist. */
  privates: string[];
  /** A project that holds the home folder proves nothing about an absolute path. */
  holdsHome: boolean;
  /** Answers already given during this decision. */
  real: Map<string, string | null>;
  seen: Map<string, Reason>;
}

const isUnder = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return rel === "" || (rel.split(sep)[0] !== ".." && !isAbsolute(rel));
};

export function placeOf(projectDir: string, cwd: string = projectDir): Place {
  const real = new Map<string, string | null>();
  const root = follow(real, "/", resolve(projectDir)) ?? resolve(projectDir);
  return { root, cwds: [follow(real, "/", resolve(cwd)) ?? resolve(cwd)], real, seen: new Map(),
    privates: privateFilePaths(root).filter((f) => existsSync(f)), holdsHome: isUnder(root, follow(real, "/", homedir()) ?? homedir()) };
}

/** The path the system opens, link after link: « link/.. » is the parent of what the link names. Null: a link to nowhere. */
function follow(known: Map<string, string | null>, from: string, path: string): string | null {
  let at = isAbsolute(path) ? resolve("/") : from;
  for (const part of path.split(/[\\/]/)) {
    if (!part || part === "." || /^[A-Za-z]:$/.test(part)) continue;
    const next = join(at, part);
    let real = known.get(next);
    if (real === undefined) {
      try {
        real = realpathSync(next);
      } catch {
        real = lstatSync(next, { throwIfNoEntry: false }) ? null : next; // not there yet, or a link to nowhere
      }
      known.set(next, real);
    }
    if (real === null) return null;
    at = real;
  }
  return at;
}

/** .env.test.example is a model too, like .env.example. Here only: the Write tool still asks. */
const ENV_MODEL = /((?:^|[\\/])\.env)\.[\w-]+(\.(?:example|sample|template|dist))$/i;

/** Why a path may not be used without asking, once links are followed: it leaves the project, or it is sensitive or private. */
function placeReason(place: Place, path: string): Reason {
  const key = `${place.cwds.join("\0")}\0${path}`;
  const known = place.seen.get(key);
  if (known !== undefined) return known;
  if (place.seen.size > 1_000 || place.real.size > 2_500 || place.cwds.length > 8) return OUTSIDE; // too many to follow: the app must not wait
  const judge = (cwd: string): Reason => {
    try {
      const real = follow(place.real, cwd, path);
      if (real === null || !isUnder(place.root, real)) return OUTSIDE;
      const rel = relative(place.root, real);
      const typed = isAbsolute(path) ? relative(place.root, path) : path;
      if ([typed, rel].some((p) => mentionsPrivateFile(p) || SENSITIVE_FILE.test(p.replace(ENV_MODEL, "$1$2")))) return PRIVATE;
      return place.privates.some((f) => dirname(f) === real) ? PRIVATE : null; // the folder of the app's private files
    } catch {
      return OUTSIDE;
    }
  };
  const reason = place.cwds.map(judge).find((r) => r !== null) ?? null;
  place.seen.set(key, reason);
  return reason;
}

/** A plain absolute path that really stays inside the project. */
export const surelyInside = (place: Place, path: string): boolean => !place.holdsHome && placeReason(place, path) === null;

/** The folders after « cd path », or null when it may lead out of the project. */
export function enter(place: Place, path: string): { cwds: string[]; sure: boolean } | null {
  const cwds: string[] = [];
  let sure = true;
  for (const cwd of place.cwds) {
    const real = follow(place.real, cwd, path);
    // The shell takes « .. » off the name of the folder, the system off what a link names: both must agree.
    if (real === null || follow(place.real, "/", resolve(cwd, path)) !== real || !isUnder(place.root, real)) return null;
    sure &&= existsSync(real);
    cwds.push(real);
  }
  return { cwds: [...new Set(cwds)], sure };
}

/** A shell glob as a regular expression that selects at least as much. */
const globToRegExp = (glob: string): RegExp => new RegExp(`^${glob.replace(/\[[^/]*\]/g, "?").replace(/[.+^$|\\()[\]{}]/g, "\\$&")
  .replace(/\*\*\/?/g, "\0").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\0/g, ".*")}$`, "i");
const SENSITIVE_NAMES = [".git", ".claude", ".husky", ".mcp.json", ".env", ".env.local", ".htpasswd", ".npmrc", ".netrc", "id_rsa", "id_ed25519"];

/** Whether a glob can select a sensitive name, or one of the app's private files or its folder. A bare « * » is as wide as « . ». */
function globReason(glob: string, place: Place, quoted: boolean): Reason {
  const plain = posix.normalize(glob.replace(/\{[^{}]*\}/g, "*")).replace(/(.)\/$/, "$1");
  if (!/[*?[]/.test(plain)) return null;
  const aims = (selects: RegExp, name: string) => selects.test(name) && !selects.test("package.json") && !selects.test("index.ts");
  // A leading * or ? never selects a hidden file. Between quotes it is most often a regular expression.
  if (!quoted && plain.split("/").some((s) => /^[^*?[].*[*?[]/.test(s) && SENSITIVE_NAMES.some((name) => aims(globToRegExp(s), name)))) return PRIVATE;
  if (!place.privates.length || plain.startsWith("/")) return null;
  const folder = /^[^*?[]*(?=\/)/.exec(plain)?.[0] ?? "";
  const rest = folder ? plain.slice(folder.length + 1) : plain;
  const selects = globToRegExp(rest);
  return place.cwds.some((cwd) => {
    const from = follow(place.real, cwd, folder) ?? cwd;
    return place.privates.some((f) => {
      const rel = relative(from, f).split(sep).join("/");
      return selects.test(rel) || aims(selects, basename(f)) || (!/^\*+$/.test(rest) && selects.test(posix.dirname(rel)));
    });
  }) ? PRIVATE : null;
}

/** Whether a word of a command surely opens one of the app's private files: a link to it, or a glob the shell makes of it. */
export function isPrivate(word: string, glob: boolean, place: Place): boolean {
  return place.cwds.some((cwd) => {
    if (place.privates.some((f) => follow(place.real, cwd, word)?.toLowerCase() === f.toLowerCase())) return true;
    if (!glob || word.includes("[")) return false;
    const folder = /^[^*?]*\//.exec(word)?.[0] ?? "";
    const from = follow(place.real, cwd, folder);
    const selects = globToRegExp(word.slice(folder.length).replace(/\*{2,}(?!\/)/g, "*")); // « ** » alone is « * »
    return from !== null && place.privates.some((f) => selects.test(relative(from, f).split(sep).join("/")));
  });
}

/** Every way to write the home or the previous folder, « ${PWD%/*} » (the parent) and file:/ addresses. */
const HOME = /\bHOME\b|\bXDG_[A-Z]+_(?:HOME|DIRS?)\b|\bZDOTDIR\b|\b(?:CLAUDE_CONFIG_DIR|CODEX_HOME)\b|\bOLDPWD\b|\bhomedir\b|\bexpanduser\b|\bPath\.home\b|\$\{(?:PWD|SHELL)(?!##\*\/\})[^}]|\b[Ff][Ii][Ll][Ee]:\//;
/** Addresses that are not files. With « .. » it may be a folder called « https: »: kept as it is. */
export const URLS = /\b(?:https?|wss?|ssh|git|ftp|postgres(?:ql)?|mysql|redis|mongodb|s3):\/\/(?!\S*\/\.\.)[^\s"'<>;|,]*/gi;

/**
 * Links that only show a page of Steam or start a game, like « open -a » does. A closed list: steam://uninstall, install,
 * validate, connect or a game started with options still ask.
 */
const STEAM = /^steam:\/\/(?:store\/\d+|(?:run|rungameid)\/\d+|url\/[A-Za-z]+(?:\/\d+)*|(?:nav|open)\/[a-z]+(?:\/(?:[a-z]+|\d+))*|openurl\/https:\/\/(?:[a-z]+\.)?(?:steampowered|steamcommunity)\.com(?:\/(?!\S*\/\.\.)[^\s"'<>;|,]*)?)\/?$/;

/**
 * Why a text of a command may name something out of reach. `exact`: the text is one word as the shell passes it on, so
 * a plain absolute path can be checked on the disk; otherwise every absolute path asks.
 */
export function pathReason(text: string, place: Place, exact = false): Reason {
  if (exact && STEAM.test(text)) return null;
  const clean = text.replace(URLS, "url");
  if (HOME.test(clean)) return OUTSIDE;
  const inside = (p: string) => exact && /^\/[\p{L}\p{N}_@%+./ ()[\]-]+$/u.test(p) && surelyInside(place, p);
  if (inside(clean.replace(/^[\w-]+=/, ""))) return null; // --flag=/project/a
  for (const word of new Set(clean.split(/[\s=;&|<>()'"`]+/))) {
    const glob = globReason(word, place, exact);
    if (glob) return glob;
    for (const raw of word.split(/[:,@{}]+/)) {
      const part = globReason(raw, place, exact); // {.e*,a}
      if (part) return part;
      const piece = raw.replace(/^-[A-Za-z]+\\*(?=[/.~])|^\\+/, ""); // -f/etc/passwd, \/etc
      if (!piece || piece === "/dev/null") continue;
      if (piece.startsWith("~")) return OUTSIDE;
      if (piece.startsWith("/")) {
        if (!inside(word.replace(/^-[A-Za-z]+(?=\/)/, ""))) return OUTSIDE; // the whole word: « /project@ » is another folder
      } else if (piece.split("/").every((s) => s.length < 256)) { // longer: not a file name
        const reason = placeReason(place, piece);
        if (reason) return reason;
        // -olink/a, -fid_rsa: the value may start after any letter of the group
        for (let i = 2; exact && /^-[A-Za-z]/.test(piece) && i < Math.min(piece.length, 8) && /^[A-Za-z]+$/.test(piece.slice(1, i)); i++) {
          const value = placeReason(place, piece.slice(i));
          if (value) return value;
        }
      }
    }
  }
  return null;
}

/**
 * Why a code may open something out of reach: its strings that look like a path. What lies between two quotes is read
 * whichever opens the string (an apostrophe in a comment shifts them). An absolute path counts when its first folder
 * exists: « /api/users » is an address.
 */
export function codeReason(code: string, place: Place): Reason {
  if (HOME.test(code)) return OUTSIDE;
  const roots = new Set(readdirSync("/").map((name) => name.toLowerCase()));
  for (const piece of new Set(code.split(/['"`\n]/))) {
    const text = piece.trim().replace(/\$?\{[^{}]*\}/g, "{}");
    if (/\{\}\/(?:\S*\/)?\.\.(?:\/|$)/.test(text)) return OUTSIDE; // f"{x}/../a"
    const plain = text.replaceAll("{}", "x");
    const path = plain.startsWith("/") ? posix.normalize(plain) : plain;
    const root = /^\/+([^/\s]+)/.exec(path)?.[1].toLowerCase();
    const reason = root !== undefined ? (roots.has(root) ? pathReason(path.replace(/\/[^/]*[*?[].*$/, ""), place, true) : null)
      : /^(?:~[\w/]|\.\.?\/)/.test(path) || (/[./]/.test(path) && /^[\w@%+.*?-][\w@%+./*?-]*$/.test(path)) ? pathReason(path, place, true) : null;
    if (reason) return reason;
  }
  return null;
}

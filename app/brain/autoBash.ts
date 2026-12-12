import { existsSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, posix, relative, resolve, sep } from "node:path";
import { isSensitivePath } from "../core/beatRules.js";
import { type MessageKey, t } from "../core/i18n.js";
import { mentionsPrivateFile, privateFilePaths } from "../core/privateFiles.js";
import { SENSITIVE, isInside, realish } from "./projectPaths.js";
import { type Command, type Word, parseShell } from "./shellWords.js";

// What a shell command must still ask at the "auto" level (and after « oui pour tout »). A line read with certainty
// (shellWords.ts) is judged command by command; any other line keeps the text search. In doubt, the answer is a question.
// This reads text: it is not a sandbox, and a script of the project can do anything once started.

type Reason = MessageKey | null;
const RM = "policy.reason.rm", GIT = "policy.reason.gitIrreversible", KILL = "policy.reason.kill", SYSTEM = "policy.reason.system",
  SCRIPT = "policy.reason.script", DISK = "policy.reason.diskWipe", INDIRECT = "policy.reason.indirect", OUTSIDE = "policy.reason.pathOutside";

/** Commands that always ask, also with a suffix (kill-port). Lowercase: « RM » is /bin/rm on a Mac disk. */
const NAMES: Array<[RegExp, MessageKey]> = [
  [/^(rm|rmdir|unlink|srm|rimraf)(-[\w-]+)?$/, RM], [/^(sudo|su|doas|chmod|chown|chgrp|crontab)(-[\w-]+)?$/, SYSTEM],
  [/^(kill|killall|pkill|shutdown|reboot|halt)(-[\w-]+)?$/, KILL], [/^(dd|diskutil|shred|mkfs(\..+)?|newfs_\w+)$/, DISK], [/^(eval|exec|osascript|trap)$/, INDIRECT],
];
const baseOf = (path: string) => (path.split("/").pop() ?? "").toLowerCase();
const named = (name: string): Reason => NAMES.find(([re]) => re.test(name))?.[1] ?? null;

// ---- Text search: lines that are not read with certainty, and arguments that may be a command.

const SHELL = "(?:ba|z|da|k|fi)?sh";
const INTERPRETER = String.raw`(?:python[\d.]*|node|deno|bun|perl|ruby|php)`;
/** Options that name a program to run, whatever the command. */
const RUNS = String.raw`--?(?:script-shell|node-options|exec|toolexec|vettool|ext-diff|upload-pack|receive-pack|pdbcls|use-compress-program|hostname-bin)`;
const TEXT: Array<[RegExp, MessageKey]> = [
  [/\brm\b|\brmdir\b|\bunlink\b|\bsrm\b|\brimraf\b|\bfind\b.*\s-(delete|exec)\b/, RM],
  [/\bgit\b.*\b(push|reset|rebase|clean|filter-branch|restore)\b|\b[Gg][Ii][Tt]\b.*\bbranch\s+-D\b|\bgit\b.*\bcheckout\s+(--\s|\.)|\bgit\b.*\bstash\s+(drop|clear)\b|\bgit\b.*\bcommit\s+--amend\b/, GIT],
  [/\bsudo\b|\bdoas\b|\bsu\s+-|\bchmod\b|\bchown\b|\bchgrp\b|\bcrontab\b/, SYSTEM],
  [/\bkill(all)?\b|\bpkill\b|\bshutdown\b|\breboot\b|\bhalt\b/, KILL],
  [/\b(curl|wget)\b[^|]*\|\s*(ba|z)?sh\b|\b(ba|z)?sh\s+<\(\s*(curl|wget)\b/, SCRIPT],
  // an interpreter at the end of a pipe, unless a script, a module or inline code follows
  [new RegExp(String.raw`\|&?[\s({]*(?:(?:env|command|nohup|nice|noglob|nocorrect|builtin|exec|time|-)\s+(?:-\S+\s+(?:\d+\s+)?)*)*(?:[\w./-]*/)?(?:${SHELL}|${INTERPRETER})\b(?!\s+(?:-m\s|-\w*[cep]\b|[\w./]))`, "i"), SCRIPT],
  [new RegExp(String.raw`\b(?:${SHELL}|${INTERPRETER})\s+(?:<\s*)?<\(`), SCRIPT],
  // xargs gives all its arguments to a command that can run anything
  [new RegExp(String.raw`\bxargs\b[^|;&\n]*\s(?:${SHELL}|${INTERPRETER}|git|env|find|npx|docker)\s*(?:$|[|;&)#\n])`), INDIRECT],
  [/>{1,2}\|?\s*(\/(?!dev\/null(?![^\s;&|)]))|~|"?\$HOME|\.\.)|\btee\b/, "policy.reason.writeOutside"],
  [/\bdd\b|\bmkfs\b|\bdiskutil\b|\bshred\b/, DISK],
  [new RegExp(String.raw`\b(eval|exec)\b|\b${SHELL}\s+(?:-\w+\s+)*-\w*c\b|\bosascript\b|\b(?:perl|ruby|php)\s+[-$]`), INDIRECT],
  [new RegExp(String.raw`\brg\b.*\s--pre[=\s]|\s${RUNS}[=\s]`), INDIRECT],
  // a command name held by a variable, a substitution, braces or an encoded string
  [/(?:^|[;&|\n(!])\s*[\w./-]*\{[^\s{}]*,/, INDIRECT],
  [/(?:^|[;&|\n]|(?:^|[\s$])\()\s*["']?(?:\$(?!\d|\(\()|`)|\$'[^']*\\[xuUc0-7]/, INDIRECT],
];

/** Code given on the command line that deletes, stops or starts something, or hides what it names. */
const INLINE_DANGER = /\b(rm\w*|unlink\w*|rmdir\w*|rmtree|remove(dirs)?|kill(pg)?|exec\w*|spawn\w*|popen\w*|system|subprocess|child_process|eval|Function|chmod\w*|chown\w*|getattr|__import__|ctypes|fromCharCode|atob|b64decode|base64)\b|\\[xu0-7]/;
const INLINE = new RegExp(String.raw`\b${INTERPRETER}\s(?:.*\s)?(?:-\w*[cep]|--eval|--print)\b`);

/** Roughly what the shell would make of a text: r\m, r''m, $'rm', {rm,} and $(echo rm) are rm. Only ever used to find more. */
const spelledOut = (text: string): string => text.replace(/\\\n|\$(?=["'])|["'\\]/g, "")
  .replace(/(?:\$\(|`)(?:echo|printf)\s+(?:-\w+\s+)*([^()`]*)[)`]/g, "$1")
  .replace(/\{([^{}\s]*,[^{}\s]*)\}/g, (_, list: string) => list.replace(/,/g, " "));

function searchText(text: string): Reason {
  const plain = spelledOut(text);
  for (const version of [text, plain, plain.toLowerCase()]) for (const [re, reason] of TEXT) if (re.test(version)) return reason;
  for (const [, name] of plain.matchAll(/(?:^|[;&|(\n{])\s*([\w./-]+)/g)) {
    const reason = named(baseOf(name));
    if (reason) return reason;
  }
  return INLINE.test(plain) && INLINE_DANGER.test(text) ? INDIRECT : null;
}

/** Addresses that are not files. With « .. » it may be a folder called « https: »: kept as it is. */
const URLS = /\b(?:https?|wss?|ssh|git|ftp|postgres(?:ql)?|mysql|redis|mongodb|s3):\/\/(?!\S*\/\.\.)[^\s"'<>;|,]*/gi;

/** Arguments of a command this file does not know: one of them may be a command too (watch rm a, ssh host 'rm a'). */
function hidden(words: Word[]): Reason {
  const text = words.map((w) => w.text.replace(URLS, "url").replace(/["'\\]/g, "")).join(" ");
  const tokens = text.split(/[^\w./-]+/).map(baseOf);
  for (const token of tokens) {
    const reason = named(token);
    if (reason) return reason;
  }
  return tokens.some((x) => /^(git|find|curl|wget|docker|npx|(ba|z|da|k|fi)?sh)$/.test(x)) ? searchText(text) : null;
}

// ---- One simple command, its words known.

const NONE = /(?!)/;
/** The words after a launcher's own options, or null when an option is not known. `skip`: words of its own before the command. */
function after(args: Word[], flag: RegExp, valued: RegExp, skip = 0): Word[] | null {
  let i = 0;
  while (args[i]?.text.startsWith("-") && !args[i].glob) {
    if (args[i].text === "--") { i++; break; }
    if (valued.test(args[i].text)) i += 2;
    else if (flag.test(args[i].text)) i++;
    else return null;
  }
  return args.slice(i + skip);
}

const LAUNCHERS: Record<string, [RegExp, RegExp, number?]> = {
  command: [/^-p$/, NONE], builtin: [NONE, NONE], nohup: [NONE, NONE], nice: [/^-n?-?\d+$/, /^-n$/], env: [/^-i$/, /^-u$/],
  timeout: [/^--(foreground|preserve-status|(kill-after|signal)=.*)$/, /^-[ks]$/, 1], gtimeout: [/^--(foreground|preserve-status)$/, /^-[ks]$/, 1],
  xargs: [/^-([0rtx]+|[nPL]\d+|I.+)$/, /^-[nPLI]$/],
};
const NPX: [RegExp, RegExp] = [/^(-y|-q|--yes|--no|--no-install|--quiet|--package=.*)$/, /^(-p|--package)$/];
const CONTAINER_RUN: [RegExp, RegExp, number] = [/^(-[itdT]+|--(rm|init|interactive|tty|detach|no-deps|no-TTY|(name|env|user|workdir|network|platform)=.*))$/,
  /^(-[euwpv]|--(name|env|user|workdir|publish|volume|network|platform|env-file))$/, 1];
/** They only read, print or copy what their arguments name: a word among them is never run. */
const DATA = new Set(["cat", "ls", "head", "tail", "wc", "grep", "egrep", "fgrep", "rg", "diff", "sort", "uniq", "cut", "tr", "stat", "file", "du", "df", "which",
  "type", "pwd", "cd", "mkdir", "touch", "cp", "mv", "ln", "basename", "dirname", "realpath", "readlink", "test", "true", "false", "sleep", "tee", "jq", "tree", "cmp", "comm"]);
/** Unknown words that xargs adds at the end. */
const STDIN: Word = { text: "*", glob: true, quoted: false };

const RUNS_WORD = new RegExp(`^${RUNS}(?:=|$)`);

function judge(words: Word[], ctx: { root: string; piped: boolean; feeds: boolean; depth: number }): Reason {
  if (ctx.depth > 8) return INDIRECT; // a launcher in a launcher in a launcher…
  ctx = { ...ctx, depth: ctx.depth + 1 };
  while (words[0] && /^[A-Za-z_]\w*\+?=/.test(words[0].text)) { // EDITOR='rm a' git commit
    const reason = hidden([words[0]]);
    if (reason) return reason;
    words = words.slice(1);
  }
  if (!words.length) return null;
  if (words[0].glob) return INDIRECT;
  const name = baseOf(words[0].text);
  const args = words.slice(1);
  const reason = named(name);
  if (reason) return reason;
  if (name !== "find" && args.some((a) => RUNS_WORD.test(a.text))) return INDIRECT;
  if (name === "make" && args.some((a) => a.text.startsWith("SHELL="))) return INDIRECT;
  if (args.some((a) => /^--baset/.test(a.text))) return RM; // pytest empties that folder

  // the home folder, or the previous one
  if (name === "cd" && (!args.length || args.some((a) => a.glob || a.text.startsWith("-")))) return OUTSIDE;
  if (name === "command" && /^-[vV]$/.test(args[0]?.text ?? "")) return null;
  if (Object.hasOwn(LAUNCHERS, name)) {
    const [flag, valued, skip] = LAUNCHERS[name];
    let inner = after(args, flag, valued, skip);
    if (!inner) return hidden(args);
    if (name === "xargs" && inner.length) {
      const at = args.findIndex((a) => a.text.startsWith("-I"));
      const mark = at < 0 || args.length - at <= inner.length ? "" : args[at].text.slice(2) || args[at + 1].text;
      inner = [...inner.map((w) => (mark && w.text.includes(mark) ? { ...w, glob: true } : w)), STDIN];
    }
    return judge(inner, ctx);
  }
  if (name === "npx" || name === "bunx") {
    const inner = after(args, ...NPX);
    return inner ? judgePackage(inner, ctx) : hidden(args);
  }
  if (/^(npm|pnpm|yarn|bun)$/.test(name) && !(name === "bun" && args[0]?.text.startsWith("-"))) return judgeNpm(name, args, ctx);
  if (name === "docker" || name === "docker-compose" || name === "podman") return judgeDocker(name, args, ctx);
  if (name === "git") return judgeGit(args, ctx.root);
  if (name === "find") return judgeFind(args, ctx);
  if (new RegExp(`^${SHELL}$`).test(name)) {
    if (args.length === 1 && args[0].text === "--version") return null;
    const script = after(args, /^-[euxn]+$/, NONE);
    if (!script || script[0]?.glob) return INDIRECT; // -c and every option not known
    return script.length ? hidden(script.slice(1)) : ctx.piped || args.length ? SCRIPT : null;
  }
  if (new RegExp(`^${INTERPRETER}$`).test(name)) {
    const code = args.map((a) => a.text).join(" ");
    if (args[0]?.glob || /\bdata:/.test(code)) return INDIRECT;
    const script = args.findIndex((a) => !/^-./.test(a.text));
    const options = args.slice(0, script >>> 0).map((a) => a.text);
    if (/^(perl|ruby|php)$/.test(name) && options.some((o) => /^-\w*[eErnp]/.test(o))) return INDIRECT;
    if (options.some((o) => (name.startsWith("python") ? /^-[A-Za-z]*c/ : /^(-[pe]+|--eval|--print)(=|$)/).test(o)) || args[0]?.text === "eval") {
      if (INLINE_DANGER.test(code)) return INDIRECT;
      if (script > 0 || args.length > 1) return null; // the code is there: standard input is only its data
    }
    if (ctx.piped && (script < 0 || args.some((a) => a.text === "-") || (options.length && options[0] !== "-m"))) return SCRIPT;
    return hidden(args.slice(1));
  }
  if (/^(echo|printf)$/.test(name)) return ctx.feeds ? hidden(args) : null; // it may write a script
  if ((name === "rg" || name === "sort") && args.some((a) => /^--(pre(=|$)|hostname-bin|comp)/.test(a.text))) return INDIRECT;
  if (DATA.has(name)) return null;
  return name.startsWith("git-") ? searchText(words.map((w) => w.text).join(" ")) : hidden(args);
}

/** The command of a package: « rimraf@5 » is rimraf. */
const judgePackage = (inner: Word[], ctx: Parameters<typeof judge>[1]): Reason =>
  judge(inner.map((w, i) => (i ? w : { ...w, text: w.text.replace(/(?!^)@.*$/, "") })), ctx);

function judgeNpm(name: string, args: Word[], ctx: Parameters<typeof judge>[1]): Reason {
  const rest = after(args, /^(-s|--silent|-r|--(prefix|workspace|filter|dir|cwd)=.*)$/, /^(-C|-w|-F|--prefix|--workspace|--filter|--dir|--cwd)$/);
  if (!rest) return hidden(args);
  const [sub, ...more] = rest;
  if (sub?.glob) return INDIRECT;
  if (/^(exec|x|dlx)$/.test(sub?.text ?? "")) {
    // npm reads its own options up to « -- », even after the command: -c is a shell line
    const own = more.slice(0, more.findIndex((w) => w.text === "--") >>> 0);
    const inner = own.some((w) => w.glob || (name === "npm" && /^(-c|--ca)/.test(w.text))) ? null : after(more, ...NPX);
    return inner?.length ? judgePackage(inner, ctx) : INDIRECT;
  }
  if (sub?.text === "run" && (name === "yarn" || name === "bun")) return judge(more, ctx); // they also run a package's command
  return /^(run|run-script|test|t|start|install|i|ci|add|remove|rm|uninstall|un|ls|list|outdated|view|audit)$/.test(sub?.text ?? "") ? null : hidden(rest);
}

function judgeDocker(name: string, args: Word[], ctx: Parameters<typeof judge>[1]): Reason {
  let rest: Word[] | null = args;
  if (name === "docker-compose" || args[0]?.text === "compose") {
    rest = after(name === "docker" ? args.slice(1) : args, /^--(profile|file|project-name)=/, /^(-f|-p|--file|--profile|--project-name|--env-file)$/);
  } else if (/^(container|image|volume|network|system|builder)$/.test(args[0]?.text ?? "")) rest = args.slice(1);
  if (!rest) return hidden(args);
  const sub = rest[0]?.text ?? "";
  if (rest[0]?.glob) return INDIRECT;
  if (sub === "run" || sub === "exec") {
    const inner = after(rest.slice(1), ...CONTAINER_RUN);
    return inner ? judge(inner, ctx) : INDIRECT;
  }
  return /^(rm|rmi|prune|kill)$/.test(sub) ? RM : hidden(rest);
}

function judgeFind(args: Word[], ctx: Parameters<typeof judge>[1]): Reason {
  for (let i = 0; i < args.length; i++) {
    if (args[i].glob && /^[*?[]/.test(args[i].text)) return RM; // a file may be called « -delete »
    if (args[i].text === "-delete") return RM;
    if (!/^-(exec|ok)(dir)?$/.test(args[i].text)) continue;
    const end = args.findIndex((a, j) => j > i && /^[;+]$/.test(a.text));
    if (end < 0) return INDIRECT;
    const reason = judge(args.slice(i + 1, end).map((w) => (w.text.includes("{}") ? { ...w, glob: true } : w)), { ...ctx, piped: false });
    if (reason) return reason;
    i = end;
  }
  return null;
}

const GIT_CONFIG = /^(color\.\w+|user\.(name|email)|commit\.gpgsign|core\.quotepath|advice\.\w+)=/i;
/** Sub-commands whose other words are only names, messages and patterns. */
const GIT_DATA = new Set(["status", "diff", "log", "show", "blame", "add", "commit", "branch", "checkout", "switch", "restore", "stash", "grep", "rev-parse", "ls-files",
  "ls-tree", "describe", "shortlog", "tag", "merge-base", "rev-list", "merge", "cherry-pick", "revert", "worktree", "reflog", "push", "clean", "rebase", "gc"]);

function judgeGit(args: Word[], root: string): Reason {
  if (args.some((a) => /^--(ext-|upl|rece)/.test(a.text))) return INDIRECT; // git also reads abbreviated options
  let i = 0;
  for (; args[i]?.text.startsWith("-"); i++) {
    if (args[i].text === "-C") i++;
    else if (args[i].text === "-c") {
      if (!GIT_CONFIG.test(args[++i]?.text ?? "")) return INDIRECT; // an alias, a pager, an editor is a command
    } else if (!/^(-P|--no-pager)$/.test(args[i].text)) return searchText(`git ${args.map((a) => a.text).join(" ")}`);
  }
  if (!args[i]) return null;
  if (args[i].glob) return INDIRECT;
  const sub = args[i].text.toLowerCase();
  if (sub === "rm") return RM;
  if (/^(update-ref|filter-branch|filter-repo|prune|replace)$/.test(sub)) return GIT;
  if (!GIT_DATA.has(sub)) return searchText(`git ${args.map((a) => a.text).join(" ")}`);
  const rest = /^(commit|tag|merge|stash)$/.test(sub) ? withoutMessages(args.slice(i + 1)) : args.slice(i + 1);
  const has = (re: RegExp) => rest.some((a) => re.test(a.text));
  const only = (re: RegExp) => rest.every((a) => !a.text.startsWith("-") || re.test(a.text));
  const names = rest.filter((a) => !a.text.startsWith("-"));
  // A file called « -f » or « . » would become an option or a path.
  const unsure = rest.some((a) => a.glob && !/^[\w.]+[\w/]/.test(a.text));
  const asks = {
    push: () => !has(/^(-n|--dry-run)$/) || !only(/^(-n|--dry-run|-u|-f|-v|--force|--tags|--all|--set-upstream|--force-with-lease)$/) || has(/::/),
    clean: () => !has(/^(-[dxXfq]*n[dxXfq]*|--dry-run)$/) || !only(/^(-[dxXfqn]+|--dry-run)$/),
    restore: () => !has(/^(--staged|-S)$/) || !only(/^(--staged|-S)$/),
    rebase: () => rest.length !== 1 || rest[0].text !== "--abort",
    checkout: () => !only(/^(-q|-b|-t|--track|--detach)$/) || (!has(/^-b$/) && (names.length !== 1 || !/^\w[\w./~@+-]*$/.test(names[0].text) || existsSync(join(root, names[0].text)))),
    switch: () => has(/^-[a-zA-Z]*[Cf]|^--(di|forc)/),
    branch: () => has(/^-[a-zA-Z]*[DMCf]|^--forc/),
    tag: () => has(/^-[a-zA-Z]*[df]|^--(d|forc)/),
    stash: () => /^(drop|clear)$/.test(rest[0]?.text ?? ""),
    commit: () => has(/^--am/),
    worktree: () => /^(remove|prune)$/.test(rest[0]?.text ?? ""),
    reflog: () => /^(expire|delete)$/.test(rest[0]?.text ?? ""),
    gc: () => has(/^--pr/),
  } as Record<string, (() => boolean) | undefined>;
  if (asks[sub]) return unsure || asks[sub]() ? GIT : null;
  return sub === "grep" && has(/^(-O|--op)/) ? INDIRECT : null; // a pager is a command
}
/** Without the values of -m, for the git commands where it takes a message. */
function withoutMessages(words: Word[]): Word[] {
  const kept: Word[] = [];
  for (let i = 0; i < words.length; i++) {
    kept.push(words[i]);
    if (/^(-[aqsvn]*m|--message)$/.test(words[i].text)) i++;
  }
  return kept;
}

// ---- Paths.

/** Every way to write the home or the previous folder, « ${PWD%/*} » (the parent) and file:/ addresses. */
const HOME = /\bHOME\b|\bOLDPWD\b|\bhomedir\b|\bexpanduser\b|\bPath\.home\b|\$\{PWD[^}]|\b[Ff][Ii][Ll][Ee]:\//;
const SENSITIVE_HERE = new RegExp(SENSITIVE.source, "i"); // « .ENV » is « .env » on a Mac disk
const PRIVATE: MessageKey = "policy.reason.sensitive";

/** Why a path may not be used without asking, once links are followed: it leaves the project, or it is sensitive or private. */
function placeReason(root: string, path: string, sensitive: (rel: string) => boolean): Reason {
  try {
    // « .. » after a link means something else for the shell than for resolve()
    if (path.split("/").includes("..") || !isInside(root, path)) return OUTSIDE;
    for (let p = path; p !== dirname(p); p = dirname(p)) {
      if (!existsSync(p) && lstatSync(p, { throwIfNoEntry: false })) return OUTSIDE; // a link to nowhere yet
    }
    const names = [relative(resolve(root), path), relative(realish(resolve(root)), realish(path))];
    if (names.some((rel) => sensitive(rel) || mentionsPrivateFile(rel))) return PRIVATE;
    return privateFilePaths(dirname(path)).some((p) => existsSync(join(path, basename(p)))) ? PRIVATE : null; // the folder of the app's private files
  } catch {
    return OUTSIDE;
  }
}

/** A plain absolute path that really stays inside the project. A project that holds the home folder proves nothing. */
const surelyInside = (root: string, path: string): boolean => !isInside(root, homedir()) && placeReason(root, path, isSensitivePath) === null;

/** A shell glob as a regular expression that selects at least as much. */
const globToRegExp = (glob: string): RegExp => new RegExp(`^${glob.replace(/\[[^/]*\]/g, "?").replace(/[.+^$|\\()[\]{}]/g, "\\$&")
  .replace(/\*\*\/?/g, "\0").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\0/g, ".*")}$`, "i");
const SENSITIVE_NAMES = [".git", ".claude", ".husky", ".mcp.json", ".env", ".env.local", ".htpasswd", "id_rsa", "id_ed25519"];

/** Whether a glob can select a sensitive name, or one of the app's private files or its folder. A bare « * » is as wide as « . ». */
function globReason(glob: string, root: string, quoted: boolean): Reason {
  let plain = posix.normalize(glob.replace(/\{[^{}]*\}/g, "*")).replace(/(.)\/$/, "$1");
  if (!/[*?[]/.test(plain)) return null;
  const aims = (selects: RegExp, name: string) => selects.test(name) && !selects.test("package.json") && !selects.test("index.ts");
  // A leading * or ? never selects a hidden file. Between quotes it is most often a regular expression.
  if (!quoted && plain.split("/").some((s) => /^[^*?[].*[*?[]/.test(s) && SENSITIVE_NAMES.some((name) => aims(globToRegExp(s), name)))) return PRIVATE;
  const files = privateFilePaths(root).filter((f) => existsSync(f)).map((f) => relative(resolve(root), f).split(sep).join("/"));
  const folder = /^(?!\/)[^*?[]*(?=\/)/.exec(plain)?.[0];
  if (folder) plain = relative(realish(resolve(root)), realish(join(root, folder))).split(sep).join("/") + plain.slice(folder.length); // through a link
  const selects = globToRegExp(plain);
  return files.some((f) => selects.test(f) || aims(selects, basename(f)) || (!/^\*+$/.test(plain) && selects.test(dirname(f)))) ? PRIVATE : null;
}

/**
 * Why a text of a command may name something out of reach. `exact`: the text is one word as the shell passes it on, so
 * a plain absolute path can be checked on the disk; otherwise every absolute path asks.
 */
function pathReason(text: string, root: string, exact = false): Reason {
  const clean = text.replace(URLS, "url");
  if (HOME.test(clean)) return OUTSIDE;
  const inside = (p: string) => exact && /^\/[\p{L}\p{N}_@%+./ ()[\]-]+$/u.test(p) && surelyInside(root, p);
  if (inside(clean.replace(/^[\w-]+=/, ""))) return null; // --flag=/project/a
  for (const word of new Set(clean.split(/[\s=;&|<>()'"`]+/))) {
    const glob = globReason(word, root, exact);
    if (glob) return glob;
    for (const raw of word.split(/[:,@{}]+/)) {
      const part = globReason(raw, root, exact); // {.e*,a}
      if (part) return part;
      const piece = raw.replace(/^-[A-Za-z]+\\*(?=[/.~])|^\\+/, ""); // -f/etc/passwd, \/etc
      if (!piece || piece === "/dev/null") continue;
      if (piece.startsWith("~") || piece.split("/").includes("..")) return OUTSIDE;
      if (piece.startsWith("/")) {
        if (!inside(word.replace(/^-[A-Za-z]+(?=\/)/, ""))) return OUTSIDE; // the whole word: « /project@ » is another folder
      } else if (piece.split("/").every((s) => s.length < 256)) { // longer: not a file name
        const reason = placeReason(root, join(root, piece), (rel) => SENSITIVE_HERE.test(rel)) ?? (SENSITIVE_HERE.test(piece) ? PRIVATE : null);
        if (reason) return reason;
        // -olink/a, -fid_rsa: the value may start after any letter of the group
        for (let i = 2; exact && /^-[A-Za-z]/.test(piece) && i < Math.min(piece.length, 8) && /^[A-Za-z]+$/.test(piece.slice(1, i)); i++) {
          const value = placeReason(root, join(root, piece.slice(i)), (rel) => SENSITIVE_HERE.test(rel));
          if (value) return value;
        }
      }
    }
  }
  return null;
}

/**
 * An absolute path that is a whole word of the command and is written plainly, between quotes if it has a space: no
 * variable, escape, glob, brace or list (« : », « , »). Separators are the shell's own, not every Unicode space.
 */
const PLAIN_PATH = /(?<=^|(?<!\\)[ \t\n=;&|<>(])(?:(["'])(\/[\p{L}\p{N}_@%+./ -]+)\1|\/[\p{L}\p{N}_@%+./-]+)(?=$|[ \t\n;&|<>)])/gu;

/** The paths of a line that is not read with certainty. */
function textPaths(command: string, root: string): Reason {
  // Folders a search leaves out are not read.
  const text = command.replace(/--exclude[\w-]*[= ]\S+|(?:-not|!)\s+-\w+\s+\S+/g, " ").replace(/-path\s+\S+(?=\s+-prune\b)/g, " ");
  if (/(?:^|[\s;&|({`])cd(?=\s*(?:$|[;&|)\n#`]|-))/.test(spelledOut(text))) return OUTSIDE; // the home or the previous folder
  // Quotes may be misread (a comment, nested quotes): what follows a space in a path is also judged as words of its own.
  const plain = (path: string) => surelyInside(root, path) && !pathReason(path.split(" ").slice(1).join(" "), root);
  // A variable or a substitution could complete an accepted path: then no absolute path is accepted (« $? » is a number).
  const rest = /`|\$(?!\?)/.test(text) ? text : text.replace(PLAIN_PATH, (word, _quote, quoted?: string) => (plain(quoted ?? word) ? "." : word));
  return pathReason(rest, root) ?? pathReason(spelledOut(rest), root);
}

/** The words of a command that can name a file: not a search pattern, a commit message or a text only printed. */
function pathWords({ words }: Command, feeds: boolean): Word[] {
  const name = words[0].text;
  if ((name === "echo" || name === "printf") && !feeds) return [];
  if (/^([ef]?grep|rg)$/.test(name)) {
    const i = words.findIndex((w, j) => j > 0 && !/^-[a-zA-Z]+$/.test(w.text));
    if (i > 0 && !words[i].text.startsWith("-") && !words.slice(1, i).some((w) => /[ef]/.test(w.text))) return words.filter((_, j) => j !== i);
  }
  if (name === "find" && (feeds || words.some((w) => /^-(exec|ok)/.test(w.text)))) {
    return words.filter((_, j) => words[j - 2]?.text !== "-not" && words[j + 1]?.text !== "-prune"); // what it leaves out
  }
  if (name === "find") return words.filter((_, j) => !/^-i?(name|path|wholename|regex)$/.test(words[j - 1]?.text ?? "")); // it prints names
  return name === "git" && words[1]?.text === "commit" ? withoutMessages(words) : words.filter((w) => !w.text.startsWith("--exclude"));
}

function judgeLine(commands: Command[], root: string): Reason {
  for (const command of commands) {
    const { words, redirects, piped, pipes } = command;
    const files = redirects.filter((r) => r.target.text !== "/dev/null");
    const feeds = pipes || files.some((r) => r.write);
    const reason = judge(words, { root, piped, feeds, depth: 0 });
    if (reason) return reason;
    for (const { target, write } of files) {
      const outside = target.glob ? OUTSIDE : pathReason(target.text, root, true);
      if (outside) return write && outside === OUTSIDE ? "policy.reason.writeOutside" : outside;
    }
    for (const word of pathWords(command, feeds)) {
      const outside = pathReason(word.text, root, !word.glob);
      if (outside && (outside === OUTSIDE || pipes || !/^(echo|printf)$/.test(words[0].text))) return outside; // echo .env >> .gitignore
    }
  }
  return null;
}

/** Longer than any ordinary command: not worth blocking the app to read it. */
const MAX_LENGTH = 20_000;

/** Why a command asks at the "auto" level, or null. */
export function dangerousBash(command: string, projectDir: string): string | null {
  if (command.length > MAX_LENGTH) return t(INDIRECT);
  const commands = parseShell(command);
  if (commands) {
    const reason = judgeLine(commands, projectDir);
    return reason && t(reason);
  }
  const reason = searchText(command) ?? textPaths(command, projectDir);
  return reason && t(reason);
}

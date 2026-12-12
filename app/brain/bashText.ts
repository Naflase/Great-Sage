import type { MessageKey } from "../core/i18n.js";
import { type Reason, URLS } from "./bashPaths.js";
import type { Word } from "./shellWords.js";

// Words that mean danger: names of commands, code given on the command line, and the search in a text whose commands are
// not known for certain.

export const RM = "policy.reason.rm", GIT = "policy.reason.gitIrreversible", KILL = "policy.reason.kill", SYSTEM = "policy.reason.system",
  SCRIPT = "policy.reason.script", DISK = "policy.reason.diskWipe", INDIRECT = "policy.reason.indirect";

/** Commands that always ask, also with a suffix (kill-port). Lowercase: « RM » is /bin/rm on a Mac disk. */
const NAMES: Array<[RegExp, MessageKey]> = [
  [/^(rm|rmdir|unlink|srm|rimraf|truncate|trash|del|zf_rm|dropdb|dropuser)(-[\w-]+)?$/, RM], [/^(sudo|su|doas|chmod|chown|chgrp|crontab)(-[\w-]+)?$/, SYSTEM],
  [/^(kill|killall|pkill|shutdown|reboot|halt)(-[\w-]+)?$/, KILL], [/^(dd|diskutil|shred|mkfs(\..+)?|newfs_\w+)$/, DISK], [/^(eval|exec|osascript|trap)$/, INDIRECT],
];
export const baseOf = (path: string) => (path.split("/").pop() ?? "").toLowerCase();
export const named = (name: string): Reason => NAMES.find(([re]) => re.test(name))?.[1] ?? null;

// ---- Text search: lines that are not read with certainty, and arguments that may be a command.

export const SHELL = "(?:ba|z|da|k|fi)?sh";
export const INTERPRETER = String.raw`(?:python[\d.]*|node|deno|bun|perl|ruby|php)`;
/** Options that name a program to run, whatever the command. */
export const RUNS = String.raw`--?(?:script-shell|node-options|exec|toolexec|vettool|ext-diff|upload-pack|receive-pack|pdbcls|use-compress-program|hostname-bin)`;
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

/**
 * Code that deletes, stops or starts something, hides what it names, or leaves the folder. It finds plain danger, not
 * disguised danger: a script of the project can do anything anyway.
 */
export const INLINE_DANGER = new RegExp([
  String.raw`\brm(Sync|dir\w*|tree|_rf|_r|_f)?\b|\brimraf\b|\bunlink\w*|\bremove(dirs|Sync)\b|\bos\.remove\b|\bfile\.remove\b|\bimport\b[^\n;]{0,200}\bremove\b|\bemptyDir|\bDeno\.(remove|run|Command)`,
  String.raw`\btruncate(Sync)?\s*\(|\brequire\(\s*['"]del['"]|\bdelete(-file|-directory|\s*\()|\.kill\b|\bkillpg\b|\bch(mod|own)\w*`,
  String.raw`\bsubprocess\b|\bchild_process\b|\bspawn\w*|\bposix_spawn|\bcreate_subprocess|\bpopen\w*|(?<!platform\.)\bsystem\s*\(|\bos\.exec\w*|\bimport\b[^\n;]{0,200}\bexec[lv]`,
  String.raw`(?<!\.)\b(eval|exec)\s*\(|\bFunction\s*\(|\bgetattr\b|__import__|\bctypes\b|\bfromCharCode\b|\batob\b|\bb64decode\b|['"](base64|hex)['"]|\\[xu0-7]`,
  String.raw`\.parent\b|\bdirname\(\s*process\.cwd`,
].join("|"));

const INLINE = new RegExp(String.raw`\b${INTERPRETER}\s(?:.*\s)?(?:-\w*[cep]|--eval|--print)\b`);

/**
 * What a command destroys for good although its name does not say it: the command, then its arguments as one text.
 * Only what is plainly irreversible: this is not a list of every tool.
 */
const LOST: Array<[RegExp, RegExp]> = [
  [/^rsync$/, /(^| )--(del|remove-source)/],
  [/^(g|bsd)?tar$/, /(^| )--remove-files/],
  [/^zip$/, /(^| )(-[a-zA-Z0-9]*[md]|--move|--delete)( |$)/],
  [/^7z[az]?$/, /^d /],
  [/^(cp|mv|ln|install)$/, /(^| )\/dev\/null( |$)/],
  [/^(psql|mysql|mariadb|sqlite3|mongosh?|redis-cli|duckdb|clickhouse(-client)?)$/, /\b(drop|truncate|dropDatabase|deleteMany|flushall|flushdb)\b|\bdelete\s+from\b/i],
  [/^prisma$/, /\bmigrate reset\b|--force-reset\b/], [/^supabase$/, /\bdb reset\b/], [/^(rails|rake|sequelize(-cli)?)$/, /\bdb:(drop|reset|purge)\b/],
  [/^(python[\d.]*|manage\.py)$/, /^(\S*manage\.py )?(flush|reset_db)\b/], [/^(php|artisan)$/, /\b(migrate:(fresh|reset)|db:wipe)\b/],
];
/** `input`: what the command reads from a heredoc. */
export const lost = (name: string, args: Word[], input: string | null): Reason =>
  LOST.some(([command, rest]) => command.test(name) && (rest.test(args.map((a) => a.text).join(" ")) || (/sql|mongo|redis|duck|click/.test(name) && rest.test(input ?? "")))) ? RM : null;

/** Roughly what the shell would make of a text: r\m, r''m, $'rm', {rm,} and $(echo rm) are rm. Only ever used to find more. */
export const spelledOut = (text: string): string => text.replace(/\\\n|\$(?=["'])|["'\\]/g, "")
  .replace(/(?:\$\(|`)(?:echo|printf)\s+(?:-\w+\s+)*([^()`]*)[)`]/g, "$1")
  .replace(/\{([^{}\s]*,[^{}\s]*)\}/g, (_, list: string) => list.replace(/,/g, " "));

export function searchText(text: string): Reason {
  const plain = spelledOut(text);
  for (const version of [text, plain, plain.toLowerCase()]) for (const [re, reason] of TEXT) if (re.test(version)) return reason;
  for (const [, name] of plain.matchAll(/(?:^|[;&|(\n{])\s*([\w./-]+)/g)) {
    const reason = named(baseOf(name));
    if (reason) return reason;
  }
  return INLINE.test(plain) && INLINE_DANGER.test(text) ? INDIRECT : null;
}

/** Arguments of a command this file does not know: one of them may be a command too (watch rm a, ssh host 'rm a'). */
export function hidden(words: Word[]): Reason {
  const text = words.map((w) => w.text.replace(URLS, "url").replace(/["'\\]/g, "")).join(" ");
  const tokens = text.split(/[^\w./-]+/).map(baseOf);
  for (const token of tokens) {
    const reason = named(token);
    if (reason) return reason;
  }
  return tokens.some((x) => /^(git|find|curl|wget|docker|npx|(ba|z|da|k|fi)?sh)$/.test(x)) ? searchText(text) : null;
}

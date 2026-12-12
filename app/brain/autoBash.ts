import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { t } from "../core/i18n.js";
import { judgeGit, withoutMessages } from "./bashGit.js";
import { OUTSIDE, type Place, type Reason, enter, isPrivate, pathReason, placeOf, surelyInside } from "./bashPaths.js";
import { DOWNLOAD, INTERPRETERS, type Source, fileKey, judgeInterpreter, judgeShell, writtenText } from "./bashCode.js";
import { INDIRECT, RM, RUNS, SCRIPT, SHELL, baseOf, hidden, lost, named, searchText, spelledOut } from "./bashText.js";
import { type Command, type Word, decode, parsePieces, parseShell } from "./shellWords.js";

// What a shell command must still ask at the "auto" level (and after « oui pour tout »). A line read with certainty
// (shellWords.ts) is judged command by command; any other line keeps the text search. In doubt, the answer is a question.
// This reads text: it is not a sandbox, and a script of the project can do anything once started.

// ---- One simple command, its words known.

const NONE = /(?!)/;
/** The words after a launcher's own options, or null when an option is not known. `skip`: words of its own before the command. */
function after(args: Word[], flag: RegExp, valued: RegExp, skip = 0): Word[] | null {
  let i = 0;
  while (args[i]?.text.startsWith("-") && args[i].text !== "-" && !args[i].glob) {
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
  caffeinate: [/^-[dimsu]+$/, /^-[tw]$/], setsid: [/^-[cfw]+$/, NONE], arch: [/^-(arm64|x86_64)$/, NONE],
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

interface Context extends Source {
  /** Its output goes to another command or to a file. */
  feeds: boolean;
  depth: number;
  /** One of its words is a <( … ). */
  fromProcess: boolean;
  /** Started once for many files (find -exec, xargs). */
  mass: boolean;
}

/** What they run comes from their standard input, like a shell: on another machine, later, or one line at a time. */
const REMOTE = new RegExp(`^(?:${SHELL}|ssh|sftp|ftp|at|batch|ed|ex|parallel)$`);
/** Their standard input is a text they search, print, send or apply. */
const READS_TEXT = /^([gmn]?awk|sed|patch|curl|gh|echo|printf|pbcopy|base64|shasum|column|prettier|eslint)$/;
const SQL = /^(psql|mysql|mariadb|sqlite3|duckdb)$/;

/** Why what a heredoc gives to a command may not run without asking. */
function judgeInput(name: string, args: Word[], input: string, place: Place, run: (text: string) => Reason): Reason {
  if (DATA.has(name) || (name === "kubectl" && !args.some((a) => a.text === "exec"))) return null;
  if (READS_TEXT.test(name)) return args.some((a, i) => /^(-\w*[fK]|--(file|config)=)-$/.test(a.text) || (a.text === "-" && /^(-\w*[fK]|--(file|config))$/.test(args[i - 1]?.text ?? ""))) ? run(input) : null; // awk -f -, curl -K -
  if (SQL.test(name)) {
    if (/\\!|^\s*(\.s(he?l{0,2}|y\w*)?|system)\b|\bprogram\b/im.test(input)) return INDIRECT; // a shell command; what it destroys: lost()
    return [...input.matchAll(/^\s*[.\\]\w+\s+(.+)$/gm)].map(([, file]) => pathReason(file, place)).find((r) => r !== null) ?? null; // .output a, \o a
  }
  return [name, ...args.map((a) => a.text)].some((word) => REMOTE.test(word)) ? (input === DOWNLOAD ? SCRIPT : run(input)) : searchText(input);
}

/** They start the command after « run ». */
const RUNNERS = /^(uv|poetry|pipenv|conda|mamba|micromamba|rye|pdm|hatch|pixi|bundle|rbenv|pyenv)$/;

function judge(words: Word[], ctx: Context): Reason {
  if (ctx.depth > 8) return INDIRECT; // a launcher in a launcher in a launcher…
  ctx = { ...ctx, depth: ctx.depth + 1 };
  while (words[0] && /^[A-Za-z_]\w*\+?=/.test(words[0].text)) { // EDITOR='rm a' git commit
    const reason = /^GIT_CONFIG/.test(words[0].text) ? INDIRECT : hidden([words[0]]);
    if (reason) return reason;
    words = words.slice(1);
  }
  if (!words.length) return null;
  if (/^\[\[?$/.test(words[0].text)) return null;
  if (words[0].glob || words[0].unknown) return INDIRECT;
  const name = baseOf(words[0].text);
  const args = words.slice(1);
  const reason = named(name);
  if (reason) return reason;
  const gone = lost(name, args, ctx.input);
  if (gone) return gone;
  if (name !== "find" && args.some((a) => RUNS_WORD.test(a.text))) return INDIRECT;
  if (name === "make" && args.some((a) => a.text.startsWith("SHELL="))) return INDIRECT;
  if (args.some((a) => /^--baset/.test(a.text))) return RM; // pytest empties that folder

  // the home folder, or the previous one
  if (name === "cd" && (!args.length || args.some((a) => a.glob || a.unknown || a.text.startsWith("-")))) return OUTSIDE;
  if (name === "command" && /^-[vV]$/.test(args[0]?.text ?? "")) return null;
  if (Object.hasOwn(LAUNCHERS, name)) {
    const [flag, valued, skip] = LAUNCHERS[name];
    let inner = after(args, flag, valued, skip);
    if (!inner) return hidden(args);
    if (name === "xargs" && ctx.input !== null) return pathReason(ctx.input, ctx.place) ?? judge([...inner, STDIN], { ...ctx, input: null, mass: true });
    if (name === "xargs" && inner.length) {
      const at = args.findIndex((a) => a.text.startsWith("-I"));
      const mark = at < 0 || args.length - at <= inner.length ? "" : args[at].text.slice(2) || args[at + 1].text;
      inner = [...inner.map((w) => (mark && w.text.includes(mark) ? { ...w, glob: true } : w)), STDIN];
    }
    return judge(inner, name === "xargs" ? { ...ctx, piped: false, mass: true } : ctx);
  }
  if (name === "npx" || name === "bunx") {
    const inner = after(args, ...NPX);
    return inner ? judgePackage(inner, ctx) : hidden(args);
  }
  if (/^(npm|pnpm|yarn|bun)$/.test(name) && !(name === "bun" && args[0]?.text.startsWith("-"))) return judgeNpm(name, args, ctx);
  if (name === "docker" || name === "docker-compose" || name === "podman") return judgeDocker(name, args, ctx);
  if (name === "git") return judgeGit(args, ctx.place);
  if (name === "find") return judgeFind(args, ctx);
  if (ctx.fromProcess && (name === "source" || name === "." || INTERPRETERS.test(name) || new RegExp(`^${SHELL}$`).test(name))) return SCRIPT;
  const run = (text: string) => readLine(text, { ...ctx, piped: false, input: null });
  const own = writtenText(ctx, name === "source" || name === "." ? args[0]?.text ?? "" : words[0].text); // ./a.sh, written by this line
  if (own) return own === DOWNLOAD ? SCRIPT : run(own);
  if (new RegExp(`^${SHELL}$`).test(name)) return judgeShell(args, ctx, run);
  if (INTERPRETERS.test(name)) return judgeInterpreter(name, args, ctx);
  if (RUNNERS.test(name) && /^(run|exec)$/.test(args[0]?.text ?? "")) {
    const inner = after(args.slice(1), /^(--no-[\w-]+|--[\w-]+=.*|-q|--quiet|--frozen|--locked|--isolated|--active)$/, /^(-n|-p|--(name|prefix|python|with|group|extra|env-file|directory|project|package))$/);
    if (!inner) return hidden(args);
    return judge(/^-$|\.py$/.test(inner[0]?.text ?? "") ? [{ ...inner[0], text: "python" }, ...inner] : inner, ctx); // uv run -, uv run a.py
  }
  const typed = ctx.input === null ? null : judgeInput(name, args, ctx.input, ctx.place, run);
  if (typed) return typed;
  if (/^(n?vim?|ex|emacs)$/.test(name)) return args.some((a) => /!|\bdelete\b|\bdelete-|\bsystem\(/.test(a.text)) ? INDIRECT : hidden(args);
  // sed writes and reads the files named after w and r
  if (name === "sed" && args.some((a) => [...a.text.matchAll(/(?:^|[;{}]|\/[gIp\d]*|[\d$,!])\s*[wrWR]\s*([^;}\n]+)/g)].some(([, file]) => pathReason(file, ctx.place) === "policy.reason.sensitive"))) return "policy.reason.sensitive";
  if (name === "sed" && ctx.mass && args.some((a) => /^(-[a-zA-Z]*i|--in-place)/.test(a.text)) && !args.some((a) => /^(-e)?([\d,$]*)s(\W).*\3.*\3[gIp\d]*$/.test(a.text))) return RM; // empties many files
  if (/^(echo|printf)$/.test(name) && args.some((a) => /[ -~]/.test((a.text.match(/\\(?:x[0-9a-fA-F]{1,2}|0?[0-7]{2,3})/g) ?? []).map(decode).join("")))) return INDIRECT; // letters written as numbers
  if (/^(echo|printf)$/.test(name)) return null; // what runs its text asks: a shell after a pipe, or the file it wrote
  if (ctx.piped && (/^(at|batch)$/.test(name) || (name === "ssh" && args.some((a) => new RegExp(`^${SHELL}$`).test(a.text))) || (name === "make" && args.some((a) => a.text === "-")))) return SCRIPT;
  if (name === "alias") return args.map((a) => run(a.text.slice(a.text.indexOf("=") + 1))).find((r) => r !== null) ?? null;
  if (/^(setopt|shopt|set)$/.test(name) && args.some((a) => /^(glob_?dots|dotglob)$/i.test(a.text))) return INDIRECT; // « *env » would select .env
  if (/^[gmn]?awk$/.test(name) && args.some((a) => /\bsystem\s*\(/.test(a.text))) return INDIRECT;
  if (/^(vitest|jest|mocha|playwright|pytest|ava)$/.test(name)) return hidden(withoutMessages(args, /^(-t|-k|-g|--grep|--testNamePattern)$/));
  if (name === "gh") return hidden(withoutMessages(args, /^(-t|-b|-n|--title|--body|--notes|--subject)$/));
  if ((name === "rg" || name === "sort") && args.some((a) => /^--(pre(=|$)|hostname-bin|comp)/.test(a.text))) return INDIRECT;
  if (DATA.has(name)) return null;
  return name.startsWith("git-") ? searchText(words.map((w) => w.text).join(" ")) : hidden(args);
}

/** The command of a package: « rimraf@5 » is rimraf. */
const judgePackage = (inner: Word[], ctx: Context): Reason =>
  /^(https?:|git[+:]|github:)/.test(inner[0]?.text ?? "") ? SCRIPT : judge(inner.map((w, i) => (i ? w : { ...w, text: w.text.replace(/(?!^)@.*$/, "") })), ctx);

function judgeNpm(name: string, args: Word[], ctx: Context): Reason {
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
  if (sub?.text === "run" && name === "bun" && /^-$|\.[cm]?[jt]sx?$/.test(more[0]?.text ?? "")) return judgeInterpreter(name, more, ctx);
  if (sub?.text === "run" && (name === "yarn" || name === "bun")) return judge(more, ctx); // they also run a package's command
  return /^(run|run-script|test|t|start|install|i|ci|add|remove|rm|uninstall|un|ls|list|outdated|view|audit)$/.test(sub?.text ?? "") ? null : hidden(rest);
}

function judgeDocker(name: string, args: Word[], ctx: Context): Reason {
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
  if (sub === "down" && rest.some((a) => /^(-v|--volumes)$/.test(a.text))) return RM;
  return /^(rm|rmi|prune|kill)$/.test(sub) ? RM : hidden(rest);
}

function judgeFind(args: Word[], ctx: Context): Reason {
  for (let i = 0; i < args.length; i++) {
    if (args[i].glob && /^[*?[]/.test(args[i].text)) return RM; // a file may be called « -delete »
    if (args[i].text === "-delete") return RM;
    if (!/^-(exec|ok)(dir)?$/.test(args[i].text)) continue;
    const end = args.findIndex((a, j) => j > i && /^[;+]$/.test(a.text));
    if (end < 0) return INDIRECT;
    const reason = judge(args.slice(i + 1, end).map((w) => (w.text.includes("{}") ? { ...w, glob: true } : w)), { ...ctx, piped: false, mass: true });
    if (reason) return reason;
    i = end;
  }
  return null;
}

// ---- Paths.

/**
 * An absolute path that is a whole word of the command and is written plainly, between quotes if it has a space: no
 * variable, escape, glob, brace or list (« : », « , »). Separators are the shell's own, not every Unicode space.
 */
const PLAIN_PATH = /(?<=^|(?<!\\)[ \t\n=;&|<>(])(?:(["'])(\/[\p{L}\p{N}_@%+./ -]+)\1|\/[\p{L}\p{N}_@%+./-]+)(?=$|[ \t\n;&|<>)])/gu;

/** $X-evil/key, $(a)b/c: the end of a folder name after a variable or a substitution. */
const GLUED_NAME = /(?:\$\w+|\$\{[^}]*\}|\)|`)["']*[\w.@%+~$-]/;
const GLUED = new RegExp(String.raw`${GLUED_NAME.source}+/`);

/** The paths of a line that is not read with certainty. */
function textPaths(command: string, place: Place): Reason {
  // Folders a search leaves out are not read.
  const text = command.replace(/--exclude[\w-]*[= ]\S+|(?:-not|!)\s+-\w+\s+\S+/g, " ").replace(/-path\s+\S+(?=\s+-prune\b)/g, " ");
  if (/(?:^|[\s;&|({`])cd(?=\s*(?:$|[;&|)\n#`]|-))/.test(spelledOut(text))) return OUTSIDE; // the home or the previous folder
  // Quotes may be misread (a comment, nested quotes): what follows a space in a path is also judged as words of its own.
  const plain = (path: string) => surelyInside(place, path) && !pathReason(path.split(" ").slice(1).join(" "), place);
  // A variable followed by a piece of a name could complete an accepted path: then no absolute path is accepted.
  if (/\$\{?PWD\}?["']*[\w.@%+~-]/.test(text)) return OUTSIDE;
  if (/\bdirname\s+["'`]*\$(?:\{?PWD|\(\s*pwd)/.test(text)) return OUTSIDE; // the parent of the folder
  if (/(?:\$\w+|\$\{[^}]*\}|\)|`)["']*\/(?:[^\s"'`;&|<>()]*\/)?\.\.(?![\w.])/.test(text)) return OUTSIDE; // $X/../a: $X may be anything
  const rest = GLUED.test(text) || (GLUED_NAME.test(text) && /\bfor\b|\bset\s|\bread\b|\$[\d_@*]/.test(text)) ? text : text.replace(PLAIN_PATH, (word, _quote, quoted?: string) => (plain(quoted ?? word) ? "." : word));
  return pathReason(rest, place) ?? pathReason(spelledOut(rest), place);
}

/** sed '/x/,/y/d' and awk '/x/ {print}': a script starts with a pattern or two, not with a path. The rest of it is still read. */
function withoutPattern(name: string, words: Word[]): Word[] {
  if (words.some((w) => /^(-[a-zA-Z]*f|--file)/.test(w.text) || (name === "sed" && /^(-[a-zA-Z]*e.|--expression)/.test(w.text)))) return words;
  const given = name === "sed" && words.some((w) => w.text === "-e");
  let done = given;
  return words.map((w, i) => {
    const before = words[i - 1]?.text ?? "";
    const script = given ? before === "-e" : !done && i > 0 && w.text !== "" && !w.text.startsWith("-") && !(name !== "sed" && /^-[Fv]$/.test(before));
    if (!script) return w;
    done = true;
    return { ...w, text: w.text.replace(/^(?:\/(?:[^/\\\n]|\\.)*\/|\d+(?=,\/))(?:,\s*\/(?:[^/\\\n]|\\.)*\/)?(?=[\s,!{}a-zA-Z]|$)/, "") };
  });
}

/** The words of a command that can name a file: not a search pattern, a commit message or a text only printed. */
function pathWords({ words, pipes }: Command, feeds: boolean): Word[] {
  const name = words[0].text;
  if ((name === "echo" || name === "printf") && !pipes) return [];
  if (/^([ef]?grep|rg)$/.test(name)) {
    const i = words.findIndex((w, j) => j > 0 && !/^-[a-zA-Z]+$/.test(w.text));
    if (i > 0 && !words[i].text.startsWith("-") && !words.slice(1, i).some((w) => /[ef]/.test(w.text))) return words.filter((_, j) => j !== i);
  }
  if (/^(sed|[gmn]?awk)$/.test(name)) return withoutPattern(name, words);
  if (name === "find" && (feeds || words.some((w) => /^-(exec|ok)/.test(w.text)))) {
    return words.filter((_, j) => words[j - 2]?.text !== "-not" && words[j + 1]?.text !== "-prune"); // what it leaves out
  }
  if (name === "find") return words.filter((_, j) => !/^-i?(name|path|wholename|regex)$/.test(words[j - 1]?.text ?? "")); // it prints names
  return name === "git" && words[1]?.text === "commit" ? withoutMessages(words) : words.filter((w) => !w.text.startsWith("--exclude"));
}

/**
 * Notes the files this command writes, and their text when the line holds it: « cat > a.sh <<'E' … E; sh a.sh ».
 * `before`: the text the command before it sends. Returns the text this one sends.
 */
function remember(command: Command, ctx: Context, before: string | null): string | null {
  const { words, redirects, input } = command;
  const { written, place } = ctx;
  const name = words[0]?.text;
  const fetched = name === "curl" || name === "wget";
  const text = fetched ? DOWNLOAD : /^(echo|printf)$/.test(name ?? "") ? words.slice(1).map((w) => w.text).join(" ") : /^(cat|tee|sponge)$/.test(name ?? "") ? input ?? before : before === DOWNLOAD ? DOWNLOAD : null;
  const files = redirects.filter((r) => r.write).map((r) => r.target.text);
  if (fetched) {
    const last = words.filter((w) => /^https?:/.test(w.text)).map((w) => w.text.replace(/[?#].*$/, "").split("/").pop() ?? "");
    const at = words.findIndex((w) => (name === "curl" ? /^(-[a-zA-Z]*o|--output)$/ : /^(-[a-zA-Z]*O|--output-document)$/).test(w.text));
    const glued = words.map((w) => /^(?:--output(?:-document)?=|-o(?=.))(.+)$/.exec(w.text)?.[1]).filter((f) => f !== undefined);
    files.push(...(at > 0 && words[at + 1] ? [words[at + 1].text] : glued.length ? glued : last));
    const folder = words.findIndex((w) => /^(--output-dir|-P|--directory-prefix)$/.test(w.text));
    if (folder > 0) files.push(...files.map((file) => join(words[folder + 1]?.text ?? "", file)));
  }
  if (name === "tee" || name === "sponge") files.push(...words.slice(1).map((w) => w.text));
  if (name === "cp" || name === "mv") { // the copy of a script is that script
    const names = words.slice(1).filter((w) => !w.text.startsWith("-")).map((w) => w.text);
    const to = names.pop() ?? "";
    for (const from of names) {
      const copied = writtenText(ctx, from);
      if (copied) remember({ ...command, words: [{ ...words[0], text: "tee" }, ...[to, join(to, basename(from))].map((file) => ({ ...words[0], text: file }))], redirects: [], input: copied }, ctx, null);
    }
  }
  for (const key of files.flatMap((file) => place.cwds.map((cwd) => fileKey(cwd, file)))) {
    const old = written.get(key); // « >> » adds to it
    written.set(key, old === DOWNLOAD ? old : old && text && text !== DOWNLOAD ? `${old}\n${text}` : text ?? old ?? null);
  }
  return text;
}

/** `pieces`: the line is not read with certainty, and its groups are lost. */
function judgeLine(commands: Command[], ctx: Context, pieces = false): Reason {
  let { place } = ctx;
  let sent: string | null = null;
  const origin = place.cwds;
  let chain = { start: place.cwds, unsure: false }; // since the last « ; »
  for (const [i, command] of commands.entries()) {
    const { words, redirects, pipes, after } = command;
    const piped = command.piped || (i === 0 && ctx.piped);
    const { fromProcess = false } = command;
    const read = redirects.find((r) => !r.write);
    const input = command.input ?? (read ? writtenText({ ...ctx, place }, read.target.text) : null); // sh < a.sh
    const grouped = pieces && !read && commands.slice(0, i).some((c) => c.pipes); // curl … | { read x; sh; }
    const files = redirects.filter((r) => r.target.text !== "/dev/null");
    const feeds = pipes || files.some((r) => r.write);
    const reason = judge(words, { ...ctx, place, piped: piped || grouped, feeds, input, fromProcess });
    if (reason) return reason;
    for (const { target, write } of files) {
      if (target.unknown) continue; // textPaths() has read it
      const outside = target.glob ? OUTSIDE : pathReason(target.text, place, true);
      if (outside) return write && outside === OUTSIDE ? "policy.reason.writeOutside" : outside;
    }
    for (const word of words.length ? pathWords(command, feeds) : []) {
      const outside = pathReason(word.text, place, !word.glob);
      if (word.unknown && outside === OUTSIDE && /^\//.test(word.text)) continue; // $dir/a: textPaths() has read it
      if (outside) return outside;
    }
    sent = remember(command, { ...ctx, place }, command.piped ? sent : null);
    if (words[0]?.text === "popd") place = { ...place, cwds: [...new Set([...origin, ...place.cwds])] };
    if (/^(cd|chdir|pushd)$/.test(words[0]?.text ?? "") && !(words.length === 1 && words[0].text === "pushd")) {
      const folder = words.length === 2 && !words[1].unknown ? enter(place, words[1].text) : null; // zsh reads two words as a replacement in the path
      if (!folder) return OUTSIDE;
      const first = i === 0 || commands[i - 1].after === ";";
      chain.unsure ||= !folder.sure || !first || piped || pipes;
      place = { ...place, cwds: after === "&&" || !chain.unsure ? folder.cwds : [...new Set([...place.cwds, ...folder.cwds])] };
    }
    if (after !== "&&") { // a « cd » that did not run, or failed, leaves the command in the folder of before
      if (chain.unsure) place = { ...place, cwds: [...new Set([...chain.start, ...place.cwds])] };
      chain = { start: place.cwds, unsure: false };
    }
  }
  return null;
}

/** Longer than any ordinary command: not worth blocking the app to read it. Quoted heredoc bodies do not count. */
export const MAX_LENGTH = 4_000;
const MAX_CERTAIN = 100_000;

/** Why a command asks at the "auto" level, or null. */
export function dangerousBash(command: string, projectDir: string, cwd: string = projectDir): string | null {
  try {
    const reason = readLine(command, { place: placeOf(projectDir, cwd), piped: false, feeds: false, depth: 0, mass: false, fromProcess: false, input: null, written: new Map(), cost: { read: 0 } });
    return reason && t(reason);
  } catch {
    return t(INDIRECT); // a glob too long for a regular expression, for instance
  }
}

/**
 * Whether a command surely opens one of the app's private files without naming it, through a link or a glob: it is
 * refused at every level, where a question could be answered « yes ».
 */
export function opensPrivateFile(command: string, projectDir: string, cwd: string = projectDir): boolean {
  const start = placeOf(projectDir, cwd);
  const reads = (text: string, depth: number): boolean => {
    if (depth > 8 || text.length > MAX_CERTAIN) return false; // it asks
    const certain = parseShell(text);
    if (!certain && text.length > MAX_LENGTH) return false;
    const { commands, inner } = certain ? { commands: certain, inner: [] } : parsePieces(text);
    let place = start;
    for (const { words, redirects, ...rest } of commands) {
      const named = [...(words.length ? pathWords({ words, redirects, ...rest }, true) : []), ...redirects.map((r) => r.target)];
      if (named.some((w) => !w.unknown && isPrivate(w.text, w.glob, place))) return true;
      if (words[0]?.text !== "cd" || !words[1] || words[1].unknown) continue;
      const to = place.cwds.map((from) => enter({ ...place, cwds: [from] }, words[1].text)).flatMap((folder) => (folder?.sure ? folder.cwds : []));
      place = { ...place, cwds: [...new Set([...place.cwds, ...to])].slice(-8) };
    }
    return inner.some((part) => reads(part.text, depth + 1));
  };
  try {
    return start.privates.length > 0 && reads(command, 0);
  } catch {
    return false; // dangerousBash() asks
  }
}

/** Why a text, read as shell commands, asks. */
function readLine(text: string, ctx: Context): Reason {
  if (ctx.depth > 8 || text.length > MAX_CERTAIN) return INDIRECT;
  ctx = { ...ctx, depth: ctx.depth + 1 };
  const certain = parseShell(text);
  if (certain) return judgeLine(certain, ctx);
  // Whatever is put around a dangerous command, its readable pieces are judged like the others.
  const { root } = ctx.place;
  const { commands, inner, outline } = parsePieces(text, existsSync(join(root, ".git")) ? root : null);
  if (outline.length > MAX_LENGTH) return INDIRECT;
  const found = searchText(outline) ?? textPaths(outline, ctx.place);
  if (found) return found;
  for (const part of inner) {
    const reason = readLine(part.text, { ...ctx, piped: part.piped });
    if (reason) return reason;
  }
  return judgeLine(commands, ctx, true);
}

import { resolve } from "node:path";
import { siteOf } from "../core/autonomy.js";
import { mentionsPrivateFile, privateAccessReason } from "../core/privateFiles.js";
import { type MessageKey, t } from "../core/i18n.js";
import { MAX_LENGTH, dangerousBash, opensPrivateFile } from "./autoBash.js";
import { isInside, isSensitive, realish } from "./projectPaths.js";
import type { Confirmation } from "./settings.js";

export { dangerousBash, isInside };

export type Mode = "analyse" | "execution";

export type Decision = { action: "allow" } | { action: "ask"; reason: string } | { action: "deny"; reason: string };

export const READ_ONLY_TOOLS = ["Read", "Glob", "Grep", "TodoWrite"] as const;
/** Exécution gets an explicit list: no scheduling, publishing, remote triggers, sub-agents or free-form questions. */
export const EXECUTION_TOOLS = [...READ_ONLY_TOOLS, "Edit", "Write", "NotebookEdit", "Bash", "TaskStop", "WebFetch",
  "WebSearch"] as const;
const READ_ONLY = new Set<string>(READ_ONLY_TOOLS);
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const NETWORK_TOOLS = new Set(["WebSearch", "WebFetch"]);
/** The Claude Agent SDK's subagent tool, and its older name. */
export const SUBAGENT_TOOLS = new Set(["Agent", "Task"]);

/**
 * Trust skills (lot C) switched on by the user: each one only turns the plain question for its own tool into « allow »,
 * after every other rule. Private files, Analyse, writes outside the project or to sensitive files and dangerous
 * commands keep their answer. Never applied to Codex nor to an improvement of the Sage's own code.
 */
export interface Grants { webSearch: boolean; webFetch: boolean; subagents: boolean }
export const NO_GRANTS: Grants = Object.freeze({ webSearch: false, webFetch: false, subagents: false });

/**
 * The Agent input keys a grant may let through (SDK AgentInput). Any other one is asked: `isolation` (a git worktree
 * writes to .git, a remote environment is out of this policy's reach), `mode`, `name`, `team_name` and any future key.
 */
const AGENT_KEYS = new Set(["description", "prompt", "subagent_type", "model", "effort", "run_in_background"]);

const plainSubagent = (tool: string, input: Record<string, unknown>): boolean =>
  SUBAGENT_TOOLS.has(tool) && Object.keys(input).every((k) => AGENT_KEYS.has(k));

/** The grant that would open `tool`, if any; only a strict `true` counts. */
function granted(tool: string, input: Record<string, unknown>, grants: Grants): boolean {
  if (tool === "WebSearch") return grants.webSearch === true;
  // Only an https page of a public name: http, localhost, an IP, file://, a one-label or a local-network name (.local, .lan…) keep the question.
  if (tool === "WebFetch") return grants.webFetch === true && typeof input.url === "string" && siteOf(input.url) !== null;
  return grants.subagents === true && plainSubagent(tool, input);
}

// Labels for the confirmation question. Safety does not rely on this list: see isSafeBash().
const RISKY: Array<[RegExp, MessageKey]> = [
  [/\brm\b|\brmdir\b|\bunlink\b|\bfind\b.*\s-(delete|exec)\b/, "policy.reason.rm"],
  [/\bgit\b.*\b(push|reset|rebase|clean|filter-branch|restore)\b|\bgit\b.*\bbranch\s+-D\b|\bgit\b.*\bcheckout\s+(--\s|\.)|\bgit\b.*\bstash\s+(drop|clear)\b|\bgit\b.*\bcommit\s+--amend\b/,
    "policy.reason.gitIrreversible"],
  [/\b(npm|pnpm|yarn|bun)\s+(install|i|ci|add|remove|uninstall|rm)\b|\bnpx\b|\bpip3?\s+(install|uninstall)\b|\bbrew\s+(install|uninstall|upgrade)\b|\buv\s+pip\s+install\b/,
    "policy.reason.install"],
  [/\bsudo\b|\bchmod\b|\bchown\b|\bcrontab\b/, "policy.reason.system"],
  [/\bmv\b|\bdd\b|\bmkfs\b|\btruncate\b|\bln\b/, "policy.reason.move"],
  [/\bkill(all)?\b|\bpkill\b|\bshutdown\b|\breboot\b/, "policy.reason.kill"],
  [/\b(curl|wget)\b[^|]*\|\s*(ba|z)?sh\b|\b(ba|z)?sh\s+<\(\s*(curl|wget)\b/, "policy.reason.script"],
  [/\b(curl|wget)\b/, "policy.reason.internet"],
  [/>{1,2}\s*(\/(?!dev\/null(\s|$))|~|"?\$HOME|\.\.)|\btee\b/, "policy.reason.writeOutside"],
];

export function riskyBash(command: string): string | null {
  for (const [re, reason] of RISKY) if (re.test(command)) return t(reason);
  return null;
}

// "risque" only auto-allows known-safe shapes: plain words, no path leaving the project, and for each command only options
// that are known to read and print. Not listed, so asked: an option that writes a file (git --output, tree -o -R, file -C),
// runs a program (rg --pre -z, go -exec, npm --script-shell), loads a configuration or follows links, and any abbreviation.
const PLAIN = /^[\w@./:=,*?%+ -]+$/;
/** A long option, with a value that is not an absolute path. */
const long = (names: string) => `--(?:${names})(?:=(?!/)[\\w@./:=,*?%+-]*)?`;
const only = (...forms: string[]) => new RegExp(`^(?:--|${forms.join("|")})$`);
const ANY = /./;
const NOTHING = /(?!)/;
/** A file may be called « --output=x »: a word that starts with a glob could become an option, except after « -- ». */
const NAMED = /^[^*?@]/; // pytest and cargo read options from @file
const RUNNER = only("-s", long("run|silent|verbose|bail|passWithNoTests|no-coverage"), "--reporter=(?:verbose|dot|default|basic|tap|spec)", "--watch=false");
const PYTEST = only("-[qvxsl]+", "-r[a-zA-Z]+", "-[kmn]", long("lf|ff|last-failed|failed-first|nf|sw|stepwise|co|collect-only|maxfail|durations|tb|no-header|no-summary|quiet|verbose|exitfirst|showlocals|color|strict-markers"));
const CARGO = only("-[qvp]+", "-j\\d*", long("lib|bins?|tests?|examples?|doc|all|workspace|all-targets|package|exclude|release|features|all-features|no-default-features|no-run|no-fail-fast|quiet|verbose|locked|offline|frozen|message-format|color|nocapture|test-threads|ignored|include-ignored|exact|show-output|skip"));
const GO = only("--?(?:v|race|short|cover|failfast|json|benchmem|(?:run|skip|bench|count|timeout|parallel|cpu|list|tags|shuffle)(?:=(?!/)[\\w./:=,*?%+-]*)?)");
/** [the command, its options, its other words] */
const SAFE_BASH: Array<[RegExp, RegExp, RegExp]> = [
  [/^(?:npm|pnpm|yarn|bun) (?:run )?test(?::[\w:.-]+)?(?= |$)/, RUNNER, NAMED],
  [/^(?:(?:npm|pnpm|yarn) run (?!env(?: |$))\w[\w:.-]*|bun run \w[\w:-]*)(?= |$)/, only("-s", "--silent"), NOTHING],
  [/^git (?:status|diff|log|show|blame)(?= |$)/, only("-\\d+", "-[abBcCDeEfFghiIlLmMnpPrRsStuUvwWXzG](?:(?!/)[\\w@./:=,*?%+-]+)?", long("stat|numstat|shortstat|compact-summary|summary|dirstat|patch|no-patch|raw|minimal|patience|histogram|diff-algorithm|name-only|name-status|color|no-color|color-moved|color-words|word-diff|unified|cached|staged|merge-base|find-renames|find-copies|no-renames|renames|check|full-index|binary|abbrev|diff-filter|pickaxe-all|pickaxe-regex|relative|text|ignore-all-space|ignore-space-change|ignore-space-at-eol|ignore-blank-lines|function-context|exit-code|quiet|no-ext-diff|no-textconv|no-prefix|follow|decorate|no-decorate|oneline|graph|all|branches|tags|remotes|max-count|skip|since|after|until|before|author|committer|grep|all-match|invert-grep|regexp-ignore-case|extended-regexp|fixed-strings|perl-regexp|merges|no-merges|first-parent|reverse|date|date-order|topo-order|author-date-order|pretty|format|abbrev-commit|no-abbrev-commit|notes|no-notes|source|left-right|cherry|cherry-pick|cherry-mark|walk-reflogs|simplify-by-decoration|full-history|short|branch|show-stash|porcelain|long|verbose|untracked-files|ignored|ignore-submodules|ahead-behind|no-ahead-behind|column|no-column|line-porcelain|incremental|show-name|show-number|show-email|root|cc")), NAMED],
  [/^git branch(?= |$)/, /^(?:--list|-a|-vv?)$/, NOTHING],
  [/^ls(?= |$)/, only("-[a-zA-Z0-9@%,]+", long("color|all|almost-all|human-readable|recursive|directory|reverse|sort|time|size|inode|classify|group-directories-first|full-time|time-style")), ANY],
  [/^pwd(?= |$)/, only("-[LP]"), NOTHING],
  [/^wc(?= |$)/, only("-[lwcmL]+", long("lines|words|bytes|chars|max-line-length")), ANY],
  [/^(?:head|tail)(?= |$)/, only("-\\d+", "-[nbc][+-]?\\d*[kKmM]?", "-[fFqrvz]+", long("lines|bytes|blocks|quiet|silent|verbose|follow")), ANY],
  [/^cat(?= |$)/, only("-[AbeEnstTuv]+", long("number|number-nonblank|show-all|show-ends|show-tabs|squeeze-blank")), ANY],
  [/^grep(?= |$)/, only("-\\d+", "-[abcEFGHhIiLlnoPqRrsUuVvwxyz]*(?:[ABCm]\\d*|e.*)?", long("after-context|before-context|context|count|colou?r|extended-regexp|regexp|fixed-strings|basic-regexp|perl-regexp|ignore-case|no-ignore-case|invert-match|word-regexp|line-regexp|files-with-matches|files-without-match|max-count|only-matching|quiet|silent|no-messages|byte-offset|with-filename|no-filename|line-number|text|binary-files|include|exclude|exclude-dir|recursive|null|line-buffered")), ANY],
  [/^rg(?= |$)/, only("-[abcFHhIilNnoPpqSsUuvwx0.]*(?:[ABCMdmj]\\d*|[eEgtTr].*)?", long("after-context|before-context|context|case-sensitive|color|colors|column|count|count-matches|crlf|encoding|files|files-with-matches|files-without-match|fixed-strings|glob|iglob|glob-case-insensitive|heading|no-heading|hidden|ignore-case|include-zero|invert-match|json|line-number|no-line-number|line-regexp|max-columns|max-columns-preview|max-count|max-depth|max-filesize|multiline|multiline-dotall|no-config|no-filename|no-ignore|no-ignore-dot|no-ignore-global|no-ignore-parent|no-ignore-vcs|no-messages|null|null-data|one-file-system|only-matching|passthru|pcre2|pretty|quiet|regexp|replace|smart-case|sort|sortr|stats|text|threads|trim|type|type-not|type-list|unrestricted|vimgrep|with-filename|word-regexp")), NAMED],
  [/^tree(?= |$)/, only("-[adfishpugDFCnJXQNqrtcUxvA]*(?:L\\d*|[PI].*)?", long("noreport|dirsfirst|filesfirst|gitignore|prune|du|si|matchdirs|ignore-case|sort|charset")), NAMED],
  [/^file(?= |$)/, only("-[bhiIkLnNrE0]+", long("brief|mime|mime-type|mime-encoding|extension|dereference|no-dereference")), NAMED],
  [/^stat(?= |$)/, only("-[FLnqlrsx]*(?:[cft][\\w%:.,+-]*)?", long("format|printf|dereference|terse")), ANY],
  [/^du(?= |$)/, only("-[AahskmgclxnP]*(?:d\\d*)?", long("max-depth|summarize|human-readable|apparent-size|all|total|si|exclude|threshold")), ANY],
  [/^which(?= |$)/, only("-[as]+", "--all"), ANY],
  [/^(?:python3?|node|npm|git|uv|cargo|go|tsc) --version$/, NOTHING, NOTHING],
  [/^(?:pytest|python3? -m pytest)(?= |$)/, PYTEST, NAMED],
  [/^cargo (?:test|check)(?= |$)/, CARGO, NAMED],
  [/^go (?:test|vet)(?= |$)/, GO, NAMED],
  [/^make test(?= |$)/, only("-[skBiw]+", "-j\\d*", long("silent|quiet|keep-going|jobs|no-print-directory|always-make")), /^\d+$/], // another word is a target or a variable
];

export function isSafeBash(command: string): boolean {
  const c = command.trim();
  // « %G » runs gpg; « =ls » is a path for zsh
  if (!PLAIN.test(c) || /%G|(?:^| )=/.test(c) || c.split(" ").some((w) => w.startsWith("/") || w.includes(".."))) return false;
  return SAFE_BASH.some(([re, option, word]) => {
    const name = re.exec(c)?.[0];
    if (name === undefined) return false;
    const words = c.slice(name.length).split(" ").filter(Boolean);
    const end = words.indexOf("--");
    return words.every((w, i) => (w.startsWith("-") ? option : word === NAMED && end >= 0 && i > end ? ANY : word).test(w));
  });
}

function readTargets(tool: string, input: Record<string, unknown>): string[] {
  const targets = [input.file_path, input.path].filter((v): v is string => typeof v === "string" && v !== "");
  if (tool === "Glob" && typeof input.pattern === "string" && /^(\/|~)|\.\./.test(input.pattern)) {
    targets.push(input.pattern.replace(/[*?[{].*$/, "") || "/");
  }
  return targets;
}

export function decide(tool: string, input: Record<string, unknown>, mode: Mode, confirmation: Confirmation,
  projectDir: string, grants: Grants = NO_GRANTS, cwd: string = projectDir): Decision {
  /** A path as the tool reads it: without the spaces around it, from the folder the session is in. */
  const at = (path: string) => (/^\s*~/.test(path) ? path.trim() : resolve(cwd, path.trim()));
  // The app's own private state (core/privateFiles.ts) is refused in every mode and at every confirmation level.
  const priv = privateAccessReason(tool, input, projectDir, cwd);
  if (priv) return { action: "deny", reason: priv };
  const files = [input.file_path, input.path, input.notebook_path].filter((v): v is string => typeof v === "string" && v !== "");
  if (tool !== "Bash" && files.some((f) => mentionsPrivateFile(realish(at(f))))) return { action: "deny", reason: t("privateFiles.refuse") }; // through a link
  if (tool === "Bash" && opensPrivateFile(String(input.command ?? ""), projectDir, cwd)) return { action: "deny", reason: t("privateFiles.refuse") };
  if (READ_ONLY.has(tool)) {
    if (readTargets(tool, input).some((t) => !isInside(projectDir, at(t)))) {
      return { action: "ask", reason: t("policy.reason.readOutside") };
    }
    return { action: "allow" };
  }
  if (mode === "analyse") return { action: "deny", reason: t("policy.reason.analyse") };
  if (WRITE_TOOLS.has(tool)) {
    const target = String(input.file_path ?? input.notebook_path ?? "");
    if (!target || !isInside(projectDir, at(target))) return { action: "ask", reason: t("policy.reason.writeOutsideFolder") };
    if (isSensitive(projectDir, at(target))) {
      return { action: "ask", reason: t("policy.reason.sensitive") };
    }
    return confirmation === "toujours" ? { action: "ask", reason: t("policy.reason.fileEdit") } : { action: "allow" };
  }
  if (tool === "Bash") {
    const command = String(input.command ?? "");
    if (confirmation === "auto") {
      const danger = dangerousBash(command, projectDir, cwd);
      return danger ? { action: "ask", reason: danger } : { action: "allow" };
    }
    // A very long command would keep the app busy for seconds: it asks at these levels anyway.
    const risk = command.length > MAX_LENGTH ? null : riskyBash(command);
    if (risk) return { action: "ask", reason: risk };
    // « .env.test.example » is ordinary in auto only
    if (confirmation === "risque" && command.length <= MAX_LENGTH && isSafeBash(command) && !/\.env\.[^\s/]+\./i.test(command) && !dangerousBash(command, projectDir, cwd)) return { action: "allow" };
    return { action: "ask", reason: t(confirmation === "risque" ? "policy.reason.unknownCommand" : "policy.reason.command") };
  }
  // Last step: only the network and subagent questions below can be turned into « allow » by a grant.
  if (granted(tool, input, grants)) return { action: "allow" };
  if (NETWORK_TOOLS.has(tool)) return confirmation === "auto" ? { action: "allow" } : { action: "ask", reason: t("policy.reason.internet") };
  // TaskStop only reaches what this task started, and each call of a subagent comes back here. This does not offer the
  // Agent tool: task.ts lists it only with the user's grant.
  if (confirmation === "auto" && (tool === "TaskStop" || plainSubagent(tool, input))) return { action: "allow" };
  return { action: "ask", reason: t("policy.reason.tool", { tool }) };
}

import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Place, Reason } from "./bashPaths.js";
import { GIT, INDIRECT, RM, searchText } from "./bashText.js";
import type { Word } from "./shellWords.js";

// What git cannot undo, or runs.

const GIT_CONFIG = /^(color\.\w+|user\.(name|email)|commit\.gpgsign|core\.quotepath|advice\.\w+)=/i;
/** Sub-commands whose other words are only names, messages and patterns. */
const GIT_DATA = new Set(["status", "diff", "log", "show", "blame", "add", "commit", "branch", "checkout", "switch", "restore", "stash", "grep", "rev-parse", "ls-files",
  "ls-tree", "describe", "shortlog", "tag", "merge-base", "rev-list", "merge", "cherry-pick", "revert", "worktree", "reflog", "push", "clean", "rebase", "gc"]);

export function judgeGit(args: Word[], place: Place): Reason {
  if (args.some((a) => /^--(ext-|upl|rece)/.test(a.text))) return INDIRECT; // git also reads abbreviated options
  let i = 0;
  let folders = place.cwds;
  for (; args[i]?.text.startsWith("-"); i++) {
    if (args[i].text === "-C") folders = folders.map((cwd) => resolve(cwd, args[i + 1]?.text ?? "")), i++;
    else if (args[i].text === "-c") {
      if (!GIT_CONFIG.test(args[++i]?.text ?? "")) return INDIRECT; // an alias, a pager, an editor is a command
    } else if (!/^(-P|--no-pager)$/.test(args[i].text)) return searchText(`git ${args.map((a) => a.text).join(" ")}`);
  }
  if (!args[i]) return null;
  if (args[i].glob || args[i].unknown === "all") return INDIRECT;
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
  // One name that is not a file here: « git checkout a.ts » loses the changes of a.ts. A variable most often holds a branch.
  const branch = names.length === 1 && (names[0].unknown !== undefined
    || (/^\w[\w./~@+-]*$/.test(names[0].text) && !folders.some((cwd) => existsSync(join(cwd, names[0].text)))));
  const asks = {
    push: () => !has(/^(-n|--dry-run)$/) || !only(/^(-n|--dry-run|-u|-f|-v|--force|--tags|--all|--set-upstream|--force-with-lease)$/) || has(/::/),
    clean: () => !has(/^(-[dxXfq]*n[dxXfq]*|--dry-run)$/) || !only(/^(-[dxXfqn]+|--dry-run)$/),
    restore: () => !has(/^(--staged|-S)$/) || !only(/^(--staged|-S)$/),
    rebase: () => rest.length !== 1 || rest[0].text !== "--abort",
    checkout: () => !only(/^(-q|-b|-t|--track|--detach)$/) || !(has(/^-b$/) || branch),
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
export function withoutMessages(words: Word[]): Word[] {
  const kept: Word[] = [];
  for (let i = 0; i < words.length; i++) {
    kept.push(words[i]);
    if (/^(-[aqsvn]*m|--message)$/.test(words[i].text)) i++;
  }
  return kept;
}

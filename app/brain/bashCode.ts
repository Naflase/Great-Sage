import { resolve } from "node:path";
import { type Place, type Reason, codeReason } from "./bashPaths.js";
import { INDIRECT, INLINE_DANGER, SCRIPT, hidden } from "./bashText.js";
import type { Word } from "./shellWords.js";

// Interpreters: code given on the command line, on standard input or in a file this line has just written.

export interface Source {
  place: Place;
  /** Standard input comes from the command before. */
  piped: boolean;
  /** Standard input written in the line itself (heredoc). */
  input: string | null;
  /** What this line wrote before, by absolute path (fileKey): its text, DOWNLOAD, or null when unknown. */
  written: Map<string, string | null>;
  /** How many characters of them were read again: scripts that start each other could take for ever. */
  cost: { read: number };
}
const MAX_READ = 50_000;
export const DOWNLOAD = "\0download";

const ALWAYS = /^(perl|ruby|php)/; // their short forms are too many to read
export const INTERPRETERS = /^(python[\d.]*|pypy3?|ipython3?|node|nodejs|deno|bun|tsx|ts-node|perl|ruby|php|lua|luajit|rscript)$/;
/** Options followed by a value that is not the script. */
const VALUED = /^(-[rWXCI]|--(require|import|loader|experimental-loader|env-file|conditions|check-hash-based-pycs))$/;
const codeOption = (name: string): RegExp => (/^(python|pypy|ipython)/.test(name) ? /^-[A-Za-z]*c/ : ALWAYS.test(name) ? /^-\w*[eErnp]/ : /^(-[pe]+|--eval|--print)(=|$)/);

export const fileKey = (cwd: string, file: string): string => resolve(cwd, file).toLowerCase();
/** The text of a file this line wrote, « null » when it did not write it or its text is not known. Read from the project too: a « cd » in ( … ) does not last. */
export function writtenText({ place, written, cost }: Source, file: string): string | null {
  if (!written.size) return null;
  const text = [...place.cwds, place.root].map((cwd) => written.get(fileKey(cwd, file))).find((found) => found) ?? null;
  if (text && cost.read > 0 && cost.read + text.length > MAX_READ) return DOWNLOAD; // not read: it asks
  cost.read += text?.length ?? 0;
  return text;
}

export function judgeInterpreter(name: string, args: Word[], source: Source): Reason {
  const code = (text: string): Reason => (ALWAYS.test(name) || text === DOWNLOAD || INLINE_DANGER.test(text) ? (text === DOWNLOAD ? SCRIPT : INDIRECT) : codeReason(text, source.place));
  if (args.length === 1 && (/^(--version|--test|-V)$/.test(args[0].text) || (name === "node" && args[0].text === "-v"))) return null; // not a code
  if (name === "deno" && /^(run|eval|test)$/.test(args[0]?.text ?? "")) {
    const rest = args.slice(1).filter((a) => !a.text.startsWith("-") || a.text === "-");
    if (args[0].text === "eval") return code(rest.map((a) => a.text).join(" "));
    args = rest;
  }
  if (args.some((a) => /^data:|=data:/.test(a.text))) return INDIRECT;
  let i = 0;
  for (; args[i]?.text.startsWith("-") && args[i].text !== "-"; i++) {
    const { text } = args[i];
    if (codeOption(name).test(text)) {
      const value = text.includes("=") ? text.slice(text.indexOf("=") + 1) : /^python|^pypy|^ipython/.test(name) && !/c$/.test(text) ? text.replace(/^-[A-Za-z]*?c/, "") : args[i + 1];
      if (value === undefined) break; // the code is on standard input
      if (typeof value !== "string" && (value.glob || value.unknown === "all")) return INDIRECT;
      return code(typeof value === "string" ? value : value.text);
    }
    if (text === "-m") return /^(timeit|code)$/.test(args[i + 1]?.text ?? "") ? code(args.slice(i + 2).map((a) => a.text).join(" ")) : hidden(args.slice(i + 1));
    if (VALUED.test(text)) i++;
  }
  const script = args[i];
  if (!script || script.text === "-" || codeOption(name).test(script.text)) return source.input !== null ? code(source.input) : source.piped ? SCRIPT : null;
  if (script.glob) return INDIRECT;
  if (/^https?:/.test(script.text)) return SCRIPT;
  const written = writtenText(source, script.text);
  return (written === null ? null : code(written)) ?? hidden(args.slice(i + 1));
}

/** `read`: judges a text as shell commands. */
export function judgeShell(args: Word[], source: Source, read: (text: string) => Reason): Reason {
  if (args.length === 1 && args[0].text === "--version") return null;
  let i = 0;
  for (; args[i]?.text.startsWith("-") && args[i].text !== "-"; i++) if (!/^-[euxn]+$/.test(args[i].text)) return INDIRECT; // -c and every option not known
  const run = (text: string | null): Reason => (text === null ? null : text === DOWNLOAD ? SCRIPT : read(text));
  const script = args[i];
  if (!script || script.text === "-") return source.input !== null ? read(source.input) : source.piped ? SCRIPT : null;
  if (script.glob) return INDIRECT;
  return run(writtenText(source, script.text)) ?? hidden(args.slice(i + 1));
}

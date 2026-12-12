/** One word as the shell passes it on. `glob`: an unquoted * ? [ ] may still turn it into other words. */
export interface Word {
  text: string;
  glob: boolean;
  quoted: boolean;
  /** Only in a line read piece by piece: a variable or a substitution makes a part of the word, or all of it. */
  unknown?: "part" | "all";
  /** It holds the variable of a loop or of « read », or an argument of a function: most often a file. */
  each?: boolean;
}
export interface Command {
  words: Word[];
  redirects: Array<{ write: boolean; target: Word }>;
  /** Reads the output of the command before it / sends its own to the next one. */
  piped: boolean;
  pipes: boolean;
  /** What separates it from the next command; a newline is « ; ». */
  after: ";" | "&&" | "||" | "|";
  /** Its standard input, when the line itself contains it: <<'EOF'. */
  input: string | null;
  /** Only in a line read piece by piece: one of its words is a <( … ). */
  fromProcess?: boolean;
}
/** A line read piece by piece: its commands, the texts of its substitutions, and the line without its literal heredocs. */
export interface Pieces { commands: Command[]; inner: Array<{ text: string; piped: boolean }>; outline: string }

// They change how what follows is read: never taken for a command name.
const KEYWORDS = new Set(["if", "then", "else", "elif", "fi", "for", "while", "until", "do", "done", "case", "esac", "select", "function", "time", "coproc",
  "repeat", "foreach", "end", "nocorrect", "noglob", "-", "!", "{", "}"]);
/** Keywords followed by something else than a command. */
const HEADERS = new Set(["for", "case", "select", "function", "foreach", "repeat"]);
const ASSIGN = /^([A-Za-z_]\w*)\+?=/;

/**
 * The simple commands of a line that bash and zsh are certain to read the same way: plain ASCII words, '…', "…" without
 * expansion, ; && || | and newlines, redirections to a file or a descriptor, one literal heredoc, and the usual
 * "$(cat <<'EOF' … )" of a commit message. Anything else is null, never a guess.
 */
export const parseShell = (line: string): Command[] | null => new Reader(line, true).read()?.commands ?? null;

/**
 * Any other line, read piece by piece as well as possible: a variable or a substitution is an unknown part of its word,
 * a parenthesis or a keyword starts a new command. Only ever used to find more than the text search. `top`: the folder
 * of the git repository.
 */
export const parsePieces = (line: string, top: string | null = null): Pieces => new Reader(spreadBraces(line), false, top).read()!;

/** r{m,x} a is « rm rx a ». */
const spreadBraces = (line: string): string =>
  line.replace(/((?<![\w./@:+-])[\w./@:+-]+|)\{([\w./@:+*-]*(?:,[\w./@:+*-]*)+)\}([\w./@:+-]*)/g, (_, before: string, list: string, end: string) =>
    list.split(",").map((part) => before + part + end).filter(Boolean).join(" "));

const empty = (piped = false): Command => ({ words: [], redirects: [], piped, pipes: false, after: ";", input: null });

/** "$(cat <<'EOF'\n … \nEOF\n)": one literal word, the usual way to write a commit message. */
const MESSAGE = /"\$\(cat <<'([A-Z_]+)'\n/y;

/**
 * Whether a heredoc inside $( … ) is literal for macOS bash 3.2 too: it may take a « ) » of the text for the end of the
 * substitution, and run what follows. Each one must close a « ( » of its line, with no quote in between. It also joins
 * a line that ends with a backslash to the next one, even the line that ends the heredoc. A lone apostrophe (it wasn't)
 * opens a quote that nothing closes, up to the end of the line: then it runs nothing. `rest`: what follows the body.
 */
function literalInside(body: string, rest = "'"): boolean {
  if (!rest.includes("'") && body.split("'").length === 2) body = body.replace("'", "");
  if (/\\(?:\n|$)/.test(body)) return false;
  if (!body.includes(")")) return true;
  if (body.includes("\\")) return false;
  return body.split("\n").every((l) => {
    const open: boolean[] = [];
    for (const c of l) {
      if (c === "(") open.push(true);
      else if (/['"`]/.test(c)) open.fill(false);
      else if (c === ")" && !open.pop()) return false;
    }
    return true;
  });
}

/** A construct that is not certain, in a line that must be. */
class Uncertain extends Error {}

class Reader {
  private i = 0;
  private parens = 0;
  private cmd = empty();
  private word: Word | null = null;
  private redirect: { write: boolean } | null = null;
  private heredoc: { end: string; tabs: boolean; plain: boolean; to: Command } | null = null;
  private readonly commands: Command[] = [];
  private readonly inner: Pieces["inner"] = [];
  private readonly vars = new Map<string, string>();
  private readonly each = new Set<string>();
  /** Where the bodies of the literal heredocs are. */
  private readonly literal: Array<[from: number, to: number]> = [];

  constructor(private readonly line: string, private readonly strict: boolean, private readonly top: string | null = null) {}

  read(): Pieces | null {
    try {
      if (this.line.includes("\0")) this.unsure();
      while (this.i < this.line.length) this.step();
      if (this.word || this.redirect || this.cmd.words.length || this.cmd.redirects.length) this.endCommand(";");
      if (this.heredoc) this.unsure();
      const outline = this.literal.reduceRight((text, [from, to]) => text.slice(0, from) + text.slice(to), this.line);
      return { commands: this.commands, inner: this.inner, outline };
    } catch (error) {
      if (error instanceof Uncertain) return null;
      throw error;
    }
  }

  private unsure(): void {
    if (this.strict) throw new Uncertain();
  }

  private add(text: string, kind: Partial<Word> = {}): void {
    const w = this.word;
    const whole = (w?.text ?? "") + text;
    const unknown = w?.unknown || kind.unknown ? (whole ? "part" : "all") : undefined;
    this.word = { text: whole, glob: !!(w?.glob || kind.glob), quoted: !!(w?.quoted || kind.quoted), ...(unknown ? { unknown } : {}), ...(w?.each || kind.each ? { each: true } : {}) };
  }

  private endWord(): void {
    if (!this.word) return;
    if (this.redirect) this.cmd.redirects.push({ ...this.redirect, target: this.word });
    else this.cmd.words.push(this.word);
    this.redirect = null;
    this.word = null;
  }

  private endCommand(after: Command["after"]): void {
    this.endWord();
    const { cmd } = this;
    if (this.strict) {
      const first = cmd.words.find((w) => !ASSIGN.test(w.text)) ?? cmd.words[0];
      if (this.redirect || !first || first.text === "-" || (!first.quoted && KEYWORDS.has(first.text))) this.unsure(); // zsh: ""- is - too
    } else {
      while (cmd.words[0] && !cmd.words[0].quoted && KEYWORDS.has(cmd.words[0].text)) {
        if (HEADERS.has(cmd.words[0].text)) {
          this.loop(cmd.words[1]);
          cmd.words = [];
        }
        else cmd.words.shift();
      }
      this.remember(cmd);
    }
    this.redirect = null;
    cmd.after = after;
    cmd.pipes = after === "|";
    if (cmd.words.length || cmd.redirects.length) this.commands.push(cmd);
    this.cmd = empty(cmd.pipes);
  }

  private loop(variable: Word | undefined): void {
    if (!variable) return;
    this.each.add(variable.text);
    this.vars.delete(variable.text);
  }

  /** X=rm; $X a */
  private remember(cmd: Command): void {
    const read = cmd.words.findIndex((w) => w.text === "read");
    if (read >= 0) cmd.words.slice(read + 1).forEach((w) => this.loop(w));
    for (const w of cmd.words) {
      const name = ASSIGN.exec(w.text)?.[1];
      if (!name) { if (!/^(export|local|declare|typeset|readonly)$/.test(w.text)) return; continue; }
      if (w.each) this.each.add(name); // g=$f
      if (w.unknown || w.text.length > 1_000) this.vars.delete(name);
      else this.vars.set(name, w.text.slice(w.text.indexOf("=") + 1));
    }
  }

  private step(): void {
    const { line, i } = this;
    const c = line[i];
    const at = (text: string) => line.startsWith(text, i);
    if (c === " " || c === "\t") { this.endWord(); this.i++; }
    else if (c === "\n") this.newline();
    else if (c === ";") { this.i++; this.endCommand(";"); }
    else if (at("||")) { this.i += 2; this.endCommand("||"); }
    else if (c === "|") { if (at("|&")) { this.unsure(); this.i++; } this.i++; this.endCommand("|"); }
    else if (at("&&")) { this.i += 2; this.endCommand("&&"); }
    else if (c === ">" || c === "<" || at("&>")) this.redirection();
    else if (c === "&") { this.unsure(); this.i++; this.endCommand(";"); }
    else if (c === "'") this.single();
    else if (c === '"') this.double();
    else if (at("\\;")) { this.add(";", { quoted: true }); this.i += 2; }
    else if (at("{}")) { this.add("{}"); this.i += 2; }
    else if (/[*?[\]]/.test(c)) { this.add(c, { glob: true }); this.i++; }
    else if (/[A-Za-z0-9_@%+.,:/-]/.test(c) || (this.word?.text && (c === "=" || c === "#")) || (c === "~" && /[A-Za-z0-9]$/.test(this.word?.text ?? ""))) {
      this.add(c);
      this.i++;
    } else this.uncertain(c);
  }

  /** Everything a certain line cannot contain. */
  private uncertain(c: string): void {
    this.unsure();
    const { line } = this;
    if (c === "\\") {
      const next = line[this.i + 1] ?? "";
      if (next !== "\n") this.add(next, { quoted: true });
      this.i += 2;
    } else if (c === "$" || c === "`") this.expansion(false);
    else if (c === "#" && !this.word) while (this.i < line.length && line[this.i] !== "\n") this.i++;
    else if (c === "(" || c === ")") {
      const pattern = c === ")" && this.parens === 0; // « a) » in a case
      if (pattern || (c === "(" && this.cmd.words.length === 0)) this.word = null; // f() { … }, X=( … )
      this.parens = Math.max(0, this.parens + (c === "(" ? 1 : -1));
      this.i++;
      this.endCommand(";");
    } else {
      this.add(c);
      this.i++;
    }
  }

  private newline(): void {
    const open = this.word || this.cmd.words.length || this.cmd.redirects.length || this.redirect;
    const { heredoc, line } = this;
    this.i++;
    if (heredoc) {
      const lines = line.slice(this.i).split("\n");
      const bare = (l: string) => (heredoc.tabs ? l.replace(/^\t+/, "") : l);
      const end = lines.findIndex((l) => bare(l) === heredoc.end);
      if (end < 0) this.unsure();
      const body = lines.slice(0, end < 0 ? undefined : end);
      heredoc.to.input = body.map((l) => `${bare(l)}\n`).join("");
      if (!heredoc.plain && /[$`\\]/.test(heredoc.to.input)) {
        this.unsure();
        for (const m of heredoc.to.input.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)) this.inner.push({ text: m[1] ?? m[2], piped: false });
      }
      const from = this.i;
      this.i = Math.min(line.length, from + body.join("\n").length + (body.length ? 1 : 0) + (end < 0 ? 0 : lines[end].length));
      if (heredoc.plain && end >= 0) this.literal.push([from, this.i]);
      this.heredoc = null;
    }
    if (open) this.endCommand(";");
  }

  private redirection(): void {
    const { line } = this;
    const c = line[this.i];
    const here = line.slice(this.i);
    if (this.word && (c === "&" || (!this.word.quoted && /^\d+$/.test(this.word.text)))) {
      if (c === "&" || this.word.text.length > 1 || this.redirect) this.unsure();
      if (c !== "&") this.word = null; // the descriptor of « 2> »
    }
    this.endWord();
    if (this.redirect) this.unsure();
    const doc = /^<<(-?)[ \t]*(?:'([\w.-]+)'|"([\w.-]+)"|(\\?)([\w.-]+))(?=[\s;|&<>)]|$)/.exec(here);
    const dup = /^>&[\d-](?=[ \t\n;|]|$)/.exec(here)?.[0];
    const op = /^(?:&>>?|>>|>\||>|<)(?![<>&|])/.exec(here)?.[0];
    if (doc && !here.startsWith("<<<")) {
      if (doc[1] || doc[4] || this.heredoc) this.unsure();
      this.heredoc = { end: doc[2] ?? doc[3] ?? doc[5], tabs: !!doc[1], plain: !doc[5] || !!doc[4], to: this.cmd };
      this.i += doc[0].length;
    } else if (dup) {
      if (!this.cmd.words.length) this.unsure(); // zsh runs « cat » for a redirection alone
      this.i += dup.length;
    } else if (op && !/^[<>]\(/.test(here)) {
      this.redirect = { write: c !== "<" };
      this.i += op.length;
    } else {
      this.unsure();
      this.oddRedirection(here);
    }
  }

  /** <( … ), >( … ), <<< text, <>, >& file. */
  private oddRedirection(here: string): void {
    if (/^[<>]\(/.test(here)) {
      const end = closing(here, 1);
      this.inner.push({ text: inside(here, end), piped: here[0] === ">" });
      this.add("", { unknown: "all" });
      if (here[0] === "<") this.cmd.fromProcess = true;
      this.i += end + 1;
    } else if (here.startsWith("<<<")) {
      const before = { word: this.word, words: this.cmd.words };
      this.cmd.words = [];
      this.i += 3;
      while (/[ \t]/.test(this.line[this.i] ?? "")) this.i++;
      while (this.i < this.line.length && !/[\s;|&<>()]/.test(this.line[this.i])) this.step();
      this.cmd.input = this.word?.unknown === "all" ? null : this.word?.text ?? "";
      this.word = before.word;
      this.cmd.words = before.words;
    } else {
      this.redirect = { write: !here.startsWith("<") || here.startsWith("<>") };
      this.i += /^[<>&|!]+/.exec(here)![0].length;
    }
  }

  private single(): void {
    const end = this.line.indexOf("'", this.i + 1);
    if (end < 0) this.unsure();
    this.add(this.line.slice(this.i + 1, end < 0 ? undefined : end), { quoted: true });
    this.i = end < 0 ? this.line.length : end + 1;
  }

  private double(): void {
    const { line } = this;
    MESSAGE.lastIndex = this.i;
    const message = MESSAGE.exec(line);
    if (message) {
      const from = this.i + message[0].length;
      const end = line.indexOf(`\n${message[1]}\n`, from - 1);
      const body = line.slice(from, Math.max(from, end));
      if (end >= 0 && line.startsWith(')"', end + message[1].length + 2) && literalInside(body, line.slice(Math.max(from, end)))) {
        this.add(body.replace(/\n+$/, ""), { quoted: true });
        this.literal.push([from, Math.max(from, end)]);
        this.i = end + message[1].length + 4;
        return;
      }
    }
    this.add("", { quoted: true });
    for (this.i++; this.i < line.length && line[this.i] !== '"';) {
      const c = line[this.i];
      const next = line[this.i + 1] ?? "";
      if (c === "$" || c === "`") {
        this.unsure();
        this.expansion(true);
      } else if (c === "\\" && next === "\n") {
        this.unsure();
        this.i += 2;
      } else {
        const escaped = c === "\\" && /["\\$`]/.test(next);
        this.add(escaped ? next : c, { quoted: true });
        this.i += escaped ? 2 : 1;
      }
    }
    if (this.i >= line.length) this.unsure();
    this.i++;
  }

  /** $X, ${X}, $( … ), $(( … )), ` … `, $'…'. */
  private expansion(quoted: boolean): void {
    const here = this.line.slice(this.i);
    const name = /^\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/.exec(here);
    const each = /^\$\{?([\d@*]|[A-Za-z_]\w*)/.exec(here)?.[1] ?? "";
    const unknown = () => this.add("", { unknown: "all", quoted, each: /^[\d@*]/.test(each) || this.each.has(each) });
    if (here.startsWith("$'") && !quoted) {
      const end = /^\$'(?:[^'\\]|\\[^])*'/.exec(here)?.[0] ?? here;
      this.add(decode(end.slice(2, -1)), { quoted: true });
      this.i += end.length;
    } else if (here.startsWith('$"') && !quoted) this.i++;
    else if (name) {
      const variable = name[1] ?? name[2];
      const value = this.vars.get(variable) ?? (variable === "PWD" ? "." : undefined);
      if (value === undefined) unknown();
      else this.add(value, { quoted });
      this.i += name[0].length;
    } else if (here.startsWith("`")) {
      const end = here.indexOf("`", 1);
      this.substitution(here.slice(1, end < 0 ? undefined : end), unknown);
      this.i += end < 0 ? here.length : end + 1;
    } else if (here.startsWith("$(")) {
      const end = closing(here, 1);
      if (here.startsWith("$((")) unknown();
      else this.substitution(inside(here, end), unknown);
      this.i += end + 1;
    } else if (here.startsWith("${")) {
      const end = here.indexOf("}");
      unknown();
      this.i += end < 0 ? here.length : end + 1;
    } else if (/^\$[\w?!#@*$-]/.test(here)) { // $? $1 $@
      unknown();
      this.i += 2;
    } else { // a lone « $ »
      this.add("$", { quoted });
      this.i++;
    }
  }

  private substitution(text: string, unknown: () => void): void {
    const said = /^\s*(?:echo|printf)\s+(?:-\w+\s+)*(['"]?)([^'"$`\\();&|<>]*)\1\s*$/.exec(text)?.[2]; // $(echo rm)
    const folder = /^\s*pwd\s*$/.test(text) ? "." : /^\s*git rev-parse --show-toplevel\s*(2>\/dev\/null\s*)?$/.test(text) ? this.top : null;
    if (said !== undefined || folder !== null) this.add(said ?? folder!, {});
    else {
      this.inner.push({ text, piped: false });
      // macOS bash 3.2 may run what follows a « ) » of the heredoc (see literalInside)
      const body = /<<-?[ \t]*(['"]?)[\w.-]+\1[^\n]*\n([^]*)/.exec(text)?.[2];
      if (body && !literalInside(body)) this.inner.push({ text: body.slice(body.indexOf(")") + 1), piped: false });
      unknown();
    }
  }
}

/** What $( … ) holds; with a « case », whose patterns close a parenthesis they never opened, all the rest. */
const inside = (here: string, end: number): string => here.slice(2, /\bcase\s/.test(here.slice(2, end)) ? undefined : end);

/** The index of the parenthesis that closes the one at `open`, quotes skipped; the end of the text when there is none. */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    const doc = c === "<" ? /^<<-?[ \t]*(['"]?)([\w.-]+)\1[^\n]*\n/.exec(text.slice(i, i + 400)) : null;
    const end = doc ? text.indexOf(`\n${doc[2]}\n`, i + doc[0].length - 1) : -1;
    if (doc && end >= 0) i = end + doc[2].length; // what a heredoc holds is not read
    else if (c === "#" && /\s/.test(text[i - 1])) i = (text.indexOf("\n", i) + 1 || text.length + 1) - 1;
    else if (c === "\\") i++;
    else if (c === "'" || c === '"') {
      for (i++; i < text.length && text[i] !== c; i++) if (c === '"' && text[i] === "\\") i++;
    } else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return text.length;
}

/** The text of $'…'. */
export const decode = (text: string): string => text.replace(/\\(x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|0?[0-7]{1,3}|[^])/g, (_, e: string) => {
  if (/^[xu]./.test(e)) return String.fromCharCode(parseInt(e.slice(1), 16));
  if (/^[0-7]/.test(e)) return String.fromCharCode(parseInt(e, 8));
  return ({ n: "\n", t: "\t", r: "\r" } as Record<string, string>)[e] ?? e;
});

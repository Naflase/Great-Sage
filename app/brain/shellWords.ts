/** One word as the shell passes it on. `glob`: an unquoted * ? [ ] may still turn it into other words. */
export interface Word {
  text: string;
  glob: boolean;
  quoted: boolean;
  /** Only in a line read piece by piece: a variable or a substitution makes a part of the word, or all of it. */
  unknown?: "part" | "all";
}
export interface Command {
  words: Word[];
  redirects: Array<{ write: boolean; target: Word }>;
  /** Reads the output of the command before it / sends its own to the next one. */
  piped: boolean;
  pipes: boolean;
  /** What separates it from the next command; a newline is « ; ». */
  after: ";" | "&&" | "||" | "|";
}

// They change how what follows is read: never taken for a command name.
const KEYWORDS = new Set(["if", "then", "else", "elif", "fi", "for", "while", "until", "do", "done", "case", "esac", "select", "function", "time", "coproc",
  "repeat", "foreach", "end", "nocorrect", "noglob", "-"]);

/**
 * The simple commands of a line that bash and zsh are certain to read the same way: plain ASCII words, '…', "…" without
 * expansion, ; && || | and newlines, redirections to a file or a descriptor. Anything else is null, never a guess.
 */
export function parseShell(line: string): Command[] | null {
  if (line.includes("\0")) return null;
  const commands: Command[] = [];
  let cmd: Command = { words: [], redirects: [], piped: false, pipes: false, after: ";" };
  let word: Word | null = null;
  let redirect: { write: boolean } | null = null;
  const add = (text: string, kind: Partial<Word> = {}) => {
    word = { text: (word?.text ?? "") + text, glob: !!(word?.glob || kind.glob), quoted: !!(word?.quoted || kind.quoted) };
  };
  const endWord = () => {
    if (!word) return;
    if (redirect) cmd.redirects.push({ ...redirect, target: word });
    else cmd.words.push(word);
    if (redirect) redirect = null;
    word = null;
  };
  /** False when there is no command to end, or it is not a simple one. */
  const endCommand = (after: Command["after"] = ";"): boolean => {
    endWord();
    const first = cmd.words.find((w) => !/^[A-Za-z_]\w*\+?=/.test(w.text)) ?? cmd.words[0];
    if (redirect || !first || (!first.quoted && KEYWORDS.has(first.text))) return false;
    const pipes = after === "|";
    commands.push({ ...cmd, pipes, after });
    cmd = { words: [], redirects: [], piped: pipes, pipes: false, after: ";" };
    return true;
  };

  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const rest = line.slice(i, i + 4);
    const current = word as Word | null;
    if (c === " " || c === "\t") endWord();
    else if (c === "\n") {
      if ((current || cmd.words.length || cmd.redirects.length || redirect) && !endCommand()) return null;
    } else if (c === ";") {
      if (!endCommand()) return null;
    } else if (c === "|") {
      if (rest.startsWith("|&") || !endCommand(rest.startsWith("||") ? "||" : "|")) return null;
      if (rest.startsWith("||")) i++;
    } else if (rest.startsWith("&&")) {
      if (!endCommand("&&")) return null;
      i++;
    } else if (c === ">" || c === "<" || rest.startsWith("&>")) {
      if (c === "&" ? current : current && !current.quoted && /^\d+$/.test(current.text)) {
        if (c === "&" || current!.text.length > 1 || redirect) return null;
        word = null; // the descriptor of « 2> »
      }
      endWord();
      if (redirect) return null;
      const op = /^(?:&>>?|>>|>\||>|<)(?![<>&|])/.exec(line.slice(i, i + 5))?.[0];
      const dup = /^>&[\d-](?=[ \t\n;|]|$)/.exec(line.slice(i, i + 5))?.[0];
      if (!op && !dup) return null;
      if (op) redirect = { write: c !== "<" };
      else if (!cmd.words.length) return null; // zsh runs « cat » for a redirection alone
      i += (op ?? dup)!.length - 1;
    } else if (c === "'") {
      const end = line.indexOf("'", i + 1);
      if (end < 0) return null;
      add(line.slice(i + 1, end), { quoted: true });
      i = end;
    } else if (c === '"') {
      let text = "";
      for (i++; line[i] !== '"'; i++) {
        if (i >= line.length || line[i] === "$" || line[i] === "`") return null;
        if (line[i] === "\\" && line[i + 1] === "\n") return null;
        if (line[i] === "\\" && /["\\$`]/.test(line[i + 1] ?? "")) i++;
        text += line[i];
      }
      add(text, { quoted: true });
    } else if (rest.startsWith("\\;")) {
      add(";", { quoted: true });
      i++;
    } else if (rest.startsWith("{}")) {
      add("{}");
      i++;
    } else if (/[*?[\]]/.test(c)) add(c, { glob: true });
    else if (/[A-Za-z0-9_@%+.,:/-]/.test(c) || (current?.text && (c === "=" || c === "#")) || (c === "~" && /[A-Za-z0-9]$/.test(current?.text ?? ""))) add(c);
    else return null;
  }
  const open = word || redirect || cmd.words.length || cmd.redirects.length;
  return open && !endCommand() ? null : commands;
}

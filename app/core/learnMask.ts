// What hides secrets in the code the learn mode sends: used by the extension before anything leaves the editor, and again
// by the app on everything it receives. A line that looks secret is replaced whole. Pure: no Node, Electron nor `vscode` import.
// Limits: no rule knows a secret that nothing names (a plain string in a variable called `x`).
import { looksSecret } from "./learning.js";

export const MASKED_LINE = "[masked]";
export const PEM_BEGIN = /-----BEGIN [A-Z ]*PRIVATE KEY/;
export const PEM_END = /-----END [A-Z ]*-----/;
/** Characters of a line that are analysed: bounds the cost of the patterns. */
export const SCAN_MAX_CHARS = 2_000;
const INVISIBLE = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u00ad\u034f\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufe00-\ufe0f\ufeff\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu;
/** The line without its invisible characters (they could hide a secret's name). */
export const visible = (line: string): string => line.replace(INVISIBLE, "");

const NAMES = "password|passwd|passphrase|pwd|secret|token|api[_-]?key|private[_-]?key|credential"
  + "|(?:access|account|auth|encryption|signing|master|session|shared|storage|service|license|jwt|cookie|ssh)[_-]?key|[_-]salt|connection[_-]?string"
  + "|passcode|mot_?de_?passe|mnemonic|seed[_-]?phrase|(?<![A-Za-z])(?:pass|pw|mdp)(?![A-Za-z])";
const KEYWORD = `(?:${NAMES})s?(?!type|count|name|field|length|label|kind|size|expir|hint|placeholder|message|error|help)[A-Za-z0-9_-]{0,60}`;
const SEP = "(?::=|=>|[:=])";
/** What may close a name before its value: a quote, a bracket, a C array `name[16]`. */
const CLOSE = "(?:\\[\\w*\\]|[\"'`\\])]){0,3}";
const Q = "[\"'`]";
/** A quoted value of at least `n` characters. */
const quoted = (n: number) => `${Q}{1,3}[^"'\`]{${n},}`;
const i = (source: string) => new RegExp(source, "i");

const CODE_SECRETS: readonly RegExp[] = [
  // name = "value", "name": "value", env["NAME"] = "value", name: Type = "value", with a string prefix (b"", @"", $"")
  i(`${KEYWORD}${CLOSE}\\s*(?::\\s*[&\\w<>\\[\\]?., |']{1,40}=|${SEP})\\s*[[{(]?\\s*[@$a-z]{0,2}${quoted(3)}`),
  // a fallback or a piece of text further on: name = env.X || "value", name = "a" + "value"
  i(`${KEYWORD}${CLOSE}\\s*${SEP}.{0,200}?(?:\\|\\||\\?\\?|\\?:|\\+|\\bor\\b)\\s*${quoted(3)}`),
  // #define NAME "value", name{"value"}
  i(`^\\s*#\\s*define\\s+\\w{0,60}?(?:${KEYWORD}|_KEY)\\s+\\S{3,}`),
  i(`${KEYWORD}\\s*\\{\\s*${quoted(3)}`),
  i(`${KEYWORD}["'\`]?\\s*${SEP}\\s*[A-Za-z0-9_/+.=@-]{8,}\\s*[;,]?\\s*$`),
  new RegExp(`\\b[A-Z0-9_]{0,60}_KEY["']?\\s*${SEP}\\s*["']?[^\\s"']{6,}`),
  new RegExp(`(?<=[a-z])Pass(?![a-z])[A-Za-z0-9_-]*["'\`]?\\s*${SEP}\\s*["'\`][^"'\`]{3,}`),
  // define('NAME', 'value'), put("name", "value"), setPassword("value"), PASSWORD('value')
  i(`${KEYWORD}${Q}?\\s*,\\s*${quoted(3)}`),
  i(`${KEYWORD}\\s*\\(\\s*[@$a-z]{0,2}${quoted(3)}`),
  // shell, Dockerfile, connection strings: NAME=value without spaces, not a reference ($X) nor a named argument (f(token=token))
  i(`(?:^|[\\s;&|?"'\`(=])-{0,2}[\\w.:$-]{0,60}?(?:${KEYWORD}|[A-Z0-9_]{1,60}_KEY)=(?![$"'\`(\\s]|[\\w.]+[,)])[^\\s]{3,}`),
  i(`^\\s*ENV\\s+[\\w-]{0,60}?(?:${KEYWORD}|_KEY)\\s+(?!\\$)\\S{3,}`),
  // command line: --token value, mysql -pvalue, sshpass -p value, curl -u user:value, echo value | login --password-stdin
  i(`(?:^|\\s)--?[\\w-]{0,40}?(?:${KEYWORD})\\s+(?![-$|&;<>"']|["']\\$)\\S{3,}`),
  i(`(?:^|\\s)--?[\\w-]{0,40}?(?:${KEYWORD})\\s+["'][^"'$]{3,}`),
  /\b(?:mysql|mariadb)\w*\s(?:.*\s)?-p(?![\s$])["']?[^\s$"']{3,}/i,
  /\b(?:docker|podman|helm|az|oc)\s.*\blogin\s(?:.*\s)?-p[\s=]*(?!\$)["']?[^\s$"']{3,}/i,
  /\bredis-cli\s(?:.*\s)?(?:-a|--pass)\s+(?!\$)\S+/i,
  /\bsshpass\s+-p\s*["']?[^\s$"']+/i,
  /\b(?:curl|wget|http)\s(?:.*\s)?(?:-u|--user)[\s=]*["']?[^\s:$"']+:(?!\$)[^\s"']+/i,
  /\b(?:echo|printf)\b.*\|.*--password-stdin/i,
  // a signed link (Azure, AWS, Google), a password hash
  /[?&](?:sig|signature|x-amz-signature|x-goog-signature)=[^\s&"'$]{8,}/i,
  /\$(?:2[abxy]|argon2\w*|[156]|pbkdf2\S*?)\$[^\s"']{8,}/,
  // key formats
  /(?:sk|rk|pk)_(?:live|test)_/i,
  /\b(?:glpat-|github_pat_|gh[opusr]_|npm_|xapp-|whsec_|hf_|dop_v1_|SG\.|ya29\.)[A-Za-z0-9_.-]{10,}/,
  /hooks\.slack\.com\/services\/|discord(?:app)?\.com\/api\/webhooks\//i,
  /["'`](?=[^"'`]{0,200}\d)(?=[^"'`]{0,200}[A-Z])(?=[^"'`]{0,200}[a-z])[A-Za-z0-9+/_=-]{24,}["'`]/,
  /bearer\s+(?:\S{16,}|(?=\S{0,40}\d)[\w.~+/=-]{6,})/i,
  /authorization["']?\s*[:=,]\s*["']?basic\s+\S{8,}/i,
  // user:password@host (the user may be empty: redis://:value@host)
  /\w+:\/\/[^\s/:@]*:[^\s/@]+@/,
  /https?:\/\/[A-Za-z0-9_-]{10,}@/,
  // connection calls that take the password by position
  /\b(?:getConnection|new\s+PDO|new\s+mysqli|mysqli?_connect|NetworkCredential|HTTPBasicAuth|SetBasicAuth|basic_?auth|UsernamePasswordCredentials|auth\s*=)[\s(]+.*,\s*["'][^"']+["']/i,
  // login("admin", "value"), db.connect("host", "user", "value"), new Credentials("user", "value"): the texts given by position
  /\b(?:log_?in|sign_?in|connect|authenticate|basic_?auth|credentials?)\w{0,20}\s*\((?:[^()]{0,200},)?\s*["'`][^"'`]*["'`]\s*,\s*["'`][^"'`]+["'`]\s*[,)]/i,
  /ConvertTo-SecureString\s+(?:-String\s+)?["'][^"'$]+/i,
  // SQL
  /\bidentified\s+(?:with\s+\S+\s+)?(?:by|as)\s+(?:password\s+)?\S+/i,
  /\bpassword\s+(?:=\s*)?N?'[^']+'/i,
  i(`\\([^()]*${KEYWORD}[^()]*\\)\\s*values\\s*\\(`),
  // HTML fields that carry the value
  /\btype\s*=\s*["']?password\b[^>]*\bvalue\s*=\s*["'][^"'{]+/i,
  /\bvalue\s*=\s*["'][^"'{]+["'][^>]*\btype\s*=\s*["']?password\b/i,
  // { name = "DB_PASSWORD", value = "..." } and <meta name="api-key" content="...">
  i(`\\b(?:name|id|key)["']?\\s*${SEP}\\s*["'][^"']*(?:${KEYWORD})["'].{0,80}\\b(?:value|content)["']?\\s*${SEP}\\s*["'][^"']+`),
  // variable "db_password" { default = "..." } on one line
  i(`^\\s*variable\\b.*${KEYWORD}.*\\bdefault\\s*=\\s*[^\\s}]+`),
];

/** One line judged alone. Only the first characters leave, so only SCAN_MAX_CHARS are analysed. */
export function secretLine(full: string): boolean {
  const raw = full.slice(0, SCAN_MAX_CHARS), clean = visible(full).slice(0, SCAN_MAX_CHARS);
  const bad = (text: string) => looksSecret(text) || CODE_SECRETS.some((re) => re.test(text));
  return bad(raw) || (clean !== raw && bad(clean));
}

const NAMED = `(?:${KEYWORD}|_KEY)${CLOSE}\\s*(?::\\s*[&\\w<>\\[\\]?., |]{1,40}=|${SEP})\\s*`;
const HEREDOC = i(`${NAMED}<<[<~-]?\\s*["']?([A-Za-z_]\\w{0,40})`);
const TRIPLE = i(`${NAMED}[a-z]{0,2}("""|'''|\`)`);
/** `password =` and nothing else: the value is on the next line. `passwords = [`: the values go on to the closing bracket. */
const DANGLING = i(`(?:${KEYWORD}|_KEY)${CLOSE}\\s*:?=\\s*\\\\?\\s*$`);
const OPEN_LIST = i(`^(\\s*).*(?:${KEYWORD}|_KEY)${CLOSE}\\s*:?=\\s*(?:\\w{1,40}\\()?\\s*[[{(]\\s*$`);
const TF_BLOCK = i(`^\\s*(?:variable|output|resource|data)\\b.*(?:${KEYWORD}|_KEY).*\\{\\s*$`);
/** A variable declared `sensitive = true`: its default is secret whatever its name. */
const TF_VARIABLE = /^\s*variable\b.*\{\s*$/i;
const TF_SENSITIVE = /^\s*sensitive\s*=\s*true\b/i;
const TF_VALUE = /^\s*(?:default|value|content|secret_string|secret_data|plaintext)\s*=/i;
const NAME_PAIR = i(`\\b(?:name|key)["']?\\s*${SEP}\\s*["'][^"']*(?:${KEYWORD}|_KEY)["']`);
const VALUE_PAIR = new RegExp(`\\bvalue["']?\\s*${SEP}\\s*["'][^"']+`, "i");
const SQL_INSERT = i(`\\binsert\\s+into\\b.*(?:${KEYWORD})`);
/** Lines between `name = "DB_PASSWORD"` and its `value = "..."`, either way. */
const PAIR_REACH = 3;
const indentOf = (line: string): number => /^\s*/.exec(line)![0].length;

/**
 * The lines that are secret because of the lines around them: private keys, heredocs and multi-line strings given to a
 * secret name, a value on the line after its name, the default of `variable "db_password"`, `name`/`value` pairs,
 * the rows of an INSERT that fills a password column. One pass, linear.
 */
export function maskedByContext(lines: readonly string[]): boolean[] {
  const out: boolean[] = new Array<boolean>(lines.length).fill(false);
  let pem = false, until: ((line: string) => boolean) | null = null, next = false, insert = false;
  let block: { indent: number; hiding: boolean } | null = null;
  const text = lines.map((l) => visible(l));
  // Read first: `sensitive = true` may stand after the default it protects.
  const sensitive = new Set<number>();
  let opened = -1;
  text.forEach((full, n) => {
    const line = full.slice(0, SCAN_MAX_CHARS);
    if (TF_VARIABLE.test(line)) opened = n;
    else if (opened >= 0 && TF_SENSITIVE.test(line)) sensitive.add(opened);
    else if (opened >= 0 && /^\s*\}/.test(line) && indentOf(line) <= indentOf(text[opened])) opened = -1;
  });
  for (let n = 0; n < text.length; n++) {
    const full = text[n], line = full.slice(0, SCAN_MAX_CHARS);
    // Markers are searched on the whole line: these patterns are linear.
    if (pem) { out[n] = true; if (PEM_END.test(full)) pem = false; continue; }
    if (PEM_BEGIN.test(full)) { out[n] = true; pem = !PEM_END.test(full); continue; }
    if (until) { out[n] = true; if (until(full)) until = null; continue; }
    if (next && line.trim()) { out[n] = true; next = false; }
    if (insert) { out[n] = true; if (line.includes(";")) insert = false; }
    else if (SQL_INSERT.test(line) && !line.includes(";")) insert = true;
    if (block) {
      if (/^\s*\}/.test(line) && indentOf(line) <= block.indent) block = null;
      else if (block.hiding || TF_VALUE.test(line)) {
        out[n] = true;
        // a value that opens a list, a map or a text goes on to the end of the block
        if (/[[{(]\s*$|<<-?\s*\w+\s*$/.test(line)) block.hiding = true;
      }
    } else if (sensitive.has(n) || TF_BLOCK.test(line)) block = { indent: indentOf(line), hiding: false };
    const here = HEREDOC.exec(line), triple = TRIPLE.exec(line);
    if (here) { const end = here[1]; until = (l) => l.trim().replace(/[;,)]+$/, "") === end; }
    else if (triple) {
      const mark = triple[1];
      if (!line.slice(triple.index + triple[0].length).includes(mark)) { out[n] = true; until = (l) => l.includes(mark); }
    } else if (DANGLING.test(line)) next = true;
    else {
      const list = OPEN_LIST.exec(line);
      if (list) { const indent = list[1].length; until = (l) => /^\s*[\]})]/.test(l) && indentOf(l) <= indent; }
    }
    if (VALUE_PAIR.test(line)) {
      for (let k = Math.max(0, n - PAIR_REACH); k <= Math.min(text.length - 1, n + PAIR_REACH); k++) {
        if (NAME_PAIR.test(text[k].slice(0, SCAN_MAX_CHARS))) { out[n] = true; break; }
      }
    }
  }
  return out;
}

/** Every line judged alone and in its context; a line too long to analyse is masked whole. */
export function maskSecretLines(lines: readonly string[]): string[] {
  const context = maskedByContext(lines);
  return lines.map((line, n) => (context[n] || line.length > SCAN_MAX_CHARS || secretLine(line) ? MASKED_LINE : line));
}

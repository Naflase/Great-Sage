import { DEP_NAME } from "../../../app/core/beatRules.js";
import { looksSecret } from "../../../app/core/learning.js";

export const DEP_FILES = ["package.json", "pyproject.toml", "requirements.txt", "Cargo.toml", "go.mod"] as const;
const MAX_BYTES = 1_048_576;
const MAX_NAMES = 300;

/** Match the app's validateDependencies rules; retain no dependency values. */
function cleanName(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 128) return null;
  const name = value.toLowerCase();
  return DEP_NAME.test(name) && !name.includes("..") && !looksSecret(name) ? name : null;
}

/** Keep only the first 300 names in lexical order, with bounded retained memory. */
function addName(kept: Set<string>, value: unknown): void {
  const name = cleanName(value);
  if (!name) return;
  kept.add(name);
  if (kept.size > MAX_NAMES) kept.delete([...kept].sort().at(-1)!);
}

export function mergeDeps(lists: string[][]): string[] {
  try {
    if (!Array.isArray(lists)) return [];
    const kept = new Set<string>();
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const name of list) addName(kept, name);
    }
    return [...kept].sort();
  } catch { return []; }
}

/** Python distribution names cannot be paths, archives, options or bare URLs. */
function pythonName(line: string): string | null {
  const match = /^([a-z0-9][a-z0-9._-]*)(?=$|[<>=!~[;(\s])/i.exec(line.trim());
  if (!match || /\.(whl|zip|tar|gz|bz2|tgz)$/i.test(match[1])) return null;
  return match[1];
}

/** Minimal TOML statement reader: comments and quoted strings are opaque, nested
 * values stay on their assignment. Unsupported multiline strings fail closed.
 * This deliberately does not implement the full TOML language. */
function tomlStatements(text: string): string[] | null {
  const statements: string[] = [];
  let statement = "", quote = "", escaped = false;
  const brackets: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\n" || c === "\r") return null;
      statement += c;
      if (escaped) escaped = false;
      else if (c === "\\" && quote === '"') escaped = true;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'") {
      if (text.slice(i, i + 3) === c.repeat(3)) return null;
      quote = c;
    } else if (c === "#") {
      while (i < text.length && text[i] !== "\n") i++;
      i--;
      continue;
    } else if (c === "[" || c === "{") brackets.push(c);
    else if (c === "]" || c === "}") {
      if (brackets.pop() !== (c === "]" ? "[" : "{")) return null;
    }
    if (c === "\n" && brackets.length === 0) {
      if (statement.trim()) statements.push(statement.trim());
      statement = "";
    } else statement += c;
  }
  if (quote || brackets.length) return null;
  if (statement.trim()) statements.push(statement.trim());
  return statements;
}

// Only plain literal/basic strings: escaped names are deliberately unsupported.
const TOML_STRING = /^(?:"([^"\\]*)"|'([^']*)')/;
function arrayNames(value: string): string[] {
  if (!value.startsWith("[") || !value.endsWith("]")) return [];
  let rest = value.slice(1, -1).trim();
  const names: string[] = [];
  while (rest) {
    const match = TOML_STRING.exec(rest);
    if (!match) return [];
    const name = pythonName(match[1] ?? match[2]);
    if (name) names.push(name);
    rest = rest.slice(match[0].length).trim();
    if (!rest) break;
    if (!rest.startsWith(",")) return [];
    rest = rest.slice(1).trim();
  }
  return names;
}

function tomlNames(text: string, python: boolean, add: (name: string) => void): void {
  const statements = tomlStatements(text);
  if (!statements) return;
  let section = "";
  for (const statement of statements) {
    if (statement.startsWith("[")) {
      section = /^\[([\w.-]+)\]$/.exec(statement)?.[1] ?? "";
      continue;
    }
    const assignment = /^(?:([\w-]+)|"([^"\\]+)"|'([^']+)')\s*=\s*([\s\S]+)$/.exec(statement);
    if (!assignment) continue;
    const key = assignment[1] ?? assignment[2] ?? assignment[3];
    if (python && section === "project" && key === "dependencies") {
      for (const name of arrayNames(assignment[4])) add(name);
    } else if (python
      ? /^tool\.poetry\.(?:group\.[\w-]+\.)?dependencies$/.test(section) && key.toLowerCase() !== "python"
      : /^(?:dependencies|dev-dependencies|build-dependencies)$/.test(section)) add(key);
  }
}

/** Pure, bounded readers. No file access, opt-in state or dependency values escape
 * this boundary. The caller must separately enforce per-project opt-in. */
export function parseDeps(fileName: (typeof DEP_FILES)[number], text: string): string[] {
  try {
    if (typeof text !== "string" || text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES) return [];
    const kept = new Set<string>();
    const add = (name: unknown) => addName(kept, name);
    switch (fileName) {
      case "package.json": {
        const raw: unknown = JSON.parse(text);
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
        for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
          const section = (raw as Record<string, unknown>)[field];
          if (section && typeof section === "object" && !Array.isArray(section)) {
            for (const key of Object.keys(section)) add(key);
          }
        }
        break;
      }
      case "requirements.txt":
        for (const line of text.split(/\r?\n/)) add(pythonName(line));
        break;
      case "pyproject.toml": case "Cargo.toml":
        tomlNames(text, fileName === "pyproject.toml", add);
        break;
      case "go.mod": {
        let block = false;
        for (const raw of text.split(/\r?\n/)) {
          const line = raw.replace(/\/\/.*$/, "").trim();
          if (/^require\s*\($/.test(line)) { block = true; continue; }
          if (line === ")") { block = false; continue; }
          const match = (block ? /^(\S+)\s+v\S+$/ : /^require\s+(\S+)\s+v\S+$/).exec(line);
          if (match) add(match[1]);
        }
        break;
      }
      default: return [];
    }
    return [...kept].sort();
  } catch { return []; }
}

import type { CheckTool } from "./skillTypes.js";
import type { Rank } from "./ranks.js";
import { formatCodeDuration } from "./i18n.js";

export interface LanguageDef { label: string; exts: string[]; aliases: string[]; tests: CheckTool[] }
const language = (label: string, exts: string[], aliases: string[], tests: CheckTool[] = []): LanguageDef => ({ label, exts, aliases, tests });
export const LANGUAGES: Record<string, LanguageDef> = {
 typescript: language("TypeScript",[".ts",".tsx",".mts",".cts"],["typescript","ts","tsx"],["vitest","jest","npm test"]),
 javascript: language("JavaScript",[".js",".jsx",".mjs",".cjs"],["javascript","js","jsx"],["vitest","jest","npm test"]),
 python: language("Python",[".py"],["python","py"],["pytest"]), rust: language("Rust",[".rs"],["rust","rs"],["cargo test"]),
 go: language("Go",[".go"],["go","golang"],["go vet"]), java: language("Java",[".java"],["java"]), kotlin: language("Kotlin",[".kt",".kts"],["kotlin","kt"]),
 swift: language("Swift",[".swift"],["swift"]), c: language("C",[".c",".h"],["c"]), cpp: language("C++",[".cpp",".cc",".cxx",".hpp"],["cpp","c++"]),
 csharp: language("C#",[".cs"],["csharp","c#","cs"]), ruby: language("Ruby",[".rb"],["ruby","rb"]), php: language("PHP",[".php"],["php"]),
 html: language("HTML",[".html",".htm"],["html"]), css: language("CSS",[".css"],["css"]), scss: language("SCSS",[".scss"],["scss"]),
 json: language("JSON",[".json",".jsonc"],["json","jsonc"]), yaml: language("YAML",[".yaml",".yml"],["yaml","yml"]), markdown: language("Markdown",[".md"],["markdown","md"]),
 shellscript: language("Shell",[".sh",".bash",".zsh"],["shellscript","shell","bash","zsh"]), sql: language("SQL",[".sql"],["sql"]),
 dart: language("Dart",[".dart"],["dart"]), lua: language("Lua",[".lua"],["lua"]), vue: language("Vue",[".vue"],["vue"],["vitest","jest","npm test"]), svelte: language("Svelte",[".svelte"],["svelte"],["vitest","jest","npm test"]),
};
const BY_EXT: ReadonlyMap<string, string> = new Map(Object.entries(LANGUAGES).flatMap(([id, d]) => d.exts.map((e): [string, string] => [e, id])));
/** The language id of a relative path from its extension (hook and watcher beats have no editor language id), or null. */
export function languageOfFile(rel: string): string | null {
  const ext = /\.[^./]+$/.exec(rel.slice(rel.lastIndexOf("/") + 1))?.[0];
  return ext ? BY_EXT.get(ext.toLowerCase()) ?? null : null;
}
export const NOT_LANGUAGES: ReadonlySet<string> = new Set(["plaintext", "log", "scminput", "git-commit", "git-rebase", "ignore", "diff", "search-result", "code-text-binary"]);
export const FAMILY: Record<string,string> = { typescriptreact: "typescript", javascriptreact: "javascript", jsonc: "json" };
export function familyOf(id: string): string | null { return NOT_LANGUAGES.has(id) ? null : Object.hasOwn(FAMILY,id) ? FAMILY[id] : id; }
export function labelOf(id: string): string { return Object.hasOwn(LANGUAGES,id) ? LANGUAGES[id].label : id.charAt(0).toUpperCase()+id.slice(1); }
export interface FrameworkDef { id: string; label: string; packages: string[]; langs: string[] }
const js = ["typescript","javascript"];
const framework = (id: string,label: string,packages: string[],langs: string[]): FrameworkDef => ({id,label,packages,langs});
export const FRAMEWORKS: FrameworkDef[] = [
 framework("react","React",["react"],js), framework("vue","Vue",["vue"],[...js,"vue"]), framework("svelte","Svelte",["svelte"],[...js,"svelte"]),
 framework("angular","Angular",["@angular/core"],js), framework("nextjs","Next.js",["next"],js), framework("nuxt","Nuxt",["nuxt"],[...js,"vue"]),
 framework("express","Express",["express"],js), framework("nestjs","NestJS",["@nestjs/core"],js), framework("electron","Electron",["electron"],js),
 framework("vitest","Vitest",["vitest"],js), framework("jest","Jest",["jest"],js), framework("playwright","Playwright",["playwright","@playwright/test"],js),
 ...[["django","Django","django"],["flask","Flask","flask"],["fastapi","FastAPI","fastapi"],["pytest","pytest","pytest"],["pytorch","PyTorch","torch"],["tensorflow","TensorFlow","tensorflow"]].map(([id,label,p])=>framework(id,label,[p],["python"])),
 ...[["tokio","Tokio","tokio"],["axum","Axum","axum"],["actix","Actix","actix-web"]].map(([id,label,p])=>framework(id,label,[p],["rust"])),
 framework("gin","Gin",["github.com/gin-gonic/gin"],["go"]),
];
export function frameworksOf(noms: string[]): string[] { const packages = new Set(noms); return FRAMEWORKS.filter(f=>f.packages.some(p=>packages.has(p))).map(f=>f.id).sort(); }
export const TEST_FILE = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z0-9]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i;
export const LEVEL_UNIT_S = 5 * 3600;
export const EVOLUTION_LEVEL = 3;
export const FUSION_LEVEL = 6;
export function secondsForLevel(n: number): number { return LEVEL_UNIT_S * n * n; }
export function levelOf(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  // Preserve exact integer threshold comparisons within JavaScript's safe range.
  const bounded = Math.min(seconds, Number.MAX_SAFE_INTEGER);
  let n = Math.floor(Math.sqrt(bounded / LEVEL_UNIT_S));
  while (secondsForLevel(n) > bounded) n--;
  while (secondsForLevel(n + 1) <= bounded) n++;
  return n;
}
export function rankOfLevel(n: number): Extract<Rank,"courante"|"extraordinaire"> { return n >= EVOLUTION_LEVEL ? "extraordinaire" : "courante"; }
export function duree(seconds: number): string { return formatCodeDuration(seconds); }

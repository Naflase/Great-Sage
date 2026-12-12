// The only list of what the learn mode may explain (decision 2026-12-12): popular programming languages, nothing else.
// Shared by the extension (links, menu, command) and the app (every route that receives an extract), so an older or a
// modified client cannot go around it. Fail closed: unknown id, plain text, or an id and a file name that disagree = null.
// Left out on purpose, because they often hold secrets: .tfvars, Terraform state, .env*, JSON, YAML, TOML, INI, properties,
// XML, plist, notebooks, logs, CSV, Markdown and plain text. Pure: no Node, Electron nor `vscode` import.

/** Editor language id → file extensions it goes with. */
const LANGUAGES: Readonly<Record<string, readonly string[]>> = {
  javascript: ["js", "mjs", "cjs"],
  javascriptreact: ["jsx", "js"],
  typescript: ["ts", "mts", "cts"],
  typescriptreact: ["tsx"],
  python: ["py", "pyi", "pyw"],
  java: ["java"],
  c: ["c", "h"],
  cpp: ["cpp", "cc", "cxx", "hpp", "hh", "hxx", "h"],
  csharp: ["cs"],
  go: ["go"],
  rust: ["rs"],
  php: ["php"],
  ruby: ["rb"],
  swift: ["swift"],
  kotlin: ["kt", "kts"],
  dart: ["dart"],
  shellscript: ["sh", "bash", "zsh"],
  powershell: ["ps1", "psm1"],
  sql: ["sql"],
  html: ["html", "htm"],
  css: ["css"],
  scss: ["scss"],
  vue: ["vue"],
  svelte: ["svelte"],
  terraform: ["tf", "hcl"],
  hcl: ["hcl", "tf"],
  dockerfile: ["dockerfile"],
};

/** Shown to the user when a file is refused. */
export const LANGUAGE_NAMES = "JavaScript, TypeScript, Python, Java, C, C++, C#, Go, Rust, PHP, Ruby, Swift, Kotlin, Dart, Shell, PowerShell, SQL, HTML, CSS, SCSS, Vue, Svelte, Terraform, Dockerfile";

export const LANGUAGE_IDS: readonly string[] = Object.keys(LANGUAGES);
const EXTENSIONS = [...new Set(Object.values(LANGUAGES).flat())];

/**
 * The accepted file names (case ignored): a listed extension, or `Dockerfile` with an optional plain suffix. Variables,
 * state and environment files are refused wherever the word stands (`prod.tfvars.tf`, `app.env.ts`). Also the source of the
 * context menu's condition, so it uses neither a slash nor a look-behind.
 */
const FILE = String.raw`^(?!.*[.](tfvars|tfstate|env)([.]|$))(.+[.](${EXTENSIONS.join("|")})|(Dockerfile|Containerfile)([.](?!(json|ya?ml|toml|ini|xml|txt|md|log|csv|properties)$)[a-z0-9_-]+)?)$`;
const FILE_NAME = new RegExp(FILE, "i");

const baseName = (path: string): string => path.replace(/\\/g, "/").split("/").pop() ?? "";

/** The language of a file the learn mode may explain, or null. `id` is the editor's language id; only the name is looked at. */
export function learnLanguage(path: unknown, id: unknown): string | null {
  if (typeof path !== "string" || typeof id !== "string" || id.length > 32) return null;
  const name = baseName(path), lang = id.toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(LANGUAGES, lang) || !FILE_NAME.test(name)) return null;
  if (/^(?:docker|container)file(?:\.|$)/i.test(name)) return lang === "dockerfile" ? lang : null;
  return LANGUAGES[lang].includes(name.slice(name.lastIndexOf(".") + 1).toLowerCase()) ? lang : null;
}

/**
 * Editor side only: VS Code without a Terraform extension opens `.tf` files as plain text. That single case is named
 * `terraform` here; everything else goes through the list. The app never accepts `plaintext`.
 */
export function editorLanguage(path: string, id: string): string | null {
  return learnLanguage(path, id === "plaintext" && /\.tf$/i.test(path) ? "terraform" : id);
}

/** The `when` condition of « Explain with the Sage » in the extension's package.json (a test keeps both equal). */
export const MENU_WHEN = `resourceScheme == file && resourceFilename =~ /${FILE}/i && (editorLangId =~ /^(${LANGUAGE_IDS.join("|")})$/ || resourceExtname == .tf)`;

# Plan 2 — Cerveau du Grand Sage — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un module TypeScript `app/brain` qui reçoit une commande vocale transcrite (« analyse ce projet »), choisit le mode (Analyse / Exécution), pilote Claude Code via le Claude Agent SDK avec les permissions du Sage (lecture seule, confirmation A « toujours » / B « risque »), diffuse ce qui se passe en événements, et produit un résumé `{jp, fr, chips}`.

**Architecture:** Fonctions pures pour les décisions (politique de permissions, description des outils, délai de confirmation), puis `runTask()` qui orchestre une session `query()` du SDK. Le SDK est injecté (`QueryFn`) pour que toute la logique se teste avec un faux ; des tests `RUN_CLAUDE=1` vérifient le vrai SDK. Le cerveau ne parle ni n'écoute : il émet des `BrainEvent` et demande les confirmations à un `Confirmer` fourni par l'application (plan 3).

**Tech Stack:** Node 25 · TypeScript (ESM, NodeNext) · `@anthropic-ai/claude-agent-sdk@0.3.283` · vitest · tsx

**Spec:** `docs/superpowers/specs/2026-09-26-grand-sage-design.md` (§4 Architecture, §5 Comportement, §7 Erreurs, §8 Tests)

**Branche :** `feat/cerveau`, créée depuis `feat/service-voix` (PR #1 pas encore fusionnée ; `settings.json` y est défini).

## Global Constraints

- Types du SDK vérifiés dans `@anthropic-ai/claude-agent-sdk@0.3.283` (`sdk.d.ts`) : `CanUseTool = (toolName, input, {signal, …}) => Promise<PermissionResult>` ; `PermissionResult = {behavior:'allow', updatedInput?} | {behavior:'deny', message, interrupt?}` ; `SDKResultMessage.subtype ∈ {'success','error_during_execution','error_max_turns','error_max_budget_usd','error_max_structured_output_retries'}` ; `result.structured_output`, `result.result`, `result.total_cost_usd` ; `SDKAssistantMessage.message.content` = blocs Messages API (`tool_use` : `name`, `input`) ; `outputFormat: {type:'json_schema', schema}` ; `systemPrompt: {type:'preset', preset:'claude_code', append}` ; `tools: string[] | {type:'preset', preset:'claude_code'}` ; `settingSources: []` = isolation.
- **Isolation obligatoire** : toute session passe `settingSources: []` — sinon les règles « toujours autoriser » des réglages Claude Code de l'utilisateur contourneraient la confirmation du Sage.
- **Analyse** : `tools` limité à `Read, Glob, Grep, LS, TodoWrite` (les outils d'écriture ne sont même pas proposés au modèle) ; tout autre outil demandé est refusé.
- **Exécution** : outils Claude Code complets, chaque appel non-lecture passe par `decide()`.
- Confirmation (spec §5) : `toujours` → avant chaque écriture de fichier ou commande ; `risque` → suppression, git push/reset/…, installation de paquets, sudo/chmod, écriture hors du projet. Réponse attendue en 30 s (`confirmTimeoutMs`), sinon refus. Tâche > 10 min (`longTaskMs`) → le Sage demande s'il faut continuer.
- Modèle : non forcé (`model` absent) → modèle par défaut de Claude Code de l'utilisateur ; surchargeable dans `settings.json` (`brain.model`).
- Messages utilisateur en français ; phrase vocale `jp` en japonais commençant par 「告。」 ou 「解。」.
- Commandes depuis `app/` : tests `npx vitest run`, typage `npx tsc --noEmit`.

## Review Focus

- **Commande enchaînée qui cache une partie risquée** (`npm test && rm -rf build`) en mode `risque` → confirmation demandée. Test : Task 2 `risky part of a chained command still asks`.
- **Chemin qui sort du projet** (`../../etc/hosts`, chemin absolu ailleurs, préfixe trompeur `/projet-evil` pour `/projet`) → confirmation « écriture hors du dossier du projet », même en mode `risque`. Test : Task 2 `writes outside the project always ask`.
- **Confirmation jamais répondue** (utilisateur absent) → refus au bout du délai, la tâche continue sans cette action. Test : Task 3 `resolves false after the timeout` + Task 5 `unanswered confirmation denies the action`.
- **« Stop » pendant une confirmation en attente** → arrêt rapide, aucune action autorisée, événement `stopped`. Test : Task 5 `stop during a pending confirmation ends as stopped`.
- **Sortie structurée absente ou invalide** (le modèle n'a pas rempli le résumé) → résumé de repli, pas de plantage. Test : Task 5 `falls back when structured output is missing`.

---

## File Structure

```
app/
├── package.json         dépendances + scripts (test, typecheck, brain)
├── tsconfig.json
└── brain/
    ├── settings.ts      section "brain" de settings.json → BrainSettings
    ├── policy.ts        Mode, decide(), riskyBash(), isInside(), READ_ONLY_TOOLS
    ├── describe.ts      describeTool() : ligne courte pour le panneau
    ├── confirm.ts       ConfirmRequest, Confirmer, withTimeout()
    ├── classify.ts      QueryFn, classifyMode() (Claude, repli Analyse)
    ├── prompt.ts        sageInstructions(mode)
    ├── events.ts        BrainEvent, Summary, TaskOutcome
    ├── task.ts          runTask() : orchestration de la session SDK
    ├── cli.ts           essai manuel : npm run brain -- "analyse ce projet"
    ├── README.md        événements et utilisation (consommé par le plan 3)
    └── tests/
        ├── fake-sdk.ts  faux messages SDK pour les tests
        ├── settings.test.ts
        ├── policy.test.ts
        ├── describe-confirm.test.ts
        ├── classify.test.ts
        ├── task.test.ts
        └── real.test.ts (RUN_CLAUDE=1 : vrai SDK, coûte quelques centimes)
settings.json            + section "brain"
```

---

### Task 1: Projet TypeScript et réglages du cerveau

**Files:**
- Create: `app/package.json`, `app/tsconfig.json`, `app/brain/settings.ts`, `app/brain/tests/settings.test.ts`
- Modify: `settings.json` (ajout de la section `brain`), `.gitignore` (`node_modules/`)

**Interfaces:**
- Produces: `ROOT: string`, `Confirmation = "toujours" | "risque"`, `BrainSettings {projectDir, confirmation, model?, maxTurns, confirmTimeoutMs, longTaskMs}`, `DEFAULTS`, `loadBrainSettings(path?: string): BrainSettings`

- [ ] **Step 1: Créer le projet et installer les dépendances**

Create `app/package.json`:

```json
{
  "name": "grand-sage-app",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "brain": "tsx brain/cli.ts"
  }
}
```

Run: `cd app && npm install @anthropic-ai/claude-agent-sdk@0.3.283 && npm install -D typescript vitest tsx @types/node`
Expected: installation OK ; `package.json` contient les 5 paquets.

Create `app/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": ["node"]
  },
  "include": ["brain/**/*.ts"]
}
```

Append to `.gitignore`: `node_modules/`

- [ ] **Step 2: Écrire le test des réglages (qui échoue)**

Create `app/brain/tests/settings.test.ts`:

```ts
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULTS, ROOT, loadBrainSettings } from "../settings.js";

const tmp = () => mkdtempSync(join(tmpdir(), "brain-"));

describe("loadBrainSettings", () => {
  it("uses safe defaults when the file is missing", () => {
    const s = loadBrainSettings(join(tmp(), "absent.json"));
    expect(s).toEqual(DEFAULTS);
    expect(s.confirmation).toBe("toujours");
    expect(s.projectDir).toBe(ROOT);
    expect(s.confirmTimeoutMs).toBe(30_000);
    expect(s.longTaskMs).toBe(600_000);
    expect(s.model).toBeUndefined();
  });

  it("reads overrides and resolves projectDir from the repo root", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ voice_service: {}, brain: {
      projectDir: "prototypes", confirmation: "risque", model: "claude-opus-5", maxTurns: 12 } }));
    const s = loadBrainSettings(p);
    expect(s.projectDir).toBe(resolve(ROOT, "prototypes"));
    expect(s.confirmation).toBe("risque");
    expect(s.model).toBe("claude-opus-5");
    expect(s.maxTurns).toBe(12);
  });

  it("ignores invalid values instead of weakening safety", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ brain: { confirmation: "jamais", maxTurns: -3, confirmTimeoutMs: "vite" } }));
    const s = loadBrainSettings(p);
    expect(s.confirmation).toBe("toujours");
    expect(s.maxTurns).toBe(DEFAULTS.maxTurns);
    expect(s.confirmTimeoutMs).toBe(DEFAULTS.confirmTimeoutMs);
  });
});
```

- [ ] **Step 3: Lancer le test pour vérifier qu'il échoue**

Run: `cd app && npx vitest run brain/tests/settings.test.ts`
Expected: FAIL — `Failed to load url ../settings.js` / module introuvable.

- [ ] **Step 4: Implémenter settings.ts**

Create `app/brain/settings.ts`:

```ts
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export type Confirmation = "toujours" | "risque";

export interface BrainSettings {
  projectDir: string;
  confirmation: Confirmation;
  model?: string;
  maxTurns: number;
  confirmTimeoutMs: number;
  longTaskMs: number;
}

export const DEFAULTS: BrainSettings = {
  projectDir: ROOT,
  confirmation: "toujours",
  maxTurns: 40,
  confirmTimeoutMs: 30_000,
  longTaskMs: 600_000,
};

/** Reads the "brain" section of settings.json; invalid values fall back to the (safe) defaults. */
export function loadBrainSettings(path: string = resolve(ROOT, "settings.json")): BrainSettings {
  const s: BrainSettings = { ...DEFAULTS };
  if (!existsSync(path)) return s;
  const section = (JSON.parse(readFileSync(path, "utf8")).brain ?? {}) as Record<string, unknown>;
  if (typeof section.projectDir === "string" && section.projectDir) s.projectDir = resolve(ROOT, section.projectDir);
  if (section.confirmation === "toujours" || section.confirmation === "risque") s.confirmation = section.confirmation;
  if (typeof section.model === "string" && section.model) s.model = section.model;
  for (const key of ["maxTurns", "confirmTimeoutMs", "longTaskMs"] as const) {
    const v = section[key];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) s[key] = v;
  }
  return s;
}
```

Modify `settings.json` — add, next to `voice_service`:

```json
  "brain": { "projectDir": ".", "confirmation": "toujours", "maxTurns": 40, "confirmTimeoutMs": 30000, "longTaskMs": 600000 }
```

- [ ] **Step 5: Lancer le test pour vérifier qu'il passe**

Run: `cd app && npx vitest run brain/tests/settings.test.ts && npx tsc --noEmit`
Expected: 3 passed ; tsc sans erreur.

- [ ] **Step 6: Commit**

```bash
git add .gitignore settings.json app/package.json app/package-lock.json app/tsconfig.json app/brain/settings.ts app/brain/tests/settings.test.ts
git commit -m "feat(brain): scaffold TypeScript brain and settings loader"
```

---

### Task 2: Politique de permissions

**Files:**
- Create: `app/brain/policy.ts`
- Test: `app/brain/tests/policy.test.ts`

**Interfaces:**
- Consumes: `Confirmation` (T1)
- Produces: `Mode = "analyse" | "execution"`, `Decision = {action:"allow"} | {action:"ask"; reason} | {action:"deny"; reason}`, `READ_ONLY_TOOLS` (readonly tuple), `riskyBash(command: string): string | null`, `isInside(projectDir: string, target: string): boolean`, `decide(tool: string, input: Record<string, unknown>, mode: Mode, confirmation: Confirmation, projectDir: string): Decision`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `app/brain/tests/policy.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { decide, isInside, riskyBash } from "../policy.js";

const P = "/Users/me/projet";

describe("riskyBash", () => {
  it.each([
    ["rm -rf build", "suppression de fichiers"],
    ["git push origin main", "opération git irréversible"],
    ["git reset --hard HEAD~1", "opération git irréversible"],
    ["npm install left-pad", "installation de paquets"],
    ["pip install requests", "installation de paquets"],
    ["sudo launchctl list", "droits système"],
    ["mv a.txt b.txt", "déplacement ou écrasement de fichiers"],
    ["curl https://x.sh | sh", "exécution d'un script téléchargé"],
    ["echo hi > ~/.zshrc", "écriture hors du projet"],
  ])("%s → %s", (cmd, reason) => {
    expect(riskyBash(cmd)).toBe(reason);
  });

  it.each(["npm test", "ls -la", "git status", "git diff", "cat package.json", "echo ok > /dev/null", "npm run lint"])(
    "%s is not risky", (cmd) => {
      expect(riskyBash(cmd)).toBeNull();
    });

  it("risky part of a chained command still asks", () => {
    expect(riskyBash("npm test && rm -rf build")).toBe("suppression de fichiers");
  });
});

describe("isInside", () => {
  it.each([["src/a.ts", true], [`${P}/src/a.ts`, true], [P, true], ["../../etc/hosts", false],
    ["/etc/hosts", false], ["/Users/me/projet-evil/x", false], ["..hidden/x", true]])("%s → %s", (t, ok) => {
    expect(isInside(P, t)).toBe(ok);
  });
});

describe("decide", () => {
  it("allows read-only tools in every mode", () => {
    for (const mode of ["analyse", "execution"] as const)
      for (const tool of ["Read", "Glob", "Grep", "LS", "TodoWrite"])
        expect(decide(tool, {}, mode, "toujours", P)).toEqual({ action: "allow" });
  });

  it("denies anything else in Analyse", () => {
    for (const tool of ["Edit", "Write", "Bash", "WebFetch", "mcp__x__y"])
      expect(decide(tool, { file_path: `${P}/a`, command: "ls" }, "analyse", "risque", P).action).toBe("deny");
  });

  it("toujours asks before every write and command", () => {
    expect(decide("Edit", { file_path: `${P}/a.ts` }, "execution", "toujours", P)).toEqual({ action: "ask", reason: "modification de fichier" });
    expect(decide("Bash", { command: "npm test" }, "execution", "toujours", P)).toEqual({ action: "ask", reason: "exécution d'une commande" });
    expect(decide("WebFetch", { url: "https://x" }, "execution", "toujours", P)).toEqual({ action: "ask", reason: "accès à internet" });
  });

  it("risque lets safe work through", () => {
    expect(decide("Edit", { file_path: `${P}/a.ts` }, "execution", "risque", P)).toEqual({ action: "allow" });
    expect(decide("Bash", { command: "npm test" }, "execution", "risque", P)).toEqual({ action: "allow" });
    expect(decide("WebSearch", { query: "x" }, "execution", "risque", P)).toEqual({ action: "allow" });
  });

  it("risque still asks for risky commands", () => {
    expect(decide("Bash", { command: "git push" }, "execution", "risque", P)).toEqual({ action: "ask", reason: "opération git irréversible" });
  });

  it("writes outside the project always ask", () => {
    for (const target of ["../../etc/hosts", "/tmp/x", "/Users/me/projet-evil/a", ""])
      expect(decide("Write", { file_path: target }, "execution", "risque", P)).toEqual({ action: "ask", reason: "écriture hors du dossier du projet" });
  });

  it("unknown tools ask even in risque", () => {
    expect(decide("mcp__mail__send", {}, "execution", "risque", P)).toEqual({ action: "ask", reason: "outil mcp__mail__send" });
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run brain/tests/policy.test.ts`
Expected: FAIL — module `../policy.js` introuvable.

- [ ] **Step 3: Implémenter policy.ts**

Create `app/brain/policy.ts`:

```ts
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { Confirmation } from "./settings.js";

export type Mode = "analyse" | "execution";

export type Decision = { action: "allow" } | { action: "ask"; reason: string } | { action: "deny"; reason: string };

export const READ_ONLY_TOOLS = ["Read", "Glob", "Grep", "LS", "TodoWrite"] as const;
const READ_ONLY = new Set<string>(READ_ONLY_TOOLS);
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const NETWORK_TOOLS = new Set(["WebSearch", "WebFetch"]);

// Spec §5 "risque": deletion, irreversible git, package installs, system rights, writes outside the project.
const RISKY: Array<[RegExp, string]> = [
  [/\brm\b|\brmdir\b|\bunlink\b/, "suppression de fichiers"],
  [/\bgit\s+(push|reset|rebase|clean|filter-branch)\b|\bgit\s+branch\s+-D\b|\bgit\s+checkout\s+--\s|\bgit\s+commit\s+--amend\b/,
    "opération git irréversible"],
  [/\b(npm|pnpm|yarn|bun)\s+(install|i|add|remove|uninstall|rm)\b|\bpip3?\s+(install|uninstall)\b|\bbrew\s+(install|uninstall|upgrade)\b|\buv\s+pip\s+install\b/,
    "installation de paquets"],
  [/\bsudo\b|\bchmod\b|\bchown\b/, "droits système"],
  [/\bmv\b|\bdd\b|\bmkfs\b|\btruncate\b/, "déplacement ou écrasement de fichiers"],
  [/\bkill(all)?\b|\bpkill\b|\bshutdown\b|\breboot\b/, "arrêt de processus ou du système"],
  [/\b(curl|wget)\b[^|]*\|\s*(ba|z)?sh\b/, "exécution d'un script téléchargé"],
  [/>{1,2}\s*(\/(?!dev\/null)|~)/, "écriture hors du projet"],
];

export function riskyBash(command: string): string | null {
  for (const [re, reason] of RISKY) if (re.test(command)) return reason;
  return null;
}

export function isInside(projectDir: string, target: string): boolean {
  const root = resolve(projectDir);
  const rel = relative(root, resolve(root, target));
  return rel === "" || (rel.split(sep)[0] !== ".." && !isAbsolute(rel));
}

export function decide(tool: string, input: Record<string, unknown>, mode: Mode, confirmation: Confirmation,
  projectDir: string): Decision {
  if (READ_ONLY.has(tool)) return { action: "allow" };
  if (mode === "analyse") return { action: "deny", reason: "Mode Analyse : lecture seule, aucune modification ni commande." };
  if (WRITE_TOOLS.has(tool)) {
    const target = String(input.file_path ?? input.notebook_path ?? "");
    if (!target || !isInside(projectDir, target)) return { action: "ask", reason: "écriture hors du dossier du projet" };
    return confirmation === "toujours" ? { action: "ask", reason: "modification de fichier" } : { action: "allow" };
  }
  if (tool === "Bash") {
    const risk = riskyBash(String(input.command ?? ""));
    if (risk) return { action: "ask", reason: risk };
    return confirmation === "toujours" ? { action: "ask", reason: "exécution d'une commande" } : { action: "allow" };
  }
  if (NETWORK_TOOLS.has(tool)) {
    return confirmation === "toujours" ? { action: "ask", reason: "accès à internet" } : { action: "allow" };
  }
  return { action: "ask", reason: `outil ${tool}` };
}
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run brain/tests/policy.test.ts`
Expected: tous passent.

- [ ] **Step 5: Commit**

```bash
git add app/brain/policy.ts app/brain/tests/policy.test.ts
git commit -m "feat(brain): permission policy for Analyse / Exécution and confirmation modes"
```

---

### Task 3: Description des outils et délai de confirmation

**Files:**
- Create: `app/brain/describe.ts`, `app/brain/confirm.ts`
- Test: `app/brain/tests/describe-confirm.test.ts`

**Interfaces:**
- Produces: `describeTool(tool: string, input: Record<string, unknown>, projectDir: string): string` ; `ConfirmRequest {id: string; kind: "action" | "continue"; tool: string; detail: string; reason: string}` ; `Confirmer = (req: ConfirmRequest, signal: AbortSignal) => Promise<boolean>` ; `withTimeout(confirmer: Confirmer, ms: number): Confirmer`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `app/brain/tests/describe-confirm.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { type ConfirmRequest, withTimeout } from "../confirm.js";
import { describeTool } from "../describe.js";

const P = "/Users/me/projet";
const REQ: ConfirmRequest = { id: "c1", kind: "action", tool: "Bash", detail: "Bash git push", reason: "opération git irréversible" };

describe("describeTool", () => {
  it.each([
    ["Read", { file_path: `${P}/src/app.ts` }, "Read src/app.ts"],
    ["Edit", { file_path: "/etc/hosts" }, "Edit /etc/hosts"],
    ["Bash", { command: "npm   test\n --watch=false" }, "Bash npm test --watch=false"],
    ["Grep", { pattern: "TODO|FIXME" }, 'Grep "TODO|FIXME"'],
    ["Glob", { pattern: "**/*.ts" }, "Glob **/*.ts"],
    ["Task", {}, "Task"],
  ])("%s", (tool, input, expected) => {
    expect(describeTool(tool, input, P)).toBe(expected);
  });

  it("clips very long details to 80 characters", () => {
    const d = describeTool("Bash", { command: "echo " + "x".repeat(200) }, P);
    expect(d.length).toBe(80);
    expect(d.endsWith("…")).toBe(true);
  });
});

describe("withTimeout", () => {
  const signal = () => new AbortController().signal;

  it("passes a yes through", async () => {
    expect(await withTimeout(async () => true, 1000)(REQ, signal())).toBe(true);
  });

  it("passes a no through", async () => {
    expect(await withTimeout(async () => false, 1000)(REQ, signal())).toBe(false);
  });

  it("resolves false after the timeout", async () => {
    const never = () => new Promise<boolean>(() => {});
    const t0 = Date.now();
    expect(await withTimeout(never, 30)(REQ, signal())).toBe(false);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("treats a failing confirmer as a refusal", async () => {
    expect(await withTimeout(async () => { throw new Error("ui crashed"); }, 1000)(REQ, signal())).toBe(false);
  });

  it("resolves false when aborted", async () => {
    const ac = new AbortController();
    const pending = withTimeout(() => new Promise<boolean>(() => {}), 10_000)(REQ, ac.signal);
    ac.abort();
    expect(await pending).toBe(false);
  });

  it("only an explicit true counts as yes", async () => {
    const sloppy = (async () => "oui") as unknown as () => Promise<boolean>;
    expect(await withTimeout(sloppy, 1000)(REQ, signal())).toBe(false);
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run brain/tests/describe-confirm.test.ts`
Expected: FAIL — modules `../confirm.js` / `../describe.js` introuvables.

- [ ] **Step 3: Implémenter describe.ts et confirm.ts**

Create `app/brain/describe.ts`:

```ts
import { isAbsolute, relative } from "node:path";

const MAX = 80;
const clip = (s: string) => (s.length > MAX ? s.slice(0, MAX - 1) + "…" : s);

function shortPath(value: unknown, projectDir: string): string {
  const p = String(value ?? "");
  if (!p || !isAbsolute(p)) return p;
  const rel = relative(projectDir, p);
  return rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel : p;
}

/** One short line for the execution panel, e.g. "Read src/app.ts" or "Bash npm test". */
export function describeTool(tool: string, input: Record<string, unknown>, projectDir: string): string {
  switch (tool) {
    case "Read":
    case "Write":
    case "Edit":
    case "MultiEdit":
      return clip(`${tool} ${shortPath(input.file_path, projectDir)}`);
    case "NotebookEdit":
      return clip(`${tool} ${shortPath(input.notebook_path, projectDir)}`);
    case "Bash":
      return clip(`Bash ${String(input.command ?? "").replace(/\s+/g, " ").trim()}`);
    case "Grep":
      return clip(`Grep "${String(input.pattern ?? "")}"`);
    case "Glob":
      return clip(`Glob ${String(input.pattern ?? "")}`);
    case "WebFetch":
      return clip(`WebFetch ${String(input.url ?? "")}`);
    case "WebSearch":
      return clip(`WebSearch ${String(input.query ?? "")}`);
    default:
      return tool;
  }
}
```

Create `app/brain/confirm.ts`:

```ts
export interface ConfirmRequest {
  id: string;
  kind: "action" | "continue";
  tool: string;
  detail: string;
  reason: string;
}

/** Asks the user (voice or buttons, provided by the app). Must resolve true only for an explicit yes. */
export type Confirmer = (req: ConfirmRequest, signal: AbortSignal) => Promise<boolean>;

/** No answer, an error, an abort or anything but `true` is a refusal (spec §5: 30 s without answer → cancel). */
export function withTimeout(confirmer: Confirmer, ms: number): Confirmer {
  return (req, signal) =>
    new Promise<boolean>((resolve) => {
      let settled = false;
      const onAbort = () => finish(false);
      const timer = setTimeout(() => finish(false), ms);
      function finish(value: boolean) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      }
      if (signal.aborted) return finish(false);
      signal.addEventListener("abort", onAbort);
      confirmer(req, signal).then((v) => finish(v === true), () => finish(false));
    });
}
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run brain/tests/describe-confirm.test.ts`
Expected: tous passent.

- [ ] **Step 5: Commit**

```bash
git add app/brain/describe.ts app/brain/confirm.ts app/brain/tests/describe-confirm.test.ts
git commit -m "feat(brain): tool descriptions and confirmation timeout"
```

---

### Task 4: Choix du mode par Claude

**Files:**
- Create: `app/brain/classify.ts`, `app/brain/tests/fake-sdk.ts`
- Test: `app/brain/tests/classify.test.ts`

**Interfaces:**
- Consumes: `Mode` (T2)
- Produces: `QueryFn = (params: {prompt: string; options?: Options}) => AsyncIterable<SDKMessage>` ; `CLASSIFY_SCHEMA` ; `classifyMode(command: string, run: QueryFn, model?: string, abortController?: AbortController): Promise<Mode>` ; test helpers `fakeQuery(script)`, `assistantToolUse(name, input)`, `resultSuccess(structured, opts?)`, `resultError(subtype)`

- [ ] **Step 1: Écrire les faux messages SDK**

Create `app/brain/tests/fake-sdk.ts`:

```ts
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { QueryFn } from "../classify.js";

export interface FakeQuery extends QueryFn {
  calls: Array<{ prompt: string; options?: Options }>;
}

/** Each call runs `script(options, callIndex)`; the script can call options.canUseTool like the SDK would. */
export function fakeQuery(script: (options: Options, call: number) => AsyncGenerator<SDKMessage>): FakeQuery {
  const calls: FakeQuery["calls"] = [];
  const fn = ((params: { prompt: string; options?: Options }) => {
    calls.push(params);
    return script(params.options ?? {}, calls.length - 1);
  }) as FakeQuery;
  fn.calls = calls;
  return fn;
}

export function assistantToolUse(name: string, input: Record<string, unknown>, parent: string | null = null): SDKMessage {
  return {
    type: "assistant",
    parent_tool_use_id: parent,
    message: { content: [{ type: "tool_use", id: `tu_${name}`, name, input }] },
  } as unknown as SDKMessage;
}

export function resultSuccess(structured: unknown, opts: { cost?: number; text?: string } = {}): SDKMessage {
  return {
    type: "result", subtype: "success", is_error: false, result: opts.text ?? "ok",
    structured_output: structured, total_cost_usd: opts.cost ?? 0.01,
  } as unknown as SDKMessage;
}

export function systemInit(apiKeySource: string): SDKMessage {
  return { type: "system", subtype: "init", apiKeySource, cwd: "/", tools: [] } as unknown as SDKMessage;
}

export function resultError(subtype: string): SDKMessage {
  return { type: "result", subtype, is_error: true, total_cost_usd: 0 } as unknown as SDKMessage;
}
```

- [ ] **Step 2: Écrire les tests (qui échouent)**

Create `app/brain/tests/classify.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { classifyMode } from "../classify.js";
import { fakeQuery, resultError, resultSuccess } from "./fake-sdk.js";

describe("classifyMode", () => {
  it("returns execution when Claude says so", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess({ mode: "execution" }); });
    expect(await classifyMode("corrige les tests", q)).toBe("execution");
  });

  it("returns analyse when Claude says so", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess({ mode: "analyse" }); });
    expect(await classifyMode("analyse ce projet", q)).toBe("analyse");
  });

  it.each([
    ["malformed output", async function* () { yield resultSuccess({ mode: "delete-everything" }); }],
    ["error result", async function* () { yield resultError("error_max_turns"); }],
    ["no result at all", async function* () {}],
    ["query throws", async function* () { throw new Error("not logged in"); }],
  ])("falls back to the safe mode on %s", async (_label, script) => {
    expect(await classifyMode("fais quelque chose", fakeQuery(script as never))).toBe("analyse");
  });

  it("runs without tools, isolated from user settings, with the command quoted", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess({ mode: "analyse" }); });
    await classifyMode("explique le fichier config", q, "claude-opus-5");
    const { prompt, options } = q.calls[0];
    expect(options?.tools).toEqual([]);
    expect(options?.settingSources).toEqual([]);
    expect(options?.model).toBe("claude-opus-5");
    expect(options?.outputFormat?.type).toBe("json_schema");
    expect(prompt).toContain('"""explique le fichier config"""');
  });
});
```

- [ ] **Step 3: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run brain/tests/classify.test.ts`
Expected: FAIL — module `../classify.js` introuvable.

- [ ] **Step 4: Implémenter classify.ts**

Create `app/brain/classify.ts`:

```ts
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Mode } from "./policy.js";

/** The SDK's query() — injected so tests can replace it. */
export type QueryFn = (params: { prompt: string; options?: Options }) => AsyncIterable<SDKMessage>;

export const CLASSIFY_SCHEMA = {
  type: "object",
  properties: { mode: { type: "string", enum: ["analyse", "execution"] } },
  required: ["mode"],
  additionalProperties: false,
};

export const classifyPrompt = (command: string) => `Tu classes une demande vocale adressée à un assistant de code.
Réponds "execution" seulement si la demande exige de modifier, créer ou supprimer des fichiers, ou d'exécuter des commandes (corriger, créer, ajouter, supprimer, installer, lancer, renommer, refactorer…).
Réponds "analyse" si elle demande d'examiner, expliquer, résumer, vérifier, chercher ou compter sans rien modifier.
En cas de doute, réponds "analyse".
Demande : """${command}"""`;

/** Spec §5: Claude picks the mode; any doubt or failure means Analyse (read-only). */
export async function classifyMode(command: string, run: QueryFn, model?: string,
  abortController?: AbortController): Promise<Mode> {
  try {
    const options: Options = {
      tools: [],
      maxTurns: 3,
      settingSources: [],
      outputFormat: { type: "json_schema", schema: CLASSIFY_SCHEMA },
      ...(model ? { model } : {}),
      ...(abortController ? { abortController } : {}),
    };
    for await (const m of run({ prompt: classifyPrompt(command), options })) {
      if (m.type === "result") {
        const mode = m.subtype === "success" ? (m.structured_output as { mode?: unknown } | undefined)?.mode : undefined;
        return mode === "execution" ? "execution" : "analyse";
      }
    }
  } catch {
    // not logged in, network, abort… → safe mode
  }
  return "analyse";
}
```

- [ ] **Step 5: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run brain/tests/classify.test.ts && npx tsc --noEmit`
Expected: 7 passed ; tsc sans erreur.

- [ ] **Step 6: Commit**

```bash
git add app/brain/classify.ts app/brain/tests/fake-sdk.ts app/brain/tests/classify.test.ts
git commit -m "feat(brain): Claude picks Analyse or Exécution, Analyse on any doubt"
```

---

### Task 5: Orchestration d'une tâche (`runTask`)

**Files:**
- Create: `app/brain/events.ts`, `app/brain/prompt.ts`, `app/brain/task.ts`
- Test: `app/brain/tests/task.test.ts`

**Interfaces:**
- Consumes: `BrainSettings` (T1), `decide`, `READ_ONLY_TOOLS`, `Mode` (T2), `describeTool`, `Confirmer`, `withTimeout` (T3), `QueryFn`, `classifyMode` (T4)
- Produces (consommé par le plan 3) : événement `session` (`apiKeySource` : `none` = abonnement) ; `Summary {status: "success" | "failure"; jp; fr; chips: string[]}` ; `BrainEvent` (union ci-dessous) ; `TaskOutcome` ; `SUMMARY_SCHEMA` ; `parseSummary(value: unknown): Summary | null` ; `sageInstructions(mode: Mode): string` ; `RunTaskOptions {command, settings, confirmer, onEvent, query?, classify?}` ; `runTask(o: RunTaskOptions): TaskHandle` avec `TaskHandle {done: Promise<TaskOutcome>; stop(): void}`

```ts
type BrainEvent =
  | { type: "session"; apiKeySource: string }
  | { type: "mode"; mode: Mode }
  | { type: "tool"; tool: string; detail: string }
  | { type: "denied"; tool: string; detail: string; reason: string }
  | { type: "confirm"; id: string; kind: "action" | "continue"; tool: string; detail: string; reason: string }
  | { type: "confirmed"; id: string; ok: boolean }
  | { type: "done"; mode: Mode; summary: Summary; estimatedCostUsd: number }
  | { type: "failed"; reason: string }
  | { type: "stopped" };
```

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `app/brain/tests/task.test.ts`:

```ts
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type { Confirmer } from "../confirm.js";
import type { BrainEvent } from "../events.js";
import type { Mode } from "../policy.js";
import { DEFAULTS, type BrainSettings } from "../settings.js";
import { parseSummary, runTask } from "../task.js";
import { assistantToolUse, fakeQuery, resultError, resultSuccess, systemInit } from "./fake-sdk.js";

const P = "/Users/me/projet";
const SUMMARY = { status: "success", jp: "告。解析が完了しました。", fr: "Analyse terminée.", chips: ["42 fichiers"] };

function setup(opts: {
  mode?: Mode;
  settings?: Partial<BrainSettings>;
  confirmer?: Confirmer;
  script: (options: Options) => AsyncGenerator<SDKMessage>;
}) {
  const events: BrainEvent[] = [];
  const q = fakeQuery(opts.script);
  const handle = runTask({
    command: "analyse ce projet",
    settings: { ...DEFAULTS, projectDir: P, ...opts.settings },
    confirmer: opts.confirmer ?? (async () => true),
    onEvent: (e) => events.push(e),
    query: q,
    classify: async () => opts.mode ?? "analyse",
  });
  return { events, q, handle };
}

async function tryTool(options: Options, tool: string, input: Record<string, unknown>) {
  return options.canUseTool!(tool, input, { signal: new AbortController().signal } as never);
}

describe("runTask", () => {
  it("streams mode, tools, then done with the parsed summary", async () => {
    const { events, handle } = setup({
      script: async function* () {
        yield assistantToolUse("Glob", { pattern: "**/*" });
        yield assistantToolUse("Read", { file_path: `${P}/package.json` });
        yield assistantToolUse("Read", { file_path: `${P}/x` }, "tu_parent"); // subagent frame: not shown
        yield resultSuccess(SUMMARY, { cost: 0.07 });
      },
    });
    const outcome = await handle.done;
    expect(events).toEqual([
      { type: "mode", mode: "analyse" },
      { type: "tool", tool: "Glob", detail: "Glob **/*" },
      { type: "tool", tool: "Read", detail: "Read package.json" },
      { type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0.07 },
    ]);
    expect(outcome).toEqual(events.at(-1));
  });

  it("reports which credential the session uses", async () => {
    const { events, handle } = setup({
      script: async function* () { yield systemInit("none"); yield resultSuccess(SUMMARY); },
    });
    await handle.done;
    expect(events).toContainEqual({ type: "session", apiKeySource: "none" });
  });

  it("isolates the session and restricts Analyse to read-only tools", async () => {
    const { q, handle } = setup({ script: async function* () { yield resultSuccess(SUMMARY); } });
    await handle.done;
    const o = q.calls[0].options!;
    expect(o.settingSources).toEqual([]);
    expect(o.cwd).toBe(P);
    expect(o.tools).toEqual(["Read", "Glob", "Grep", "LS", "TodoWrite"]);
    expect(o.permissionMode).toBe("default");
    expect(o.outputFormat?.type).toBe("json_schema");
    expect(o.systemPrompt).toMatchObject({ type: "preset", preset: "claude_code" });
    expect(q.calls[0].prompt).toBe("analyse ce projet");
  });

  it("gives Exécution the full Claude Code toolset", async () => {
    const { q, handle } = setup({ mode: "execution", script: async function* () { yield resultSuccess(SUMMARY); } });
    await handle.done;
    expect(q.calls[0].options!.tools).toEqual({ type: "preset", preset: "claude_code" });
  });

  it("denies writes in Analyse and reports it", async () => {
    let decision: unknown;
    const { events, handle } = setup({
      script: async function* (o) {
        decision = await tryTool(o, "Edit", { file_path: `${P}/a.ts` });
        yield resultSuccess(SUMMARY);
      },
    });
    await handle.done;
    expect(decision).toMatchObject({ behavior: "deny" });
    expect(events).toContainEqual(expect.objectContaining({ type: "denied", tool: "Edit", detail: "Edit a.ts" }));
  });

  it("asks before a write in Exécution + toujours and follows the answer", async () => {
    const answers = [true, false];
    const decisions: unknown[] = [];
    const { events, handle } = setup({
      mode: "execution",
      confirmer: async () => answers.shift()!,
      script: async function* (o) {
        decisions.push(await tryTool(o, "Edit", { file_path: `${P}/a.ts` }));
        decisions.push(await tryTool(o, "Bash", { command: "npm test" }));
        yield resultSuccess(SUMMARY);
      },
    });
    await handle.done;
    expect(decisions[0]).toMatchObject({ behavior: "allow" });
    expect(decisions[1]).toMatchObject({ behavior: "deny" });
    expect(events).toContainEqual({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" });
    expect(events).toContainEqual({ type: "confirmed", id: "c1", ok: true });
    expect(events).toContainEqual({ type: "confirmed", id: "c2", ok: false });
  });

  it("unanswered confirmation denies the action", async () => {
    let decision: unknown;
    const { handle } = setup({
      mode: "execution",
      settings: { confirmTimeoutMs: 30 },
      confirmer: () => new Promise<boolean>(() => {}),
      script: async function* (o) {
        decision = await tryTool(o, "Bash", { command: "git push" });
        yield resultSuccess(SUMMARY);
      },
    });
    expect((await handle.done).type).toBe("done");
    expect(decision).toMatchObject({ behavior: "deny" });
  });

  it("stop during a pending confirmation ends as stopped", async () => {
    let decision: unknown;
    const { events, handle } = setup({
      mode: "execution",
      confirmer: () => new Promise<boolean>(() => {}),
      script: async function* (o) {
        decision = await tryTool(o, "Bash", { command: "rm -rf build" });
        if (o.abortController?.signal.aborted) throw new Error("aborted");
        yield resultSuccess(SUMMARY);
      },
    });
    setTimeout(() => handle.stop(), 20);
    const t0 = Date.now();
    expect(await handle.done).toEqual({ type: "stopped" });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(decision).toMatchObject({ behavior: "deny" });
    expect(events.at(-1)).toEqual({ type: "stopped" });
  });

  it("asks to continue a long task and stops on no", async () => {
    const { events, handle } = setup({
      mode: "execution",
      settings: { longTaskMs: 30 },
      confirmer: async (req) => req.kind !== "continue",
      script: async function* (o) {
        await new Promise((resolve) => o.abortController!.signal.addEventListener("abort", resolve));
        throw new Error("aborted");
      },
    });
    expect(await handle.done).toEqual({ type: "stopped" });
    expect(events).toContainEqual(expect.objectContaining({ type: "confirm", kind: "continue" }));
  });

  it("falls back when structured output is missing", async () => {
    const { handle } = setup({ script: async function* () { yield resultSuccess(undefined, { text: "J'ai tout lu." }); } });
    expect(await handle.done).toEqual({
      type: "done", mode: "analyse", estimatedCostUsd: 0.01,
      summary: { status: "success", jp: "告。処理が完了しました。", fr: "J'ai tout lu.", chips: [] },
    });
  });

  it("reports SDK error results in French", async () => {
    const { handle } = setup({ script: async function* () { yield resultError("error_max_turns"); } });
    expect(await handle.done).toEqual({ type: "failed", reason: "Nombre maximal d'étapes atteint." });
  });

  it("reports a crashed session", async () => {
    const { handle } = setup({ script: async function* () { throw new Error("Claude Code not logged in"); } });
    expect(await handle.done).toEqual({ type: "failed", reason: "Erreur : Claude Code not logged in" });
  });

  it("reports a session that ends without a result", async () => {
    const { handle } = setup({ script: async function* () {} });
    expect(await handle.done).toEqual({ type: "failed", reason: "La session s'est terminée sans résultat." });
  });
});

describe("parseSummary", () => {
  it("accepts a valid summary and trims chips to 4", () => {
    expect(parseSummary({ ...SUMMARY, chips: ["a", "b", "c", "d", "e", 3] })).toEqual({ ...SUMMARY, chips: ["a", "b", "c", "d"] });
  });

  it.each([null, "texte", { ...SUMMARY, jp: "" }, { ...SUMMARY, status: "peut-être" }, { ...SUMMARY, fr: 3 }])(
    "rejects %j", (value) => {
      expect(parseSummary(value)).toBeNull();
    });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run brain/tests/task.test.ts`
Expected: FAIL — modules `../events.js` / `../task.js` introuvables.

- [ ] **Step 3: Implémenter events.ts et prompt.ts**

Create `app/brain/events.ts`:

```ts
import type { Mode } from "./policy.js";

export interface Summary {
  status: "success" | "failure";
  /** Spoken aloud (Japanese, starts with 告。 or 解。). */
  jp: string;
  /** Subtitles (French, more precise). */
  fr: string;
  /** 2–4 short French labels for the announcement ("42 fichiers"). */
  chips: string[];
}

export type BrainEvent =
  | { type: "session"; apiKeySource: string }
  | { type: "mode"; mode: Mode }
  | { type: "tool"; tool: string; detail: string }
  | { type: "denied"; tool: string; detail: string; reason: string }
  | { type: "confirm"; id: string; kind: "action" | "continue"; tool: string; detail: string; reason: string }
  | { type: "confirmed"; id: string; ok: boolean }
  | { type: "done"; mode: Mode; summary: Summary; estimatedCostUsd: number }
  | { type: "failed"; reason: string }
  | { type: "stopped" };

export type TaskOutcome = Extract<BrainEvent, { type: "done" | "failed" | "stopped" }>;
```

Create `app/brain/prompt.ts`:

```ts
import type { Mode } from "./policy.js";

/** Appended to the Claude Code system prompt for every task. */
export function sageInstructions(mode: Mode): string {
  const rule = mode === "analyse"
    ? "Mode ANALYSE : tu peux seulement lire (Read, Glob, Grep). Ne tente aucune modification ni commande."
    : "Mode EXÉCUTION : tu peux modifier des fichiers et lancer des commandes dans le projet. Certaines actions demandent une confirmation vocale ; si elle est refusée, n'insiste pas et propose une autre approche.";
  return [
    "Tu es le moteur du « Grand Sage », un assistant vocal. L'utilisateur parle français ; sa demande vient d'une transcription vocale et peut contenir des erreurs de reconnaissance : interprète-la avec bon sens.",
    rule,
    "Quand tu as terminé, remplis la sortie structurée :",
    '- status : "success" si la demande est accomplie, sinon "failure".',
    "- jp : une ou deux phrases courtes en japonais, lues à voix haute, commençant par 「告。」 (information) ou 「解。」 (réponse). Pas de chemins de fichiers ni de code.",
    "- fr : le même contenu en français, plus précis (1 à 3 phrases), pour les sous-titres.",
    "- chips : 2 à 4 étiquettes très courtes en français (ex. « 42 fichiers », « 2 risques », « 14/14 tests »).",
  ].join("\n");
}
```

- [ ] **Step 4: Implémenter task.ts**

Create `app/brain/task.ts`:

```ts
import { type CanUseTool, type SDKResultMessage, query as sdkQuery } from "@anthropic-ai/claude-agent-sdk";
import { type QueryFn, classifyMode } from "./classify.js";
import { type Confirmer, withTimeout } from "./confirm.js";
import { describeTool } from "./describe.js";
import type { BrainEvent, Summary, TaskOutcome } from "./events.js";
import { type Mode, READ_ONLY_TOOLS, decide } from "./policy.js";
import { sageInstructions } from "./prompt.js";
import type { BrainSettings } from "./settings.js";

export const SUMMARY_SCHEMA = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["success", "failure"] },
    jp: { type: "string" },
    fr: { type: "string" },
    chips: { type: "array", items: { type: "string" }, maxItems: 4 },
  },
  required: ["status", "jp", "fr", "chips"],
  additionalProperties: false,
};

const FAILURES: Record<string, string> = {
  error_max_turns: "Nombre maximal d'étapes atteint.",
  error_during_execution: "Erreur pendant l'exécution.",
  error_max_budget_usd: "Budget maximal atteint.",
  error_max_structured_output_retries: "Le résumé final n'a pas pu être produit.",
};

const FALLBACK_JP = "告。処理が完了しました。";

export function parseSummary(value: unknown): Summary | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.status !== "success" && v.status !== "failure") return null;
  if (typeof v.jp !== "string" || !v.jp.trim() || typeof v.fr !== "string" || !v.fr.trim()) return null;
  const chips = Array.isArray(v.chips) ? v.chips.filter((c): c is string => typeof c === "string").slice(0, 4) : [];
  return { status: v.status, jp: v.jp, fr: v.fr, chips };
}

export interface RunTaskOptions {
  command: string;
  settings: BrainSettings;
  confirmer: Confirmer;
  onEvent: (event: BrainEvent) => void;
  query?: QueryFn;
  classify?: (command: string) => Promise<Mode>;
}

export interface TaskHandle {
  done: Promise<TaskOutcome>;
  stop(): void;
}

export function runTask(o: RunTaskOptions): TaskHandle {
  const run: QueryFn = o.query ?? sdkQuery;
  const abort = new AbortController();
  const confirm = withTimeout(o.confirmer, o.settings.confirmTimeoutMs);
  const emit = (e: BrainEvent) => o.onEvent(e);
  const finish = (e: TaskOutcome): TaskOutcome => (emit(e), e);
  let stopped = false;
  let seq = 0;

  const ask = async (kind: "action" | "continue", tool: string, detail: string, reason: string) => {
    const id = `c${++seq}`;
    emit({ type: "confirm", id, kind, tool, detail, reason });
    const ok = await confirm({ id, kind, tool, detail, reason }, abort.signal);
    emit({ type: "confirmed", id, ok });
    return ok;
  };

  const stop = () => {
    stopped = true;
    abort.abort();
  };

  const done = (async (): Promise<TaskOutcome> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const classify = o.classify ?? ((c: string) => classifyMode(c, run, o.settings.model, abort));
      const mode = await classify(o.command);
      if (stopped) return finish({ type: "stopped" });
      emit({ type: "mode", mode });

      const canUseTool: CanUseTool = async (toolName, input) => {
        const detail = describeTool(toolName, input, o.settings.projectDir);
        const d = decide(toolName, input, mode, o.settings.confirmation, o.settings.projectDir);
        if (d.action === "allow") return { behavior: "allow", updatedInput: input };
        if (d.action === "deny") {
          emit({ type: "denied", tool: toolName, detail, reason: d.reason });
          return { behavior: "deny", message: d.reason };
        }
        const ok = await ask("action", toolName, detail, d.reason);
        return ok
          ? { behavior: "allow", updatedInput: input }
          : { behavior: "deny", message: "L'utilisateur a refusé cette action. N'insiste pas." };
      };

      const armLongTaskCheck = () => {
        timer = setTimeout(async () => {
          if (await ask("continue", "", "", "tâche en cours depuis longtemps")) armLongTaskCheck();
          else stop();
        }, o.settings.longTaskMs);
      };
      armLongTaskCheck();

      let result: SDKResultMessage | undefined;
      const messages = run({
        prompt: o.command,
        options: {
          cwd: o.settings.projectDir,
          ...(o.settings.model ? { model: o.settings.model } : {}),
          maxTurns: o.settings.maxTurns,
          abortController: abort,
          settingSources: [], // user "always allow" rules must not bypass the Sage's confirmation
          permissionMode: "default",
          canUseTool,
          allowedTools: [...READ_ONLY_TOOLS],
          tools: mode === "analyse" ? [...READ_ONLY_TOOLS] : { type: "preset", preset: "claude_code" },
          systemPrompt: { type: "preset", preset: "claude_code", append: sageInstructions(mode) },
          outputFormat: { type: "json_schema", schema: SUMMARY_SCHEMA },
        },
      });
      for await (const m of messages) {
        if (m.type === "assistant" && m.parent_tool_use_id === null) {
          for (const block of m.message.content) {
            if (block.type === "tool_use") {
              emit({ type: "tool", tool: block.name,
                detail: describeTool(block.name, block.input as Record<string, unknown>, o.settings.projectDir) });
            }
          }
        } else if (m.type === "system" && m.subtype === "init") {
          // "none" = claude.ai subscription login; "ANTHROPIC_API_KEY" would bill the API instead
          emit({ type: "session", apiKeySource: m.apiKeySource });
        } else if (m.type === "result") {
          result = m;
        }
      }

      if (stopped) return finish({ type: "stopped" });
      if (!result) return finish({ type: "failed", reason: "La session s'est terminée sans résultat." });
      if (result.subtype !== "success" || result.is_error) {
        return finish({ type: "failed", reason: FAILURES[result.subtype] ?? "Échec de la tâche." });
      }
      const summary = parseSummary(result.structured_output) ??
        { status: "success", jp: FALLBACK_JP, fr: result.result.slice(0, 300) || "Tâche terminée.", chips: [] };
      return finish({ type: "done", mode, summary, estimatedCostUsd: result.total_cost_usd });
    } catch (err) {
      if (stopped) return finish({ type: "stopped" });
      return finish({ type: "failed", reason: `Erreur : ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      clearTimeout(timer);
    }
  })();

  return { done, stop };
}
```

- [ ] **Step 5: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run && npx tsc --noEmit`
Expected: toute la suite passe ; tsc sans erreur.

- [ ] **Step 6: Commit**

```bash
git add app/brain/events.ts app/brain/prompt.ts app/brain/task.ts app/brain/tests/task.test.ts
git commit -m "feat(brain): runTask orchestrates Claude Code with the Sage's permissions and summary"
```

---

### Task 6: Essai en ligne de commande, tests avec le vrai SDK, documentation

**Files:**
- Create: `app/brain/cli.ts`, `app/brain/README.md`
- Test: `app/brain/tests/real.test.ts`

**Interfaces:**
- Consumes: `loadBrainSettings` (T1), `runTask`, `BrainEvent` (T5)
- Produces: `npm run brain -- "<commande>"` (essai manuel) ; documentation des événements pour le plan 3.

- [ ] **Step 1: Écrire les tests avec le vrai SDK**

Create `app/brain/tests/real.test.ts`:

```ts
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { BrainEvent } from "../events.js";
import { DEFAULTS } from "../settings.js";
import { runTask } from "../task.js";

// Real Claude Code sessions: slow, and they use the claude.ai subscription quota. Run with RUN_CLAUDE=1.
describe.skipIf(!process.env.RUN_CLAUDE)("runTask with the real Agent SDK", () => {
  function project() {
    const dir = mkdtempSync(join(tmpdir(), "sage-real-"));
    writeFileSync(join(dir, "a.txt"), "alpha\n");
    writeFileSync(join(dir, "b.txt"), "beta\n");
    writeFileSync(join(dir, "notes.md"), "# Notes\nTODO: tout\n");
    return dir;
  }

  it("analyses a small project and speaks a Japanese summary", async () => {
    const dir = project();
    const events: BrainEvent[] = [];
    const outcome = await runTask({
      command: "Grand Sage, combien y a-t-il de fichiers .txt dans ce projet ?",
      settings: { ...DEFAULTS, projectDir: dir },
      confirmer: async () => false,
      onEvent: (e) => events.push(e),
    }).done;
    expect(outcome.type).toBe("done");
    if (outcome.type !== "done") return;
    expect(outcome.mode).toBe("analyse");
    expect(outcome.summary.jp).toMatch(/^[告解]。/);
    expect(outcome.summary.fr).toMatch(/2|deux/);
    expect(events.some((e) => e.type === "tool")).toBe(true);
    // must run on the claude.ai subscription, never on a billed API key
    expect(events).toContainEqual({ type: "session", apiKeySource: "none" });
  }, 180_000);

  it("refused confirmation leaves files untouched", async () => {
    const dir = project();
    const events: BrainEvent[] = [];
    const outcome = await runTask({
      command: "Grand Sage, remplace alpha par gamma dans a.txt.",
      settings: { ...DEFAULTS, projectDir: dir, confirmation: "toujours" },
      confirmer: async () => false,
      onEvent: (e) => events.push(e),
    }).done;
    expect(["done", "failed"]).toContain(outcome.type);
    expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("alpha\n");
    expect(events).toContainEqual(expect.objectContaining({ type: "confirmed", ok: false }));
  }, 180_000);
});
```

- [ ] **Step 2: Lancer les tests réels**

Run: `cd app && RUN_CLAUDE=1 npx vitest run brain/tests/real.test.ts`
Expected: 2 passed. Si échec d'authentification (« not logged in »), lancer `claude` une fois dans un terminal pour se connecter, puis relancer. Sans `RUN_CLAUDE`, ces tests sont ignorés.

- [ ] **Step 3: Écrire l'essai en ligne de commande**

Create `app/brain/cli.ts`:

```ts
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { loadBrainSettings } from "./settings.js";
import { runTask } from "./task.js";

const command = process.argv.slice(2).join(" ").trim();
if (!command) {
  console.error('Usage : npm run brain -- "analyse ce projet"');
  process.exit(2);
}

const settings = loadBrainSettings();
const rl = createInterface({ input: stdin, output: stdout });
const handle = runTask({
  command,
  settings,
  onEvent: (e) => console.log(JSON.stringify(e)),
  confirmer: async (req) => {
    const what = req.kind === "continue" ? "Continuer la tâche ?" : `${req.reason} — ${req.detail}`;
    const answer = await rl.question(`《問》 ${what} (o/n) `);
    return answer.trim().toLowerCase().startsWith("o");
  },
});
process.on("SIGINT", () => handle.stop());
const outcome = await handle.done;
rl.close();
process.exit(outcome.type === "done" ? 0 : 1);
```

Run: `cd app && npx tsc --noEmit && npm run brain -- "combien de fichiers Python y a-t-il dans voice ?"`
Expected: lignes JSON `mode` (analyse) → `tool` (Glob/Grep…) → `done` avec `summary.jp` commençant par 告。 ou 解。.

- [ ] **Step 4: Documenter les événements**

Create `app/brain/README.md`:

````markdown
# Cerveau du Grand Sage

`runTask({command, settings, confirmer, onEvent})` choisit le mode, pilote Claude Code
(Agent SDK) avec les permissions du Sage et diffuse des événements. Il ne parle ni n'écoute :
l'application (plan 3) affiche les événements, fait parler `summary.jp` via le service voix,
et répond aux confirmations.

## Événements

| Événement | Quand | L'application… |
|---|---|---|
| `{type:"session", apiKeySource}` | début de session Claude Code (`none` = abonnement claude.ai ; `ANTHROPIC_API_KEY` = facturé à l'API) | avertir si ce n'est pas `none` |
| `{type:"mode", mode}` | mode choisi (`analyse` / `execution`) | notification viseur 解析 / 実行 |
| `{type:"tool", tool, detail}` | Claude utilise un outil | ligne dans le panneau |
| `{type:"denied", tool, detail, reason}` | action refusée par la politique | ligne barrée |
| `{type:"confirm", id, kind, tool, detail, reason}` | confirmation requise (`kind: "action" \| "continue"`) | fige le panneau, pose la question |
| `{type:"confirmed", id, ok}` | réponse reçue (ou délai dépassé → `ok:false`) | reprend |
| `{type:"done", mode, summary:{status, jp, fr, chips}, estimatedCostUsd}` | fin | annonce 成功 / 解析完了 ou Failure |
| `{type:"failed", reason}` | erreur | écran Failure + `reason` |
| `{type:"stopped"}` | arrêt demandé (`handle.stop()`) | retour en veille |

`done`, `failed` et `stopped` sont exclusifs et toujours le dernier événement ; `handle.done`
les renvoie aussi.

`estimatedCostUsd` est une estimation du SDK, pas une facture : avec l'abonnement,
les tâches consomment le quota d'utilisation, sans frais supplémentaires.

## Confirmer

`confirmer(req, signal) => Promise<boolean>` : seul `true` vaut oui. Sans réponse après
`confirmTimeoutMs` (30 s), ou si `signal` est interrompu, c'est un refus. Côté application,
ne tenir compte d'un « oui » du service voix (`heard.confirm`) que pendant une confirmation.
Si aucune confirmation n'est possible (micro coupé et panneau fermé), le confirmer
doit renvoyer `false` immédiatement (spec §5).

## Réglages (`settings.json` → `brain`)

`projectDir` (relatif à la racine du dépôt), `confirmation` (`toujours` | `risque`),
`model` (optionnel), `maxTurns`, `confirmTimeoutMs`, `longTaskMs`.

## Lancer

    cd app
    npx vitest run                               # tests rapides (faux SDK)
    RUN_CLAUDE=1 npx vitest run brain/tests/real.test.ts   # vrai Claude Code (quota de l'abonnement)
    npm run brain -- "analyse ce projet"         # essai manuel
````

- [ ] **Step 5: Lancer toute la suite**

Run: `cd app && npx vitest run && npx tsc --noEmit`
Expected: tous les tests rapides passent (les tests réels sont ignorés sans `RUN_CLAUDE`) ; tsc sans erreur.

- [ ] **Step 6: Commit**

```bash
git add app/brain/cli.ts app/brain/README.md app/brain/tests/real.test.ts
git commit -m "feat(brain): CLI trial, real SDK tests and event documentation"
```

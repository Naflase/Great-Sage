# Écran de travail animé et nouvelle miniature — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pendant une tâche, dessiner au centre de l'écran une scène holographique animée (Grand Sage turquoise/bleu/vert, Raphael or) qui reflète les vraies actions de Claude, et redessiner la miniature dans les deux styles.

**Architecture:** Le cerveau ajoute une `target` aux événements `tool`. Le cœur pur (`app/core/scene.ts`) transforme ces événements en un modèle de scène (éléments placés par profondeur et dossier, effets ondes/impulsions), stocké dans `SageState` et transmis dans la `View`. L'écran dessine ce modèle sur un `<canvas>` plein écran : `geometry.ts`/`themes.ts` (purs), `draw.ts` (dessin Canvas 2D, sprites pré-rendus), `engine.ts` (boucle `requestAnimationFrame` active seulement quand la scène est visible). La miniature est un SVG généré par `app/ui/mini.ts`.

**Tech Stack:** TypeScript, Electron 44, Canvas 2D, SVG/CSS, vitest + happy-dom, Playwright `_electron` (e2e en mode factice).

**Spec:** `docs/superpowers/specs/2026-09-27-animations-design.md`

## Global Constraints

- Branche `feat/animations` (existe déjà, spec commitée). Ne jamais indexer ni committer le `.gitignore` racine ni `settings.json` (changements locaux de l'utilisateur) : `git add` uniquement les chemins listés dans chaque tâche.
- Design original : « On reprend la grammaire de l'animation (éclat, anneaux, cadres, bandes d'écriture, rayons, glitch), jamais les dessins, personnages ou logos de l'anime. »
- Écriture des bandes : « *Sapientia · Memoria · Veritas · Lumen · Ratio · Analysis · Scientia · Omnia · Calculus · Harmonia* » ; plaques latérales « 叡智解析演算 / 記憶観測並列 ».
- Couleurs Grand Sage : turquoise `#6ff5e8`, bleu `#6aa8ff`, vert `#6dffa0` ; modification `#ffb45f`. Raphael : or `#ffc94a` / `#fff1c4`, lavande `#c9b2ff`, brun `#6b3a0c` ; modification `#ff8a3d`. Refusé `#ff5a6e`.
- « Au-delà de **60 éléments**, les plus anciens s'estompent puis disparaissent. »
- Profondeur : « 0 dossier → orbite 1, 1 dossier → orbite 2, 2 ou plus → orbite 3 ; fichier hors du projet → orbite 3 ».
- `veille` : « rien n'est dessiné, aucune animation ne tourne ». `confirmation` : « la scène s'assombrit (~35 %) et se fige ». `annonce` : « la scène rétrécit et s'efface (~0,6 s) ».
- Réduire les animations : `prefers-reduced-motion` ou `settings.json` → `app.animations: "reduit"` (défaut `"complet"`) → scène fixe, pas de boucle.
- Le texte (noms de fichiers, requêtes) est dessiné comme texte sur le canvas, jamais interprété comme HTML.
- Commandes de test (depuis `app/`) : `npx vitest run`, `npx tsc --noEmit`, `npm run build && RUN_E2E=1 npx vitest run e2e`.
- Commits terminés par la ligne `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Chemins absolus hors projet, `~/…`, chemins Windows, noms très longs → orbite 3, étiquette raccourcie (≤ 32 caractères, fin conservée), jamais de débordement de texte illisible.
2. Rafale d'événements (centaines de `Read`/`Grep`) → modèle plafonné (60 éléments, 8 effets), pas de ralentissement ni de fuite mémoire (cartes de temps purgées).
3. Canvas indisponible (`getContext` renvoie `null`) → le Sage fonctionne sans scène, sans exception.
4. Changement de taille d'écran / d'écran / de densité de pixels pendant une tâche → la scène se redimensionne et les sprites sont recalculés.
5. Refus d'une action (politique ou « non ») arrivé après l'événement `tool` → l'élément passe en « refusé » même s'il a été relu entre-temps ; un refus sans élément correspondant ne change rien.

---

### Task 1: Cible des outils dans le cerveau

**Files:**
- Modify: `app/brain/events.ts` (événement `tool`)
- Modify: `app/brain/describe.ts` (nouvelle fonction `toolTarget`)
- Modify: `app/brain/task.ts:147-153` (émission de l'événement `tool`)
- Test: `app/brain/tests/describe-confirm.test.ts`, `app/brain/tests/task.test.ts`

**Interfaces:**
- Produces: `toolTarget(tool: string, input: Record<string, unknown>, projectDir: string): string | undefined` ; `BrainEvent` `tool` gagne `target?: string` (chemin relatif au projet pour Read/Write/Edit/MultiEdit/NotebookEdit — absolu s'il est hors du projet —, hôte pour WebFetch, requête ≤ 40 caractères pour WebSearch).

- [ ] **Step 1: Write the failing tests**

Ajouter à la fin de `app/brain/tests/describe-confirm.test.ts` :

```ts
import { toolTarget } from "../describe.js";

describe("toolTarget", () => {
  const P = "/Users/me/projet";
  it.each([
    ["Read", { file_path: `${P}/src/app.ts` }, "src/app.ts"],
    ["Edit", { file_path: `${P}/package.json` }, "package.json"],
    ["Write", { file_path: "/etc/hosts" }, "/etc/hosts"],
    ["MultiEdit", { file_path: `${P}/a/b/c.ts` }, "a/b/c.ts"],
    ["NotebookEdit", { notebook_path: `${P}/n.ipynb` }, "n.ipynb"],
    ["WebFetch", { url: "https://developer.mozilla.org/fr/docs/Web" }, "developer.mozilla.org"],
    ["WebSearch", { query: "  formatDate en TypeScript avec un fuseau horaire et des millisecondes  " }, "formatDate en TypeScript avec un fuseau…"],
  ])("%s → %s", (tool, input, expected) => {
    expect(toolTarget(tool, input as Record<string, unknown>, P)).toBe(expected);
  });
  it.each([["Bash", { command: "ls" }], ["Grep", { pattern: "x" }], ["Read", {}], ["WebFetch", { url: "pas une url" }], ["WebSearch", { query: " " }]])(
    "%s %o has no target", (tool, input) => {
      expect(toolTarget(tool, input as Record<string, unknown>, P)).toBeUndefined();
    });
});
```

Dans `app/brain/tests/task.test.ts`, test « streams mode, tools, then done with the parsed summary », remplacer l'attendu de la ligne Read :

```ts
      { type: "tool", tool: "Read", detail: "Read package.json", file: `${P}/package.json`, target: "package.json" },
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd app && npx vitest run brain/tests/describe-confirm.test.ts brain/tests/task.test.ts`
Expected: FAIL — `toolTarget is not a function` et l'attendu `target` absent.

- [ ] **Step 3: Implement**

`app/brain/events.ts`, remplacer la ligne `tool` :

```ts
  | { type: "tool"; tool: string; detail: string; /** absolute path, for Read */ file?: string;
    /** what the scene shows: project-relative path, web host or search query */ target?: string }
```

`app/brain/describe.ts`, ajouter à la fin :

```ts
/** What the work scene places: a project-relative path, a web host or a short search query. */
export function toolTarget(tool: string, input: Record<string, unknown>, projectDir: string): string | undefined {
  switch (tool) {
    case "Read":
    case "Write":
    case "Edit":
    case "MultiEdit":
      return shortPath(input.file_path, projectDir) || undefined;
    case "NotebookEdit":
      return shortPath(input.notebook_path, projectDir) || undefined;
    case "WebFetch":
      try {
        return new URL(String(input.url ?? "")).host || undefined;
      } catch {
        return undefined;
      }
    case "WebSearch": {
      const q = String(input.query ?? "").replace(/\s+/g, " ").trim();
      return q ? (q.length > 40 ? q.slice(0, 39) + "…" : q) : undefined;
    }
    default:
      return undefined;
  }
}
```

`app/brain/task.ts` : importer `toolTarget` (`import { describeTool, toolTarget } from "./describe.js";`) et remplacer l'émission :

```ts
              const target = toolTarget(block.name, input, o.settings.projectDir);
              emit({ type: "tool", tool: block.name, detail: describeTool(block.name, input, o.settings.projectDir),
                ...(file ? { file } : {}), ...(target ? { target } : {}) });
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd app && npx vitest run brain && npx tsc --noEmit`
Expected: PASS, tsc sans erreur.

- [ ] **Step 5: Commit**

```bash
git add app/brain/events.ts app/brain/describe.ts app/brain/task.ts app/brain/tests/describe-confirm.test.ts app/brain/tests/task.test.ts
git commit -m "feat(brain): tool events carry the target the scene shows

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Modèle de scène pur

**Files:**
- Create: `app/core/scene.ts`
- Test: `app/core/tests/scene.test.ts`

**Interfaces:**
- Consumes: forme `{ tool: string; detail: string; target?: string }` (événement `tool` de la Task 1).
- Produces:
  - `type SceneStatus = "read" | "edit" | "denied"`
  - `interface SceneItem { id: number; kind: "file" | "web"; key: string; label: string; ring: 1 | 2 | 3 | 4; angle: number; status: SceneStatus; detail: string }`
  - `interface SceneEffect { id: number; kind: "wave" | "pulse" | "spark" }`
  - `interface Scene { items: SceneItem[]; effects: SceneEffect[]; seq: number }`
  - `EMPTY_SCENE: Scene`, `MAX_SCENE_ITEMS = 60`, `MAX_SCENE_EFFECTS = 8`
  - `sceneAdd(s: Scene, e: { tool: string; detail: string; target?: string }): Scene`
  - `sceneDeny(s: Scene, detail: string): Scene`
  - `ringOf(path: string): 1 | 2 | 3`, `angleOf(path: string): number` (radians, [0, 2π[), `labelOf(path: string, max?: number): string`, `hash(s: string): number`

- [ ] **Step 1: Write the failing test**

Create `app/core/tests/scene.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { EMPTY_SCENE, MAX_SCENE_EFFECTS, MAX_SCENE_ITEMS, type Scene, angleOf, labelOf, ringOf, sceneAdd, sceneDeny } from "../scene.js";

const add = (s: Scene, tool: string, target?: string, detail = `${tool} ${target ?? ""}`.trim()) => sceneAdd(s, { tool, detail, target });

describe("placement", () => {
  it.each([
    ["package.json", 1], ["src/app.ts", 2], ["src/utils/date.ts", 3], ["a/b/c/d.ts", 3],
    ["/etc/hosts", 3], ["~/notes.md", 3], ["C:\\Users\\x.txt", 3],
  ])("%s is on orbit %i", (path, ring) => {
    expect(ringOf(path)).toBe(ring);
  });

  it("gives a file the same angle every time, and groups a folder in one sector", () => {
    expect(angleOf("src/utils/date.ts")).toBe(angleOf("src/utils/date.ts"));
    const sector = (2 * Math.PI) / 12;
    const a = angleOf("src/utils/date.ts"), b = angleOf("src/utils/log.ts");
    expect(Math.floor(a / sector)).toBe(Math.floor(b / sector));
    for (const p of ["package.json", "src/app.ts", "x/y/z/w.ts"]) {
      expect(angleOf(p)).toBeGreaterThanOrEqual(0);
      expect(angleOf(p)).toBeLessThan(2 * Math.PI);
    }
  });

  it("shortens long labels and keeps their end", () => {
    const long = "src/components/really/deeply/nested/folder/AVeryLongComponentName.tsx";
    const label = labelOf(long);
    expect(label.length).toBe(32);
    expect(label.startsWith("…")).toBe(true);
    expect(label.endsWith("AVeryLongComponentName.tsx")).toBe(true);
    expect(labelOf("src/app.ts")).toBe("src/app.ts");
  });
});

describe("sceneAdd", () => {
  it("a read file becomes a node on its orbit", () => {
    const s = add(EMPTY_SCENE, "Read", "src/app.ts");
    expect(s.items).toEqual([{ id: 1, kind: "file", key: "f:src/app.ts", label: "src/app.ts", ring: 2,
      angle: angleOf("src/app.ts"), status: "read", detail: "Read src/app.ts" }]);
  });

  it("reading then editing the same file keeps one node, now edited, moved to the end", () => {
    let s = add(EMPTY_SCENE, "Read", "a.ts");
    s = add(s, "Read", "b.ts");
    s = add(s, "Edit", "a.ts");
    expect(s.items.map((i) => [i.label, i.status])).toEqual([["b.ts", "read"], ["a.ts", "edit"]]);
    expect(s.items[1].id).toBe(1);
    s = add(s, "Read", "a.ts");
    expect(s.items.at(-1)!.status).toBe("edit"); // a later read does not undo the edit
  });

  it("a new file written directly is created as edited", () => {
    expect(add(EMPTY_SCENE, "Write", "tests/date.test.ts").items[0].status).toBe("edit");
  });

  it("the web is placed beyond the last orbit", () => {
    const s = add(EMPTY_SCENE, "WebFetch", "developer.mozilla.org");
    expect(s.items[0]).toMatchObject({ kind: "web", ring: 4, label: "developer.mozilla.org", key: "w:developer.mozilla.org" });
  });

  it("searches make waves, commands make pulses, other tools sparks", () => {
    let s = add(EMPTY_SCENE, "Grep", undefined, 'Grep "x"');
    s = add(s, "Glob", undefined, "Glob **/*");
    s = add(s, "Bash", undefined, "Bash npm test");
    s = add(s, "TodoWrite", undefined, "TodoWrite");
    s = add(s, "Read", undefined, "Read"); // a file tool without a target
    expect(s.effects.map((e) => e.kind)).toEqual(["wave", "wave", "pulse", "spark", "spark"]);
    expect(s.items).toEqual([]);
    expect(new Set(s.effects.map((e) => e.id)).size).toBe(5);
  });

  it("keeps the 60 most recent items and the 8 most recent effects", () => {
    let s = EMPTY_SCENE;
    for (let i = 0; i < 100; i++) s = add(s, "Read", `f${i}.ts`);
    for (let i = 0; i < 20; i++) s = add(s, "Bash", undefined, `Bash ${i}`);
    expect(s.items).toHaveLength(MAX_SCENE_ITEMS);
    expect(s.items[0].label).toBe("f40.ts");
    expect(s.effects).toHaveLength(MAX_SCENE_EFFECTS);
  });
});

describe("sceneDeny", () => {
  it("marks the node of the refused action", () => {
    let s = add(EMPTY_SCENE, "Read", ".env", "Read .env");
    s = add(s, "Read", "a.ts", "Read a.ts");
    s = sceneDeny(s, "Read .env");
    expect(s.items.map((i) => i.status)).toEqual(["denied", "read"]);
  });

  it("a refusal that matches nothing changes nothing", () => {
    const s = add(EMPTY_SCENE, "Read", "a.ts", "Read a.ts");
    expect(sceneDeny(s, "Bash rm -rf x")).toBe(s);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && npx vitest run core/tests/scene.test.ts`
Expected: FAIL — `Cannot find module '../scene.js'`.

- [ ] **Step 3: Implement**

Create `app/core/scene.ts`:

```ts
/** Pure model of the work scene: what Claude touched, placed by depth and folder (spec §2). */
export type SceneStatus = "read" | "edit" | "denied";

export interface SceneItem {
  id: number;
  kind: "file" | "web";
  key: string;
  label: string;
  /** 1–3: depth of the file; 4: beyond the last orbit (the web). */
  ring: 1 | 2 | 3 | 4;
  /** Radians in [0, 2π[, stable for a given path. */
  angle: number;
  status: SceneStatus;
  /** Panel line of the last event that touched it, used to match refusals. */
  detail: string;
}

export interface SceneEffect {
  id: number;
  kind: "wave" | "pulse" | "spark";
}

export interface Scene {
  items: SceneItem[];
  effects: SceneEffect[];
  seq: number;
}

export const EMPTY_SCENE: Scene = { items: [], effects: [], seq: 0 };
export const MAX_SCENE_ITEMS = 60;
export const MAX_SCENE_EFFECTS = 8;
const SECTORS = 12;

const READ = new Set(["Read"]);
const EDIT = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const SEARCH = new Set(["Grep", "Glob"]);
const WEB = new Set(["WebFetch", "WebSearch"]);

/** FNV-1a, 32 bits: a stable place for a path on every run. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const outside = (path: string) => path.startsWith("/") || path.startsWith("~") || /^[A-Za-z]:[\\/]/.test(path);

export function ringOf(path: string): 1 | 2 | 3 {
  if (outside(path)) return 3;
  const depth = path.split("/").filter(Boolean).length - 1;
  return depth <= 0 ? 1 : depth === 1 ? 2 : 3;
}

/** Sector from the folder (a folder forms a constellation), fine offset from the name. */
export function angleOf(path: string): number {
  const cut = path.lastIndexOf("/");
  const dir = cut < 0 ? "" : path.slice(0, cut);
  const name = path.slice(cut + 1);
  const sector = (2 * Math.PI) / SECTORS;
  return (hash(dir) % SECTORS) * sector + (0.1 + 0.8 * ((hash(name) % 1000) / 1000)) * sector;
}

export function labelOf(path: string, max = 32): string {
  return path.length <= max ? path : `…${path.slice(-(max - 1))}`;
}

function effect(s: Scene, kind: SceneEffect["kind"]): Scene {
  const id = s.seq + 1;
  return { ...s, seq: id, effects: [...s.effects, { id, kind }].slice(-MAX_SCENE_EFFECTS) };
}

export function sceneAdd(s: Scene, e: { tool: string; detail: string; target?: string }): Scene {
  const placed = e.target && (READ.has(e.tool) || EDIT.has(e.tool) || WEB.has(e.tool));
  if (!placed) return effect(s, SEARCH.has(e.tool) ? "wave" : e.tool === "Bash" ? "pulse" : "spark");
  const target = e.target!;
  const web = WEB.has(e.tool);
  const key = `${web ? "w" : "f"}:${target}`;
  const existing = s.items.find((i) => i.key === key);
  const status: SceneStatus = EDIT.has(e.tool) ? "edit" : existing?.status === "edit" ? "edit" : "read";
  const id = existing?.id ?? s.seq + 1;
  const item: SceneItem = existing
    ? { ...existing, status, detail: e.detail }
    : { id, kind: web ? "web" : "file", key, label: labelOf(target), ring: web ? 4 : ringOf(target),
      angle: angleOf(target), status, detail: e.detail };
  const items = [...s.items.filter((i) => i.key !== key), item].slice(-MAX_SCENE_ITEMS);
  return { ...s, items, seq: existing ? s.seq : id };
}

export function sceneDeny(s: Scene, detail: string): Scene {
  for (let k = s.items.length - 1; k >= 0; k--) {
    if (s.items[k].detail === detail && s.items[k].status !== "denied") {
      return { ...s, items: s.items.map((i, n) => (n === k ? { ...i, status: "denied" } : i)) };
    }
  }
  return s;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && npx vitest run core/tests/scene.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/core/scene.ts app/core/tests/scene.test.ts
git commit -m "feat(core): pure model of the work scene

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: La scène dans l'état et la vue

**Files:**
- Modify: `app/core/types.ts` (`SageState`, `View`)
- Modify: `app/core/state.ts` (`INITIAL`, `answer`, `onBrain` cases `tool`/`denied`/`confirmed`, `toView`)
- Test: `app/core/tests/state.test.ts`

**Interfaces:**
- Consumes: `EMPTY_SCENE`, `Scene`, `sceneAdd`, `sceneDeny` (Task 2).
- Produces: `SageState.scene: Scene` ; `View.scene?: Scene` (toujours rempli par `toView`) ; `View.animations?: "complet" | "reduit"` (rempli par l'application Electron, Task 6).

- [ ] **Step 1: Write the failing test**

Ajouter à la fin de `app/core/tests/state.test.ts` :

```ts
describe("work scene", () => {
  it("tool events build the scene, refusals mark it, a new task starts empty", () => {
    let s = working();
    s = run([brain({ type: "tool", tool: "Read", detail: "Read src/app.ts", target: "src/app.ts" }),
      brain({ type: "tool", tool: "Grep", detail: 'Grep "x"' }),
      brain({ type: "tool", tool: "Read", detail: "Read .env", target: ".env" }),
      brain({ type: "denied", tool: "Read", detail: "Read .env", reason: "fichier sensible" })], s).state;
    expect(s.scene.items.map((i) => [i.label, i.status])).toEqual([["src/app.ts", "read"], [".env", "denied"]]);
    expect(s.scene.effects.map((e) => e.kind)).toEqual(["wave"]);
    expect(toView(s, null, true, true).scene).toBe(s.scene);
    const again = run([brain({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 }),
      heard({ wake: true, command: "autre chose" })], s).state;
    expect(again.scene.items).toEqual([]);
  });

  it("a spoken or clicked no marks the refused file", () => {
    let s = working();
    s = run([brain({ type: "tool", tool: "Edit", detail: "Edit a.ts", target: "a.ts" }),
      brain({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "modification de fichier" })], s).state;
    s = run([{ type: "click", id: "c1", ok: false }], s).state;
    expect(s.scene.items[0].status).toBe("denied");
  });

  it("a confirmation refused by the brain (timeout) marks it too", () => {
    let s = working();
    s = run([brain({ type: "tool", tool: "Edit", detail: "Edit a.ts", target: "a.ts" }),
      brain({ type: "confirm", id: "c1", kind: "action", tool: "Edit", detail: "Edit a.ts", reason: "x" }),
      brain({ type: "confirmed", id: "c1", ok: false })], s).state;
    expect(s.scene.items[0].status).toBe("denied");
  });

  it("tool events outside a task do not touch the scene", () => {
    const s = run([brain({ type: "tool", tool: "Read", detail: "Read a.ts", target: "a.ts" })]).state;
    expect(s.scene.items).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && npx vitest run core/tests/state.test.ts`
Expected: FAIL — `Cannot read properties of undefined (reading 'items')`.

- [ ] **Step 3: Implement**

`app/core/types.ts` : ajouter `import type { Scene } from "./scene.js";`, puis dans `SageState` après `tools: ToolLine[];` :

```ts
  /** What the work scene draws (spec animations §2). */
  scene: Scene;
```

et dans `View`, après `continued?: boolean;` :

```ts
  scene?: Scene;
  /** settings.json app.animations; "reduit" draws the scene still. */
  animations?: "complet" | "reduit";
```

`app/core/state.ts` :
- `import { EMPTY_SCENE, sceneAdd, sceneDeny } from "./scene.js";`
- `INITIAL` : ajouter `scene: EMPTY_SCENE,` après `tools: [],`.
- Dans `answer`, après le calcul de `tools` :

```ts
  const scene = ok ? s.scene : sceneDeny(s.scene, current.detail);
```

  et ajouter `scene,` dans l'objet `state` (à côté de `tools,`).
- Dans `onBrain`, case `"tool"`/`"denied"`, remplacer le `return` par :

```ts
      const scene = e.type === "denied" ? sceneDeny(s.scene, e.detail) : sceneAdd(s.scene, e);
      return { state: { ...s, tools, scene }, effects: [] };
```

- Dans le case `"confirmed"`, après `const tools = …` :

```ts
      const scene = e.ok ? s.scene : sceneDeny(s.scene, s.confirms[index].detail);
```

  et `let state: SageState = { ...s, tools, scene, confirms, … }`.
- `toView` : ajouter `scene: s.scene,` dans l'objet retourné.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && npx vitest run && npx tsc --noEmit`
Expected: toute la suite PASS, tsc sans erreur.

- [ ] **Step 5: Commit**

```bash
git add app/core/types.ts app/core/state.ts app/core/tests/state.test.ts
git commit -m "feat(core): the scene follows the task in the state and the view

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Géométrie et thèmes de la scène

**Files:**
- Create: `app/ui/scene/geometry.ts`, `app/ui/scene/themes.ts`
- Test: `app/ui/tests/scene-geometry.test.ts`

**Interfaces:**
- Consumes: `SceneItem` (Task 2).
- Produces:
  - `type Theme = "sage" | "raphael"`
  - `interface Layout { w: number; h: number; cx: number; cy: number; s: number }`, `layout(w: number, h: number): Layout` (centre à 40 % de la largeur, `s` = unités de 1/1000 de scène en pixels)
  - `RADII: Record<Theme, [number, number, number, number]>`, `TILT: Record<Theme, [number, number, number, number]>`
  - `itemPosition(item: Pick<SceneItem, "ring" | "angle">, L: Layout, theme: Theme): { x: number; y: number }`
  - `fadeOf(index: number, count: number): number` (1 pour les 50 plus récents, puis décroît jusqu'à 0,15)
  - `mulberry32(seed: number): () => number` (aléatoire déterministe)
  - `interface Palette {…}` et `PALETTES: Record<Theme, Palette>`

- [ ] **Step 1: Write the failing test**

Create `app/ui/tests/scene-geometry.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { RADII, TILT, fadeOf, itemPosition, layout, mulberry32 } from "../scene/geometry.js";
import { PALETTES } from "../scene/themes.js";

describe("scene geometry", () => {
  it("centres the scene at 40 % of the width, scaled on the height", () => {
    const L = layout(2000, 1000);
    expect(L).toEqual({ w: 2000, h: 1000, cx: 800, cy: 500, s: 1 });
    expect(layout(1000, 1000).s).toBeCloseTo(0.62);
  });

  it("places items on the orbit of their ring, tilted for the Great Sage", () => {
    const L = layout(2000, 1000);
    expect(itemPosition({ ring: 1, angle: 0 }, L, "raphael")).toEqual({ x: 800 + RADII.raphael[0], y: 500 });
    const p = itemPosition({ ring: 3, angle: Math.PI / 2 }, L, "sage");
    expect(p.x).toBeCloseTo(800);
    expect(p.y).toBeCloseTo(500 + RADII.sage[2] * TILT.sage[2]);
    expect(RADII.sage[3]).toBeGreaterThan(RADII.sage[2]);
    expect(RADII.raphael[3]).toBeGreaterThan(RADII.raphael[2]);
  });

  it("fades only the oldest items of a crowded scene", () => {
    expect(fadeOf(0, 10)).toBe(1);
    expect(fadeOf(59, 60)).toBe(1);
    expect(fadeOf(0, 60)).toBeLessThan(0.3);
    expect(fadeOf(0, 60)).toBeGreaterThanOrEqual(0.15);
  });

  it("draws the same random layout every time", () => {
    const a = mulberry32(7), b = mulberry32(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("keeps the approved colours", () => {
    expect(PALETTES.sage.rings).toEqual(["#6ff5e8", "#6aa8ff"]);
    expect(PALETTES.sage.frame).toBe("#6dffa0");
    expect(PALETTES.sage.edit).toBe("#ffb45f");
    expect(PALETTES.raphael.frame).toBe("#ffc94a");
    expect(PALETTES.raphael.edit).toBe("#ff8a3d");
    expect(PALETTES.raphael.denied).toBe("#ff5a6e");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && npx vitest run ui/tests/scene-geometry.test.ts`
Expected: FAIL — module introuvable.

- [ ] **Step 3: Implement**

Create `app/ui/scene/geometry.ts`:

```ts
import type { SceneItem } from "../../core/scene.js";

export type Theme = "sage" | "raphael";

/** Scene coordinates are thousandths: `s` converts them to pixels, the centre sits left of the panel. */
export interface Layout { w: number; h: number; cx: number; cy: number; s: number }

export function layout(w: number, h: number): Layout {
  return { w, h, cx: w * 0.4, cy: h * 0.5, s: Math.min(h, w * 0.62) / 1000 };
}

/** Orbits 1–3 (depth) and 4 (beyond: the web), in scene units. */
export const RADII: Record<Theme, [number, number, number, number]> = { sage: [175, 250, 340, 430], raphael: [175, 245, 330, 480] };
/** Vertical squash of each orbit: tilted orbits for the Great Sage, flat circles for Raphael. */
export const TILT: Record<Theme, [number, number, number, number]> = { sage: [0.9, 0.62, 0.42, 0.42], raphael: [1, 1, 1, 1] };

export function itemPosition(item: Pick<SceneItem, "ring" | "angle">, L: Layout, theme: Theme): { x: number; y: number } {
  const r = RADII[theme][item.ring - 1] * L.s;
  return { x: L.cx + Math.cos(item.angle) * r, y: L.cy + Math.sin(item.angle) * r * TILT[theme][item.ring - 1] };
}

/** The 50 most recent items are fully lit; older ones fade before they leave the scene. */
export function fadeOf(index: number, count: number): number {
  const age = count - 1 - index;
  return age < 50 ? 1 : Math.max(0.15, 1 - (age - 49) / 12);
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
```

Create `app/ui/scene/themes.ts`:

```ts
import type { Theme } from "./geometry.js";

export interface Palette {
  /** Translucent veil over the desktop, then coloured clouds [colour, x, y, radius] (fractions of the screen). */
  veil: string;
  clouds: Array<[string, number, number, number]>;
  rays: string[];
  /** Great Sage: gyroscope rings; Raphael: band colours (gold, lavender). */
  rings: string[];
  /** Great Sage: hexagon; Raphael: diamond. */
  frame: string;
  deep: string;
  tiles: string[];
  core: [string, string, string, string];
  node: string;
  edit: string;
  denied: string;
  label: string;
  labelStroke: string;
  wave: string;
  feather: string;
}

export const PALETTES: Record<Theme, Palette> = {
  sage: {
    veil: "rgba(2, 8, 14, 0.82)",
    clouds: [["rgba(50, 200, 110, 0.55)", 0.3, 0.6, 0.36], ["rgba(40, 110, 255, 0.45)", 0.56, 0.38, 0.32], ["rgba(40, 220, 210, 0.4)", 0.44, 0.48, 0.28]],
    rays: ["#ffffff", "#ffffff", "#6ff5e8", "#6aa8ff", "#6dffa0"],
    rings: ["#6ff5e8", "#6aa8ff"],
    frame: "#6dffa0",
    deep: "#0c4a4a",
    tiles: ["#6ff5e8", "#6aa8ff", "#6dffa0"],
    core: ["#ffffff", "#e8fffb", "rgba(111, 245, 232, 0.75)", "rgba(63, 216, 138, 0)"],
    node: "#eafffb",
    edit: "#ffb45f",
    denied: "#ff5a6e",
    label: "#ffffff",
    labelStroke: "#02101a",
    wave: "#9fd8ff",
    feather: "#b8ffd9",
  },
  raphael: {
    veil: "rgba(8, 4, 1, 0.84)",
    clouds: [["rgba(150, 90, 15, 0.55)", 0.4, 0.5, 0.42], ["rgba(90, 50, 8, 0.5)", 0.25, 0.7, 0.3]],
    rays: ["#fff1c4", "#ffc94a", "#ffd98a"],
    rings: ["#ffc94a", "#c9b2ff"],
    frame: "#ffc94a",
    deep: "#6b3a0c",
    tiles: ["#ffc94a"],
    core: ["#ffffff", "#fff4c9", "rgba(255, 181, 46, 0.8)", "rgba(184, 106, 8, 0)"],
    node: "#fff1c4",
    edit: "#ff8a3d",
    denied: "#ff5a6e",
    label: "#fff1c4",
    labelStroke: "#1a0c02",
    wave: "#fff2c4",
    feather: "#c9b2ff",
  },
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && npx vitest run ui/tests/scene-geometry.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/ui/scene/geometry.ts app/ui/scene/themes.ts app/ui/tests/scene-geometry.test.ts
git commit -m "feat(ui): scene geometry and the approved palettes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Dessin Canvas de la scène

**Files:**
- Create: `app/ui/scene/draw.ts`
- Test: `app/ui/tests/scene-draw.test.ts`

**Interfaces:**
- Consumes: `layout`, `itemPosition`, `fadeOf`, `mulberry32`, `RADII`, `TILT`, `Theme` (Task 4) ; `PALETTES` (Task 4) ; `Scene` (Task 2).
- Produces:
  - `interface Frame { t: number; theme: Theme; scene: Scene; alpha: number; scale: number; effectStart: ReadonlyMap<number, number> }` (`t` en secondes ; `alpha` 0 = rien à dessiner)
  - `interface Surface { canvas: { width: number; height: number }; ctx: CanvasRenderingContext2D }`
  - `type MakeSurface = (w: number, h: number) => Surface | null`, `browserSurface: MakeSurface`
  - `interface Drawer { resize(w: number, h: number, dpr: number): void; draw(f: Frame): void }`
  - `class CanvasDrawer implements Drawer { constructor(target: Surface, make?: MakeSurface) }`
  - `BAND_WORDS: string`, `PLATES: [string, string]`

- [ ] **Step 1: Write the failing test**

Create `app/ui/tests/scene-draw.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { EMPTY_SCENE, sceneAdd } from "../../core/scene.js";
import { BAND_WORDS, CanvasDrawer, PLATES, type Surface } from "../scene/draw.js";

/** Records every canvas call; any method exists and gradients accept colour stops. */
function fakeSurface(log: string[][] = []): Surface {
  const gradient = { addColorStop: () => {} };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      if (prop === "measureText") return (t: string) => ({ width: t.length * 10 });
      if (prop.startsWith("create")) return () => gradient;
      return (...args: unknown[]) => { log.push([prop, ...args.map(String)]); };
    },
    set(target, prop: string, value) { target[prop] = value; return true; },
  });
  return { canvas: { width: 0, height: 0 }, ctx: ctx as unknown as CanvasRenderingContext2D };
}

const frame = (over: object = {}) => ({ t: 1, theme: "sage" as const, scene: EMPTY_SCENE, alpha: 1, scale: 1, effectStart: new Map(), ...over });

describe("CanvasDrawer", () => {
  it("sizes the canvas for the pixel density", () => {
    const target = fakeSurface();
    new CanvasDrawer(target, () => fakeSurface()).resize(1440, 900, 2);
    expect(target.canvas).toEqual({ width: 2880, height: 1800 });
  });

  it("an invisible frame only clears the canvas", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => fakeSurface());
    d.resize(800, 600, 1);
    d.draw(frame({ alpha: 0 }));
    expect(log.map((l) => l[0])).toEqual(["setTransform", "clearRect"]);
  });

  it("draws both themes, with file names as plain text, without throwing", () => {
    for (const theme of ["sage", "raphael"] as const) {
      const log: string[][] = [];
      const d = new CanvasDrawer(fakeSurface(log), () => fakeSurface());
      d.resize(1440, 900, 2);
      let scene = sceneAdd(EMPTY_SCENE, { tool: "Read", detail: "Read <b>x</b>.ts", target: "<b>x</b>.ts" });
      scene = sceneAdd(scene, { tool: "WebFetch", detail: "WebFetch a.org", target: "a.org" });
      scene = sceneAdd(scene, { tool: "Bash", detail: "Bash ls" });
      d.draw(frame({ theme, scene, effectStart: new Map([[3, 0.8]]) }));
      expect(log.some((l) => l[0] === "fillText" && l[1] === "<b>x</b>.ts")).toBe(true);
      expect(log.some((l) => l[0] === "fillText" && l[1] === "a.org")).toBe(true);
    }
  });

  it("works without off-screen canvases (no sprites), still drawing the nodes", () => {
    const log: string[][] = [];
    const d = new CanvasDrawer(fakeSurface(log), () => null);
    d.resize(800, 600, 1);
    d.draw(frame({ scene: sceneAdd(EMPTY_SCENE, { tool: "Read", detail: "Read a.ts", target: "a.ts" }) }));
    expect(log.some((l) => l[0] === "fillText" && l[1] === "a.ts")).toBe(true);
  });

  it("uses our own words and plates", () => {
    expect(BAND_WORDS).toContain("Sapientia · Memoria · Veritas · Lumen");
    expect(PLATES).toEqual(["叡智解析演算", "記憶観測並列"]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && npx vitest run ui/tests/scene-draw.test.ts`
Expected: FAIL — module introuvable.

- [ ] **Step 3: Implement**

Create `app/ui/scene/draw.ts`:

```ts
import type { Scene, SceneItem } from "../../core/scene.js";
import { type Layout, RADII, TILT, type Theme, fadeOf, itemPosition, layout, mulberry32 } from "./geometry.js";
import { PALETTES, type Palette } from "./themes.js";

export interface Frame {
  /** Seconds since the engine started (frozen during a confirmation). */
  t: number;
  theme: Theme;
  scene: Scene;
  /** 0 = nothing to draw; 0.35 during a confirmation; 1 → 0 while the announcement takes over. */
  alpha: number;
  scale: number;
  /** Effect id → time (s) it appeared. */
  effectStart: ReadonlyMap<number, number>;
}

export interface Surface { canvas: { width: number; height: number }; ctx: CanvasRenderingContext2D }
export type MakeSurface = (w: number, h: number) => Surface | null;
export interface Drawer { resize(w: number, h: number, dpr: number): void; draw(f: Frame): void }

export const BAND_WORDS = "Sapientia · Memoria · Veritas · Lumen · Ratio · Analysis · Scientia · Omnia · Calculus · Harmonia · ";
export const PLATES: [string, string] = ["叡智解析演算", "記憶観測並列"];
const LABEL_SECONDS = 3;
const TAU = Math.PI * 2;

export const browserSurface: MakeSurface = (w, h) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext("2d");
  return ctx ? { canvas, ctx } : null;
};

interface Ray { a: number; r1: number; r2: number; w: number; color: string; alpha: number; group: number }
interface Tile { orbit: number; a: number; w: number; h: number; tilt: number; fill: boolean; color: string }
interface Feather { a: number; dur: number; delay: number; rx: number; ry: number }
interface Sprites { theme: Theme; veil: Surface | null; core: Surface | null; bands: Array<Surface | null> }

function poly(n: number, r: number, rot: number, sy = 1): Array<[number, number]> {
  return Array.from({ length: n }, (_, k) => [Math.cos(rot + (k * TAU) / n) * r, Math.sin(rot + (k * TAU) / n) * r * sy]);
}

/** Canvas 2D drawing of the work scene. Blurred and textual parts are rendered once per theme and size. */
export class CanvasDrawer implements Drawer {
  private L: Layout = layout(1, 1);
  private dpr = 1;
  private sprites: Sprites | null = null;
  private readonly rays: Ray[];
  private readonly tiles: Tile[];
  private readonly feathers: Feather[];
  /** Item id + status → time it lit up, so its label shows for a few seconds. */
  private readonly lit = new Map<string, number>();

  constructor(private readonly target: Surface, private readonly make: MakeSurface = browserSurface) {
    const rnd = mulberry32(20260927);
    this.rays = Array.from({ length: 110 }, (_, i) => ({
      a: rnd() * TAU, r1: 60 + rnd() * 160, r2: 420 + rnd() * 530, w: 0.5 + rnd() * 2.7, color: "", alpha: 0.3 + rnd() * 0.7, group: i % 2,
    }));
    this.tiles = [[22, 340, 0.42], [16, 250, 0.62], [12, 175, 0.9]].flatMap(([n, , tilt], orbit) =>
      Array.from({ length: n }, (_, k) => {
        const w = 14 + rnd() * 20;
        return { orbit, a: (k / n) * TAU + (rnd() - 0.5) * 0.2, w, h: w * (0.45 + rnd() * 0.3), tilt, fill: rnd() > 0.35, color: "" };
      }));
    this.feathers = Array.from({ length: 22 }, () => ({ a: rnd() * TAU, dur: 5 + rnd() * 4, delay: rnd() * 6, rx: 10 + rnd() * 12, ry: 2 + rnd() * 2 }));
  }

  resize(w: number, h: number, dpr: number): void {
    this.target.canvas.width = Math.round(w * dpr);
    this.target.canvas.height = Math.round(h * dpr);
    this.dpr = dpr;
    this.L = layout(w, h);
    this.sprites = null; // recomputed for the new size
  }

  draw(f: Frame): void {
    const { ctx } = this.target;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.L.w, this.L.h);
    if (f.alpha <= 0) return;
    const P = PALETTES[f.theme];
    const sp = this.ensure(f.theme, P);
    const { cx, cy } = this.L;
    ctx.save();
    ctx.globalAlpha = f.alpha;
    if (sp.veil) ctx.drawImage(sp.veil.canvas as CanvasImageSource, 0, 0, this.L.w, this.L.h);
    else { ctx.fillStyle = P.veil; ctx.fillRect(0, 0, this.L.w, this.L.h); }
    ctx.translate(cx, cy);
    ctx.scale(f.scale, f.scale);
    ctx.translate(-cx, -cy);
    this.drawRays(ctx, f.t, P);
    if (f.theme === "sage") this.drawSage(ctx, f.t, P, sp);
    else this.drawRaphael(ctx, f.t, P, sp);
    this.drawEffects(ctx, f, P);
    this.drawItems(ctx, f, P);
    ctx.restore();
  }

  // ---- sprites (drawn once per theme and size) ----

  private ensure(theme: Theme, P: Palette): Sprites {
    if (this.sprites?.theme === theme) return this.sprites;
    const { w, h, s } = this.L;
    const veil = this.make(w, h);
    if (veil) {
      const c = veil.ctx;
      c.fillStyle = P.veil;
      c.fillRect(0, 0, w, h);
      for (const [color, x, y, r] of P.clouds) {
        const g = c.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * Math.max(w, h));
        g.addColorStop(0, color);
        g.addColorStop(1, "rgba(0, 0, 0, 0)");
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
      }
    }
    const coreR = 210 * s;
    const core = this.make(coreR * 2, coreR * 2);
    if (core) {
      const g = core.ctx.createRadialGradient(coreR, coreR, 0, coreR, coreR, coreR);
      g.addColorStop(0, P.core[0]);
      g.addColorStop(0.35, P.core[1]);
      g.addColorStop(0.62, P.core[2]);
      g.addColorStop(1, P.core[3]);
      core.ctx.fillStyle = g;
      core.ctx.fillRect(0, 0, coreR * 2, coreR * 2);
    }
    const bands = theme === "raphael"
      ? [[455, 46, P.rings[0], 0.75], [395, 34, P.rings[1], 0.45], [330, 22, P.rings[0], 0.6]].map(([r, size, color, alpha]) =>
        this.band(Number(r) * s, Number(size) * s, String(color), Number(alpha)))
      : [];
    this.sprites = { theme, veil, core, bands };
    return this.sprites;
  }

  /** A ring of calligraphy (our own Latin words), outlined with a soft glow. */
  private band(r: number, size: number, color: string, alpha: number): Surface | null {
    const half = r + size * 1.5;
    const sf = this.make(half * 2, half * 2);
    if (!sf) return null;
    const c = sf.ctx;
    c.translate(half, half);
    c.font = `${size}px Zapfino, "Snell Roundhand", "Apple Chancery", cursive`;
    c.strokeStyle = color;
    c.globalAlpha = alpha;
    c.lineWidth = Math.max(1, size / 30);
    c.shadowColor = color;
    c.shadowBlur = size / 6;
    let a = 0;
    for (let guard = 0; a < TAU && guard < 2000; guard++) {
      const ch = BAND_WORDS[guard % BAND_WORDS.length];
      const cw = c.measureText(ch).width;
      c.save();
      c.rotate(a + cw / (2 * r));
      c.strokeText(ch, -cw / 2, -r);
      c.restore();
      a += cw / r;
    }
    return sf;
  }

  // ---- live layers ----

  private drawRays(ctx: CanvasRenderingContext2D, t: number, P: Palette): void {
    const { cx, cy, s } = this.L;
    ctx.save();
    ctx.lineCap = "round";
    this.rays.forEach((ray, i) => {
      const speed = ray.group ? -TAU / 180 : TAU / 120;
      const a = ray.a + t * speed;
      const flick = 0.7 + 0.3 * Math.sin(t * (ray.group ? 2.2 : 3.1) + i);
      ctx.strokeStyle = P.rays[i % P.rays.length];
      ctx.lineWidth = ray.w * s;
      const alpha = ray.alpha * flick * 0.55;
      ctx.save();
      ctx.globalAlpha = ctx.globalAlpha * alpha;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * ray.r1 * s, cy + Math.sin(a) * ray.r1 * s);
      ctx.lineTo(cx + Math.cos(a) * ray.r2 * s, cy + Math.sin(a) * ray.r2 * s);
      ctx.stroke();
      ctx.restore();
    });
    ctx.restore();
  }

  private glowStroke(ctx: CanvasRenderingContext2D, color: string, width: number, path: () => void): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha *= 0.25;
    ctx.lineWidth = width * 2.2;
    ctx.beginPath(); path(); ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath(); path(); ctx.stroke();
    ctx.restore();
  }

  private drawCore(ctx: CanvasRenderingContext2D, t: number, sp: Sprites, P: Palette): void {
    const { cx, cy, s } = this.L;
    const pulse = 1 + 0.08 * Math.sin((t * TAU) / 2.6);
    const r = 210 * s * pulse;
    if (sp.core) ctx.drawImage(sp.core.canvas as CanvasImageSource, cx - r, cy - r, r * 2, r * 2);
    else { ctx.fillStyle = P.core[1]; ctx.beginPath(); ctx.arc(cx, cy, 60 * s, 0, TAU); ctx.fill(); }
  }

  private drawSage(ctx: CanvasRenderingContext2D, t: number, P: Palette, sp: Sprites): void {
    const { cx, cy, s } = this.L;
    // holographic tiles on three tilted orbits
    const radii = [340, 250, 175], speeds = [TAU / 70, -TAU / 55, TAU / 45];
    this.tiles.forEach((tile, i) => {
      const a = tile.a + t * speeds[tile.orbit];
      const x = cx + Math.cos(a) * radii[tile.orbit] * s, y = cy + Math.sin(a) * radii[tile.orbit] * s * tile.tilt;
      const color = P.tiles[i % P.tiles.length];
      ctx.save();
      ctx.globalAlpha *= 0.8;
      if (tile.fill) { ctx.fillStyle = color; ctx.fillRect(x - (tile.w * s) / 2, y - (tile.h * s) / 2, tile.w * s, tile.h * s); }
      else { ctx.strokeStyle = color; ctx.lineWidth = 1.4 * s; ctx.strokeRect(x - (tile.w * s) / 2, y - (tile.h * s) / 2, tile.w * s, tile.h * s); }
      ctx.restore();
    });
    // hexagonal frame (green)
    const hex = poly(6, 150 * s, Math.PI / 6 - Math.PI / 12, 190 / 150);
    this.glowStroke(ctx, P.frame, 10 * s, () => hex.forEach(([x, y], k) => (k ? ctx.lineTo(cx + x, cy + y) : ctx.moveTo(cx + x, cy + y))));
    // gyroscope rings (turquoise, blue) that flatten and rise as if turning in 3D, with red / cyan fringes
    const ring = (rx: number, rot: number, period: number, min: number, width: number, color: string) => {
      const ry = rx * (min + (1 - min) * (0.5 + 0.5 * Math.cos((t * TAU) / period)));
      const path = (dx: number) => () => ctx.ellipse(cx + dx, cy, rx, ry, rot, 0, TAU);
      ctx.save(); ctx.globalAlpha *= 0.35; ctx.lineWidth = width;
      ctx.strokeStyle = "#ff4d6d"; ctx.beginPath(); path(-3 * s)(); ctx.stroke();
      ctx.strokeStyle = "#4dd8ff"; ctx.beginPath(); path(3 * s)(); ctx.stroke();
      ctx.restore();
      this.glowStroke(ctx, color, width, path(0));
    };
    ring(250 * s, (-20 * Math.PI) / 180, 9, 0.36, 26 * s, P.rings[0]);
    ring(205 * s, (40 * Math.PI) / 180, 12, 0.29, 14 * s, P.rings[1]);
    this.drawCore(ctx, t, sp, P);
  }

  private drawRaphael(ctx: CanvasRenderingContext2D, t: number, P: Palette, sp: Sprites): void {
    const { cx, cy, s } = this.L;
    // calligraphy bands turning in opposite directions
    const turns = [TAU / 140, -TAU / 110, TAU / 80];
    sp.bands.forEach((band, i) => {
      if (!band) return;
      const half = band.canvas.width / 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * turns[i]);
      ctx.drawImage(band.canvas as CanvasImageSource, -half, -half);
      ctx.restore();
    });
    ctx.save(); ctx.strokeStyle = P.frame; ctx.globalAlpha *= 0.5; ctx.lineWidth = 2 * s;
    ctx.beginPath(); ctx.arc(cx, cy, 455 * s, 0, TAU); ctx.stroke(); ctx.restore();
    // upright golden diamond, double frame, breathing
    const breathe = 1 + 0.015 * Math.sin((t * TAU) / 4);
    const diamond = (r: number) => () => poly(4, r * s * breathe, -Math.PI / 2).forEach(([x, y], k) =>
      (k ? ctx.lineTo(cx + x, cy + y) : ctx.moveTo(cx + x, cy + y)));
    ctx.save(); ctx.strokeStyle = P.deep; ctx.lineWidth = 30 * s; ctx.beginPath(); diamond(330)(); ctx.closePath(); ctx.stroke(); ctx.restore();
    this.glowStroke(ctx, P.frame, 3 * s, () => { diamond(330)(); ctx.closePath(); });
    ctx.save(); ctx.strokeStyle = P.frame; ctx.globalAlpha *= 0.85; ctx.lineWidth = 2 * s; ctx.beginPath(); diamond(272)(); ctx.closePath(); ctx.stroke(); ctx.restore();
    // side plates with vertical characters
    PLATES.forEach((text, i) => {
      const x = cx + (i ? 1 : -1) * 333 * s * breathe;
      ctx.save();
      ctx.fillStyle = P.deep; ctx.strokeStyle = P.frame; ctx.lineWidth = 1.2 * s;
      ctx.fillRect(x - 17 * s, cy - 60 * s, 34 * s, 120 * s); ctx.strokeRect(x - 17 * s, cy - 60 * s, 34 * s, 120 * s);
      ctx.fillStyle = P.frame; ctx.font = `${13 * s}px "Hiragino Mincho ProN", serif`; ctx.textAlign = "center";
      [...text].forEach((ch, k) => ctx.fillText(ch, x, cy - 42 * s + k * 17 * s));
      ctx.restore();
    });
    // dotted depth circles
    ctx.save(); ctx.strokeStyle = P.frame; ctx.globalAlpha *= 0.33; ctx.setLineDash([3 * s, 6 * s]); ctx.lineWidth = 1 * s;
    for (const r of [175, 245]) { ctx.beginPath(); ctx.arc(cx, cy, r * s, 0, TAU); ctx.stroke(); }
    ctx.restore();
    // lavender light feathers flying outward
    for (const f of this.feathers) {
      const p = ((t + f.delay) % f.dur) / f.dur;
      const r = (120 + 580 * p) * s;
      ctx.save();
      ctx.globalAlpha *= p < 0.1 ? p * 8.5 : 0.85 * (1 - p);
      ctx.fillStyle = P.feather;
      ctx.translate(cx + Math.cos(f.a) * r, cy + Math.sin(f.a) * r);
      ctx.rotate(f.a + p * 0.7);
      ctx.beginPath(); ctx.ellipse(0, 0, f.rx * s, f.ry * s, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    // white-gold burst and the incandescent 12-sided ring
    this.drawCore(ctx, t, sp, P);
    const dodeca = poly(12, 100 * s, Math.PI / 12);
    this.glowStroke(ctx, "#fff6d6", 11 * s, () => { dodeca.forEach(([x, y], k) => (k ? ctx.lineTo(cx + x, cy + y) : ctx.moveTo(cx + x, cy + y))); ctx.closePath(); });
  }

  private drawEffects(ctx: CanvasRenderingContext2D, f: Frame, P: Palette): void {
    const { cx, cy, s } = this.L;
    const outer = RADII[f.theme][2] * s;
    for (const e of f.scene.effects) {
      const start = f.effectStart.get(e.id);
      if (start === undefined) continue;
      const age = f.t - start;
      ctx.save();
      if (e.kind === "wave" && age >= 0 && age < 1.2) {
        const p = age / 1.2;
        ctx.globalAlpha *= 1 - p; ctx.strokeStyle = P.wave; ctx.lineWidth = 3 * s;
        ctx.beginPath(); ctx.ellipse(cx, cy, (0.15 + 0.95 * p) * outer, (0.15 + 0.95 * p) * outer * TILT[f.theme][2], 0, 0, TAU); ctx.stroke();
      } else if (e.kind === "pulse" && age >= 0 && age < 0.8) {
        const p = age / 0.8;
        ctx.globalAlpha *= 1 - p; ctx.strokeStyle = P.edit; ctx.lineWidth = 8 * s;
        ctx.beginPath(); ctx.arc(cx, cy, (0.9 + 0.6 * p) * 110 * s, 0, TAU); ctx.stroke();
      } else if (e.kind === "spark" && age >= 0 && age < 0.6) {
        const a = (e.id * 2.39996) % TAU, r = 120 * s;
        ctx.globalAlpha *= 1 - age / 0.6; ctx.fillStyle = P.node;
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 4 * s, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawItems(ctx: CanvasRenderingContext2D, f: Frame, P: Palette): void {
    const { cx, cy, s } = this.L;
    const seen = new Set<string>();
    f.scene.items.forEach((item, i) => {
      const key = `${item.id}:${item.status}`;
      seen.add(key);
      if (!this.lit.has(key)) this.lit.set(key, f.t);
      const { x, y } = itemPosition(item, this.L, f.theme);
      const color = item.status === "edit" ? P.edit : item.status === "denied" ? P.denied : P.node;
      ctx.save();
      ctx.globalAlpha *= fadeOf(i, f.scene.items.length);
      ctx.strokeStyle = P.node; ctx.globalAlpha *= 0.9; ctx.lineWidth = 1.3 * s;
      if (item.kind === "web") ctx.setLineDash([4 * s, 5 * s]);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke();
      ctx.setLineDash([]);
      this.drawNode(ctx, item, x, y, color, f.theme, s);
      if (f.t - this.lit.get(key)! < LABEL_SECONDS) {
        ctx.font = `${15 * s}px Menlo, monospace`;
        ctx.lineWidth = 4 * s; ctx.strokeStyle = P.labelStroke; ctx.fillStyle = P.label;
        ctx.strokeText(item.label, x + 16 * s, y + 5 * s);
        ctx.fillText(item.label, x + 16 * s, y + 5 * s); // canvas text: never interpreted as HTML
      }
      ctx.restore();
    });
    for (const key of this.lit.keys()) if (!seen.has(key)) this.lit.delete(key); // no growth over a long session
  }

  private drawNode(ctx: CanvasRenderingContext2D, item: SceneItem, x: number, y: number, color: string, theme: Theme, s: number): void {
    ctx.fillStyle = color; ctx.strokeStyle = color;
    if (item.kind === "web") {
      ctx.lineWidth = 2 * s; ctx.beginPath(); ctx.arc(x, y, 8 * s, 0, TAU); ctx.stroke();
    } else if (theme === "sage") {
      ctx.save(); ctx.globalAlpha *= 0.35; ctx.fillRect(x - 26 * s, y - 17 * s, 52 * s, 34 * s); ctx.restore();
      ctx.fillRect(x - 22 * s, y - 14 * s, 44 * s, 28 * s);
    } else {
      ctx.save(); ctx.globalAlpha *= 0.35; ctx.beginPath(); ctx.arc(x, y, 12 * s, 0, TAU); ctx.fill(); ctx.restore();
      ctx.beginPath(); ctx.arc(x, y, 7 * s, 0, TAU); ctx.fill();
    }
    if (item.status === "denied") {
      ctx.strokeStyle = "#ff5a6e"; ctx.lineWidth = 2.2 * s;
      ctx.beginPath(); ctx.moveTo(x - 9 * s, y - 9 * s); ctx.lineTo(x + 9 * s, y + 9 * s);
      ctx.moveTo(x + 9 * s, y - 9 * s); ctx.lineTo(x - 9 * s, y + 9 * s); ctx.stroke();
    }
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && npx vitest run ui/tests/scene-draw.test.ts && npx tsc --noEmit`
Expected: PASS. (Le rendu visuel est contrôlé à la Task 8 par captures.)

- [ ] **Step 5: Commit**

```bash
git add app/ui/scene/draw.ts app/ui/tests/scene-draw.test.ts
git commit -m "feat(ui): canvas drawing of the Great Sage and Raphael scenes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Boucle d'animation, intégration à l'écran et réglage `animations`

**Files:**
- Create: `app/ui/scene/engine.ts`
- Modify: `app/ui/index.html` (canvas `#scene`), `app/ui/sage.css` (scène, étape masquée pendant le travail), `app/ui/main.ts` (montage, redimensionnement)
- Modify: `app/core/appSettings.ts` (`animations`), `app/electron/main.ts` (injecte `animations` dans la vue)
- Test: `app/ui/tests/scene-engine.test.ts`, `app/core/tests/lines-settings.test.ts`

**Interfaces:**
- Consumes: `Drawer`, `Frame`, `CanvasDrawer`, `browserSurface` (Task 5) ; `Theme` (Task 4) ; `Scene`, `EMPTY_SCENE` (Task 2) ; `View.scene`, `View.animations` (Task 3) ; `Phase` (`app/core/types.ts`).
- Produces:
  - `interface SceneView { phase: Phase; theme: Theme; scene: Scene; reduced: boolean }`
  - `class SceneEngine { constructor(deps: EngineDeps); update(v: SceneView): void; resize(w: number, h: number, dpr: number): void; get running(): boolean }`
  - `interface EngineDeps { drawer: Drawer; root: { dataset: Record<string, string | undefined> }; raf?: (cb: () => void) => number; caf?: (id: number) => void; now?: () => number }`
  - `FADE_MS = 600`, `CONFIRM_ALPHA = 0.35`
  - `sceneViewOf(view: View, prefersReduced: boolean): SceneView`
  - `mountScene(canvas: HTMLCanvasElement, root: HTMLElement): SceneEngine | null`
  - `AppSettings.animations: "complet" | "reduit"` (défaut `"complet"`)

- [ ] **Step 1: Write the failing tests**

Create `app/ui/tests/scene-engine.test.ts`:

```ts
// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { EMPTY_SCENE, sceneAdd } from "../../core/scene.js";
import type { View } from "../../core/types.js";
import type { Frame } from "../scene/draw.js";
import { CONFIRM_ALPHA, FADE_MS, SceneEngine, mountScene, sceneViewOf } from "../scene/engine.js";

function setup() {
  const frames: Frame[] = [];
  let clock = 0;
  let queued: Array<() => void> = [];
  const root = { dataset: {} as Record<string, string | undefined> };
  const engine = new SceneEngine({
    drawer: { resize: () => {}, draw: (f) => frames.push({ ...f, effectStart: new Map(f.effectStart) }) },
    root, now: () => clock,
    raf: (cb) => { queued.push(cb); return queued.length; },
    caf: () => { queued = []; },
  });
  const step = (ms = 16) => { clock += ms; const q = queued; queued = []; q.forEach((cb) => cb()); };
  return { engine, frames, root, step, pending: () => queued.length };
}

const v = (phase: View["phase"], extra: object = {}) => ({ phase, theme: "sage" as const, scene: EMPTY_SCENE, reduced: false, ...extra });

describe("SceneEngine", () => {
  it("animates only while the Sage works, and stops at rest", () => {
    const t = setup();
    t.engine.update(v("veille"));
    expect(t.pending()).toBe(0);
    expect(t.root.dataset.anim).toBe("off");
    t.engine.update(v("travail"));
    expect(t.engine.running).toBe(true);
    expect(t.root.dataset.anim).toBe("on");
    t.step(); t.step();
    expect(t.frames.filter((f) => f.alpha === 1).length).toBeGreaterThanOrEqual(2);
    expect(t.frames.at(-1)!.t).toBeGreaterThan(t.frames.at(-2)!.t);
    t.engine.update(v("veille"));
    expect(t.engine.running).toBe(false);
    expect(t.pending()).toBe(0);
    expect(t.frames.at(-1)!.alpha).toBe(0); // cleared
    expect(t.root.dataset.anim).toBe("off");
  });

  it("dims and freezes during a confirmation", () => {
    const t = setup();
    t.engine.update(v("travail"));
    t.step(100);
    t.engine.update(v("confirmation"));
    expect(t.engine.running).toBe(false);
    const dim = t.frames.at(-1)!;
    expect(dim.alpha).toBe(CONFIRM_ALPHA);
    t.step(1000);
    t.engine.update(v("confirmation"));
    expect(t.frames.at(-1)!.t).toBe(dim.t); // frozen
  });

  it("shrinks and fades for the announcement, then stops", () => {
    const t = setup();
    t.engine.update(v("travail"));
    t.step();
    t.engine.update(v("annonce"));
    t.step(FADE_MS / 2);
    const mid = t.frames.at(-1)!;
    expect(mid.alpha).toBeGreaterThan(0);
    expect(mid.alpha).toBeLessThan(1);
    expect(mid.scale).toBeLessThan(1);
    t.step(FADE_MS);
    t.step(16);
    expect(t.engine.running).toBe(false);
    expect(t.frames.at(-1)!.alpha).toBe(0);
  });

  it("a resize at rest resizes the drawer and repaints once", () => {
    const sizes: number[][] = [];
    const frames: Frame[] = [];
    const engine = new SceneEngine({ drawer: { resize: (w, h, d) => sizes.push([w, h, d]), draw: (f) => frames.push(f) },
      root: { dataset: {} }, now: () => 0, raf: () => 1, caf: () => {} });
    engine.update(v("veille"));
    engine.resize(1920, 1080, 2);
    expect(sizes).toEqual([[1920, 1080, 2]]);
    expect(frames).toHaveLength(2);
  });

  it("reduced motion draws one still frame per update, never a loop", () => {
    const t = setup();
    t.engine.update(v("travail", { reduced: true }));
    expect(t.pending()).toBe(0);
    expect(t.frames).toHaveLength(1);
    expect(t.frames[0].alpha).toBe(1);
  });

  it("remembers when each effect appeared and forgets old ones", () => {
    const t = setup();
    let scene = sceneAdd(EMPTY_SCENE, { tool: "Bash", detail: "Bash ls" });
    t.engine.update(v("travail", { scene }));
    t.step(500);
    scene = sceneAdd(scene, { tool: "Grep", detail: 'Grep "x"' });
    t.engine.update(v("travail", { scene }));
    t.step();
    const f = t.frames.at(-1)!;
    expect(f.effectStart.get(1)).toBe(0);
    expect(f.effectStart.get(2)).toBeCloseTo(0.5, 1);
    t.engine.update(v("travail", { scene: EMPTY_SCENE }));
    t.step();
    expect(t.frames.at(-1)!.effectStart.size).toBe(0);
  });
});

describe("sceneViewOf", () => {
  const base = { phase: "travail", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
    voiceOnline: true, micOnline: true, celebration: null, growth: null } as View;
  it("uses Raphael once evolved, and reduces motion by setting or by macOS", () => {
    expect(sceneViewOf(base, false)).toEqual({ phase: "travail", theme: "sage", scene: EMPTY_SCENE, reduced: false });
    expect(sceneViewOf({ ...base, growth: { evolved: true } as View["growth"] }, false).theme).toBe("raphael");
    expect(sceneViewOf({ ...base, animations: "reduit" }, false).reduced).toBe(true);
    expect(sceneViewOf(base, true).reduced).toBe(true);
  });
});

describe("mountScene", () => {
  it("returns null without a 2D context, so the Sage works without the scene", () => {
    const canvas = document.createElement("canvas");
    (canvas as unknown as { getContext: () => null }).getContext = () => null;
    expect(mountScene(canvas, document.createElement("div"))).toBeNull();
  });
});
```

Dans `app/core/tests/lines-settings.test.ts`, ajouter dans le `describe` de `loadAppSettings` (même style que les tests existants qui écrivent un settings temporaire ; si le fichier utilise un helper `write(json)`, l'utiliser) :

```ts
  it("reads app.animations, defaulting to complet", () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-anim-"));
    const file = join(dir, "settings.json");
    writeFileSync(file, JSON.stringify({ app: { animations: "reduit" } }));
    expect(loadAppSettings(file).animations).toBe("reduit");
    writeFileSync(file, JSON.stringify({ app: { animations: "n'importe quoi" } }));
    expect(loadAppSettings(file).animations).toBe("complet");
    expect(APP_DEFAULTS.animations).toBe("complet");
  });
```

(Importer `mkdtempSync`, `writeFileSync` de `node:fs`, `tmpdir` de `node:os`, `join` de `node:path`, `APP_DEFAULTS`/`loadAppSettings` de `../appSettings.js` s'ils ne le sont pas déjà.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd app && npx vitest run ui/tests/scene-engine.test.ts core/tests/lines-settings.test.ts`
Expected: FAIL — module `../scene/engine.js` introuvable, `animations` indéfini.

- [ ] **Step 3: Implement the engine**

Create `app/ui/scene/engine.ts`:

```ts
import { EMPTY_SCENE, type Scene } from "../../core/scene.js";
import type { Phase, View } from "../../core/types.js";
import { CanvasDrawer, type Drawer, type Frame, browserSurface } from "./draw.js";
import type { Theme } from "./geometry.js";

export interface SceneView { phase: Phase; theme: Theme; scene: Scene; reduced: boolean }

export interface EngineDeps {
  drawer: Drawer;
  root: { dataset: Record<string, string | undefined> };
  raf?: (cb: () => void) => number;
  caf?: (id: number) => void;
  now?: () => number;
}

export const FADE_MS = 600;
export const CONFIRM_ALPHA = 0.35;
const LOOPING = new Set<Phase>(["reflexion", "travail"]);

export function sceneViewOf(view: View, prefersReduced: boolean): SceneView {
  return {
    phase: view.phase,
    theme: view.growth?.evolved ? "raphael" : "sage",
    scene: view.scene ?? EMPTY_SCENE,
    reduced: prefersReduced || view.animations === "reduit",
  };
}

/** Runs requestAnimationFrame only while the scene is visible (spec: nothing turns at rest). */
export class SceneEngine {
  private view: SceneView | null = null;
  private frame = 0;
  private readonly started: number;
  private frozen = 0;
  private fadeFrom: number | null = null;
  private readonly effectStart = new Map<number, number>();
  private readonly raf: (cb: () => void) => number;
  private readonly caf: (id: number) => void;
  private readonly now: () => number;

  constructor(private readonly deps: EngineDeps) {
    this.raf = deps.raf ?? ((cb) => requestAnimationFrame(cb));
    this.caf = deps.caf ?? ((id) => cancelAnimationFrame(id));
    this.now = deps.now ?? (() => performance.now());
    this.started = this.now();
  }

  get running(): boolean {
    return this.frame !== 0;
  }

  resize(w: number, h: number, dpr: number): void {
    this.deps.drawer.resize(w, h, dpr);
    if (!this.running) this.paint();
  }

  update(v: SceneView): void {
    const before = this.view?.phase;
    this.view = v;
    const t = this.clock();
    const ids = new Set(v.scene.effects.map((e) => e.id));
    for (const id of ids) if (!this.effectStart.has(id)) this.effectStart.set(id, t);
    for (const id of this.effectStart.keys()) if (!ids.has(id)) this.effectStart.delete(id);
    if (v.phase === "annonce" && before && before !== "annonce" && (LOOPING.has(before) || before === "confirmation")) this.fadeFrom = this.now();
    if (v.phase !== "annonce") this.fadeFrom = null;
    this.schedule();
  }

  private clock(): number {
    const t = (this.now() - this.started) / 1000;
    if (this.view?.phase !== "confirmation") this.frozen = t;
    return this.frozen;
  }

  private fading(): number | null {
    if (this.fadeFrom === null) return null;
    const p = (this.now() - this.fadeFrom) / FADE_MS;
    return p < 1 ? p : null;
  }

  private shouldLoop(): boolean {
    const v = this.view;
    if (!v || v.reduced) return false;
    return LOOPING.has(v.phase) || (v.phase === "annonce" && this.fading() !== null);
  }

  private schedule(): void {
    if (this.shouldLoop()) {
      if (!this.frame) this.frame = this.raf(this.tick);
    } else {
      if (this.frame) this.caf(this.frame);
      this.frame = 0;
      this.paint();
    }
    this.deps.root.dataset.anim = this.frame ? "on" : "off";
  }

  private readonly tick = () => {
    this.frame = 0;
    this.paint();
    this.schedule();
  };

  private paint(): void {
    const v = this.view;
    if (!v) return;
    let alpha = 0, scale = 1;
    if (LOOPING.has(v.phase)) alpha = 1;
    else if (v.phase === "confirmation") alpha = CONFIRM_ALPHA;
    else if (v.phase === "annonce") {
      const p = this.fading();
      if (p !== null) { alpha = 1 - p; scale = 1 - 0.3 * p; }
    }
    const t = v.reduced ? 0 : this.clock();
    const frame: Frame = { t, theme: v.theme, scene: v.scene, alpha, scale, effectStart: this.effectStart };
    this.deps.drawer.draw(frame);
  }
}

/** Creates the scene on the full-screen canvas; null when the canvas has no 2D context. */
export function mountScene(canvas: HTMLCanvasElement, root: HTMLElement): SceneEngine | null {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const engine = new SceneEngine({ drawer: new CanvasDrawer({ canvas, ctx }, browserSurface), root });
  const fit = () => engine.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  fit();
  window.addEventListener("resize", fit);
  window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener?.("change", fit);
  return engine;
}
```

Note : dans le test « animates only while the Sage works », `paint()` en veille dessine une image `alpha: 0` (effacement) — c'est le comportement voulu.

- [ ] **Step 4: Implement the setting and the screen integration**

`app/core/appSettings.ts` :
- `AppSettings` : ajouter `animations: "complet" | "reduit";` (commentaire `/** settings.json app.animations */`).
- `APP_DEFAULTS` : `animations: "complet",`.
- `loadAppSettings`, avant `const c = data.croissance` :

```ts
  if (a.animations === "complet" || a.animations === "reduit") s.animations = a.animations;
```

`app/electron/main.ts`, dans `ui` :

```ts
    render: (view) => sendTo(win, "view", { ...view, animations: settings.animations }),
```

`app/ui/index.html` : juste après l'ouverture de `<div id="sage" …>`, ajouter :

```html
      <canvas id="scene"></canvas>
```

`app/ui/sage.css`, après la règle `#sage { … }` :

```css
/* ---- work scene (canvas, spec animations §2): drawn only while the Sage works ---- */
#scene { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; }
```

et remplacer la règle qui montre l'étape en réflexion :

```css
#sage[data-phase="reflexion"] #stage, #sage[data-phase="annonce"] #stage { opacity: 1; }
```

par :

```css
/* while the Sage works the canvas scene replaces the stage; the stage returns for the announcement */
#sage[data-phase="annonce"] #stage { opacity: 1; }
```

`app/ui/main.ts` : importer `import { mountScene, sceneViewOf } from "./scene/engine.js";`, puis après `const audio = …` :

```ts
const scene = mountScene(document.getElementById("scene") as HTMLCanvasElement, root);
const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
```

et dans `window.sage.onView((view) => { … })`, après `render(document, view);` :

```ts
  scene?.update(sceneViewOf(view, reducedMotion?.matches ?? false));
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd app && npx vitest run && npx tsc --noEmit && npm run build`
Expected: toute la suite PASS, tsc et build sans erreur.

- [ ] **Step 6: Commit**

```bash
git add app/ui/scene/engine.ts app/ui/tests/scene-engine.test.ts app/ui/index.html app/ui/sage.css app/ui/main.ts app/core/appSettings.ts app/core/tests/lines-settings.test.ts app/electron/main.ts
git commit -m "feat(ui): animated work scene runs only while the Sage works

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Nouvelle miniature

**Files:**
- Create: `app/ui/mini.ts`
- Modify: `app/ui/index.html` (`#mini` vide), `app/ui/render.ts` (insère la miniature du thème), `app/ui/sage.css` (états de la miniature)
- Test: `app/ui/tests/mini.test.ts`, `app/ui/tests/render.test.ts`

**Interfaces:**
- Consumes: `Theme` (Task 4) ; `View.animations` (Task 3).
- Produces: `miniSvg(theme: Theme, still?: boolean): string` (SVG 120×120 déterministe, sans donnée utilisateur) ; `#mini[data-theme]` et `#mini[data-still]` posés par `render`.

- [ ] **Step 1: Write the failing tests**

Create `app/ui/tests/mini.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { miniSvg } from "../mini.js";

describe("miniSvg", () => {
  it("Great Sage: turquoise and blue gyroscope rings, green hexagon, three-colour rays", () => {
    const svg = miniSvg("sage");
    expect(svg.startsWith("<svg")).toBe(true);
    for (const c of ["#6ff5e8", "#6aa8ff", "#6dffa0"]) expect(svg).toContain(c);
    expect(svg).toContain('attributeName="ry"'); // gyroscope
    expect(svg).toContain('class="ripple"');
  });

  it("Raphael: golden diamond and 12-sided ring", () => {
    const svg = miniSvg("raphael");
    expect(svg).toContain("#ffc94a");
    expect((svg.match(/<polygon/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it("is the same every time, and still when motion is reduced", () => {
    expect(miniSvg("sage")).toBe(miniSvg("sage"));
    expect(miniSvg("sage", true)).not.toContain("<animate");
  });
});
```

Dans `app/ui/tests/render.test.ts`, ajouter :

```ts
  it("draws the miniature of the current theme, once per theme", () => {
    render(document, base);
    const mini = $("mini");
    expect(mini.dataset.theme).toBe("sage");
    expect(mini.querySelector("svg")).not.toBeNull();
    const first = mini.firstElementChild;
    render(document, { ...base, phase: "ecoute" });
    expect(mini.firstElementChild).toBe(first); // not rebuilt on every view
    render(document, { ...base, growth: { evolved: true } as View["growth"] });
    expect(mini.dataset.theme).toBe("raphael");
    render(document, { ...base, growth: { evolved: true } as View["growth"], animations: "reduit" });
    expect(mini.dataset.still).toBe("on");
  });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd app && npx vitest run ui/tests/mini.test.ts ui/tests/render.test.ts`
Expected: FAIL — module `../mini.js` introuvable ; `dataset.theme` indéfini sur `#mini`.

- [ ] **Step 3: Implement**

Create `app/ui/mini.ts`:

```ts
import type { Theme } from "./scene/geometry.js";

const C = 60;
const TAU = Math.PI * 2;
const pt = (a: number, r: number, sy = 1) => `${(C + Math.cos(a) * r).toFixed(2)},${(C + Math.sin(a) * r * sy).toFixed(2)}`;
const poly = (n: number, r: number, rot = 0, sy = 1) => Array.from({ length: n }, (_, k) => pt(rot + (k * TAU) / n, r, sy)).join(" ");

const filters = (id: string, shadow: string) => `<defs>
  <filter id="g-${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.8" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="o-${id}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="0" stdDeviation="2.2" flood-color="${shadow}" flood-opacity=".85"/></filter>`;

const ripples = (color: string) =>
  `<circle class="ripple" cx="60" cy="60" r="48" fill="none" stroke="${color}" stroke-width="2"/><circle class="ripple late" cx="60" cy="60" r="48" fill="none" stroke="${color}" stroke-width="2"/>`;

function sage(still: boolean): string {
  const colors = ["#6ff5e8", "#6aa8ff", "#6dffa0"];
  const rays = Array.from({ length: 16 }, (_, i) => {
    const a = (i * Math.PI) / 8 + 0.1, r = i % 2 ? 40 : 52;
    return `<line x1="${(C + Math.cos(a) * 14).toFixed(2)}" y1="${(C + Math.sin(a) * 14).toFixed(2)}" x2="${(C + Math.cos(a) * r).toFixed(2)}" y2="${(C + Math.sin(a) * r).toFixed(2)}" stroke="${["#ffffff", ...colors][i % 4]}" stroke-width=".9" opacity=".7"/>`;
  }).join("");
  const tiles = Array.from({ length: 7 }, (_, i) => {
    const a = (i * TAU) / 7, x = C + Math.cos(a) * 44, y = C + Math.sin(a) * 44 * 0.55;
    const fill = i % 3 ? ["#9ff7ee", "#8fbcff", "#8dffb4"][i % 3] : "none";
    return `<rect x="${(x - 4).toFixed(2)}" y="${(y - 2.5).toFixed(2)}" width="8" height="5" fill="${fill}" stroke="${colors[i % 3]}" stroke-width=".8" opacity=".9" transform="rotate(${i * 13 - 20} ${x.toFixed(2)} ${y.toFixed(2)})"/>`;
  }).join("");
  const ring = (rx: number, rot: number, w: number, dur: number, vals: string, color: string) => {
    const anim = still ? "" : `<animate attributeName="ry" values="${vals}" dur="${dur}s" repeatCount="indefinite"/>`;
    const e = (dx: number, stroke: string, extra: string) => `<ellipse cx="${C + dx}" cy="${C}" rx="${rx}" ry="${rx}" fill="none" stroke="${stroke}" stroke-width="${w}" ${extra}>${anim}</ellipse>`;
    return `<g transform="rotate(${rot} ${C} ${C})">${e(-1.2, "#ff4d6d", 'stroke-opacity=".45"')}${e(1.2, "#4dd8ff", 'stroke-opacity=".45"')}${e(0, color, 'style="filter:url(#g-mini)"')}</g>`;
  };
  return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${filters("mini", "#021018")}
    <radialGradient id="c-mini"><stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="#e8fffb"/><stop offset=".7" stop-color="#5ff5e6" stop-opacity=".6"/><stop offset="1" stop-color="#3fd88a" stop-opacity="0"/></radialGradient></defs>
    <circle cx="60" cy="60" r="56" fill="#041a1f" opacity=".55"/>
    <g style="filter:url(#o-mini)">${ripples("#5ff5e6")}
      <g class="spin" style="--t:24s">${rays}</g><g class="spin rev" style="--t:18s">${tiles}</g>
      <polygon points="${poly(6, 30, Math.PI / 6, 1.2)}" fill="none" stroke="#6dffa0" stroke-width="3" opacity=".75" transform="rotate(-15 60 60)"/>
      ${ring(34, -20, 4.5, 7, "34;12;34", "#5ff5e6")}${ring(28, 40, 2.6, 9, "28;8;28", "#6aa8ff")}
      <g class="breathe"><circle cx="60" cy="60" r="26" fill="url(#c-mini)"/><circle cx="60" cy="60" r="8" fill="#fff" style="filter:url(#g-mini)"/></g>
    </g></svg>`;
}

function raphael(): string {
  const rays = Array.from({ length: 24 }, (_, i) => {
    const a = (i * Math.PI) / 12 + 0.05, l = i % 3 ? 42 : 56;
    return `<line x1="${(C + Math.cos(a) * 18).toFixed(2)}" y1="${(C + Math.sin(a) * 18).toFixed(2)}" x2="${(C + Math.cos(a) * l).toFixed(2)}" y2="${(C + Math.sin(a) * l).toFixed(2)}" stroke="#ffd98a" stroke-width="${i % 3 ? 0.7 : 1.3}" opacity=".7"/>`;
  }).join("");
  const dots = Array.from({ length: 36 }, (_, i) => {
    const a = (i * Math.PI) / 18, x = C + Math.cos(a) * 47, y = C + Math.sin(a) * 47;
    return `<rect x="${(x - 1.6).toFixed(2)}" y="${(y - 0.8).toFixed(2)}" width="${i % 4 ? 3.2 : 5}" height="1.6" fill="#ffc94a" opacity=".85" transform="rotate(${i * 10 + 90} ${x.toFixed(2)} ${y.toFixed(2)})"/>`;
  }).join("");
  return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${filters("mini", "#1a0c02")}
    <radialGradient id="c-mini"><stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="#fff2c4"/><stop offset=".75" stop-color="#ffb52e" stop-opacity=".6"/><stop offset="1" stop-color="#b86a08" stop-opacity="0"/></radialGradient></defs>
    <circle cx="60" cy="60" r="56" fill="#1f1004" opacity=".6"/>
    <g style="filter:url(#o-mini)">${ripples("#ffd98a")}
      <g class="spin" style="--t:30s">${rays}</g><g class="spin rev" style="--t:40s">${dots}</g>
      <polygon points="${poly(4, 40, -Math.PI / 2)}" fill="none" stroke="#7a4a12" stroke-width="5"/>
      <polygon points="${poly(4, 40, -Math.PI / 2)}" fill="none" stroke="#ffc94a" stroke-width="1.4"/>
      <g class="breathe"><circle cx="60" cy="60" r="24" fill="url(#c-mini)"/>
        <polygon points="${poly(12, 17, Math.PI / 12)}" fill="none" stroke="#fff6d6" stroke-width="3.2" style="filter:url(#g-mini)"/></g>
    </g></svg>`;
}

/** Floating orb (form A), original design: our own static markup, no user data inside. */
export function miniSvg(theme: Theme, still = false): string {
  return theme === "raphael" ? raphael() : sage(still);
}
```

`app/ui/index.html` : remplacer la ligne `<div id="mini" class="core">…</div>` par :

```html
      <div id="mini" class="core"></div>
```

`app/ui/render.ts` : `import { miniSvg } from "./mini.js";` puis, après `root.dataset.theme = …` :

```ts
  const mini = doc.getElementById("mini");
  const theme = g?.evolved ? "raphael" : "sage";
  const still = v.animations === "reduit" ? "on" : "off";
  if (mini && (mini.dataset.theme !== theme || mini.dataset.still !== still)) {
    mini.innerHTML = miniSvg(theme, still === "on"); // static markup built by the app, never user text
    mini.dataset.theme = theme;
    mini.dataset.still = still;
  }
```

`app/ui/sage.css` : remplacer la règle `#sage[data-phase="ecoute"] #mini .halo { … }` et la règle `::after` hors ligne par :

```css
#mini svg { width: 100%; height: 100%; overflow: visible; }
#mini .spin { transform-origin: 60px 60px; animation: mini-spin var(--t, 20s) linear infinite; }
#mini .rev { animation-direction: reverse; }
#mini .breathe { transform-origin: 60px 60px; animation: mini-breathe 3.2s ease-in-out infinite; }
#mini .ripple { display: none; transform-origin: 60px 60px; }
#sage[data-phase="ecoute"] #mini .spin { animation-duration: calc(var(--t, 20s) / 4); }
#sage[data-phase="ecoute"] #mini .breathe { animation-duration: .9s; }
#sage[data-phase="ecoute"] #mini .ripple { display: block; animation: mini-ripple 1.6s ease-out infinite; }
#sage[data-phase="ecoute"] #mini .ripple.late { animation-delay: .8s; }
#sage[data-voice="off"] #mini svg, #sage[data-mic="off"] #mini svg { filter: grayscale(.85) brightness(.75); opacity: .8; }
#sage[data-voice="off"] #mini::after, #sage[data-mic="off"] #mini::after { content: ""; position: absolute; left: 12%; right: 12%; top: 50%; height: 3px;
  background: #ff5a6e; transform: rotate(-35deg); border-radius: 2px; box-shadow: 0 0 6px #ff5a6e; }
#mini[data-still="on"] * { animation: none !important; }
@media (prefers-reduced-motion: reduce) { #mini * { animation: none !important; } }
@keyframes mini-spin { to { transform: rotate(360deg); } }
@keyframes mini-breathe { 50% { transform: scale(1.08); opacity: .85; } }
@keyframes mini-ripple { 0% { transform: scale(.45); opacity: .9; } 100% { transform: scale(1.25); opacity: 0; } }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd app && npx vitest run && npx tsc --noEmit && npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/ui/mini.ts app/ui/tests/mini.test.ts app/ui/index.html app/ui/render.ts app/ui/tests/render.test.ts app/ui/sage.css
git commit -m "feat(ui): new floating orb in the Great Sage and Raphael styles

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Tâche factice plus riche et contrôle de bout en bout

**Files:**
- Modify: `app/electron/fake.ts` (événements avec `target`, rythme plus lent)
- Modify: `app/ui/scene/engine.ts` (mesure du temps par image → `root.dataset.frameMs`)
- Create: `app/e2e/scene.test.ts`
- Test: `app/ui/tests/scene-engine.test.ts`

**Interfaces:**
- Consumes: `SceneEngine` (Task 6) ; `View`, fake mode (`SAGE_FAKE`, `SAGE_DEMO`, `SAGE_GROWTH_FILE`).
- Produces: `#sage[data-anim]` (`on`/`off`) et `#sage[data-frame-ms]` (moyenne glissante, entier) pour les tests de bout en bout.

- [ ] **Step 1: Write the failing tests**

Dans `app/ui/tests/scene-engine.test.ts`, ajouter dans `describe("SceneEngine")` :

```ts
  it("reports the average drawing time per frame", () => {
    const t = setup();
    t.engine.update(v("travail"));
    t.step(); t.step(); t.step();
    expect(Number(t.root.dataset.frameMs)).toBeGreaterThanOrEqual(0);
  });
```

Create `app/e2e/scene.test.ts`:

```ts
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("work scene (fake mode)", () => {
  async function launch(evolved: boolean) {
    mkdirSync(OUT, { recursive: true });
    const growth = join(mkdtempSync(join(tmpdir(), "sage-scene-")), "croissance.json");
    writeFileSync(growth, JSON.stringify({ version: 1, points: evolved ? 100_000 : 0, evolution: evolved ? "2026-09-27T00:00:00.000Z" : null }));
    const app = await electron.launch({ args: [APP, `--user-data-dir=${mkdtempSync(join(tmpdir(), "sage-e2e-"))}`],
      env: { ...process.env, SAGE_FAKE: "1", SAGE_DEMO: "analyse ce projet", SAGE_GROWTH_FILE: growth } });
    return { app, page: await app.firstWindow() };
  }

  for (const [name, evolved] of [["grand-sage", false], ["raphael", true]] as const) {
    it(`draws the ${name} scene while working, then stops at rest`, async () => {
      const { app, page } = await launch(evolved);
      await page.waitForSelector('#sage[data-phase="travail"][data-anim="on"]', { timeout: 10_000 });
      await page.waitForTimeout(2500); // a few files lit up
      await page.screenshot({ path: join(OUT, `scene-${name}.png`) });
      await page.locator("#mini").screenshot({ path: join(OUT, `mini-${name}.png`) });
      const frameMs = Number(await page.getAttribute("#sage", "data-frame-ms"));
      console.log(`[scene] ${name}: ${frameMs} ms par image`);
      expect(frameMs).toBeLessThan(16);
      await page.waitForSelector('#sage[data-phase="veille"]', { timeout: 20_000 });
      expect(await page.getAttribute("#sage", "data-anim")).toBe("off");
      await app.close();
    }, 60_000);
  }
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd app && npx vitest run ui/tests/scene-engine.test.ts && npm run build && RUN_E2E=1 npx vitest run e2e/scene.test.ts`
Expected: FAIL — `frameMs` indéfini (unit) ; en e2e, `data-frame-ms` absent.

- [ ] **Step 3: Implement**

`app/ui/scene/engine.ts`, dans `SceneEngine` : ajouter le champ `private avg = 0;` et remplacer `tick` par :

```ts
  private readonly tick = () => {
    this.frame = 0;
    const t0 = this.now();
    this.paint();
    this.avg = this.avg * 0.9 + (this.now() - t0) * 0.1; // rolling average of the drawing time
    this.deps.root.dataset.frameMs = String(Math.round(this.avg));
    this.schedule();
  };
```

`app/electron/fake.ts`, remplacer le corps du `void (async () => { … })();` de `fakeBrain.run` par une tâche plus longue qui porte des cibles (même résumé final qu'aujourd'hui) :

```ts
    void (async () => {
      const execution = /corrige|crée|supprime/i.test(command);
      await wait(300);
      emit({ type: "session", apiKeySource: "none", sessionId: "fake-session" });
      emit({ type: "mode", mode: execution ? "execution" : "analyse" });
      const steps: Array<[string, string, string?]> = [
        ["Glob", "Glob **/*"],
        ["Read", "Read package.json", "package.json"],
        ["Read", "Read README.md", "README.md"],
        ["Read", "Read src/app.ts", "src/app.ts"],
        ["Grep", 'Grep "formatDate"'],
        ["Read", "Read src/utils/date.ts", "src/utils/date.ts"],
        ["Read", "Read src/utils/log.ts", "src/utils/log.ts"],
        ["WebFetch", "WebFetch developer.mozilla.org", "developer.mozilla.org"],
        ["Read", "Read tests/date.test.ts", "tests/date.test.ts"],
      ];
      for (const [tool, detail, target] of steps) {
        await wait(350);
        emit({ type: "tool", tool, detail, ...(target ? { target } : {}), ...(tool === "Read" ? { file: `/fake/${target}` } : {}) });
      }
      if (execution) {
        await wait(300);
        emit({ type: "tool", tool: "Bash", detail: "Bash npm test" });
        emit({ type: "tool", tool: "Edit", detail: "Edit src/utils/date.ts", target: "src/utils/date.ts" });
        const req = { id: "c1", kind: "action" as const, tool: "Edit", detail: "Edit src/utils/date.ts", reason: "modification de fichier" };
        emit({ type: "confirm", ...req });
        const ok = await confirmer(req, new AbortController().signal);
        emit({ type: "confirmed", id: "c1", ok });
        if (!ok) emit({ type: "denied", tool: "Edit", detail: "Edit src/utils/date.ts", reason: "refusé" });
      }
      await wait(1200);
      emit({
        type: "done", mode: execution ? "execution" : "analyse", estimatedCostUsd: 0,
        summary: execution
          ? { status: "success", jp: "告。成功しました。テストを三件修正しました。", fr: "3 tests corrigés, 14/14 réussis.", chips: ["3 tests", "14/14 ✓"] }
          : { status: "success", jp: "解。ファイルは四十二件です。", fr: "Le projet contient 42 fichiers.", chips: ["42 fichiers", "0 modification"] },
      });
    })();
```

- [ ] **Step 4: Run tests to verify they pass, and look at the captures**

Run: `cd app && npx vitest run && npx tsc --noEmit && npm run build && RUN_E2E=1 npx vitest run e2e`
Expected: toute la suite PASS, les 8 tests de bout en bout PASS (dont les 2 nouveaux), temps par image affiché < 16 ms (objectif spec : < 8 ms en moyenne — le noter dans le ledger).
Puis ouvrir `app/e2e/out/scene-grand-sage.png`, `scene-raphael.png`, `mini-grand-sage.png`, `mini-raphael.png` et comparer aux maquettes validées (`.superpowers/brainstorm/37755-1790460341/content/sage-trois-couleurs-v2.html`, `schema-raphael-v3.html`, `miniature-v2.html`) : cœur, anneaux/losange, couleurs, nœuds et étiquettes visibles. Tout écart visible entre la capture et la maquette est corrigé dans `draw.ts`/`mini.ts` avant le commit (et noté en `Ruling:` si c'est un choix).

- [ ] **Step 5: Commit**

```bash
git add app/electron/fake.ts app/ui/scene/engine.ts app/ui/tests/scene-engine.test.ts app/e2e/scene.test.ts
git commit -m "test(e2e): work scene in both styles, frame time, stops at rest

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

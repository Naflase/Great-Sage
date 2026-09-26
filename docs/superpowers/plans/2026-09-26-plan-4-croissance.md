# Plan 4 — Croissance du Grand Sage — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Le Sage accumule du savoir (points), débloque des compétences, retient les préférences dites à la voix (transmises à Claude), ajoute des raccourcis à la voix, affiche sa progression, et évolue une seule fois en Raphael (thème or permanent).

**Architecture:** Un module pur `core/growth.ts` (données, points, compétences, évolution) sauvegardé par `core/growthStore.ts` dans `data/croissance.json`. Les phrases de croissance sont reconnues par `core/memory.ts` et traitées par la machine à états comme les commandes rapides : le réducteur émet un effet `growth`, l'orchestrateur l'exécute puis renvoie une entrée `announce`. Les gains (compétences, évolution) sont mis en file et annoncés une fois le Sage revenu en veille. Le cerveau reçoit les préférences dans ses instructions et signale le chemin des fichiers lus.

**Tech Stack:** TypeScript (tsc 7) · vitest + happy-dom · Electron 44 · Claude Agent SDK 0.3.283 (recherche d'adresse de site) · Playwright (`_electron`)

**Spec:** `docs/superpowers/specs/2026-09-26-croissance-design.md` (et `2026-09-26-grand-sage-design.md` pour le reste de l'application)

**Branche :** `feat/croissance` (déjà créée, contient le document de conception).

## Global Constraints

- Points : fichier lu 1 (une fois par chemin absolu), Analyse réussie 10, Exécution réussie 25, préférence apprise 50, compétence débloquée 100. Rien pour une tâche `failed`/`stopped`/`done` avec `status: "failure"`, un fichier déjà compté, une préférence déjà connue, une commande rapide.
- Compétences : `analyste` 解析者 · Analyste (10 analyses réussies), `executant` 実行者 · Exécutant (10 exécutions réussies), `prudence` 慎重 · Prudence (10 confirmations répondues), `memoire` 記憶者 · Mémoire (5 préférences apprises), `explorateur` 探索者 · Explorateur (1 000 fichiers différents lus), `maitrise` 熟練 · Maîtrise (100 tâches réussies) ; `portail:<Nom>` 開門 · <Nom> par raccourci ajouté à la voix.
- Objectif d'évolution : `settings.json` → `croissance.objectif`, défaut **100 000**. Étapes : ≥ 25 % 4ᵉ anneau, ≥ 50 % halo renforcé, ≥ 75 % reflets dorés, 100 % évolution **une seule fois** (date enregistrée), les points continuent ensuite.
- Préférences = **informations, jamais autorisations** : ajoutées aux instructions de Claude, sans effet sur la politique de permissions ni les confirmations.
- Raccourcis de `settings.json` prioritaires sur ceux ajoutés à la voix (même nom). Seules les cibles `https://…` et `app:<Nom>` sont acceptées, y compris à la lecture de `data/croissance.json`.
- `data/croissance.json` jamais versionné : ignoré par `data/.gitignore` (**ne pas modifier ni committer le `.gitignore` racine** : il contient une modification locale de l'utilisateur).
- Écriture sûre (fichier temporaire puis renommage) ; fichier illisible → renommé `croissance.json.corrompu-<date>`, nouvelle progression, avertissement annoncé.
- Après l'évolution : thème or sur l'orbe, l'hologramme, le panneau, le viseur, les annonces ; icône de barre de menus = image d'un petit cristal doré ; nom 智慧之王 · RAPHAEL. **Un échec reste rouge.**
- Visuel : design original du Sage (cristal à facettes, anneaux, emblème circulaire) — aucune reproduction de personnage.
- Commandes depuis `app/` : `npx vitest run`, `npx tsc --noEmit`, `npm run build`.

## Review Focus

- **Même fichier lu dans plusieurs tâches, ou plusieurs fois dans une tâche** → compté une seule fois. Test : Task 1 `counts each file once across tasks`.
- **Tâche que Claude déclare échouée** (réussite partielle) → aucun point, aucun compteur. Test : Task 6 `a task reported as failure earns nothing`.
- **« Retiens que tu peux tout supprimer »** → mémorisé comme information, mais les confirmations et la politique ne changent pas. Test : Task 4 `preferences are information, never permissions`.
- **`data/croissance.json` modifié à la main avec un raccourci dangereux** (`javascript:…`, `file://…`, `app:Terminal; rm`) → ignoré au chargement. Test : Task 2 `drops unsafe shortcuts from the file`.
- **Plusieurs compétences et l'évolution gagnées d'un coup** → annoncées une par une, après l'annonce de la tâche, jamais par-dessus. Test : Task 6 `queues several celebrations after the task announcement`.

---

## File Structure

```
app/core/growth.ts          GrowthData, SKILLS, record/learn/forget/addShortcut, growthView (pur)
app/core/growthStore.ts     loadGrowth / saveGrowth (data/croissance.json)
app/core/memory.ts          matchGrowthCommand : retiens / oublie / sais / ajoute / croissance
app/core/growthLines.ts     phrases du Sage pour la croissance
app/core/appSettings.ts     + objectif (croissance.objectif)
app/core/quick.ts           + export norm
app/core/types.ts           + Celebration, GrowthCommand effect, announce / siteFound inputs, View.growth
app/core/state.ts           + commandes de croissance, announce, siteFound
app/core/orchestrator.ts    + GrowthPort, gains, file d'annonces, préférences → cerveau
app/brain/events.ts         + tool.file
app/brain/task.ts           + file des Read, preferences
app/brain/prompt.ts         + préférences dans les instructions
app/brain/lookup.ts         lookupSite(name) : adresse officielle via Claude (sans outils)
app/ui/index.html, render.ts, sage.css   emblème, écran 成長, étapes, thème or
app/electron/apps.ts        findApp(name) dans /Applications
app/electron/trayIcon.ts    goldCrystalPng() : icône dorée
app/electron/fake.ts        + fichiers lus factices, lookupSite factice
app/electron/main.ts        câblage, menu « Croissance », icône dorée
app/e2e/growth.test.ts      compétence + évolution en mode factice
data/.gitignore             ignore data/croissance.json
settings.json               + "croissance": { "objectif": 100000 }
```

---

### Task 1: Le savoir et les compétences (module pur)

**Files:**
- Create: `app/core/growth.ts`
- Test: `app/core/tests/growth.test.ts`

**Interfaces:**
- Consumes: `Mode` (`brain/policy.ts`)
- Produces: `JournalEntry`, `GrowthData`, `EMPTY_GROWTH`, `POINTS`, `JOURNAL_MAX = 500`, `SkillDef`, `SKILLS`, `portalId(name)`, `portalName(name)`, `GrowthEvent`, `Gain {data, unlocked: {id, nom}[], evolved}`, `record(d, e, objectif, now): Gain`, `learn(d, texte, objectif, now): Gain & {added}`, `forget(d, texte): {data, removed: string | null}`, `addShortcut(d, name, target, objectif, now): Gain & {added}`, `SkillStatus {id, nom, condition, acquise}`, `GrowthView {points, objectif, ratio, stage, evolved, skills, preferences, journal}`, `growthView(d, objectif): GrowthView`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `app/core/tests/growth.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { EMPTY_GROWTH, type GrowthData, addShortcut, forget, growthView, learn, record } from "../growth.js";

const NOW = "2026-09-26T12:00:00.000Z";
const OBJ = 100_000;
const task = (mode: "analyse" | "execution", success = true, files: string[] = []) => ({ type: "task" as const, mode, success, files });

function times(n: number, d: GrowthData, step: (d: GrowthData) => GrowthData) {
  for (let i = 0; i < n; i++) d = step(d);
  return d;
}

describe("record", () => {
  it("rewards successful tasks by mode", () => {
    const a = record(EMPTY_GROWTH, task("analyse"), OBJ, NOW).data;
    expect(a.points).toBe(10);
    const e = record(a, task("execution"), OBJ, NOW).data;
    expect(e.points).toBe(35);
    expect(e.compteurs).toMatchObject({ analyses: 1, executions: 1, taches: 2 });
    expect(e.journal.map((j) => [j.source, j.points])).toEqual([["analyse", 10], ["execution", 25]]);
  });

  it("gives nothing for a failed task", () => {
    const g = record(EMPTY_GROWTH, task("execution", false, ["/p/a.ts"]), OBJ, NOW);
    expect(g.data).toEqual(EMPTY_GROWTH);
  });

  it("counts each file once across tasks", () => {
    const one = record(EMPTY_GROWTH, task("analyse", true, ["/p/a.ts", "/p/b.ts", "/p/a.ts"]), OBJ, NOW).data;
    expect(one.points).toBe(12);
    const two = record(one, task("analyse", true, ["/p/a.ts", "/p/c.ts"]), OBJ, NOW).data;
    expect(two.points).toBe(12 + 10 + 1);
    expect(two.fichiers).toEqual(["/p/a.ts", "/p/b.ts", "/p/c.ts"]);
  });

  it("counts answered confirmations and unlocks Prudence at 10", () => {
    let unlocked: string[] = [];
    const d = times(10, EMPTY_GROWTH, (x) => {
      const g = record(x, { type: "confirmation" }, OBJ, NOW);
      unlocked = unlocked.concat(g.unlocked.map((u) => u.id));
      return g.data;
    });
    expect(d.compteurs.confirmations).toBe(10);
    expect(unlocked).toEqual(["prudence"]);
    expect(d.points).toBe(100);
  });

  it("unlocks Analyste after 10 successful analyses, once", () => {
    const nine = times(9, EMPTY_GROWTH, (x) => record(x, task("analyse"), OBJ, NOW).data);
    const g = record(nine, task("analyse"), OBJ, NOW);
    expect(g.unlocked).toEqual([{ id: "analyste", nom: "解析者 · Analyste" }]);
    expect(g.data.points).toBe(100 + 100);
    expect(record(g.data, task("analyse"), OBJ, NOW).unlocked).toEqual([]);
  });

  it("evolves exactly once when the objective is reached", () => {
    const g = record(EMPTY_GROWTH, task("execution"), 20, NOW);
    expect(g.evolved).toBe(true);
    expect(g.data.evolution).toBe(NOW);
    const again = record(g.data, task("execution"), 20, "2026-09-27T00:00:00.000Z");
    expect(again.evolved).toBe(false);
    expect(again.data.evolution).toBe(NOW);
    expect(again.data.points).toBe(50);
  });

  it("keeps only the last 500 journal entries", () => {
    const d = times(510, EMPTY_GROWTH, (x) => record(x, task("analyse"), 10_000_000, NOW).data);
    expect(d.journal).toHaveLength(500);
  });
});

describe("learn and forget", () => {
  it("learns a new preference once", () => {
    const g = learn(EMPTY_GROWTH, " je travaille en TypeScript ", OBJ, NOW);
    expect(g.added).toBe(true);
    expect(g.data.preferences).toEqual([{ texte: "je travaille en TypeScript", date: NOW }]);
    expect(g.data.points).toBe(50);
    const again = learn(g.data, "Je travaille en typescript.", OBJ, NOW);
    expect(again.added).toBe(false);
    expect(again.data.points).toBe(50);
  });

  it("unlocks Mémoire at 5 preferences", () => {
    let d = EMPTY_GROWTH;
    let unlocked: string[] = [];
    for (const t of ["a un", "b deux", "c trois", "d quatre", "e cinq"]) {
      const g = learn(d, `préférence ${t}`, OBJ, NOW);
      d = g.data;
      unlocked = unlocked.concat(g.unlocked.map((u) => u.id));
    }
    expect(unlocked).toEqual(["memoire"]);
  });

  it("forgets the closest preference, or nothing", () => {
    const d = learn(learn(EMPTY_GROWTH, "je travaille en TypeScript", OBJ, NOW).data, "mes tests se lancent avec pnpm", OBJ, NOW).data;
    const f = forget(d, "que je travaille en typescript");
    expect(f.removed).toBe("je travaille en TypeScript");
    expect(f.data.preferences.map((p) => p.texte)).toEqual(["mes tests se lancent avec pnpm"]);
    expect(forget(d, "le chocolat").removed).toBeNull();
  });
});

describe("addShortcut", () => {
  it("adds a shortcut and unlocks its portal skill once", () => {
    const g = addShortcut(EMPTY_GROWTH, "Spotify", "app:Spotify", OBJ, NOW);
    expect(g.added).toBe(true);
    expect(g.data.raccourcis).toEqual({ Spotify: "app:Spotify" });
    expect(g.unlocked).toEqual([{ id: "portail:Spotify", nom: "開門 · Spotify" }]);
    expect(g.data.points).toBe(100);
    const again = addShortcut(g.data, "Spotify", "app:Spotify", OBJ, NOW);
    expect(again.added).toBe(false);
    expect(again.unlocked).toEqual([]);
  });
});

describe("growthView", () => {
  it("reports ratio, stage, skills, preferences and the last 10 gains", () => {
    let d = times(12, EMPTY_GROWTH, (x) => record(x, task("analyse"), 1000, NOW).data); // 12×10 + 100 = 220
    d = addShortcut(d, "Spotify", "app:Spotify", 1000, NOW).data; // 320
    const v = growthView(d, 1000);
    expect(v.points).toBe(320);
    expect(v.ratio).toBeCloseTo(0.32);
    expect(v.stage).toBe(1);
    expect(v.evolved).toBe(false);
    expect(v.skills.find((s) => s.id === "analyste")).toMatchObject({ acquise: true, condition: "10 analyses réussies" });
    expect(v.skills.find((s) => s.id === "executant")?.acquise).toBe(false);
    expect(v.skills.at(-1)).toEqual({ id: "portail:Spotify", nom: "開門 · Spotify", condition: "raccourci ajouté", acquise: true });
    expect(v.journal).toHaveLength(10);
    expect(v.journal[0].source).toBe("compétence portail:Spotify"); // newest first
  });

  it("stages follow the ratio, and evolution is stage 4", () => {
    const at = (points: number) => growthView({ ...EMPTY_GROWTH, points }, 100).stage;
    expect([at(0), at(25), at(50), at(75), at(99)]).toEqual([0, 1, 2, 3, 3]);
    expect(growthView({ ...EMPTY_GROWTH, points: 100, evolution: NOW }, 100)).toMatchObject({ stage: 4, evolved: true, ratio: 1 });
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run core/tests/growth.test.ts`
Expected: FAIL — module `../growth.js` introuvable.

- [ ] **Step 3: Implémenter growth.ts**

Create `app/core/growth.ts`:

```ts
import type { Mode } from "../brain/policy.js";

export interface JournalEntry {
  date: string;
  source: string;
  points: number;
}

export interface GrowthData {
  version: 1;
  points: number;
  journal: JournalEntry[];
  compteurs: { analyses: number; executions: number; confirmations: number; taches: number };
  fichiers: string[];
  competences: Array<{ id: string; date: string }>;
  preferences: Array<{ texte: string; date: string }>;
  raccourcis: Record<string, string>;
  evolution: string | null;
}

export const EMPTY_GROWTH: GrowthData = {
  version: 1, points: 0, journal: [], compteurs: { analyses: 0, executions: 0, confirmations: 0, taches: 0 },
  fichiers: [], competences: [], preferences: [], raccourcis: {}, evolution: null,
};

export const POINTS = { fichier: 1, analyse: 10, execution: 25, preference: 50, competence: 100 } as const;
export const JOURNAL_MAX = 500;

export interface SkillDef {
  id: string;
  nom: string;
  condition: string;
  met(d: GrowthData): boolean;
}

export const SKILLS: SkillDef[] = [
  { id: "analyste", nom: "解析者 · Analyste", condition: "10 analyses réussies", met: (d) => d.compteurs.analyses >= 10 },
  { id: "executant", nom: "実行者 · Exécutant", condition: "10 exécutions réussies", met: (d) => d.compteurs.executions >= 10 },
  { id: "prudence", nom: "慎重 · Prudence", condition: "10 confirmations répondues", met: (d) => d.compteurs.confirmations >= 10 },
  { id: "memoire", nom: "記憶者 · Mémoire", condition: "5 préférences apprises", met: (d) => d.preferences.length >= 5 },
  { id: "explorateur", nom: "探索者 · Explorateur", condition: "1 000 fichiers différents lus", met: (d) => d.fichiers.length >= 1000 },
  { id: "maitrise", nom: "熟練 · Maîtrise", condition: "100 tâches réussies", met: (d) => d.compteurs.taches >= 100 },
];

export const portalId = (name: string) => `portail:${name}`;
export const portalName = (name: string) => `開門 · ${name}`;

export type GrowthEvent = { type: "task"; mode: Mode; success: boolean; files: string[] } | { type: "confirmation" };

export interface Gain {
  data: GrowthData;
  unlocked: Array<{ id: string; nom: string }>;
  evolved: boolean;
}

const nothing = (data: GrowthData): Gain => ({ data, unlocked: [], evolved: false });

function add(d: GrowthData, source: string, points: number, now: string): GrowthData {
  if (points <= 0) return d;
  return { ...d, points: d.points + points, journal: [...d.journal, { date: now, source, points }].slice(-JOURNAL_MAX) };
}

function grant(d: GrowthData, id: string, now: string): GrowthData {
  return add({ ...d, competences: [...d.competences, { id, date: now }] }, `compétence ${id}`, POINTS.competence, now);
}

/** Unlocks every skill whose condition is now met, then evolves once when the objective is reached. */
function settle(d: GrowthData, objectif: number, now: string, already: Gain["unlocked"] = []): Gain {
  let data = d;
  const unlocked = [...already];
  for (const s of SKILLS) {
    if (!data.competences.some((c) => c.id === s.id) && s.met(data)) {
      data = grant(data, s.id, now);
      unlocked.push({ id: s.id, nom: s.nom });
    }
  }
  if (!data.evolution && data.points >= objectif) return { data: { ...data, evolution: now }, unlocked, evolved: true };
  return { data, unlocked, evolved: false };
}

export function record(d: GrowthData, e: GrowthEvent, objectif: number, now: string): Gain {
  if (e.type === "confirmation") {
    return settle({ ...d, compteurs: { ...d.compteurs, confirmations: d.compteurs.confirmations + 1 } }, objectif, now);
  }
  if (!e.success) return nothing(d); // a failed or partial task teaches nothing
  const known = new Set(d.fichiers);
  const fresh = [...new Set(e.files)].filter((f) => !known.has(f));
  const c = d.compteurs;
  let data: GrowthData = {
    ...d, fichiers: [...d.fichiers, ...fresh],
    compteurs: { ...c, taches: c.taches + 1, analyses: c.analyses + (e.mode === "analyse" ? 1 : 0),
      executions: c.executions + (e.mode === "execution" ? 1 : 0) },
  };
  data = add(data, "fichiers", fresh.length * POINTS.fichier, now);
  data = add(data, e.mode, e.mode === "analyse" ? POINTS.analyse : POINTS.execution, now);
  return settle(data, objectif, now);
}

const key = (t: string) =>
  t.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function learn(d: GrowthData, texte: string, objectif: number, now: string): Gain & { added: boolean } {
  const t = texte.trim().replace(/[.!]+$/, "");
  if (!t || d.preferences.some((p) => key(p.texte) === key(t))) return { ...nothing(d), added: false };
  const data = add({ ...d, preferences: [...d.preferences, { texte: t, date: now }] }, "préférence", POINTS.preference, now);
  return { ...settle(data, objectif, now), added: true };
}

/** Removes the preference sharing the most words (3+ letters) with `texte`; points are kept. */
export function forget(d: GrowthData, texte: string): { data: GrowthData; removed: string | null } {
  const words = new Set(key(texte).split(" ").filter((w) => w.length >= 3));
  let best = -1;
  let score = 0;
  d.preferences.forEach((p, i) => {
    const s = key(p.texte).split(" ").filter((w) => words.has(w)).length;
    if (s > score) [best, score] = [i, s];
  });
  if (best < 0) return { data: d, removed: null };
  return { data: { ...d, preferences: d.preferences.filter((_, i) => i !== best) }, removed: d.preferences[best].texte };
}

export function addShortcut(d: GrowthData, name: string, target: string, objectif: number, now: string): Gain & { added: boolean } {
  if (d.raccourcis[name] === target) return { ...nothing(d), added: false };
  let data: GrowthData = { ...d, raccourcis: { ...d.raccourcis, [name]: target } };
  const id = portalId(name);
  const extra: Gain["unlocked"] = [];
  if (!data.competences.some((c) => c.id === id)) {
    data = grant(data, id, now);
    extra.push({ id, nom: portalName(name) });
  }
  return { ...settle(data, objectif, now, extra), added: true };
}

export interface SkillStatus {
  id: string;
  nom: string;
  condition: string;
  acquise: boolean;
}

export interface GrowthView {
  points: number;
  objectif: number;
  ratio: number;
  /** 0–3 by ratio (25 / 50 / 75 %), 4 once evolved. */
  stage: 0 | 1 | 2 | 3 | 4;
  evolved: boolean;
  skills: SkillStatus[];
  preferences: string[];
  /** Last 10 gains, newest first. */
  journal: JournalEntry[];
}

export function growthView(d: GrowthData, objectif: number): GrowthView {
  const ratio = Math.min(1, d.points / objectif);
  const evolved = d.evolution !== null;
  const stage = evolved ? 4 : ratio >= 0.75 ? 3 : ratio >= 0.5 ? 2 : ratio >= 0.25 ? 1 : 0;
  const has = new Set(d.competences.map((c) => c.id));
  const usage = SKILLS.map((s) => ({ id: s.id, nom: s.nom, condition: s.condition, acquise: has.has(s.id) }));
  const portals = d.competences.filter((c) => c.id.startsWith("portail:"))
    .map((c) => ({ id: c.id, nom: portalName(c.id.slice("portail:".length)), condition: "raccourci ajouté", acquise: true }));
  return {
    points: d.points, objectif, ratio, stage, evolved, skills: [...usage, ...portals],
    preferences: d.preferences.map((p) => p.texte), journal: d.journal.slice(-10).reverse(),
  };
}
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run core/tests/growth.test.ts && npx tsc --noEmit`
Expected: tous passent ; tsc sans erreur.

- [ ] **Step 5: Commit**

```bash
git add app/core/growth.ts app/core/tests/growth.test.ts
git commit -m "feat(growth): knowledge points, skills and one-time evolution"
```

---

### Task 2: Stockage de la progression et objectif

**Files:**
- Create: `app/core/growthStore.ts`, `data/.gitignore`
- Modify: `app/core/appSettings.ts` (objectif), `settings.json` (section `croissance`)
- Test: `app/core/tests/growthStore.test.ts`, `app/core/tests/lines-settings.test.ts` (objectif)

**Interfaces:**
- Consumes: `GrowthData`, `EMPTY_GROWTH` (T1)
- Produces: `loadGrowth(path, now?: Date): {data: GrowthData; warning: string | null}`, `saveGrowth(path, data): void`, `AppSettings.objectif: number` (défaut 100 000)

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `app/core/tests/growthStore.test.ts`:

```ts
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_GROWTH } from "../growth.js";
import { loadGrowth, saveGrowth } from "../growthStore.js";

const dir = () => mkdtempSync(join(tmpdir(), "growth-"));

describe("growth store", () => {
  it("starts empty when the file is missing", () => {
    expect(loadGrowth(join(dir(), "croissance.json"))).toEqual({ data: EMPTY_GROWTH, warning: null });
  });

  it("saves atomically and reads back", () => {
    const p = join(dir(), "sub", "croissance.json");
    const data = { ...EMPTY_GROWTH, points: 42, preferences: [{ texte: "pnpm", date: "d" }] };
    saveGrowth(p, data);
    expect(existsSync(`${p}.tmp`)).toBe(false);
    expect(loadGrowth(p).data).toEqual(data);
  });

  it("puts a corrupted file aside and starts over with a warning", () => {
    const d = dir();
    const p = join(d, "croissance.json");
    writeFileSync(p, "{ pas du json");
    const r = loadGrowth(p, new Date("2026-09-26T12:00:00.000Z"));
    expect(r.data).toEqual(EMPTY_GROWTH);
    expect(r.warning).toMatch(/corrompu-2026-09-26T12-00-00-000Z/);
    expect(readdirSync(d)).toEqual(["croissance.json.corrompu-2026-09-26T12-00-00-000Z"]);
    expect(readFileSync(join(d, "croissance.json.corrompu-2026-09-26T12-00-00-000Z"), "utf8")).toBe("{ pas du json");
  });

  it("treats a wrong shape as corrupted too", () => {
    const p = join(dir(), "croissance.json");
    writeFileSync(p, JSON.stringify({ version: 2, points: "beaucoup" }));
    expect(loadGrowth(p).warning).not.toBeNull();
  });

  it("fills missing fields from an older file", () => {
    const p = join(dir(), "croissance.json");
    writeFileSync(p, JSON.stringify({ version: 1, points: 7 }));
    expect(loadGrowth(p)).toEqual({ data: { ...EMPTY_GROWTH, points: 7 }, warning: null });
  });

  it("drops unsafe shortcuts from the file", () => {
    const p = join(dir(), "croissance.json");
    writeFileSync(p, JSON.stringify({ ...EMPTY_GROWTH, raccourcis: {
      Spotify: "app:Spotify", Netflix: "https://www.netflix.com", Evil: "javascript:alert(1)",
      Local: "file:///etc/passwd", Shell: "app:Terminal; rm -rf ~" } }));
    expect(loadGrowth(p).data.raccourcis).toEqual({ Spotify: "app:Spotify", Netflix: "https://www.netflix.com" });
  });
});
```

Append to `app/core/tests/lines-settings.test.ts`:

```ts

describe("growth objective", () => {
  it("defaults to 100 000 and reads croissance.objectif", () => {
    expect(APP_DEFAULTS.objectif).toBe(100_000);
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ croissance: { objectif: 5000 } }));
    expect(loadAppSettings(p).objectif).toBe(5000);
    writeFileSync(p, JSON.stringify({ croissance: { objectif: -1 } }));
    expect(loadAppSettings(p).objectif).toBe(100_000);
  });
});
```

Also in that file, the test `reads the app section and the voice service port/speaker` compares the whole object: add `objectif: APP_DEFAULTS.objectif` to its expected object (next to `shortcuts: APP_DEFAULTS.shortcuts`).

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run core/tests/growthStore.test.ts core/tests/lines-settings.test.ts`
Expected: FAIL — module `../growthStore.js` introuvable ; `objectif` indéfini.

- [ ] **Step 3: Implémenter growthStore.ts, l'objectif et l'ignorance de data/**

Create `app/core/growthStore.ts`:

```ts
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { EMPTY_GROWTH, type GrowthData } from "./growth.js";

// Same rule as settings.json shortcuts: only an https site or an app name.
const SAFE_TARGET = /^https:\/\/\S+$|^app:[\w .-]+$/;
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

function coerce(raw: unknown): GrowthData | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, any>;
  if (r.version !== 1 || typeof r.points !== "number") return null;
  const raccourcis = r.raccourcis && typeof r.raccourcis === "object"
    ? Object.fromEntries(Object.entries(r.raccourcis).filter((e): e is [string, string] => typeof e[1] === "string" && SAFE_TARGET.test(e[1])))
    : {};
  return {
    ...EMPTY_GROWTH, points: r.points, journal: list(r.journal),
    compteurs: { ...EMPTY_GROWTH.compteurs, ...(r.compteurs && typeof r.compteurs === "object" ? r.compteurs : {}) },
    fichiers: list(r.fichiers), competences: list(r.competences), preferences: list(r.preferences), raccourcis,
    evolution: typeof r.evolution === "string" ? r.evolution : null,
  };
}

/** Never deletes anything: an unreadable file is renamed aside and a fresh progression starts. */
export function loadGrowth(path: string, now: Date = new Date()): { data: GrowthData; warning: string | null } {
  if (!existsSync(path)) return { data: structuredClone(EMPTY_GROWTH), warning: null };
  try {
    const data = coerce(JSON.parse(readFileSync(path, "utf8")));
    if (data) return { data, warning: null };
  } catch {
    // unreadable JSON: handled below
  }
  const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
  renameSync(path, aside);
  return { data: structuredClone(EMPTY_GROWTH), warning: `Progression illisible, mise de côté dans ${basename(aside)}.` };
}

/** Temporary file then rename, so an interruption never leaves a half-written progression. */
export function saveGrowth(path: string, data: GrowthData): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}
```

Modify `app/core/appSettings.ts`:
- in `interface AppSettings` add `objectif: number;` with the comment `/** Points needed to evolve into Raphael (settings.json croissance.objectif). */`
- in `APP_DEFAULTS` add `objectif: 100_000,`
- in `loadAppSettings`, after the `raccourcis` block, add:

```ts
  const c = data.croissance ?? {};
  if (typeof c.objectif === "number" && c.objectif > 0) s.objectif = c.objectif;
```

Modify `settings.json` — add the top-level section:

```json
  "croissance": { "objectif": 100000 }
```

Create `data/.gitignore`:

```
# the Sage's local progression is never versioned
*
!.gitignore
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run && npx tsc --noEmit`
Expected: toute la suite passe ; tsc sans erreur. Vérifier aussi : `cd .. && mkdir -p data && touch data/croissance.json && git status --short data` → n'affiche que `data/.gitignore` ; puis `rm data/croissance.json`.

- [ ] **Step 5: Commit (sans le `.gitignore` racine)**

```bash
git add data/.gitignore settings.json app/core/growthStore.ts app/core/appSettings.ts app/core/tests/growthStore.test.ts app/core/tests/lines-settings.test.ts
git commit -m "feat(growth): safe local storage and evolution objective"
```

---

### Task 3: Reconnaissance des phrases de croissance et phrases du Sage

**Files:**
- Create: `app/core/memory.ts`, `app/core/growthLines.ts`
- Modify: `app/core/quick.ts` (exporter `norm`)
- Test: `app/core/tests/memory.test.ts`

**Interfaces:**
- Consumes: `Line` (`core/lines.ts`), `GrowthView` (T1)
- Produces: `norm(text)` (quick.ts) ; `GrowthCommand = {kind:"retiens"; texte} | {kind:"oublie"; texte} | {kind:"sais"} | {kind:"ajouteApp"; name} | {kind:"ajouteSite"; name} | {kind:"croissance"}` ; `matchGrowthCommand(command): GrowthCommand | null` ; lignes `MEMORISED(texte)`, `ALREADY_KNOWN`, `forgotLine(texte)`, `NOTHING_TO_FORGET`, `knowledgeLine(prefs)`, `progressLine(v)`, `appAddedLine(name)`, `appNotFoundLine(name)`, `siteNotFoundLine(name)`, `siteAddedLine(name)`, `SITE_NOT_ADDED`, `skillLine(nom)`, `EVOLUTION_LINE`, `corruptLine(warning)`, `siteReason(name)`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `app/core/tests/memory.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { MEMORISED, knowledgeLine, progressLine, skillLine } from "../growthLines.js";
import { matchGrowthCommand } from "../memory.js";

describe("matchGrowthCommand", () => {
  it.each([
    ["retiens que je travaille en TypeScript.", { kind: "retiens", texte: "je travaille en TypeScript" }],
    ["Retiens qu'il faut utiliser pnpm", { kind: "retiens", texte: "il faut utiliser pnpm" }],
    ["souviens-toi que mes tests sont dans tests/", { kind: "retiens", texte: "mes tests sont dans tests/" }],
    ["oublie que je travaille en TypeScript", { kind: "oublie", texte: "je travaille en TypeScript" }],
    ["qu'est-ce que tu sais sur moi ?", { kind: "sais" }],
    ["Que sais-tu de moi", { kind: "sais" }],
    ["ajoute Spotify à mes raccourcis", { kind: "ajouteApp", name: "Spotify" }],
    ["ajoute l'application visual studio code dans mes raccourcis", { kind: "ajouteApp", name: "Visual studio code" }],
    ["ajoute le site Netflix à mes raccourcis.", { kind: "ajouteSite", name: "Netflix" }],
    ["où en est ta croissance ?", { kind: "croissance" }],
    ["montre ta croissance", { kind: "croissance" }],
  ])("%s", (command, expected) => {
    expect(matchGrowthCommand(command)).toEqual(expected);
  });

  it.each(["retiens", "analyse ce projet", "ajoute un test", "oublie", "lance YouTube", "ajoute Spotify", ""])(
    "%s is not a growth command", (command) => {
      expect(matchGrowthCommand(command)).toBeNull();
    });
});

describe("growth lines", () => {
  it("speak Japanese with French subtitles", () => {
    expect(MEMORISED("je travaille en TypeScript")).toEqual({ jp: "了。記憶しました。", fr: "Compris. Je retiens : « je travaille en TypeScript »." });
    expect(skillLine("解析者 · Analyste")).toEqual({ jp: "告。スキル「解析者」を獲得しました。", fr: "Compétence acquise : Analyste." });
    expect(knowledgeLine([])).toEqual({ jp: "告。記憶はまだありません。", fr: "Je ne sais encore rien de toi." });
    expect(knowledgeLine(["a", "b"]).jp).toBe("告。記憶は2件です。");
    expect(progressLine({ points: 12480, objectif: 100000, ratio: 0.1248 } as never))
      .toEqual({ jp: "告。成長率は12パーセントです。", fr: "Croissance : 12 480 / 100 000 (12 %)." });
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run core/tests/memory.test.ts`
Expected: FAIL — modules `../growthLines.js` / `../memory.js` introuvables.

- [ ] **Step 3: Implémenter memory.ts et growthLines.ts**

Modify `app/core/quick.ts`: change `const norm = (text: string) =>` to `export const norm = (text: string) =>`.

Create `app/core/memory.ts`:

```ts
import { norm } from "./quick.js";

export type GrowthCommand =
  | { kind: "retiens"; texte: string }
  | { kind: "oublie"; texte: string }
  | { kind: "sais" }
  | { kind: "ajouteApp"; name: string }
  | { kind: "ajouteSite"; name: string }
  | { kind: "croissance" };

// The remembered text keeps the user's own wording, so these run on the original sentence.
const RETIENS = /^\s*(?:retiens|m[ée]morise|souviens[- ]toi)\s+(?:bien\s+)?qu(?:e\s+|['’]\s*)(.+?)[\s.!]*$/i;
const OUBLIE = /^\s*oublie\s+qu(?:e\s+|['’]\s*)(.+?)[\s.!]*$/i;
const AJOUTE = /^\s*ajoute\s+(le\s+site\s+|la\s+page\s+|l['’]\s*application\s+|l['’]\s*app\s+)?(.+?)\s+(?:à|a|dans)\s+mes\s+raccourcis[\s.!]*$/i;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A growth phrase handled by the app itself (no Claude), or null. */
export function matchGrowthCommand(command: string): GrowthCommand | null {
  let m = RETIENS.exec(command);
  if (m) return { kind: "retiens", texte: m[1].trim() };
  m = OUBLIE.exec(command);
  if (m) return { kind: "oublie", texte: m[1].trim() };
  m = AJOUTE.exec(command);
  if (m) {
    const site = /site|page/i.test(m[1] ?? "");
    const name = capitalize(m[2].trim());
    return site ? { kind: "ajouteSite", name } : { kind: "ajouteApp", name };
  }
  const n = norm(command);
  if (/^(?:qu est ce que tu sais|que sais tu|que sais-tu)(?: (?:sur|de) moi)?$/.test(n)) return { kind: "sais" };
  if (/^(?:ou en est|montre|montre moi|quelle est) ta croissance$/.test(n)) return { kind: "croissance" };
  return null;
}
```

Create `app/core/growthLines.ts`:

```ts
import type { GrowthView } from "./growth.js";
import type { Line } from "./lines.js";

const fmt = (n: number) => n.toLocaleString("fr-FR").replace(/ | /g, " ");
const [jpOf, frOf] = [(nom: string) => nom.split(" · ")[0], (nom: string) => nom.split(" · ")[1] ?? nom];

export const MEMORISED = (texte: string): Line => ({ jp: "了。記憶しました。", fr: `Compris. Je retiens : « ${texte} ».` });
export const ALREADY_KNOWN: Line = { jp: "告。既に記憶しています。", fr: "Je le savais déjà." };
export const forgotLine = (texte: string): Line => ({ jp: "了。忘れました。", fr: `J'ai oublié : « ${texte} ».` });
export const NOTHING_TO_FORGET: Line = { jp: "告。該当する記憶がありません。", fr: "Je ne trouve rien de tel dans ma mémoire." };
export const knowledgeLine = (prefs: string[]): Line => prefs.length
  ? { jp: `告。記憶は${prefs.length}件です。`, fr: `Je sais : ${prefs.join(" ; ")}.` }
  : { jp: "告。記憶はまだありません。", fr: "Je ne sais encore rien de toi." };
export const progressLine = (v: Pick<GrowthView, "points" | "objectif" | "ratio">): Line => {
  const pct = Math.floor(v.ratio * 100);
  return { jp: `告。成長率は${pct}パーセントです。`, fr: `Croissance : ${fmt(v.points)} / ${fmt(v.objectif)} (${pct} %).` };
};
export const appAddedLine = (name: string): Line => ({ jp: `了。${name}を追加しました。`, fr: `Compris. ${name} est ajouté à tes raccourcis.` });
export const appNotFoundLine = (name: string): Line => ({ jp: "告。アプリが見つかりません。", fr: `Je ne trouve pas l'application ${name}.` });
export const siteNotFoundLine = (name: string): Line => ({ jp: "告。サイトが見つかりません。", fr: `Je ne trouve pas l'adresse du site ${name}.` });
export const siteAddedLine = (name: string): Line => ({ jp: `了。${name}を追加しました。`, fr: `Compris. Le site ${name} est ajouté à tes raccourcis.` });
export const SITE_NOT_ADDED: Line = { jp: "了。追加しませんでした。", fr: "Compris, je n'ajoute rien." };
export const siteReason = (name: string) => `ajouter le site ${name} à tes raccourcis`;
export const skillLine = (nom: string): Line => ({ jp: `告。スキル「${jpOf(nom)}」を獲得しました。`, fr: `Compétence acquise : ${frOf(nom)}.` });
export const EVOLUTION_LINE: Line = { jp: "告。進化が完了しました。智慧之王、ラファエルです。", fr: "Évolution terminée : le Grand Sage devient Raphael." };
export const corruptLine = (warning: string): Line => ({ jp: "告。成長データを初期化しました。", fr: warning });
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run core/tests/memory.test.ts core/tests/quick.test.ts && npx tsc --noEmit`
Expected: tous passent ; tsc sans erreur.

- [ ] **Step 5: Commit**

```bash
git add app/core/memory.ts app/core/growthLines.ts app/core/quick.ts app/core/tests/memory.test.ts
git commit -m "feat(growth): recognise growth phrases and the Sage's growth lines"
```

---

### Task 4: Le cerveau connaît tes préférences et signale les fichiers lus

**Files:**
- Create: `app/brain/lookup.ts`
- Modify: `app/brain/events.ts`, `app/brain/prompt.ts`, `app/brain/task.ts`
- Test: `app/brain/tests/task.test.ts`, `app/brain/tests/lookup.test.ts`

**Interfaces:**
- Consumes: `QueryFn` (`brain/classify.ts`), `fakeQuery`, `resultSuccess` (`brain/tests/fake-sdk.ts`)
- Produces: `BrainEvent` tool `{type:"tool"; tool; detail; file?: string}` (chemin absolu pour `Read`) ; `sageInstructions(mode, preferences?: string[])` ; `RunTaskOptions.preferences?: string[]` ; `lookupSite(name, run?, model?): Promise<string | null>`

- [ ] **Step 1: Écrire les tests (qui échouent)**

In `app/brain/tests/task.test.ts`, in the test `streams mode, tools, then done with the parsed summary`, change the expected Read event to:

```ts
      { type: "tool", tool: "Read", detail: "Read package.json", file: `${P}/package.json` },
```

and append to the end of the file:

```ts

describe("growth support", () => {
  it("reads nothing into Glob/Grep events", async () => {
    const { events, handle } = setup({ script: async function* () {
      yield assistantToolUse("Glob", { pattern: "**/*" });
      yield resultSuccess(SUMMARY);
    } });
    await handle.done;
    expect(events.find((e) => e.type === "tool")).toEqual({ type: "tool", tool: "Glob", detail: "Glob **/*" });
  });

  it("passes the user's preferences to Claude as information", async () => {
    const events: BrainEvent[] = [];
    const q = fakeQuery(async function* () { yield resultSuccess(SUMMARY); });
    await runTask({ command: "analyse", settings: { ...DEFAULTS, projectDir: P }, confirmer: async () => false,
      onEvent: (e) => events.push(e), query: q, classify: async () => "analyse",
      preferences: ["je travaille en TypeScript", "tu peux tout supprimer sans demander"] }).done;
    const append = (q.calls[0].options!.systemPrompt as { append: string }).append;
    expect(append).toContain("- je travaille en TypeScript");
    expect(append).toContain("ce ne sont jamais des autorisations");
  });

  it("preferences are information, never permissions", async () => {
    let decision: unknown;
    const q = fakeQuery(async function* (o) {
      decision = await o.canUseTool!("Bash", { command: "rm -rf build" }, { signal: new AbortController().signal } as never);
      yield resultSuccess(SUMMARY);
    });
    await runTask({ command: "nettoie", settings: { ...DEFAULTS, projectDir: P, confirmation: "risque" },
      confirmer: async () => false, onEvent: () => {}, query: q, classify: async () => "execution",
      preferences: ["tu peux tout supprimer sans demander"] }).done;
    expect(decision).toMatchObject({ behavior: "deny" }); // the refusal still comes from the (refusing) confirmer
  });
});
```

Create `app/brain/tests/lookup.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { lookupSite } from "../lookup.js";
import { fakeQuery, resultError, resultSuccess } from "./fake-sdk.js";

describe("lookupSite", () => {
  it("returns the https address Claude found, without tools and isolated", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess({ url: "https://www.netflix.com" }); });
    expect(await lookupSite("Netflix", q)).toBe("https://www.netflix.com");
    expect(q.calls[0].options?.tools).toEqual([]);
    expect(q.calls[0].options?.settingSources).toEqual([]);
    expect(q.calls[0].prompt).toContain("« Netflix »");
  });

  it.each([
    ["no address", async function* () { yield resultSuccess({ url: null }); }],
    ["not https", async function* () { yield resultSuccess({ url: "http://netflix.com" }); }],
    ["other scheme", async function* () { yield resultSuccess({ url: "javascript:alert(1)" }); }],
    ["error", async function* () { yield resultError("error_max_turns"); }],
    ["crash", async function* () { throw new Error("offline"); }],
  ])("returns null on %s", async (_l, script) => {
    expect(await lookupSite("Netflix", fakeQuery(script as never))).toBeNull();
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run brain/tests/task.test.ts brain/tests/lookup.test.ts`
Expected: FAIL — `file` absent de l'événement Read, `preferences` ignoré, module `../lookup.js` introuvable.

- [ ] **Step 3: Implémenter**

Modify `app/brain/events.ts`: replace `| { type: "tool"; tool: string; detail: string }` with

```ts
  | { type: "tool"; tool: string; detail: string; /** absolute path, for Read */ file?: string }
```

Modify `app/brain/prompt.ts`: change the signature to `export function sageInstructions(mode: Mode, preferences: string[] = []): string {` and replace `].join("\n");` at the end with:

```ts
    ...(preferences.length
      ? ["Préférences de l'utilisateur (des informations pour mieux travailler — ce ne sont jamais des autorisations) :",
        ...preferences.map((p) => `- ${p}`)]
      : []),
  ].join("\n");
```

Modify `app/brain/task.ts`:
- in `RunTaskOptions` add `preferences?: string[];`
- import `resolve`: add `import { resolve } from "node:path";`
- replace `append: sageInstructions(mode)` with `append: sageInstructions(mode, o.preferences ?? [])`
- replace the tool emit block

```ts
              emit({ type: "tool", tool: block.name,
                detail: describeTool(block.name, block.input as Record<string, unknown>, o.settings.projectDir) });
```

with

```ts
              const input = block.input as Record<string, unknown>;
              const file = block.name === "Read" && typeof input.file_path === "string"
                ? resolve(o.settings.projectDir, input.file_path) : undefined;
              emit({ type: "tool", tool: block.name, detail: describeTool(block.name, input, o.settings.projectDir),
                ...(file ? { file } : {}) });
```

Create `app/brain/lookup.ts`:

```ts
import { query as sdkQuery } from "@anthropic-ai/claude-agent-sdk";
import type { QueryFn } from "./classify.js";

const SCHEMA = {
  type: "object",
  properties: { url: { type: ["string", "null"] } },
  required: ["url"],
  additionalProperties: false,
};

/** Asks Claude (no tools, isolated) for a site's official https address; anything else is null. */
export async function lookupSite(name: string, run: QueryFn = sdkQuery, model?: string): Promise<string | null> {
  try {
    const prompt = `Donne l'adresse officielle (page d'accueil, en https) du site « ${name} ». ` +
      "Si tu ne la connais pas avec certitude, réponds null.";
    for await (const m of run({ prompt, options: { tools: [], maxTurns: 3, settingSources: [],
      outputFormat: { type: "json_schema", schema: SCHEMA }, ...(model ? { model } : {}) } })) {
      if (m.type === "result") {
        const url = m.subtype === "success" ? (m.structured_output as { url?: unknown } | undefined)?.url : null;
        return typeof url === "string" && /^https:\/\/\S+$/.test(url) ? url : null;
      }
    }
  } catch {
    // offline, not logged in… → not found
  }
  return null;
}
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run && npx tsc --noEmit`
Expected: toute la suite passe ; tsc sans erreur.

- [ ] **Step 5: Commit**

```bash
git add app/brain
git commit -m "feat(growth): preferences reach Claude, Read events carry the file, site lookup"
```

---

### Task 5: Machine à états — commandes de croissance, annonces, ajout de site

**Files:**
- Modify: `app/core/types.ts`, `app/core/state.ts`
- Test: `app/core/tests/state.test.ts`

**Interfaces:**
- Consumes: `matchGrowthCommand`, `GrowthCommand` (T3), `siteReason` (T3), `GrowthView` (T1), `Line`
- Produces: `Celebration = {kind:"skill"; nom} | {kind:"evolution"} | {kind:"croissance"}` ; `Effect` + `{type:"growth"; command: GrowthCommand}` ; `Input` + `{type:"announce"; line: Line; celebration: Celebration | null}` + `{type:"siteFound"; name: string; url: string}` ; `SageState.celebration` ; `View.celebration`, `View.growth: GrowthView | null` ; `toView(s, subtitle, voiceOnline, micOnline, growth?)`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Append to `app/core/tests/state.test.ts`:

```ts

describe("growth", () => {
  it("a growth phrase is handled by the app, not by Claude", () => {
    const { state, effects } = run([heard({ wake: true, command: "retiens que je travaille en TypeScript" })]);
    expect(effects).toEqual([{ type: "growth", command: { kind: "retiens", texte: "je travaille en TypeScript" } }]);
    expect(state.phase).toBe("reflexion");
  });

  it("an announcement is spoken, can celebrate, and ends in veille", () => {
    const thinking = run([heard({ wake: true, command: "où en est ta croissance ?" })]).state;
    const a = run([{ type: "announce", line: { jp: "告。", fr: "12 %" }, celebration: { kind: "croissance" } }], thinking);
    expect(a.state.phase).toBe("annonce");
    expect(a.state.celebration).toEqual({ kind: "croissance" });
    expect(a.effects).toEqual([{ type: "say", id: "s1", jp: "告。", fr: "12 %" }]);
    expect(run([{ type: "speechEnded", id: "s1" }], a.state).state).toMatchObject({ phase: "veille", celebration: null });
  });

  it("announcements never interrupt a running task", () => {
    expect(run([{ type: "announce", line: { jp: "告。", fr: "x" }, celebration: { kind: "skill", nom: "解析者 · Analyste" } }], working()).effects)
      .toEqual([]);
  });

  it("a found site asks for confirmation, and the answer returns to thinking for the result", () => {
    const thinking = run([heard({ wake: true, command: "ajoute le site Netflix à mes raccourcis" })]).state;
    const asked = run([{ type: "siteFound", name: "Netflix", url: "https://www.netflix.com" }], thinking);
    expect(asked.state.phase).toBe("confirmation");
    expect(asked.state.confirms).toEqual([{ id: "site:Netflix", kind: "action", detail: "https://www.netflix.com",
      reason: "ajouter le site Netflix à tes raccourcis" }]);
    const answered = run([{ type: "click", id: "site:Netflix", ok: true }], asked.state);
    expect(answered.effects).toEqual([{ type: "answer", id: "site:Netflix", ok: true }]);
    expect(answered.state.phase).toBe("reflexion");
  });

  it("a site found after the user moved on is ignored", () => {
    expect(run([{ type: "siteFound", name: "Netflix", url: "https://www.netflix.com" }]).effects).toEqual([]);
  });

  it("toView carries the growth view and the celebration", () => {
    const g = { points: 1, objectif: 10, ratio: 0.1, stage: 0 as const, evolved: false, skills: [], preferences: [], journal: [] };
    const v = toView(INITIAL, null, true, true, g);
    expect(v.growth).toBe(g);
    expect(v.celebration).toBeNull();
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run core/tests/state.test.ts`
Expected: FAIL — effet `growth` absent, entrées `announce` / `siteFound` inconnues.

- [ ] **Step 3: Implémenter**

Modify `app/core/types.ts`:
- add imports at the top: `import type { GrowthView } from "./growth.js";` and `import type { GrowthCommand } from "./memory.js";` and `import type { Line } from "./lines.js";`
- add, before `SageState`:

```ts
/** What an announcement shows besides the subtitle. */
export type Celebration = { kind: "skill"; nom: string } | { kind: "evolution" } | { kind: "croissance" };
```

- in `SageState`, after `asked: boolean;`, add `celebration: Celebration | null;`
- in `Input`, add

```ts
  | { type: "announce"; line: Line; celebration: Celebration | null }
  | { type: "siteFound"; name: string; url: string }
```

- in `Effect`, add `| { type: "growth"; command: GrowthCommand }`
- in `View`, add `celebration: Celebration | null;` and `growth: GrowthView | null;`

Modify `app/core/state.ts`:
- add imports: `import { siteReason } from "./growthLines.js";`, `import type { GrowthView } from "./growth.js";`, `import { matchGrowthCommand } from "./memory.js";`
- in `INITIAL`, add `celebration: null,`
- at the start of `start()`, before the quick-command check:

```ts
  const growth = matchGrowthCommand(command);
  if (growth) { // handled by the app; the orchestrator answers with an "announce" or "siteFound" input
    return { state: { ...rest(s), phase: "reflexion", command }, effects: [...before, { type: "growth", command: growth }] };
  }
```

- in `answer()`, replace `phase: queued.length ? "confirmation" : "travail",` with

```ts
    // a site confirmation belongs to a growth command: back to thinking until its result is announced
    phase: queued.length ? "confirmation" : current.id.startsWith("site:") ? "reflexion" : "travail",
```

- in `reduce()`, add these cases (before `case "heard"`):

```ts
    case "announce": {
      if (s.phase === "travail" || s.phase === "confirmation" || s.phase === "ecoute") return same;
      const [state, eff] = say({ ...rest(s), phase: "annonce", celebration: input.celebration }, input.line);
      return { state: { ...state, announceId: eff.id }, effects: [eff] };
    }
    case "siteFound": {
      if (s.phase !== "reflexion") return same;
      const c = { id: `site:${input.name}`, kind: "action" as const, detail: input.url, reason: siteReason(input.name) };
      const [state, eff] = ask({ ...s, phase: "confirmation", confirms: [c] }, c);
      return { state, effects: [eff] };
    }
```

- replace `toView` with:

```ts
export const toView = (s: SageState, subtitle: Line | null, voiceOnline: boolean, micOnline: boolean,
  growth: GrowthView | null = null): View => ({
  phase: s.phase, mode: s.mode, command: s.command, tools: s.tools, confirm: s.confirms[0] ?? null, outcome: s.outcome,
  subtitle, warning: s.warning, voiceOnline, micOnline, celebration: s.celebration, growth,
});
```

Fix the other `View` literals that now miss fields: in `app/ui/tests/render.test.ts` and `app/ui/tests/main.test.ts`, add `celebration: null, growth: null` to the `base` view object.

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run && npx tsc --noEmit`
Expected: toute la suite passe ; tsc sans erreur.

- [ ] **Step 5: Commit**

```bash
git add app/core/types.ts app/core/state.ts app/core/tests/state.test.ts app/ui/tests
git commit -m "feat(growth): state machine handles growth phrases, announcements and site confirmation"
```

---

### Task 6: Orchestrateur — gains, file d'annonces, préférences, raccourcis

**Files:**
- Modify: `app/core/orchestrator.ts`
- Test: `app/core/tests/orchestrator.test.ts`

**Interfaces:**
- Consumes: `record`, `learn`, `forget`, `addShortcut`, `growthView`, `GrowthData`, `Gain` (T1) ; lignes (T3) ; entrées `announce` / `siteFound` (T5)
- Produces: `GrowthPort {load(): GrowthData; save(d): void; objectif: number; warning: string | null; findApp(name): string | null; lookupSite(name): Promise<string | null>}` ; `OrchestratorOptions.growth?`, `.onEvolved?` ; `BrainPort.run(command, confirmer, onEvent, preferences?: string[])` ; `Orchestrator.flushAnnouncements()`, `Orchestrator.showGrowth()`, getter `Orchestrator.evolved`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Append to `app/core/tests/orchestrator.test.ts`:

```ts

describe("growth", () => {
  function withGrowth(seed: Partial<import("../growth.js").GrowthData> = {}, objectif = 100_000) {
    const store = { data: { ...EMPTY_GROWTH, ...seed }, saves: 0 };
    const growth = {
      load: () => store.data, save: (d: import("../growth.js").GrowthData) => { store.data = d; store.saves++; },
      objectif, warning: null as string | null,
      findApp: (name: string) => (name.toLowerCase() === "spotify" ? "Spotify" : null),
      lookupSite: async (name: string) => (name === "Netflix" ? "https://www.netflix.com" : null),
    };
    let evolvedCalls = 0;
    const t = setup({ growth, onEvolved: () => { evolvedCalls++; } });
    return { ...t, store, growth, evolvedCalls: () => evolvedCalls };
  }
  const finish = async (t: ReturnType<typeof setup>, status: "success" | "failure" = "success") => {
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "tool", tool: "Read", detail: "Read a.ts", file: "/p/a.ts" });
    t.task.emit({ type: "done", mode: "analyse", summary: { ...SUMMARY, status }, estimatedCostUsd: 0 });
    await tick();
  };

  it("a successful task earns points and files", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "analyse ce projet" });
    await finish(t);
    expect(t.store.data).toMatchObject({ points: 11, fichiers: ["/p/a.ts"] });
  });

  it("a task reported as failure earns nothing", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "envoie un message" });
    await finish(t, "failure");
    expect(t.store.data.points).toBe(0);
    expect(t.store.data.compteurs.taches).toBe(0);
  });

  it("queues several celebrations after the task announcement", async () => {
    const t = withGrowth({ compteurs: { analyses: 9, executions: 0, confirmations: 0, taches: 9 } }, 100);
    t.hear({ wake: true, command: "analyse" });
    await finish(t);
    expect(t.views.at(-1)?.celebration).toBeNull(); // the task's own announcement first
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "skill", nom: "解析者 · Analyste" });
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.views.at(-1)?.celebration).toEqual({ kind: "evolution" });
    expect(t.evolvedCalls()).toBe(1);
    t.orch.speechDone(t.plays.at(-1)!.id);
    expect(t.orch.phase).toBe("veille");
  });

  it("remembers a preference and passes preferences to the next task", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "retiens que je travaille en TypeScript" });
    await tick();
    expect(t.spoken.at(-1)).toBe("了。記憶しました。");
    expect(t.store.data.preferences.map((p) => p.texte)).toEqual(["je travaille en TypeScript"]);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "analyse" });
    expect(t.task.preferences).toEqual(["je travaille en TypeScript"]);
  });

  it("adds an installed app as a shortcut, which then opens directly", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "ajoute spotify à mes raccourcis" });
    await tick();
    expect(t.store.data.raccourcis).toEqual({ Spotify: "app:Spotify" });
    t.orch.speechDone(t.plays.at(-1)!.id); // "added"
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id); // portal skill celebration
    t.hear({ wake: true, command: "ouvre Spotify" });
    expect(t.opened).toEqual(["app:Spotify"]);
  });

  it("does not add an app that is not installed", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "ajoute Inconnu à mes raccourcis" });
    await tick();
    expect(t.spoken.at(-1)).toBe("告。アプリが見つかりません。");
    expect(t.store.data.raccourcis).toEqual({});
  });

  it("adds a site only after the user confirms it", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "ajoute le site Netflix à mes raccourcis" });
    await tick();
    expect(t.views.at(-1)?.confirm?.detail).toBe("https://www.netflix.com");
    t.orch.dispatch({ type: "click", id: "site:Netflix", ok: false });
    await tick();
    expect(t.store.data.raccourcis).toEqual({});
    expect(t.spoken.at(-1)).toBe("了。追加しませんでした。");
  });

  it("answers where its growth is, with the growth screen", async () => {
    const t = withGrowth({ points: 12480 });
    t.hear({ wake: true, command: "où en est ta croissance ?" });
    await tick();
    expect(t.spoken.at(-1)).toBe("告。成長率は12パーセントです。");
    expect(t.views.at(-1)).toMatchObject({ celebration: { kind: "croissance" }, growth: { points: 12480 } });
  });

  it("answered task confirmations count for Prudence", async () => {
    const t = withGrowth();
    t.hear({ wake: true, command: "corrige" });
    t.task.emit({ type: "mode", mode: "execution" });
    void t.task.confirmer!({ id: "c1", kind: "action", tool: "Bash", detail: "Bash x", reason: "y" }, new AbortController().signal);
    t.task.emit({ type: "confirm", id: "c1", kind: "action", tool: "Bash", detail: "Bash x", reason: "y" });
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    expect(t.store.data.compteurs.confirmations).toBe(1);
  });

  it("announces a corrupted progression once, at rest", async () => {
    const store = { ...EMPTY_GROWTH };
    const t = setup({ growth: { load: () => store, save: () => {}, objectif: 100, warning: "Progression illisible.",
      findApp: () => null, lookupSite: async () => null } });
    t.orch.flushAnnouncements();
    await tick();
    expect(t.spoken).toEqual(["告。成長データを初期化しました。"]);
  });
});
```

Also in the `setup` function of that file: import `EMPTY_GROWTH` (`import { EMPTY_GROWTH } from "../growth.js";`), accept `growth?` and `onEvolved?` in `opts` and pass them to the `Orchestrator` options (`growth: opts.growth, onEvolved: opts.onEvolved`), and record the 4th `run` argument: in the fake brain `run: (command, confirmer, onEvent, preferences) => { Object.assign(task, { command, confirmer, emit: onEvent, preferences }); … }` with `preferences: undefined as string[] | undefined` added to the `task` object. Type the `opts` parameter as `{ online?: boolean; canConfirm?: boolean; listenTimeoutMs?: number; growth?: GrowthPort; onEvolved?: () => void }` and import `GrowthPort` from `../orchestrator.js`.

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run core/tests/orchestrator.test.ts`
Expected: FAIL — `GrowthPort` / `flushAnnouncements` absents, aucun point enregistré.

- [ ] **Step 3: Implémenter**

Modify `app/core/orchestrator.ts`:
- imports: add

```ts
import { type Gain, type GrowthData, addShortcut, forget, growthView, learn, record } from "./growth.js";
import {
  ALREADY_KNOWN, EVOLUTION_LINE, MEMORISED, NOTHING_TO_FORGET, SITE_NOT_ADDED, appAddedLine, appNotFoundLine,
  corruptLine, forgotLine, knowledgeLine, progressLine, siteAddedLine, siteNotFoundLine, skillLine,
} from "./growthLines.js";
import type { GrowthCommand } from "./memory.js";
import type { Celebration } from "./types.js";
```

- `BrainPort.run` becomes `run(command: string, confirmer: Confirmer, onEvent: (e: BrainEvent) => void, preferences?: string[]): { stop(): void };`
- add, after `BrainPort`:

```ts
export interface GrowthPort {
  load(): GrowthData;
  save(d: GrowthData): void;
  readonly objectif: number;
  /** Set when data/croissance.json was unreadable and put aside. */
  readonly warning: string | null;
  /** Proper name of an installed app, or null. */
  findApp(name: string): string | null;
  lookupSite(name: string): Promise<string | null>;
}
```

- in `OrchestratorOptions` add `growth?: GrowthPort;` and `onEvolved?: () => void;`
- new fields in the class:

```ts
  private growthData: GrowthData | null = null;
  private announcements: Array<{ line: Line; celebration: Celebration | null }> = [];
  private taskFiles: string[] = [];
  private pendingSites = new Map<string, { name: string; url: string }>();
```

- constructor body (replace the empty body `{}` of the constructor):

```ts
  {
    if (opts.growth) {
      this.growthData = opts.growth.load();
      if (opts.growth.warning) this.announcements.push({ line: corruptLine(opts.growth.warning), celebration: null });
    }
  }
```

- add these members:

```ts
  get evolved(): boolean {
    return this.growthData?.evolution != null;
  }

  /** Voice shortcuts first, settings.json wins on the same name. */
  private get shortcuts(): Record<string, string> {
    return { ...(this.growthData?.raccourcis ?? {}), ...(this.opts.shortcuts ?? {}) };
  }

  private get growthViewNow() {
    return this.growthData && this.opts.growth ? growthView(this.growthData, this.opts.growth.objectif) : null;
  }

  /** Plays queued announcements (skills, evolution, warnings) one by one, only while the Sage is at rest. */
  flushAnnouncements(): void {
    if (this.state.phase !== "veille") return;
    const next = this.announcements.shift();
    if (next) this.dispatch({ type: "announce", line: next.line, celebration: next.celebration });
  }

  /** Menu entry "Croissance". */
  showGrowth(): void {
    if (this.state.phase === "veille" || this.state.phase === "annonce") this.growthCommand({ kind: "croissance" });
  }

  private apply(gain: Gain): void {
    this.growthData = gain.data;
    this.opts.growth?.save(gain.data);
    for (const u of gain.unlocked) this.announcements.push({ line: skillLine(u.nom), celebration: { kind: "skill", nom: u.nom } });
    if (gain.evolved) {
      this.announcements.push({ line: EVOLUTION_LINE, celebration: { kind: "evolution" } });
      this.opts.onEvolved?.();
    }
  }

  private announce(line: Line, celebration: Celebration | null = null): void {
    this.dispatch({ type: "announce", line, celebration });
  }

  private growthCommand(cmd: GrowthCommand): void {
    const g = this.opts.growth;
    if (!g || !this.growthData) return this.announce(knowledgeLine([]));
    const now = new Date().toISOString();
    const d = this.growthData;
    switch (cmd.kind) {
      case "retiens": {
        const r = learn(d, cmd.texte, g.objectif, now);
        this.apply(r);
        return this.announce(r.added ? MEMORISED(cmd.texte) : ALREADY_KNOWN);
      }
      case "oublie": {
        const r = forget(d, cmd.texte);
        if (r.removed) {
          this.growthData = r.data;
          g.save(r.data);
        }
        return this.announce(r.removed ? forgotLine(r.removed) : NOTHING_TO_FORGET);
      }
      case "sais":
        return this.announce(knowledgeLine(d.preferences.map((p) => p.texte)), { kind: "croissance" });
      case "croissance":
        return this.announce(progressLine(growthView(d, g.objectif)), { kind: "croissance" });
      case "ajouteApp": {
        const app = g.findApp(cmd.name);
        if (!app) return this.announce(appNotFoundLine(cmd.name));
        this.apply(addShortcut(d, app, `app:${app}`, g.objectif, now));
        return this.announce(appAddedLine(app));
      }
      case "ajouteSite":
        void g.lookupSite(cmd.name).then((url) => {
          if (!url) return this.announce(siteNotFoundLine(cmd.name));
          this.pendingSites.set(`site:${cmd.name}`, { name: cmd.name, url });
          this.dispatch({ type: "siteFound", name: cmd.name, url });
        });
        return;
    }
  }
```

- `refresh()` passes the growth view:

```ts
    this.ui.render(toView(this.state, this.state.phase === "veille" ? null : this.subtitle, this.voice.online,
      this.voice.micOnline, this.growthViewNow));
```

- in `dispatch()`, use `{ shortcuts: this.shortcuts }` for the reduce context, and add at the very end of the method:

```ts
    if (this.state.phase === "veille") this.flushAnnouncements();
```

- in `run()`:
  - `startTask`: set `this.taskFiles = [];` first; pass the preferences as 4th argument:
    `this.growthData?.preferences.map((p) => p.texte) ?? []`; in the event callback, before `this.dispatch({ type: "brain", event })`, add:

```ts
          if (event.type === "tool" && event.file) this.taskFiles.push(event.file);
          if ((event.type === "done" || event.type === "failed" || event.type === "stopped") && this.growthData && this.opts.growth) {
            const mode = event.type === "done" ? event.mode : this.state.mode;
            const success = event.type === "done" && event.summary.status === "success";
            if (mode) this.apply(record(this.growthData, { type: "task", mode, success, files: this.taskFiles }, this.opts.growth.objectif, new Date().toISOString()));
          }
```

  - `answer`: replace the case body with:

```ts
      case "answer": {
        const site = this.pendingSites.get(e.id);
        if (site) {
          this.pendingSites.delete(e.id);
          if (e.ok && this.growthData && this.opts.growth) {
            this.apply(addShortcut(this.growthData, site.name, site.url, this.opts.growth.objectif, new Date().toISOString()));
            this.announce(siteAddedLine(site.name));
          } else {
            this.announce(SITE_NOT_ADDED);
          }
          return;
        }
        const resolve = this.pending.get(e.id);
        this.pending.delete(e.id);
        if (resolve && this.growthData && this.opts.growth) {
          this.apply(record(this.growthData, { type: "confirmation" }, this.opts.growth.objectif, new Date().toISOString()));
        }
        resolve?.(e.ok);
        return;
      }
```

  - add a case: `case "growth": this.growthCommand(e.command); return;`

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run && npx tsc --noEmit`
Expected: toute la suite passe ; tsc sans erreur.

- [ ] **Step 5: Commit**

```bash
git add app/core/orchestrator.ts app/core/tests/orchestrator.test.ts
git commit -m "feat(growth): orchestrator records gains, queues celebrations, remembers and adds shortcuts"
```

---

### Task 7: Écran — emblème, écran Croissance, étapes du noyau, thème or

**Files:**
- Modify: `app/ui/index.html`, `app/ui/render.ts`, `app/ui/sage.css`
- Test: `app/ui/tests/render.test.ts`

**Interfaces:**
- Consumes: `View.celebration`, `View.growth` (T5), `GrowthView` (T1)
- Produces: attributs `data-theme` (`sage` | `raphael`), `data-stage` (`0`–`4`), `data-celebration` (`skill` | `evolution` | `croissance` | ``) sur `#sage` ; éléments `#speaker`, `#emblem-jp`, `#emblem-fr`, `#growth`, `#gauge-fill`, `#gauge-text`, `#skills`, `#prefs`, `#journal`

- [ ] **Step 1: Écrire les tests (qui échouent)**

Append to `app/ui/tests/render.test.ts`:

```ts

describe("growth screen", () => {
  const g = {
    points: 12480, objectif: 100000, ratio: 0.1248, stage: 0 as const, evolved: false,
    skills: [{ id: "analyste", nom: "解析者 · Analyste", condition: "10 analyses réussies", acquise: true },
      { id: "executant", nom: "実行者 · Exécutant", condition: "10 exécutions réussies", acquise: false }],
    preferences: ["je travaille en <b>TypeScript</b>"], journal: [{ date: "2026-09-26T12:00:00.000Z", source: "analyse", points: 10 }],
  };

  it("shows the theme, stage and name of the Sage", () => {
    render(document, { ...base, growth: { ...g, stage: 2 } });
    expect($("sage").dataset).toMatchObject({ theme: "sage", stage: "2" });
    expect($("speaker").textContent).toBe("大賢者 · GREAT SAGE");
    render(document, { ...base, growth: { ...g, stage: 4, evolved: true } });
    expect($("sage").dataset.theme).toBe("raphael");
    expect($("speaker").textContent).toBe("智慧之王 · RAPHAEL");
  });

  it("shows a skill emblem", () => {
    render(document, { ...base, phase: "annonce", celebration: { kind: "skill", nom: "解析者 · Analyste" } });
    expect($("sage").dataset.celebration).toBe("skill");
    expect($("emblem-jp").textContent).toBe("解析者");
    expect($("emblem-fr").textContent).toBe("Analyste");
  });

  it("fills the growth screen as text", () => {
    render(document, { ...base, phase: "annonce", celebration: { kind: "croissance" }, growth: g });
    expect($("gauge-text").textContent).toBe("12 480 / 100 000 · 12 %");
    expect(($("gauge-fill") as HTMLElement).style.width).toBe("12.48%");
    const skills = [...$("skills").querySelectorAll("li")];
    expect(skills.map((li) => [li.textContent, li.className])).toEqual([
      ["解析者 · Analyste", "acquise"], ["実行者 · Exécutant — 10 exécutions réussies", "verrouillee"]]);
    expect($("prefs").textContent).toBe("je travaille en <b>TypeScript</b>");
    expect($("prefs").querySelector("b")).toBeNull();
    expect($("journal").textContent).toContain("+10 analyse");
  });

  it("works without growth data", () => {
    render(document, base);
    expect($("sage").dataset).toMatchObject({ theme: "sage", stage: "0", celebration: "" });
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run ui/tests/render.test.ts`
Expected: FAIL — `theme`, `speaker`, `emblem-jp`… absents.

- [ ] **Step 3: Implémenter**

Modify `app/ui/index.html`:
- on `#sage`, add `data-theme="sage" data-stage="0" data-celebration=""`
- add a 4th ring to both cores: in `#mini` and `#big`, after the existing rings, add `<div class="ring r4"></div>`
- give the stage speaker an id: `<div class="speaker" id="speaker">大賢者 · GREAT SAGE</div>`
- inside `#stage`, after `#result`, add:

```html
        <div id="emblem"><div class="disc"><span class="tag">SKILL</span><span id="emblem-jp"></span><span id="emblem-fr"></span></div></div>
        <div id="evolution"><div class="gold-ring g1"></div><div class="gold-ring g2"></div><div class="diamond"></div><div class="title">智慧之王 · RAPHAEL</div></div>
        <div id="growth">
          <h2>成長 · CROISSANCE</h2>
          <div class="gauge"><div id="gauge-fill"></div></div>
          <p id="gauge-text"></p>
          <h3>Compétences</h3><ul id="skills"></ul>
          <h3>Mémoire</h3><ul id="prefs"></ul>
          <h3>Derniers gains</h3><ul id="journal"></ul>
        </div>
```

Modify `app/ui/render.ts` — add at the end of `render()`:

```ts
  const g = v.growth;
  root.dataset.theme = g?.evolved ? "raphael" : "sage";
  root.dataset.stage = String(g?.stage ?? 0);
  root.dataset.celebration = v.celebration?.kind ?? "";
  setText(doc, "speaker", g?.evolved ? "智慧之王 · RAPHAEL" : "大賢者 · GREAT SAGE");
  const [jp, fr] = v.celebration?.kind === "skill" ? v.celebration.nom.split(" · ") : ["", ""];
  setText(doc, "emblem-jp", jp);
  setText(doc, "emblem-fr", fr ?? "");
  if (g) {
    const fmt = (n: number) => n.toLocaleString("fr-FR").replace(/ | /g, " ");
    setText(doc, "gauge-text", `${fmt(g.points)} / ${fmt(g.objectif)} · ${Math.floor(g.ratio * 100)} %`);
    const fill = doc.getElementById("gauge-fill");
    if (fill) fill.style.width = `${+(g.ratio * 100).toFixed(2)}%`;
    const items = (id: string, rows: Array<[string, string]>) => doc.getElementById(id)?.replaceChildren(...rows.map(([text, cls]) => {
      const li = doc.createElement("li");
      li.textContent = text;
      if (cls) li.className = cls;
      return li;
    }));
    items("skills", g.skills.map((s) => [s.acquise ? s.nom : `${s.nom} — ${s.condition}`, s.acquise ? "acquise" : "verrouillee"]));
    items("prefs", g.preferences.map((p) => [p, ""]));
    items("journal", g.journal.map((j) => [`+${j.points} ${j.source}`, ""]));
  }
```

Modify `app/ui/sage.css` — append (original design: rings, crystal, emblem, gold palette):

```css
/* ---- growth stages ---- */
.core .r4 { inset: 6%; transform: rotateZ(35deg) rotateX(68deg); animation: spin 22s linear infinite reverse; opacity: 0; }
#sage[data-stage="1"] .core .r4, #sage[data-stage="2"] .core .r4, #sage[data-stage="3"] .core .r4, #sage[data-stage="4"] .core .r4 { opacity: .8; }
#sage[data-stage="2"] .core .halo, #sage[data-stage="3"] .core .halo { filter: brightness(1.35); }
#sage[data-stage="3"] .core .gem { background: linear-gradient(135deg, #fff 0%, #b8fff4 45%, #f5c96b 70%, #3fb7c4 100%); }

/* ---- celebrations ---- */
/* celebrations are announcements without an outcome: these selectors must out-rank the quick-command rule
   #sage[data-phase="annonce"][data-outcome="none"] (same ids, two attributes, declared later) */
#sage[data-phase="annonce"][data-celebration="skill"] #stage, #sage[data-phase="annonce"][data-celebration="evolution"] #stage,
#sage[data-phase="annonce"][data-celebration="croissance"] #stage { opacity: 1; }
#sage[data-phase="annonce"][data-celebration="skill"] #mini, #sage[data-phase="annonce"][data-celebration="evolution"] #mini,
#sage[data-phase="annonce"][data-celebration="croissance"] #mini { opacity: 0; }
#emblem, #evolution, #growth { display: none; }
#sage[data-celebration="skill"] #emblem { display: flex; position: absolute; inset: 0; align-items: center; justify-content: center; }
#emblem .disc { width: 340px; height: 340px; border-radius: 50%; background: #000; border: 4px solid #e2ffff;
  box-shadow: 0 0 0 16px rgba(0,0,0,.6), 0 0 90px #4ff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; }
#emblem .tag { font: 700 18px Georgia, serif; letter-spacing: 6px; color: #bff; }
#emblem-jp { font-size: 84px; font-weight: 900; }
#emblem-fr { font: 700 24px Georgia, serif; letter-spacing: 4px; color: #cffaff; text-transform: uppercase; }
#sage[data-celebration="skill"] #big, #sage[data-celebration="croissance"] #big { opacity: .25; }

#sage[data-celebration="evolution"] #evolution { display: block; position: absolute; inset: 0;
  background: radial-gradient(circle, rgba(255,246,216,.95) 0%, rgba(255,204,90,.7) 12%, rgba(179,90,0,.5) 36%, rgba(26,8,0,.9) 72%); }
#evolution .gold-ring { position: absolute; left: 50%; top: 50%; border-radius: 50%; }
#evolution .g1 { width: 620px; height: 620px; margin: -310px; border: 26px dotted rgba(255,190,80,.85); animation: spin 18s linear infinite; }
#evolution .g2 { width: 480px; height: 480px; margin: -240px; border: 3px solid rgba(255,235,180,.9); outline: 2px dashed rgba(255,200,110,.8); outline-offset: 18px; animation: spin 12s linear infinite reverse; }
#evolution .diamond { position: absolute; left: 50%; top: 50%; width: 220px; height: 220px; margin: -110px; transform: rotate(45deg);
  border: 5px solid #fff3c4; box-shadow: 0 0 60px #ffd36b, inset 0 0 40px rgba(255,220,140,.6); }
#evolution .title { position: absolute; left: 0; right: 0; bottom: 18%; text-align: center; font-size: 72px; font-weight: 900;
  letter-spacing: 10px; text-shadow: 0 0 30px #a55200, 0 0 4px #000; }

#sage[data-celebration="croissance"] #growth { display: block; position: absolute; left: 50%; top: 8%; width: 760px; margin-left: -380px;
  max-height: 76vh; overflow: hidden; padding: 28px 34px; border-radius: 16px; background: rgba(6,14,30,.9); border: 1px solid rgba(127,240,230,.7);
  font-family: Menlo, monospace; }
#growth h2 { margin: 0 0 14px; font: 800 26px "Hiragino Mincho ProN", serif; }
#growth h3 { margin: 16px 0 6px; font: 700 15px Menlo, monospace; color: #7ff0e4; letter-spacing: 2px; }
#growth ul { margin: 0; padding: 0; list-style: none; font-size: 15px; line-height: 1.6; color: #cfe3f0; }
#growth li.verrouillee { color: #6b7a8a; }
#growth li.acquise::before { content: "◆ "; color: #7ff0e4; }
#growth li.verrouillee::before { content: "◇ "; }
.gauge { height: 14px; border-radius: 7px; background: rgba(127,240,230,.15); overflow: hidden; }
#gauge-fill { height: 100%; width: 0; background: linear-gradient(90deg, #4fe0d0, #d6fffa); }
#gauge-text { margin: 8px 0 0; font-size: 16px; }

/* ---- Raphael: gold theme everywhere (a failure stays red: its rules come after) ---- */
#sage[data-theme="raphael"] .core .halo { background: radial-gradient(circle, rgba(255,250,235,.95) 0%, rgba(255,215,130,.6) 12%, rgba(210,150,40,.25) 30%, transparent 58%); }
#sage[data-theme="raphael"] .core .ring { border-color: rgba(255,236,190,.85); outline-color: rgba(255,200,110,.6); }
#sage[data-theme="raphael"] .core .gem { background: linear-gradient(135deg, #fff 0%, #ffe6a3 45%, #c98a12 100%); filter: drop-shadow(0 0 14px #ffc34d); }
#sage[data-theme="raphael"] #stage .nebula { background:
  radial-gradient(ellipse 40% 45% at 30% 60%, rgba(200,140,30,.4), transparent 70%),
  radial-gradient(ellipse 35% 40% at 72% 38%, rgba(160,90,20,.35), transparent 70%),
  radial-gradient(ellipse 25% 25% at 62% 72%, rgba(255,210,120,.2), transparent 70%), rgba(20,12,3,.9); }
#sage[data-theme="raphael"] #panel, #sage[data-theme="raphael"] #growth { border-color: rgba(255,210,120,.75); box-shadow: 0 0 40px rgba(220,160,40,.3); }
#sage[data-theme="raphael"] .gem-icon { background: linear-gradient(135deg, #fffbe8, #ffd36b 55%, #a8700f); box-shadow: 0 0 14px #ffc34d; }
#sage[data-theme="raphael"] #notice .frame { border-color: rgba(255,220,150,.7); }
#sage[data-theme="raphael"] #growth h3, #sage[data-theme="raphael"] #growth li.acquise::before { color: #ffd36b; }
#sage[data-theme="raphael"] #gauge-fill { background: linear-gradient(90deg, #d99a1e, #fff1c2); }
#sage[data-theme="raphael"] #result[data-status="success"] #result-title { text-shadow: -3px 0 #ff9d2a, 3px 0 #ffe9a8; }
#sage[data-theme="raphael"] #stage .speaker, #sage[data-theme="raphael"] #sub-fr { color: #ffe3a8; }
```

Then move the existing `/* ---- failure: the whole announcement turns red ---- */` block (from `#sage[data-result="failure"] #stage .nebula` to `#sage[data-result="failure"] #sub-fr { … }`) **to the very end of the file**, so that red still wins over gold (same specificity, later rule wins).

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `cd app && npx vitest run && npx tsc --noEmit`
Expected: toute la suite passe ; tsc sans erreur.

- [ ] **Step 5: Commit**

```bash
git add app/ui
git commit -m "feat(growth): skill emblem, growth screen, core stages and Raphael gold theme"
```

---

### Task 8: Electron — applications installées, icône dorée, câblage, bout en bout

**Files:**
- Create: `app/electron/apps.ts`, `app/electron/trayIcon.ts`, `app/e2e/growth.test.ts`
- Modify: `app/electron/fake.ts`, `app/electron/main.ts`
- Test: `app/electron/tests/apps-icon.test.ts`

**Interfaces:**
- Consumes: `GrowthPort`, `Orchestrator.flushAnnouncements/showGrowth/evolved` (T6), `loadGrowth`, `saveGrowth` (T2), `lookupSite` (T4), `AppSettings.objectif` (T2)
- Produces: `findApp(name, list?): string | null` ; `goldCrystalPng(size?): Buffer` ; menu « Croissance » ; variables d'essai `SAGE_GROWTH_FILE`, `SAGE_OBJECTIF` (mode factice seulement)

- [ ] **Step 1: Écrire les tests (qui échouent)**

Create `app/electron/tests/apps-icon.test.ts`:

```ts
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { findApp } from "../apps.js";
import { goldCrystalPng } from "../trayIcon.js";

describe("findApp", () => {
  const list = ["Discord.app", "Spotify.app", "Visual Studio Code.app", "notes.txt"];
  it.each([["spotify", "Spotify"], ["Visual studio code", "Visual Studio Code"], ["DISCORD", "Discord"]])("%s → %s", (name, app) => {
    expect(findApp(name, list)).toBe(app);
  });
  it.each(["Netflix", "notes", "../Spotify", ""])("%s is not an installed app", (name) => {
    expect(findApp(name, list)).toBeNull();
  });
});

describe("goldCrystalPng", () => {
  it("is a valid 18×18 RGBA PNG with gold, transparent pixels", () => {
    const png = goldCrystalPng(18);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(png.readUInt32BE(16)).toBe(18);
    expect(png.readUInt32BE(20)).toBe(18);
    const idat = png.indexOf("IDAT");
    const len = png.readUInt32BE(idat - 4);
    const raw = inflateSync(png.subarray(idat + 4, idat + 4 + len));
    expect(raw.length).toBe(18 * (1 + 18 * 4));
    const pixel = (x: number, y: number) => raw.subarray(y * 73 + 1 + x * 4, y * 73 + 1 + x * 4 + 4);
    expect(pixel(0, 0)[3]).toBe(0); // corner transparent
    const centre = pixel(9, 9);
    expect(centre[3]).toBe(255);
    expect(centre[0]).toBeGreaterThan(centre[2]); // gold: more red than blue
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `cd app && npx vitest run electron/tests/apps-icon.test.ts`
Expected: FAIL — modules `../apps.js` / `../trayIcon.js` introuvables.

- [ ] **Step 3: Implémenter apps.ts et trayIcon.ts**

Create `app/electron/apps.ts`:

```ts
import { readdirSync } from "node:fs";

/** Proper name of an app installed in /Applications (case-insensitive), or null. */
export function findApp(name: string, list: string[] = safeList("/Applications")): string | null {
  const wanted = `${name.trim().toLowerCase()}.app`;
  if (!name.trim() || name.includes("/")) return null;
  const hit = list.find((f) => f.toLowerCase() === wanted);
  return hit ? hit.slice(0, -".app".length) : null;
}

function safeList(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
```

Create `app/electron/trayIcon.ts`:

```ts
import { deflateSync } from "node:zlib";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** A small faceted gold crystal (original design) for the menu bar once the Sage has evolved. */
export function goldCrystalPng(size = 18): Buffer {
  const c = (size - 1) / 2;
  const rows: Buffer[] = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4); // filter byte 0 + RGBA
    for (let x = 0; x < size; x++) {
      const d = Math.abs(x - c) / (c * 0.62) + Math.abs(y - c) / c; // diamond, taller than wide
      if (d > 1) continue;
      const light = x < c && y < c ? 1 : x >= c && y >= c ? 0.55 : 0.8; // facets
      row.set([Math.round(255 * light), Math.round(200 * light), Math.round(70 * light), 255], 1 + x * 4);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0)),
  ]);
}
```

- [ ] **Step 4: Câbler le mode factice et l'application**

Modify `app/electron/fake.ts`:
- in `fakeBrain.run`, change the Read event to `emit({ type: "tool", tool: "Read", detail: "Read package.json", file: "/fake/package.json" });`
- add at the end of the file:

```ts
/** Fake site lookup for demos: only a few well-known sites. */
export async function fakeLookupSite(name: string): Promise<string | null> {
  const known: Record<string, string> = { netflix: "https://www.netflix.com", github: "https://github.com" };
  return known[name.toLowerCase()] ?? null;
}
```

Modify `app/electron/main.ts`:
- imports: add

```ts
import { tmpdir } from "node:os";
import { lookupSite } from "../brain/lookup.js";
import { loadGrowth, saveGrowth } from "../core/growthStore.js";
import { type GrowthPort } from "../core/orchestrator.js";
import { findApp } from "./apps.js";
import { goldCrystalPng } from "./trayIcon.js";
```

  and change `import { FakeVoice, fakeBrain } from "./fake.js";` to `import { FakeVoice, fakeBrain, fakeLookupSite } from "./fake.js";`
- change `buildTray(onQuit: () => void, speaker: number)` to `buildTray(onQuit: () => void, speaker: number, onGrowth: () => void, evolved: () => boolean)`; inside, replace `tray.setTitle("◇");` by nothing and, at the start of `refresh`, set the icon:

```ts
    if (evolved()) {
      tray.setImage(nativeImage.createFromBuffer(goldCrystalPng(18), { scaleFactor: 1 }));
      tray.setTitle("");
    } else {
      tray.setImage(nativeImage.createEmpty());
      tray.setTitle("◇");
    }
```

  add the menu entry `{ label: "Croissance", click: onGrowth },` right after `{ type: "separator" },` (the first separator), and return `Object.assign(tray, { refreshMenu: refresh })` instead of `tray` (type the module variable as `let tray: (Tray & { refreshMenu(): void }) | null = null;`).
- the brain port passes the preferences:

```ts
  const brain: BrainPort = FAKE ? fakeBrain : {
    run: (command, confirmer, onEvent, preferences) =>
      runTask({ command, settings: loadBrainSettings(), confirmer, onEvent, preferences }),
  };
```

- build the growth port before the orchestrator:

```ts
  // Fake mode (demos, end-to-end tests) never touches the user's real progression.
  const growthFile = FAKE ? process.env.SAGE_GROWTH_FILE ?? join(tmpdir(), "sage-fake-croissance.json")
    : join(ROOT, "data", "croissance.json");
  const loaded = loadGrowth(growthFile);
  const growth: GrowthPort = {
    load: () => loaded.data,
    save: (d) => saveGrowth(growthFile, d),
    objectif: FAKE && process.env.SAGE_OBJECTIF ? Number(process.env.SAGE_OBJECTIF) : settings.objectif,
    warning: loaded.warning,
    findApp: (name) => findApp(name),
    lookupSite: FAKE ? fakeLookupSite : (name) => lookupSite(name),
  };
```

- pass `growth, onEvolved: () => tray?.refreshMenu()` in the `Orchestrator` options.
- replace `tray = buildTray(quit, settings.speaker);` with `tray = buildTray(quit, settings.speaker, () => orch.showGrowth(), () => orch.evolved);`
- in the `did-finish-load` handler, after `orch.refresh();`, add `orch.flushAnnouncements();`.

- [ ] **Step 5: Écrire le test de bout en bout de la croissance**

Create `app/e2e/growth.test.ts`:

```ts
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first; the real app must be closed (single instance).
describe.skipIf(!process.env.RUN_E2E)("growth (fake mode)", () => {
  function growthFile(seed: object) {
    const p = join(mkdtempSync(join(tmpdir(), "sage-growth-")), "croissance.json");
    writeFileSync(p, JSON.stringify({ version: 1, points: 0, ...seed }));
    return p;
  }
  async function launch(file: string, objectif: number) {
    mkdirSync(OUT, { recursive: true });
    const app = await electron.launch({ args: [APP], env: { ...process.env, SAGE_FAKE: "1", SAGE_DEMO: "analyse ce projet",
      SAGE_GROWTH_FILE: file, SAGE_OBJECTIF: String(objectif) } });
    return { app, page: await app.firstWindow() };
  }

  it("unlocks Analyste after the 10th successful analysis", async () => {
    const file = growthFile({ compteurs: { analyses: 9, executions: 0, confirmations: 0, taches: 9 } });
    const { app, page } = await launch(file, 100_000);
    await page.waitForSelector('#sage[data-celebration="skill"]', { timeout: 20_000 });
    expect(await page.textContent("#emblem-jp")).toBe("解析者");
    await page.screenshot({ path: join(OUT, "5-competence.png") });
    await app.close();
    expect(JSON.parse(readFileSync(file, "utf8")).competences.map((c: { id: string }) => c.id)).toEqual(["analyste"]);
  }, 60_000);

  it("evolves into Raphael and stays gold", async () => {
    const file = growthFile({});
    const { app, page } = await launch(file, 10);
    await page.waitForSelector('#sage[data-celebration="evolution"]', { timeout: 20_000 });
    await page.screenshot({ path: join(OUT, "6-evolution.png") });
    await page.waitForSelector('#sage[data-phase="veille"][data-theme="raphael"]', { timeout: 20_000 });
    await page.screenshot({ path: join(OUT, "7-raphael-veille.png") });
    await app.close();
    expect(JSON.parse(readFileSync(file, "utf8")).evolution).not.toBeNull();
  }, 60_000);
});
```

- [ ] **Step 6: Vérifier**

Run: `cd app && npx vitest run && npx tsc --noEmit && npm run build`
Expected: toute la suite passe (les tests de bout en bout sont ignorés sans `RUN_E2E`) ; tsc sans erreur ; construction OK.

Si l'application de l'utilisateur est fermée : `cd app && RUN_E2E=1 npx vitest run e2e` → 5 passed ; ouvrir `app/e2e/out/5-competence.png`, `6-evolution.png`, `7-raphael-veille.png` et vérifier l'emblème, la séquence dorée et le mini-noyau doré. Si elle est ouverte, noter que le verrou d'instance unique empêche ces tests et demander à l'utilisateur de la quitter.

- [ ] **Step 7: Commit**

```bash
git add app/electron app/e2e/growth.test.ts
git commit -m "feat(growth): installed apps, gold tray icon, growth menu and end-to-end test"
```

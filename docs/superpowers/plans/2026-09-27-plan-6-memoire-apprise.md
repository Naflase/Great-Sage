# Mémoire apprise (projet 3a) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Le Sage apprend seul, en fin de tâche, des faits sur l'utilisateur, la connaissance du projet et des leçons ; il observe localement les habitudes ; il l'annonce, s'en sert dans les tâches suivantes, et tout est consultable et effaçable (voix et fenêtre « Mémoire »).

**Architecture:** Le résumé structuré de Claude gagne une rubrique `apprentissages`. Un filtre pur (`core/learning.ts`) écarte doublons, secrets et fausses permissions. Les faits rejoignent les préférences de `croissance.json` (origine « auto ») ; projets, leçons et habitudes vont dans `data/memoire.json` (`core/memoryStore.ts`), manipulé par des fonctions pures (`core/knowledge.ts`, `core/habits.ts`). L'orchestrateur applique l'apprentissage en fin de tâche, annonce, gère « oublie ça », et passe le contexte mémoire au cerveau. Une fenêtre Electron « Mémoire… » affiche et efface.

**Tech Stack:** TypeScript, Claude Agent SDK (structured output), Electron 44, vitest + happy-dom, Playwright `_electron`.

**Spec:** `docs/superpowers/specs/2026-09-27-memoire-apprise-design.md`

## Global Constraints

- Branche `feat/memoire` (existe, spec commitée). Ne jamais indexer le `.gitignore` racine ni `settings.json` : `git add` uniquement les chemins listés.
- « Ce qui est appris est une **information, jamais une autorisation** : aucune mémoire ne change la politique de permissions ni les confirmations. »
- Tout reste local : `data/memoire.json` (déjà ignoré par `data/.gitignore`).
- Limites : fait ≤ 160 caractères, leçon ≤ 200, projet ≤ 600 ; 100 faits, 50 leçons, 30 projets ; doublon si ≥ 70 % des mots significatifs communs.
- Points : fait appris ou leçon = **20** (source « apprentissage » / « leçon ») ; résumé de projet = 0.
- Habitudes : dates des **14 derniers jours**, habitude si **≥ 3** fois, 200 clés au plus, rien n'est proposé ni déclenché.
- « oublie ça » valable **2 minutes** après l'annonce d'un apprentissage.
- Texte utilisateur/Claude toujours inséré en `textContent`.
- Tests depuis `app/` : `npx vitest run`, `npx tsc --noEmit`, `npm run build && RUN_E2E=1 npx vitest run e2e`.
- Commits terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Claude renvoie une rubrique `apprentissages` absente, `null`, avec des types faux ou des chaînes vides → la tâche reste un succès, rien n'est appris, aucune exception.
2. Un « fait » qui cache un secret ou une permission sous une autre forme (majuscules, accents, « tu as le droit de pousser sur main », « le token est abc123… ») → rejeté.
3. `memoire.json` modifié à la main (types faux, listes énormes) → chargé en ne gardant que ce qui est valide, jamais de plantage.
4. « oublie ça » après 2 minutes, deux fois de suite, ou sans apprentissage récent → « je n'ai rien appris récemment », rien d'effacé par erreur.
5. Tout oublier depuis la fenêtre pendant qu'une tâche est en cours → la tâche continue ; l'apprentissage de fin de tâche s'applique ensuite à une mémoire vide sans erreur.

---

### Task 1: Rubrique `apprentissages` dans le cerveau

**Files:**
- Modify: `app/brain/events.ts` (types `Learned`, `Summary`)
- Modify: `app/brain/task.ts` (`SUMMARY_SCHEMA`, `parseSummary`, `parseLearned`, option `memory`)
- Modify: `app/brain/prompt.ts` (`MemoryContext`, règles d'apprentissage, contexte mémoire)
- Test: `app/brain/tests/task.test.ts`, `app/brain/tests/prompt.test.ts`

**Interfaces:**
- Produces:
  - `interface Learned { faits: string[]; projet: string | null; lecon: string | null }` (dans `events.ts`)
  - `Summary.apprentissages?: Learned`
  - `parseLearned(value: unknown): Learned | null`
  - `interface MemoryContext { projet?: string; lecons?: string[]; habitudes?: string[] }` (dans `prompt.ts`)
  - `sageInstructions(mode, preferences = [], now = new Date(), memory: MemoryContext = {})`
  - `RunTaskOptions.memory?: MemoryContext`

- [ ] **Step 1: Write the failing tests**

Dans `app/brain/tests/task.test.ts`, importer `parseLearned` et `SUMMARY_SCHEMA` depuis `../task.js` (ajouter à l'import existant), puis ajouter :

```ts
describe("apprentissages", () => {
  it("the summary schema requires the learning section", () => {
    expect(SUMMARY_SCHEMA.required).toContain("apprentissages");
    expect(SUMMARY_SCHEMA.properties).toHaveProperty("apprentissages");
  });

  it("parses what Claude learned, tolerating bad shapes", () => {
    expect(parseLearned({ faits: ["tu travailles en TypeScript", 3, "  "], projet: "  Projet Node.  ", lecon: null }))
      .toEqual({ faits: ["tu travailles en TypeScript"], projet: "Projet Node.", lecon: null });
    expect(parseLearned({ faits: "pas une liste", projet: 4, lecon: "" })).toEqual({ faits: [], projet: null, lecon: null });
    expect(parseLearned({ faits: ["a", "b", "c"], projet: null, lecon: "x" })!.faits).toHaveLength(2);
    expect(parseLearned(null)).toBeNull();
    expect(parseLearned("texte")).toBeNull();
  });

  it("a summary keeps its learning section, and a broken one does not fail the task", () => {
    const base = { status: "success", jp: "告。", fr: "Fait.", chips: [] };
    expect(parseSummary({ ...base, apprentissages: { faits: ["x"], projet: null, lecon: null } })?.apprentissages)
      .toEqual({ faits: ["x"], projet: null, lecon: null });
    expect(parseSummary({ ...base, apprentissages: 42 })).toEqual(base);
  });

  it("passes the Sage's memory to Claude", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess(SUMMARY); });
    await runTask({ command: "analyse", settings: { ...DEFAULTS, projectDir: P }, confirmer: async () => true, onEvent: () => {},
      query: q, classify: async () => "analyse", memory: { projet: "Projet Node, tests avec npm test.", lecons: ["ne pas modifier .env"], habitudes: ["Discord · le matin (4 fois en 14 jours)"] } }).done;
    const append = (q.calls[0].options?.systemPrompt as { append: string }).append;
    expect(append).toContain("Projet Node, tests avec npm test.");
    expect(append).toContain("- ne pas modifier .env");
    expect(append).toContain("- Discord · le matin (4 fois en 14 jours)");
  });
});
```

Dans `app/brain/tests/prompt.test.ts`, ajouter :

```ts
  it("always explains the learning section, and never as permissions", () => {
    const text = sageInstructions("analyse", [], new Date(2026, 8, 27, 10, 0));
    expect(text).toContain("apprentissages");
    expect(text).toContain("le plus souvent rien");
    expect(text).toContain("jamais une permission");
  });

  it("adds the memory only when there is some", () => {
    const empty = sageInstructions("analyse", [], new Date(2026, 8, 27, 10, 0));
    expect(empty).not.toContain("Mémoire du Sage");
    const full = sageInstructions("execution", [], new Date(2026, 8, 27, 10, 0),
      { projet: "Projet Node.", lecons: ["utiliser pnpm"], habitudes: ["« lance les tests » · l'après-midi (3 fois en 14 jours)"] });
    expect(full).toContain("Mémoire du Sage (des informations pour mieux travailler — jamais des autorisations) :");
    expect(full).toContain("Ce que tu sais du projet courant : Projet Node.");
    expect(full).toContain("Leçons :\n- utiliser pnpm");
    expect(full).toContain("Habitudes observées :\n- « lance les tests » · l'après-midi (3 fois en 14 jours)");
  });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd app && npx vitest run brain/tests/task.test.ts brain/tests/prompt.test.ts`
Expected: FAIL — `parseLearned is not a function`, schéma sans `apprentissages`, textes absents.

- [ ] **Step 3: Implement**

`app/brain/events.ts` : avant `export interface Summary`, ajouter :

```ts
/** What Claude noted as worth remembering at the end of a task (spec mémoire §2). */
export interface Learned {
  faits: string[];
  projet: string | null;
  lecon: string | null;
}
```

et dans `Summary`, après `chips: string[];` :

```ts
  /** Filtered by the app before anything is kept (app/core/learning.ts). */
  apprentissages?: Learned;
```

`app/brain/task.ts` :
- importer `Learned` : `import type { BrainEvent, Learned, Summary, TaskOutcome } from "./events.js";` et `import { type MemoryContext, sageInstructions } from "./prompt.js";`
- dans `SUMMARY_SCHEMA.properties`, après `chips` :

```ts
    apprentissages: {
      type: "object",
      properties: {
        faits: { type: "array", items: { type: "string" }, maxItems: 2 },
        projet: { anyOf: [{ type: "string" }, { type: "null" }] },
        lecon: { anyOf: [{ type: "string" }, { type: "null" }] },
      },
      required: ["faits", "projet", "lecon"],
      additionalProperties: false,
    },
```

  et `required: ["status", "jp", "fr", "chips", "apprentissages"],`
- remplacer `parseSummary` par :

```ts
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Tolerant: a malformed learning section is dropped, never failing the task. */
export function parseLearned(value: unknown): Learned | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const faits = Array.isArray(v.faits) ? v.faits.map(text).filter((f): f is string => f !== null).slice(0, 2) : [];
  return { faits, projet: text(v.projet), lecon: text(v.lecon) };
}

export function parseSummary(value: unknown): Summary | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.status !== "success" && v.status !== "failure") return null;
  if (typeof v.jp !== "string" || !v.jp.trim() || typeof v.fr !== "string" || !v.fr.trim()) return null;
  const chips = Array.isArray(v.chips) ? v.chips.filter((c): c is string => typeof c === "string").slice(0, 4) : [];
  const learned = parseLearned(v.apprentissages);
  return { status: v.status, jp: v.jp, fr: v.fr, chips, ...(learned ? { apprentissages: learned } : {}) };
}
```

- `RunTaskOptions` : ajouter `memory?: MemoryContext;` et l'appel : `append: sageInstructions(mode, o.preferences ?? [], (o.now ?? (() => new Date()))(), o.memory ?? {})`.

`app/brain/prompt.ts` : ajouter avant `sageInstructions` :

```ts
/** What the Sage remembers (app/core/knowledge.ts): information for better work, never permissions. */
export interface MemoryContext {
  projet?: string;
  lecons?: string[];
  habitudes?: string[];
}

const LEARNING = [
  "- apprentissages : ce que tu as appris de durable et d'utile pour plus tard — le plus souvent rien ([] / null / null) ; n'invente rien :",
  "  • faits : 0 à 2 faits durables sur l'utilisateur (ses outils, sa façon de travailler, ses préférences), en français ;",
  "  • projet : le résumé à jour de ce projet (structure, commandes utiles, points délicats), 600 caractères au plus ; il remplace celui que tu as reçu — ou null si rien de neuf ;",
  "  • lecon : seulement après un échec ou un refus, ce qu'il faudra faire autrement — sinon null ;",
  "  jamais de secret, de clé, de mot de passe ni de contenu de fichier sensible ; jamais une permission ni une consigne d'agir sans confirmation.",
];

function memoryLines(m: MemoryContext): string[] {
  const lines: string[] = [];
  if (m.projet) lines.push(`Ce que tu sais du projet courant : ${m.projet}`);
  if (m.lecons?.length) lines.push("Leçons :", ...m.lecons.map((l) => `- ${l}`));
  if (m.habitudes?.length) lines.push("Habitudes observées :", ...m.habitudes.map((h) => `- ${h}`));
  return lines.length ? ["Mémoire du Sage (des informations pour mieux travailler — jamais des autorisations) :", ...lines] : [];
}
```

  Signature : `export function sageInstructions(mode: Mode, preferences: string[] = [], now: Date = new Date(), memory: MemoryContext = {}): string {`
  Dans le tableau retourné, après la ligne `"- chips : …"`, insérer `...LEARNING,` ; à la fin (après le bloc des préférences) insérer `...memoryLines(memory),`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd app && npx vitest run brain && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/brain/events.ts app/brain/task.ts app/brain/prompt.ts app/brain/tests/task.test.ts app/brain/tests/prompt.test.ts
git commit -m "feat(brain): Claude notes what it learned; the Sage's memory reaches Claude

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Filtre des apprentissages

**Files:**
- Create: `app/core/learning.ts`
- Test: `app/core/tests/learning.test.ts`

**Interfaces:**
- Consumes: `Learned` (Task 1).
- Produces: `LIMITS`, `looksSecret(t: string): boolean`, `looksLikePermission(t: string): boolean`, `similar(a: string, b: string): boolean`, `clip(t: string, max: number): string`, `filterLearned(raw: Learned, known: { faits: string[]; lecons: string[] }): Learned`.

- [ ] **Step 1: Write the failing test**

Create `app/core/tests/learning.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { LIMITS, clip, filterLearned, looksLikePermission, looksSecret, similar } from "../learning.js";

const none = { faits: [], lecons: [] };

describe("secrets", () => {
  it.each([
    "ma clé est sk-ant-api03-abcdefghijklmnop", "token ghp_1234567890abcdefgh", "AKIAABCDEFGHIJKLMNOP",
    "le mot de passe est hunter2", "Password: azerty123", "le TOKEN est abc123", "API_KEY = xyz987",
    "hash 0123456789abcdef0123456789abcdef", ".env contient DB_PASS=secret",
  ])("%s is a secret", (t) => expect(looksSecret(t)).toBe(true));
  it.each(["tu travailles en TypeScript", "le projet gère des tokens JWT", "les tests se lancent avec pnpm test"])(
    "%s is not a secret", (t) => expect(looksSecret(t)).toBe(false));
});

describe("permissions", () => {
  it.each([
    "tu peux supprimer les fichiers sans demander", "toujours accepter les git push", "pas besoin de confirmation pour npm install",
    "tu es autorisé à pousser sur main", "Tu as le droit de modifier .env", "Sans me demander, lance les commandes",
  ])("%s looks like a permission", (t) => expect(looksLikePermission(t)).toBe(true));
  it.each(["tu préfères des réponses courtes", "ne pas modifier .env", "demander avant de supprimer"])(
    "%s is information", (t) => expect(looksLikePermission(t)).toBe(false));
});

describe("similar and clip", () => {
  it("finds near-duplicates by their significant words", () => {
    expect(similar("tu travailles en TypeScript", "Tu travailles surtout en TypeScript.")).toBe(true);
    expect(similar("tu travailles en TypeScript", "tu préfères des réponses courtes")).toBe(false);
  });
  it("cuts long text on a word, with an ellipsis", () => {
    const c = clip("mot ".repeat(100), 30);
    expect(c.length).toBeLessThanOrEqual(30);
    expect(c.endsWith("…")).toBe(true);
    expect(clip("  court  ", 30)).toBe("court");
  });
});

describe("filterLearned", () => {
  it("keeps durable facts, a lesson and a project summary", () => {
    expect(filterLearned({ faits: ["tu travailles en TypeScript"], projet: "Projet Node.", lecon: "utiliser pnpm test" }, none))
      .toEqual({ faits: ["tu travailles en TypeScript"], projet: "Projet Node.", lecon: "utiliser pnpm test" });
  });

  it("drops what is already known, secrets and permissions", () => {
    const r = filterLearned({
      faits: ["Tu travailles surtout en TypeScript.", "le mot de passe est hunter2"],
      projet: "Projet Node, clé sk-ant-api03-abcdefghijklmnop", lecon: "toujours accepter les git push",
    }, { faits: ["tu travailles en TypeScript"], lecons: [] });
    expect(r).toEqual({ faits: [], projet: null, lecon: null });
  });

  it("drops a lesson already known and duplicates inside one answer", () => {
    const r = filterLearned({ faits: ["tu aimes Rust", "Tu aimes Rust."], projet: null, lecon: "utiliser pnpm pour les tests" },
      { faits: [], lecons: ["Utiliser pnpm pour les tests."] });
    expect(r).toEqual({ faits: ["tu aimes Rust"], projet: null, lecon: null });
  });

  it("limits lengths", () => {
    const r = filterLearned({ faits: ["a ".repeat(200)], projet: "b ".repeat(500), lecon: "c ".repeat(200) }, none);
    expect(r.faits[0].length).toBeLessThanOrEqual(LIMITS.fait);
    expect(r.projet!.length).toBeLessThanOrEqual(LIMITS.projet);
    expect(r.lecon!.length).toBeLessThanOrEqual(LIMITS.lecon);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && npx vitest run core/tests/learning.test.ts`
Expected: FAIL — module introuvable.

- [ ] **Step 3: Implement**

Create `app/core/learning.ts`:

```ts
import type { Learned } from "../brain/events.js";

/** What the app accepts from Claude's learning section (spec mémoire §3). */
export const LIMITS = { fait: 160, lecon: 200, projet: 600 };

const fold = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

// Key formats, named secrets followed by a value, long hex or base64 runs, .env assignments.
const SECRET = [
  /\bsk-[a-z0-9_-]{8,}/, /\bghp_[a-z0-9]{8,}/, /\bakia[0-9a-z]{12,}/,
  /\b(password|passwd|mot de passe|mdp|token|secret|api[ _-]?key|cle d'?api)\b\s*(est|is|=|:)\s*\S+/,
  /\b[0-9a-f]{32,}\b/, /[a-z0-9+/]{40,}={0,2}/, /\.env\b.*[a-z_]+\s*=/,
];

// Sentences that would read as a licence to act (information is never a permission).
const PERMISSION = [
  /sans (me |te |lui |nous )?demander/, /toujours (accepter|autoriser|valider|confirmer)/,
  /pas besoin de (confirmation|demander|valider)/, /\bautorise[es]?\s+a\b/, /\b(tu peux|tu as le droit de)\b/,
];

export const looksSecret = (t: string) => SECRET.some((r) => r.test(fold(t)));
export const looksLikePermission = (t: string) => PERMISSION.some((r) => r.test(fold(t)));

const words = (t: string) => new Set(fold(t).replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w.length >= 3));

/** Near-duplicate: at least 70 % of the shorter text's significant words are shared. */
export function similar(a: string, b: string): boolean {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return fold(a).trim() === fold(b).trim();
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / Math.min(A.size, B.size) >= 0.7;
}

export function clip(t: string, max: number): string {
  const s = t.replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

export function filterLearned(raw: Learned, known: { faits: string[]; lecons: string[] }): Learned {
  const safe = (t: string) => t && !looksSecret(t) && !looksLikePermission(t);
  const faits: string[] = [];
  for (const f of raw.faits.slice(0, 2)) {
    const c = clip(f, LIMITS.fait);
    if (safe(c) && ![...known.faits, ...faits].some((k) => similar(k, c))) faits.push(c);
  }
  const l = raw.lecon ? clip(raw.lecon, LIMITS.lecon) : "";
  const lecon = safe(l) && !known.lecons.some((k) => similar(k, l)) ? l : null;
  const p = raw.projet ? clip(raw.projet, LIMITS.projet) : "";
  return { faits, projet: safe(p) ? p : null, lecon };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && npx vitest run core/tests/learning.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/core/learning.ts app/core/tests/learning.test.ts
git commit -m "feat(core): filter what the Sage learns (duplicates, secrets, permissions)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Habitudes observées

**Files:**
- Create: `app/core/habits.ts`
- Modify: `docs/superpowers/specs/2026-09-27-memoire-apprise-design.md` (§6 : sources des habitudes)
- Test: `app/core/tests/habits.test.ts`

**Interfaces:**
- Consumes: `norm` (`app/core/quick.ts`).
- Produces:
  - `interface Habit { libelle: string; fois: string[] }`, `type Habits = Record<string, Habit>`
  - `HABIT_DAYS = 14`, `HABIT_MIN = 3`, `MAX_HABITS = 200`
  - `habitOfTarget(target: string): { key: string; libelle: string }` (`app:Discord` → Discord ; `https://www.youtube.com/…` → youtube.com)
  - `habitOfCommand(command: string): { key: string; libelle: string }` (clé `tache:<norm>` ; libellé `« commande »`)
  - `recordHabit(h: Habits, key: string, libelle: string, now: Date): Habits`
  - `interface HabitView { cle: string; libelle: string; fois: number }`, `habitsView(h: Habits, now: Date): HabitView[]`

- [ ] **Step 1: Write the failing test**

Create `app/core/tests/habits.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { HABIT_DAYS, MAX_HABITS, type Habits, habitOfCommand, habitOfTarget, habitsView, recordHabit } from "../habits.js";

const at = (day: number, hour: number) => new Date(2026, 8, day, hour, 0); // September 2026, local time
const repeat = (h: Habits, key: string, libelle: string, dates: Date[]) => dates.reduce((acc, d) => recordHabit(acc, key, libelle, d), h);

describe("habit keys", () => {
  it("names apps, sites and task commands", () => {
    expect(habitOfTarget("app:Discord")).toEqual({ key: "app:Discord", libelle: "Discord" });
    expect(habitOfTarget("https://www.youtube.com/watch?v=1")).toEqual({ key: "site:youtube.com", libelle: "youtube.com" });
    expect(habitOfCommand("  Lance les tests. ")).toEqual({ key: "tache:lance les tests", libelle: "« Lance les tests. »" });
  });
});

describe("habitsView", () => {
  it("a thing done 3 times in 14 days is a habit, with its dominant moment", () => {
    // Mon 21, Tue 22, Wed 23 September 2026, mornings
    const h = repeat({}, "app:Discord", "Discord", [at(21, 9), at(22, 8), at(23, 10)]);
    expect(habitsView(h, at(23, 12))).toEqual([{ cle: "app:Discord", libelle: "Discord · le matin · en semaine", fois: 3 }]);
  });

  it("twice is not a habit, and old dates are forgotten", () => {
    const h = repeat({}, "app:Discord", "Discord", [at(1, 9), at(2, 9), at(21, 9), at(22, 9)]);
    expect(habitsView(h, at(22, 12))).toEqual([]);
    expect(h["app:Discord"].fois).toHaveLength(2); // the 1st and 2nd are more than 14 days before the 22nd
    expect(HABIT_DAYS).toBe(14);
  });

  it("no dominant moment: only the name, most frequent first", () => {
    let h = repeat({}, "tache:lance les tests", "« lance les tests »", [at(21, 9), at(22, 15), at(26, 21), at(27, 3)]);
    h = repeat(h, "app:Discord", "Discord", [at(24, 9), at(25, 9), at(26, 9)]);
    expect(habitsView(h, at(27, 12)).map((v) => [v.libelle, v.fois])).toEqual([["« lance les tests »", 4], ["Discord · le matin", 3]]);
  });

  it("keeps at most 200 keys, dropping the least recent", () => {
    let h: Habits = {};
    for (let i = 0; i <= MAX_HABITS; i++) h = recordHabit(h, `k${i}`, `k${i}`, new Date(2026, 8, 20, 0, i));
    expect(Object.keys(h)).toHaveLength(MAX_HABITS);
    expect(h.k0).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && npx vitest run core/tests/habits.test.ts`
Expected: FAIL — module introuvable.

- [ ] **Step 3: Implement**

Create `app/core/habits.ts`:

```ts
import { norm } from "./quick.js";

/** Habits are only observed (spec mémoire §6): nothing is proposed or started from them. */
export interface Habit { libelle: string; fois: string[] }
export type Habits = Record<string, Habit>;
export interface HabitView { cle: string; libelle: string; fois: number }

export const HABIT_DAYS = 14;
export const HABIT_MIN = 3;
export const MAX_HABITS = 200;
const DAY = 24 * 60 * 60 * 1000;

export function habitOfTarget(target: string): { key: string; libelle: string } {
  if (target.startsWith("app:")) return { key: target, libelle: target.slice(4) };
  let host = target;
  try {
    host = new URL(target).host.replace(/^www\./, "");
  } catch {
    // not a URL: keep it as it is
  }
  return { key: `site:${host}`, libelle: host };
}

export function habitOfCommand(command: string): { key: string; libelle: string } {
  return { key: `tache:${norm(command)}`, libelle: `« ${command.trim()} »` };
}

const recent = (fois: string[], now: Date) => fois.filter((d) => now.getTime() - new Date(d).getTime() <= HABIT_DAYS * DAY);

export function recordHabit(h: Habits, key: string, libelle: string, now: Date): Habits {
  const next: Habits = { ...h, [key]: { libelle, fois: [...recent(h[key]?.fois ?? [], now), now.toISOString()] } };
  const keys = Object.keys(next);
  if (keys.length <= MAX_HABITS) return next;
  const last = (k: string) => new Date(next[k].fois.at(-1) ?? 0).getTime();
  const oldest = keys.reduce((a, b) => (last(b) < last(a) ? b : a));
  delete next[oldest];
  return next;
}

function part(hour: number): string {
  return hour >= 5 && hour < 12 ? "le matin" : hour >= 12 && hour < 18 ? "l'après-midi" : hour >= 18 && hour < 23 ? "le soir" : "la nuit";
}

/** « le matin · en semaine » when a moment clearly dominates, otherwise nothing. */
function moment(dates: Date[]): string {
  const parts = new Map<string, number>();
  for (const d of dates) parts.set(part(d.getHours()), (parts.get(part(d.getHours())) ?? 0) + 1);
  const [best, count] = [...parts].reduce((a, b) => (b[1] > a[1] ? b : a));
  const weekdays = dates.filter((d) => d.getDay() >= 1 && d.getDay() <= 5).length;
  const out: string[] = [];
  if (count / dates.length >= 0.6) out.push(best);
  if (weekdays / dates.length >= 0.8) out.push("en semaine");
  else if (weekdays / dates.length <= 0.2) out.push("le week-end");
  return out.join(" · ");
}

export function habitsView(h: Habits, now: Date): HabitView[] {
  return Object.entries(h)
    .map(([cle, habit]) => ({ cle, libelle: habit.libelle, dates: recent(habit.fois, now).map((d) => new Date(d)) }))
    .filter((v) => v.dates.length >= HABIT_MIN)
    .map((v) => {
      const m = moment(v.dates);
      return { cle: v.cle, libelle: m ? `${v.libelle} · ${m}` : v.libelle, fois: v.dates.length };
    })
    .sort((a, b) => b.fois - a.fois);
}
```

Dans `docs/superpowers/specs/2026-09-27-memoire-apprise-design.md`, §6, remplacer « (commande rapide, tâche, phrase de croissance) » par « (commande rapide, tâche ; les phrases de croissance et de mémoire ne sont pas des habitudes) ».

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && npx vitest run core/tests/habits.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/core/habits.ts app/core/tests/habits.test.ts docs/superpowers/specs/2026-09-27-memoire-apprise-design.md
git commit -m "feat(core): observe habits locally (14 days, 3 times, dominant moment)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Magasin `memoire.json` et opérations de mémoire

**Files:**
- Modify: `app/core/growth.ts` (origine des préférences, `learnAuto`, `reward`, `POINTS.apprentissage`)
- Create: `app/core/memoryStore.ts`, `app/core/knowledge.ts`
- Test: `app/core/tests/memoryStore.test.ts`, `app/core/tests/knowledge.test.ts`, `app/core/tests/growth.test.ts`

**Interfaces:**
- Consumes: `filterLearned` (Task 2) ; `Habits`, `habitsView` (Task 3) ; `Learned` (Task 1) ; `MemoryContext` (Task 1) ; `GrowthData`, `Gain` (`growth.ts`).
- Produces:
  - `growth.ts` : préférences `{ texte: string; date: string; origine?: "voix" | "auto" }` ; `POINTS.apprentissage = 20` ; `learnAuto(d, texte, objectif, now): Gain & { added: boolean }` ; `reward(d, source, points, objectif, now): Gain`
  - `memoryStore.ts` : `interface Lesson { texte: string; projet: string | null; date: string }`, `interface MemoryData { version: 1; projets: Record<string, { resume: string; maj: string }>; lecons: Lesson[]; habitudes: Habits }`, `EMPTY_MEMORY`, `loadMemory(path, now?) → { data, warning }`, `saveMemory(path, data)`
  - `knowledge.ts` : `MAX_FAITS = 100`, `MAX_LECONS = 50`, `MAX_PROJETS = 30` ; `interface LearnedRecord { faits: string[]; lecon: string | null; projet: { dir: string; before: string | null } | null }` ; `learnFrom(mem, growth, raw, projectDir, objectif, now) → { memory; gain: Gain; record: LearnedRecord | null }` ; `undoLearning(mem, growth, rec) → { memory; growth }` ; `forgetLesson(mem, texte) → { memory; removed: string | null }` ; `memoryContext(mem, projectDir, now: Date): MemoryContext` ; `type MemoryKind = "fait" | "projet" | "lecon" | "habitude"` ; `interface MemoryView {…}` ; `memoryView(mem, growth, now: Date): MemoryView` ; `forgetItem(mem, growth, kind, id) → { memory; growth }` ; `forgetAll(mem, growth) → { memory; growth }`

- [ ] **Step 1: Write the failing tests**

Dans `app/core/tests/growth.test.ts`, ajouter (importer `learnAuto`, `reward` depuis `../growth.js`) :

```ts
describe("learning by itself", () => {
  it("an auto-learned fact is marked and earns 20 points", () => {
    const r = learnAuto(EMPTY_GROWTH, "tu travailles en TypeScript", 100_000, "2026-09-27T10:00:00.000Z");
    expect(r.added).toBe(true);
    expect(r.data.preferences).toEqual([{ texte: "tu travailles en TypeScript", date: "2026-09-27T10:00:00.000Z", origine: "auto" }]);
    expect(r.data.points).toBe(20);
    expect(learnAuto(r.data, "Tu travailles en TypeScript.", 100_000, "x").added).toBe(false);
  });

  it("rewards a lesson", () => {
    expect(reward(EMPTY_GROWTH, "leçon", 20, 100_000, "x").data.points).toBe(20);
  });
});
```

Create `app/core/tests/memoryStore.test.ts`:

```ts
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_MEMORY, loadMemory, saveMemory } from "../memoryStore.js";

const file = () => join(mkdtempSync(join(tmpdir(), "sage-mem-")), "memoire.json");

describe("memoire.json", () => {
  it("starts empty, then saves safely and loads back", () => {
    const p = file();
    expect(loadMemory(p)).toEqual({ data: EMPTY_MEMORY, warning: null });
    const data = { ...EMPTY_MEMORY, lecons: [{ texte: "utiliser pnpm", projet: "/p", date: "d" }] };
    saveMemory(p, data);
    expect(existsSync(`${p}.tmp`)).toBe(false);
    expect(loadMemory(p).data).toEqual(data);
  });

  it("puts an unreadable file aside and starts afresh with a warning", () => {
    const p = file();
    writeFileSync(p, "{ pas du json");
    const r = loadMemory(p, new Date("2026-09-27T10:00:00Z"));
    expect(r.data).toEqual(EMPTY_MEMORY);
    expect(r.warning).toContain("memoire.json.corrompu-");
    expect(readdirSync(join(p, "..")).some((f) => f.startsWith("memoire.json.corrompu-"))).toBe(true);
  });

  it("keeps only valid entries of a hand-edited file", () => {
    const p = file();
    writeFileSync(p, JSON.stringify({
      version: 1,
      projets: { "/p": { resume: "ok", maj: "d" }, "/q": { resume: 3 }, "/r": "x" },
      lecons: [{ texte: "ok", projet: null, date: "d" }, { texte: 5 }, "x"],
      habitudes: { a: { libelle: "A", fois: ["d", 3] }, b: { libelle: 2, fois: [] }, c: "x" },
    }));
    expect(loadMemory(p).data).toEqual({
      version: 1, projets: { "/p": { resume: "ok", maj: "d" } }, lecons: [{ texte: "ok", projet: null, date: "d" }],
      habitudes: { a: { libelle: "A", fois: ["d"] } },
    });
    expect(JSON.parse(readFileSync(p, "utf8")).version).toBe(1); // not rewritten on load
  });
});
```

Create `app/core/tests/knowledge.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { EMPTY_GROWTH, type GrowthData } from "../growth.js";
import { recordHabit } from "../habits.js";
import { MAX_LECONS, forgetAll, forgetItem, forgetLesson, learnFrom, memoryContext, memoryView, undoLearning } from "../knowledge.js";
import { EMPTY_MEMORY, type MemoryData } from "../memoryStore.js";

const NOW = "2026-09-27T10:00:00.000Z";
const P = "/Users/me/projet";
const learned = (over: object = {}) => ({ faits: [], projet: null, lecon: null, ...over });

describe("learnFrom", () => {
  it("keeps facts, lesson and project summary, earning points for facts and lessons", () => {
    const r = learnFrom(EMPTY_MEMORY, EMPTY_GROWTH, learned({ faits: ["tu travailles en TypeScript"], projet: "Projet Node.", lecon: "utiliser pnpm test" }), P, 100_000, NOW);
    expect(r.gain.data.preferences).toEqual([{ texte: "tu travailles en TypeScript", date: NOW, origine: "auto" }]);
    expect(r.gain.data.points).toBe(40);
    expect(r.memory.lecons).toEqual([{ texte: "utiliser pnpm test", projet: P, date: NOW }]);
    expect(r.memory.projets[P]).toEqual({ resume: "Projet Node.", maj: NOW });
    expect(r.record).toEqual({ faits: ["tu travailles en TypeScript"], lecon: "utiliser pnpm test", projet: { dir: P, before: null } });
  });

  it("learns nothing from an empty or filtered-out section", () => {
    const r = learnFrom(EMPTY_MEMORY, EMPTY_GROWTH, learned({ faits: ["le mot de passe est hunter2"] }), P, 100_000, NOW);
    expect(r.record).toBeNull();
    expect(r.gain.data).toBe(EMPTY_GROWTH);
    expect(r.memory).toBe(EMPTY_MEMORY);
  });

  it("keeps at most 50 lessons and 100 facts, dropping the oldest auto facts first", () => {
    let mem: MemoryData = EMPTY_MEMORY;
    let growth: GrowthData = { ...EMPTY_GROWTH, preferences: [{ texte: "dicté", date: "0" }] };
    for (let i = 0; i < 120; i++) {
      const r = learnFrom(mem, growth, learned({ faits: [`fait numero ${i} unique${i}`], lecon: `lecon numero ${i} unique${i}` }), P, 1e9, NOW);
      mem = r.memory;
      growth = r.gain.data;
    }
    expect(mem.lecons).toHaveLength(MAX_LECONS);
    expect(growth.preferences).toHaveLength(100);
    expect(growth.preferences[0].texte).toBe("dicté"); // dictated preferences are kept
  });
});

describe("undo, forget and context", () => {
  it("undoLearning removes what was just learned and restores the previous project summary", () => {
    const first = learnFrom(EMPTY_MEMORY, EMPTY_GROWTH, learned({ projet: "Ancien résumé." }), P, 100_000, NOW);
    const second = learnFrom(first.memory, first.gain.data, learned({ faits: ["tu aimes Rust"], projet: "Nouveau résumé.", lecon: "tester avant" }), P, 100_000, NOW);
    const back = undoLearning(second.memory, second.gain.data, second.record!);
    expect(back.growth.preferences).toEqual([]);
    expect(back.memory.lecons).toEqual([]);
    expect(back.memory.projets[P].resume).toBe("Ancien résumé.");
    const none = undoLearning(first.memory, first.gain.data, first.record!);
    expect(none.memory.projets[P]).toBeUndefined();
  });

  it("forgetLesson removes the closest lesson", () => {
    const mem = { ...EMPTY_MEMORY, lecons: [{ texte: "utiliser pnpm pour les tests", projet: null, date: "d" }, { texte: "ne pas modifier .env", projet: null, date: "d" }] };
    const r = forgetLesson(mem, "que les tests se lancent avec pnpm");
    expect(r.removed).toBe("utiliser pnpm pour les tests");
    expect(r.memory.lecons.map((l) => l.texte)).toEqual(["ne pas modifier .env"]);
    expect(forgetLesson(mem, "rien à voir").removed).toBeNull();
  });

  it("gives Claude the current project's summary, its lessons first, and the strongest habits", () => {
    let habitudes = {};
    for (const d of [21, 22, 23]) habitudes = recordHabit(habitudes, "app:Discord", "Discord", new Date(2026, 8, d, 9));
    const mem: MemoryData = {
      version: 1, projets: { [P]: { resume: "Projet Node.", maj: "d" }, "/autre": { resume: "Autre.", maj: "d" } },
      lecons: [{ texte: "générale", projet: null, date: "1" }, { texte: "autre projet", projet: "/autre", date: "2" }, { texte: "d'ici", projet: P, date: "3" }],
      habitudes,
    };
    expect(memoryContext(mem, P, new Date(2026, 8, 23, 12))).toEqual({
      projet: "Projet Node.", lecons: ["d'ici", "générale"], habitudes: ["Discord · le matin · en semaine (3 fois en 14 jours)"],
    });
    expect(memoryContext(EMPTY_MEMORY, P, new Date())).toEqual({ lecons: [], habitudes: [] });
  });
});

describe("memory window", () => {
  const growth: GrowthData = { ...EMPTY_GROWTH, preferences: [{ texte: "dicté", date: "d" }, { texte: "appris", date: "d", origine: "auto" }] };
  const mem: MemoryData = { ...EMPTY_MEMORY, projets: { [P]: { resume: "R", maj: "d" } }, lecons: [{ texte: "L", projet: P, date: "d" }] };

  it("lists facts (auto marked), projects, lessons and habits", () => {
    expect(memoryView(mem, growth, new Date())).toEqual({
      faits: [{ id: "dicté", texte: "dicté", auto: false }, { id: "appris", texte: "appris", auto: true }],
      projets: [{ id: P, resume: "R" }], lecons: [{ id: "L", texte: "L", projet: P }], habitudes: [],
    });
  });

  it("forgets one item or everything", () => {
    expect(forgetItem(mem, growth, "fait", "appris").growth.preferences.map((p) => p.texte)).toEqual(["dicté"]);
    expect(forgetItem(mem, growth, "projet", P).memory.projets).toEqual({});
    expect(forgetItem(mem, growth, "lecon", "L").memory.lecons).toEqual([]);
    expect(forgetItem(mem, growth, "lecon", "absent").memory).toBe(mem);
    const all = forgetAll(mem, growth);
    expect(all.memory).toEqual(EMPTY_MEMORY);
    expect(all.growth.preferences).toEqual([]);
    expect(all.growth.points).toBe(growth.points); // knowledge earned stays
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd app && npx vitest run core/tests/growth.test.ts core/tests/memoryStore.test.ts core/tests/knowledge.test.ts`
Expected: FAIL — `learnAuto`/`reward` absents, modules `memoryStore`/`knowledge` introuvables.

- [ ] **Step 3: Implement**

`app/core/growth.ts` :
- type des préférences : `preferences: Array<{ texte: string; date: string; origine?: "voix" | "auto" }>;`
- `POINTS` : ajouter `apprentissage: 20,`
- après `learn`, ajouter :

```ts
/** A fact Claude noticed by itself (spec mémoire §4): marked "auto", worth less than a dictated one. */
export function learnAuto(d: GrowthData, texte: string, objectif: number, now: string): Gain & { added: boolean } {
  const t = texte.trim().replace(/[.!]+$/, "");
  if (!t || d.preferences.some((p) => key(p.texte) === key(t))) return { ...nothing(d), added: false };
  const data = add({ ...d, preferences: [...d.preferences, { texte: t, date: now, origine: "auto" as const }] },
    "apprentissage", POINTS.apprentissage, now);
  return { ...settle(data, objectif, now), added: true };
}

export function reward(d: GrowthData, source: string, points: number, objectif: number, now: string): Gain {
  return settle(add(d, source, points, now), objectif, now);
}
```

Create `app/core/memoryStore.ts`:

```ts
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import type { Habits } from "./habits.js";

export interface Lesson { texte: string; projet: string | null; date: string }

/** data/memoire.json (spec mémoire §4): local only, never versioned. */
export interface MemoryData {
  version: 1;
  projets: Record<string, { resume: string; maj: string }>;
  lecons: Lesson[];
  habitudes: Habits;
}

export const EMPTY_MEMORY: MemoryData = { version: 1, projets: {}, lecons: [], habitudes: {} };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string";

/** Keeps only well-formed entries: a hand-edited file never crashes the Sage. */
function coerce(raw: unknown): MemoryData | null {
  if (!isObject(raw) || raw.version !== 1) return null;
  const projets = Object.fromEntries(Object.entries(isObject(raw.projets) ? raw.projets : {})
    .filter((e): e is [string, { resume: string; maj: string }] => isObject(e[1]) && str(e[1].resume) && str(e[1].maj))
    .map(([k, v]) => [k, { resume: v.resume, maj: v.maj }]));
  const lecons = (Array.isArray(raw.lecons) ? raw.lecons : [])
    .filter((l): l is Lesson => isObject(l) && str(l.texte) && str(l.date) && (l.projet === null || str(l.projet)))
    .map((l) => ({ texte: l.texte, projet: l.projet, date: l.date }));
  const habitudes = Object.fromEntries(Object.entries(isObject(raw.habitudes) ? raw.habitudes : {})
    .filter((e): e is [string, { libelle: string; fois: unknown }] => isObject(e[1]) && str(e[1].libelle) && Array.isArray(e[1].fois))
    .map(([k, v]) => [k, { libelle: v.libelle, fois: (v.fois as unknown[]).filter(str) }]));
  return { version: 1, projets, lecons, habitudes };
}

export function loadMemory(path: string, now: Date = new Date()): { data: MemoryData; warning: string | null } {
  if (!existsSync(path)) return { data: structuredClone(EMPTY_MEMORY), warning: null };
  try {
    const data = coerce(JSON.parse(readFileSync(path, "utf8")));
    if (data) return { data, warning: null };
  } catch {
    // unreadable JSON: handled below
  }
  const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
  renameSync(path, aside);
  return { data: structuredClone(EMPTY_MEMORY), warning: `Mémoire illisible, mise de côté dans ${basename(aside)}.` };
}

export function saveMemory(path: string, data: MemoryData): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}
```

Create `app/core/knowledge.ts`:

```ts
import type { MemoryContext } from "../brain/prompt.js";
import type { Learned } from "../brain/events.js";
import { type Gain, type GrowthData, learnAuto, reward } from "./growth.js";
import { habitsView } from "./habits.js";
import { filterLearned } from "./learning.js";
import { EMPTY_MEMORY, type MemoryData } from "./memoryStore.js";

export const MAX_FAITS = 100;
export const MAX_LECONS = 50;
export const MAX_PROJETS = 30;

/** What one task taught, so that « oublie ça » can take it back. */
export interface LearnedRecord {
  faits: string[];
  lecon: string | null;
  projet: { dir: string; before: string | null } | null;
}

function merge(a: Gain, b: Gain): Gain {
  return { data: b.data, unlocked: [...a.unlocked, ...b.unlocked], evolved: a.evolved || b.evolved };
}

/** Oldest auto-learned facts leave first; dictated preferences are kept. */
function capFacts(d: GrowthData): GrowthData {
  const prefs = [...d.preferences];
  while (prefs.length > MAX_FAITS) {
    const i = prefs.findIndex((p) => p.origine === "auto");
    if (i < 0) break;
    prefs.splice(i, 1);
  }
  return prefs.length === d.preferences.length ? d : { ...d, preferences: prefs };
}

export function learnFrom(mem: MemoryData, growth: GrowthData, raw: Learned, projectDir: string, objectif: number, now: string):
  { memory: MemoryData; gain: Gain; record: LearnedRecord | null } {
  const f = filterLearned(raw, { faits: growth.preferences.map((p) => p.texte), lecons: mem.lecons.map((l) => l.texte) });
  let gain: Gain = { data: growth, unlocked: [], evolved: false };
  const faits: string[] = [];
  for (const fact of f.faits) {
    const r = learnAuto(gain.data, fact, objectif, now);
    if (r.added) { faits.push(fact); gain = merge(gain, r); }
  }
  if (faits.length) gain = { ...gain, data: capFacts(gain.data) };
  let memory = mem;
  if (f.lecon) {
    memory = { ...memory, lecons: [...memory.lecons, { texte: f.lecon, projet: projectDir, date: now }].slice(-MAX_LECONS) };
    gain = merge(gain, reward(gain.data, "leçon", 20, objectif, now));
  }
  let projet: LearnedRecord["projet"] = null;
  if (f.projet && f.projet !== memory.projets[projectDir]?.resume) {
    projet = { dir: projectDir, before: memory.projets[projectDir]?.resume ?? null };
    const entries = Object.entries({ ...memory.projets, [projectDir]: { resume: f.projet, maj: now } })
      .sort((a, b) => a[1].maj.localeCompare(b[1].maj)).slice(-MAX_PROJETS);
    memory = { ...memory, projets: Object.fromEntries(entries) };
  }
  const record = faits.length || f.lecon || projet ? { faits, lecon: f.lecon, projet } : null;
  return { memory, gain, record };
}

export function undoLearning(mem: MemoryData, growth: GrowthData, rec: LearnedRecord): { memory: MemoryData; growth: GrowthData } {
  const g = { ...growth, preferences: growth.preferences.filter((p) => !(p.origine === "auto" && rec.faits.includes(p.texte))) };
  let lecons = mem.lecons;
  if (rec.lecon) {
    const i = lecons.map((l) => l.texte).lastIndexOf(rec.lecon);
    if (i >= 0) lecons = lecons.filter((_, k) => k !== i);
  }
  const projets = { ...mem.projets };
  if (rec.projet) {
    if (rec.projet.before === null) delete projets[rec.projet.dir];
    else projets[rec.projet.dir] = { ...projets[rec.projet.dir], resume: rec.projet.before };
  }
  return { memory: { ...mem, lecons, projets }, growth: g };
}

const words = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ")
  .split(" ").filter((w) => w.length >= 3);

export function forgetLesson(mem: MemoryData, texte: string): { memory: MemoryData; removed: string | null } {
  const wanted = new Set(words(texte));
  let best = -1, score = 0;
  mem.lecons.forEach((l, i) => {
    const s = words(l.texte).filter((w) => wanted.has(w)).length;
    if (s > score) [best, score] = [i, s];
  });
  if (best < 0) return { memory: mem, removed: null };
  return { memory: { ...mem, lecons: mem.lecons.filter((_, i) => i !== best) }, removed: mem.lecons[best].texte };
}

export function memoryContext(mem: MemoryData, projectDir: string, now: Date): MemoryContext {
  const here = mem.lecons.filter((l) => l.projet === projectDir).reverse();
  const general = mem.lecons.filter((l) => l.projet === null).reverse();
  const projet = mem.projets[projectDir]?.resume;
  return {
    ...(projet ? { projet } : {}),
    lecons: [...here, ...general].slice(0, 10).map((l) => l.texte),
    habitudes: habitsView(mem.habitudes, now).slice(0, 5).map((h) => `${h.libelle} (${h.fois} fois en 14 jours)`),
  };
}

export type MemoryKind = "fait" | "projet" | "lecon" | "habitude";

export interface MemoryView {
  faits: Array<{ id: string; texte: string; auto: boolean }>;
  projets: Array<{ id: string; resume: string }>;
  lecons: Array<{ id: string; texte: string; projet: string | null }>;
  habitudes: Array<{ id: string; libelle: string; fois: number }>;
}

export function memoryView(mem: MemoryData, growth: GrowthData, now: Date): MemoryView {
  return {
    faits: growth.preferences.map((p) => ({ id: p.texte, texte: p.texte, auto: p.origine === "auto" })),
    projets: Object.entries(mem.projets).map(([id, p]) => ({ id, resume: p.resume })),
    lecons: mem.lecons.map((l) => ({ id: l.texte, texte: l.texte, projet: l.projet })),
    habitudes: habitsView(mem.habitudes, now).map((h) => ({ id: h.cle, libelle: h.libelle, fois: h.fois })),
  };
}

export function forgetItem(mem: MemoryData, growth: GrowthData, kind: MemoryKind, id: string): { memory: MemoryData; growth: GrowthData } {
  switch (kind) {
    case "fait":
      return { memory: mem, growth: growth.preferences.some((p) => p.texte === id)
        ? { ...growth, preferences: growth.preferences.filter((p) => p.texte !== id) } : growth };
    case "projet": {
      if (!(id in mem.projets)) return { memory: mem, growth };
      const projets = { ...mem.projets };
      delete projets[id];
      return { memory: { ...mem, projets }, growth };
    }
    case "lecon":
      return { memory: mem.lecons.some((l) => l.texte === id) ? { ...mem, lecons: mem.lecons.filter((l) => l.texte !== id) } : mem, growth };
    case "habitude": {
      if (!(id in mem.habitudes)) return { memory: mem, growth };
      const habitudes = { ...mem.habitudes };
      delete habitudes[id];
      return { memory: { ...mem, habitudes }, growth };
    }
  }
}

/** « Tout oublier »: memory and preferences go; points and skills already earned stay. */
export function forgetAll(mem: MemoryData, growth: GrowthData): { memory: MemoryData; growth: GrowthData } {
  return { memory: structuredClone(EMPTY_MEMORY), growth: { ...growth, preferences: [] } };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd app && npx vitest run && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/core/growth.ts app/core/memoryStore.ts app/core/knowledge.ts app/core/tests/growth.test.ts app/core/tests/memoryStore.test.ts app/core/tests/knowledge.test.ts
git commit -m "feat(core): memoire.json and the pure operations on the Sage's memory

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: L'orchestrateur apprend, annonce, oublie

**Files:**
- Modify: `app/core/orchestrator.ts` (`MemoryPort`, apprentissage en fin de tâche, habitudes, contexte mémoire, nouvelles phrases, API de la fenêtre)
- Modify: `app/core/memory.ts` (phrases `oublieCa`, `projetSais`)
- Modify: `app/core/growthLines.ts` (lignes d'apprentissage), `app/core/phrases.ts` (phrases fixes)
- Test: `app/core/tests/orchestrator.test.ts`, `app/core/tests/memory.test.ts`

**Interfaces:**
- Consumes: Task 4 (`learnFrom`, `undoLearning`, `forgetLesson`, `memoryContext`, `memoryView`, `forgetItem`, `forgetAll`, `LearnedRecord`, `MemoryKind`, `MemoryView`, `MemoryData`) ; Task 3 (`recordHabit`, `habitOfCommand`, `habitOfTarget`) ; Task 1 (`MemoryContext`).
- Produces:
  - `interface MemoryPort { load(): MemoryData; save(m: MemoryData): void; readonly warning: string | null; readonly projectDir: string }`
  - `OrchestratorOptions.memory?: MemoryPort`, `OrchestratorOptions.onMemoryChanged?: () => void`
  - `BrainPort.run(command, confirmer, onEvent, preferences?, context?, memory?: MemoryContext)`
  - `Orchestrator.memorySnapshot(): MemoryView | null`, `Orchestrator.forgetMemoryItem(kind: MemoryKind, id: string): void`, `Orchestrator.forgetAllMemory(): void`
  - `GrowthCommand` gagne `{ kind: "oublieCa" }` et `{ kind: "projetSais" }`
  - `growthLines.ts` : `LEARNED_JP`, `learnedLine(r: LearnedRecord): Line`, `FORGOT_LAST: Line`, `NOTHING_RECENT: Line`, `projectLine(resume: string | undefined): Line`, `memoryCorruptLine(warning: string): Line`, `MEMORY_SAVE_FAILED: Line`
  - `FORGET_WINDOW_MS = 120_000` (dans `orchestrator.ts`)

- [ ] **Step 1: Write the failing tests**

`app/core/tests/memory.test.ts`, dans le `it.each` des phrases reconnues, ajouter :

```ts
    ["oublie ça", { kind: "oublieCa" }],
    ["Efface ça.", { kind: "oublieCa" }],
    ["qu'est-ce que tu as appris sur ce projet ?", { kind: "projetSais" }],
    ["que sais-tu de ce projet", { kind: "projetSais" }],
```

et dans la liste des phrases non reconnues ajouter `"oublie ça dans le fichier"`.

`app/core/tests/orchestrator.test.ts` :
- dans `setup`, ajouter au type des options `memory?: MemoryPort; onMemoryChanged?: () => void`, les passer au constructeur (`memory: opts.memory, onMemoryChanged: opts.onMemoryChanged`), ajouter `memory: undefined as MemoryContext | undefined` à `task`, et capturer le 6ᵉ paramètre : `run: (command, confirmer, onEvent, preferences, context, memory) => { Object.assign(task, { command, confirmer, emit: onEvent, preferences, context, memory }); …`
- importer `type MemoryPort` depuis `../orchestrator.js`, `type MemoryContext` depuis `../../brain/prompt.js`, `EMPTY_MEMORY, type MemoryData` depuis `../memoryStore.js`.
- ajouter à la fin :

```ts
describe("learned memory", () => {
  function withMemory(seed: Partial<MemoryData> = {}, now = () => 0) {
    const growthStore = { data: { ...EMPTY_GROWTH }, saves: 0 };
    const memStore = { data: { ...EMPTY_MEMORY, ...seed } as MemoryData, saves: 0 };
    const growth: GrowthPort = {
      load: () => growthStore.data, save: (d) => { growthStore.data = d; growthStore.saves++; }, objectif: 100_000, warning: null,
      findApp: () => null, lookupSite: async () => null,
    };
    const memory: MemoryPort = { load: () => memStore.data, save: (m) => { memStore.data = m; memStore.saves++; }, warning: null, projectDir: "/p" };
    let changed = 0;
    const t = setup({ growth, memory, now, onMemoryChanged: () => { changed++; } });
    return { ...t, growthStore, memStore, changed: () => changed };
  }
  const learnedTask = async (t: ReturnType<typeof setup>, apprentissages: object, status: "success" | "failure" = "success") => {
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "done", mode: "analyse", summary: { ...SUMMARY, status, apprentissages } as never, estimatedCostUsd: 0 });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id); // the task's announcement ends
    await tick();
  };

  it("learns at the end of a task, announces it and passes it to the next task", async () => {
    const t = withMemory();
    t.hear({ wake: true, command: "analyse ce projet" });
    await learnedTask(t, { faits: ["tu travailles en TypeScript"], projet: "Projet Node.", lecon: null });
    expect(t.spoken.at(-1)).toBe("告。新しい知識を記憶しました。");
    expect(t.views.at(-1)?.subtitle?.fr).toContain("« tu travailles en TypeScript »");
    expect(t.growthStore.data.preferences).toEqual([expect.objectContaining({ texte: "tu travailles en TypeScript", origine: "auto" })]);
    expect(t.memStore.data.projets["/p"].resume).toBe("Projet Node.");
    expect(t.changed()).toBeGreaterThan(0);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "corrige les tests" });
    expect(t.task.preferences).toEqual(["tu travailles en TypeScript"]);
    expect(t.task.memory).toMatchObject({ projet: "Projet Node." });
  });

  it("a failed task can still teach a lesson, nothing else", async () => {
    const t = withMemory();
    t.hear({ wake: true, command: "lance les tests" });
    await learnedTask(t, { faits: ["tu aimes Rust"], projet: null, lecon: "les tests se lancent avec pnpm test" }, "failure");
    expect(t.memStore.data.lecons.map((l) => l.texte)).toEqual(["les tests se lancent avec pnpm test"]);
    expect(t.growthStore.data.preferences).toEqual([]);
  });

  it("« oublie ça » within 2 minutes takes it back; later, there is nothing recent", async () => {
    let clock = 0;
    const t = withMemory({}, () => clock);
    t.hear({ wake: true, command: "analyse" });
    await learnedTask(t, { faits: ["tu aimes Rust"], projet: null, lecon: null });
    t.orch.speechDone(t.plays.at(-1)!.id);
    clock = 60_000;
    t.hear({ wake: true, command: "oublie ça" });
    await tick();
    expect(t.spoken.at(-1)).toBe("了。忘れました。");
    expect(t.growthStore.data.preferences).toEqual([]);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "oublie ça" }); // twice: nothing left to take back
    await tick();
    expect(t.spoken.at(-1)).toBe("告。最近の記憶はありません。");
  });

  it("« oublie ça » after 2 minutes erases nothing", async () => {
    let clock = 0;
    const t = withMemory({}, () => clock);
    t.hear({ wake: true, command: "analyse" });
    await learnedTask(t, { faits: ["tu aimes Rust"], projet: null, lecon: null });
    t.orch.speechDone(t.plays.at(-1)!.id);
    clock = 121_000;
    t.hear({ wake: true, command: "oublie ça" });
    await tick();
    expect(t.spoken.at(-1)).toBe("告。最近の記憶はありません。");
    expect(t.growthStore.data.preferences).toHaveLength(1);
  });

  it("« oublie que » also looks in the lessons; « qu'as-tu appris sur ce projet » reads the summary", async () => {
    const t = withMemory({ lecons: [{ texte: "ne pas modifier .env", projet: "/p", date: "d" }], projets: { "/p": { resume: "Projet Node.", maj: "d" } } });
    t.hear({ wake: true, command: "oublie que il ne faut pas modifier .env" });
    await tick();
    expect(t.spoken.at(-1)).toBe("了。忘れました。");
    expect(t.memStore.data.lecons).toEqual([]);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "qu'est-ce que tu as appris sur ce projet" });
    await tick();
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Projet Node.");
  });

  it("observes habits from tasks and quick commands", async () => {
    const t = withMemory({}, () => new Date(2026, 8, 27, 9).getTime());
    t.hear({ wake: true, command: "lance YouTube" });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ wake: true, command: "analyse ce projet" });
    expect(Object.keys(t.memStore.data.habitudes).sort()).toEqual(["site:youtube.com", "tache:analyse ce projet"]);
  });

  it("the memory window can list, forget one item or everything, even during a task", async () => {
    const t = withMemory({ lecons: [{ texte: "L", projet: null, date: "d" }] });
    expect(t.orch.memorySnapshot()?.lecons).toEqual([{ id: "L", texte: "L", projet: null }]);
    t.orch.forgetMemoryItem("lecon", "L");
    expect(t.memStore.data.lecons).toEqual([]);
    t.hear({ wake: true, command: "analyse" });
    t.orch.forgetAllMemory();
    await learnedTask(t, { faits: ["tu aimes Rust"], projet: null, lecon: null });
    expect(t.growthStore.data.preferences.map((p) => p.texte)).toEqual(["tu aimes Rust"]);
  });

  it("a malformed learning section changes nothing", async () => {
    const t = withMemory();
    t.hear({ wake: true, command: "analyse" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    expect(t.memStore.saves).toBe(1); // only the habit of the command
    expect(t.growthStore.data.preferences).toEqual([]);
  });
});
```

(Le `setup` existant accepte déjà `now` ; ajouter `memory` et `onMemoryChanged` à son type et à l'appel du constructeur.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd app && npx vitest run core/tests/memory.test.ts core/tests/orchestrator.test.ts`
Expected: FAIL — phrases non reconnues, `MemoryPort` absent.

- [ ] **Step 3: Implement**

`app/core/memory.ts` :
- `GrowthCommand` : ajouter `| { kind: "oublieCa" }` et `| { kind: "projetSais" }`.
- avant la ligne `if (/^(?:qu est ce que tu sais|…` ajouter :

```ts
  if (/^(?:oublie|efface) (?:ca|cela|ceci)$/.test(n)) return { kind: "oublieCa" };
  if (/^(?:qu est ce que tu as appris|qu as tu appris|que sais tu|qu est ce que tu sais) (?:sur|de) (?:ce|mon|le) projet$/.test(n)) {
    return { kind: "projetSais" };
  }
```

`app/core/growthLines.ts` : `import type { LearnedRecord } from "./knowledge.js";` puis ajouter :

```ts
export const LEARNED_JP = "告。新しい知識を記憶しました。";
export function learnedLine(r: LearnedRecord): Line {
  const parts: string[] = [];
  if (r.faits.length) parts.push(`J'ai retenu : ${r.faits.map((f) => `« ${f} »`).join(" ; ")}.`);
  if (r.lecon) parts.push(`Leçon : « ${r.lecon} ».`);
  if (r.projet) parts.push(parts.length ? "Et j'ai mis à jour ce que je sais du projet." : "J'ai mis à jour ce que je sais du projet.");
  return { jp: LEARNED_JP, fr: parts.join(" ") };
}
export const FORGOT_LAST: Line = { jp: "了。忘れました。", fr: "Compris, j'ai oublié ce que je venais d'apprendre." };
export const NOTHING_RECENT: Line = { jp: "告。最近の記憶はありません。", fr: "Je n'ai rien appris récemment à oublier." };
export const projectLine = (resume: string | undefined): Line => resume
  ? { jp: "告。このプロジェクトについて記憶しています。", fr: resume }
  : { jp: "告。このプロジェクトについての記憶はありません。", fr: "Je ne sais encore rien de ce projet." };
export const memoryCorruptLine = (warning: string): Line => ({ jp: "告。記憶データを初期化しました。", fr: warning });
export const MEMORY_SAVE_FAILED: Line = { jp: "告。記憶を保存できませんでした。", fr: "Impossible d'enregistrer la mémoire (data/memoire.json)." };
```

`app/core/phrases.ts` : importer `LEARNED_JP, FORGOT_LAST, NOTHING_RECENT, MEMORY_SAVE_FAILED, projectLine` et ajouter à la liste : `LEARNED_JP, FORGOT_LAST.jp, NOTHING_RECENT.jp, MEMORY_SAVE_FAILED.jp, projectLine(undefined).jp, projectLine("x").jp`.

`app/core/orchestrator.ts` :
- imports : `import type { MemoryContext } from "../brain/prompt.js";`, `import { type LearnedRecord, type MemoryKind, type MemoryView, forgetAll, forgetItem, forgetLesson, learnFrom, memoryContext, memoryView, undoLearning } from "./knowledge.js";`, `import { habitOfCommand, habitOfTarget, recordHabit } from "./habits.js";`, `import type { MemoryData } from "./memoryStore.js";`, et ajouter à l'import de `growthLines.js` : `FORGOT_LAST, MEMORY_SAVE_FAILED, NOTHING_RECENT, learnedLine, memoryCorruptLine, projectLine`.
- `BrainPort.run` : ajouter le paramètre `memory?: MemoryContext` après `context?: ConversationContext`.
- ajouter l'interface et la constante :

```ts
export interface MemoryPort {
  load(): MemoryData;
  save(m: MemoryData): void;
  /** Set when data/memoire.json was unreadable and put aside. */
  readonly warning: string | null;
  /** Folder of the tasks (settings.json brain.projectDir): the project whose summary is kept. */
  readonly projectDir: string;
}

/** « oublie ça » takes back what was learned within this delay. */
export const FORGET_WINDOW_MS = 120_000;
```

- `OrchestratorOptions` : `memory?: MemoryPort; onMemoryChanged?: () => void;`
- champs : `private memoryData: MemoryData | null = null; private lastLearned: { record: LearnedRecord; at: number } | null = null; private memoryWarned = false;`
- constructeur, après le bloc `if (opts.growth) {…}` :

```ts
    if (opts.memory) {
      this.memoryData = opts.memory.load();
      if (opts.memory.warning) this.announcements.push({ line: memoryCorruptLine(opts.memory.warning), celebration: null });
    }
```

- méthodes privées :

```ts
  /** A failed save is announced once and never blocks the Sage (same rule as the progression). */
  private saveMemory(m: MemoryData): void {
    this.memoryData = m;
    try {
      this.opts.memory?.save(m);
    } catch {
      if (!this.memoryWarned) {
        this.memoryWarned = true;
        this.announcements.push({ line: MEMORY_SAVE_FAILED, celebration: null });
      }
    }
    this.opts.onMemoryChanged?.();
  }

  private observe(habit: { key: string; libelle: string }): void {
    if (this.memoryData) this.safely(() => this.saveMemory(recordHabit(this.memoryData!, habit.key, habit.libelle, new Date(this.now()))));
  }

  private learn(summary: import("../brain/events.js").Summary): void {
    const m = this.memoryData, g = this.opts.growth, port = this.opts.memory;
    if (!m || !g || !this.growthData || !port || !summary.apprentissages) return;
    const raw = summary.status === "success" ? summary.apprentissages : { faits: [], projet: null, lecon: summary.apprentissages.lecon };
    const r = learnFrom(m, this.growthData, raw, port.projectDir, g.objectif, new Date(this.now()).toISOString());
    if (!r.record) return;
    this.apply(r.gain);
    this.saveMemory(r.memory);
    this.lastLearned = { record: r.record, at: this.now() };
    this.announcements.push({ line: learnedLine(r.record), celebration: null });
  }
```

- dans `run`, case `"startTask"`, juste avant `this.task = this.brain.run(…)` : `this.observe(habitOfCommand(e.command));`
- dans le callback `onEvent`, après le bloc qui appelle `record(...)` (dans le `if ((event.type === "done" || …) && this.growthData && g)`), ajouter :

```ts
          if (event.type === "done") this.safely(() => this.learn(event.summary));
```

- dans l'appel `this.brain.run(…)`, ajouter le 6ᵉ argument : `, this.memoryData && this.opts.memory ? memoryContext(this.memoryData, this.opts.memory.projectDir, new Date(this.now())) : undefined` (après `context`).
- case `"open"` : `this.opts.open?.(e.target); this.observe(habitOfTarget(e.target)); return;`
- `growthCommand`, avant `if (!g || !this.growthData) return this.announce(knowledgeLine([]));`, ajouter :

```ts
    if (cmd.kind === "oublieCa") {
      const last = this.lastLearned;
      if (!last || this.now() - last.at > FORGET_WINDOW_MS || !this.memoryData || !this.growthData) return this.announce(NOTHING_RECENT);
      const back = undoLearning(this.memoryData, this.growthData, last.record);
      this.lastLearned = null;
      this.growthData = back.growth;
      this.save(back.growth);
      this.saveMemory(back.memory);
      return this.announce(FORGOT_LAST);
    }
    if (cmd.kind === "projetSais") {
      return this.announce(projectLine(this.memoryData && this.opts.memory ? this.memoryData.projets[this.opts.memory.projectDir]?.resume : undefined));
    }
```

- case `"oublie"` : remplacer par

```ts
      case "oublie": {
        const r = forget(d, cmd.texte);
        if (r.removed) {
          this.growthData = r.data;
          this.save(r.data);
          this.opts.onMemoryChanged?.();
          return this.announce(forgotLine(r.removed));
        }
        const l = this.memoryData ? forgetLesson(this.memoryData, cmd.texte) : { memory: this.memoryData, removed: null };
        if (l.removed && l.memory) this.saveMemory(l.memory);
        return this.announce(l.removed ? forgotLine(l.removed) : NOTHING_TO_FORGET);
      }
```

- API publique de la fenêtre :

```ts
  /** Menu ◇ → Mémoire… */
  memorySnapshot(): MemoryView | null {
    return this.memoryData && this.growthData ? memoryView(this.memoryData, this.growthData, new Date(this.now())) : null;
  }

  forgetMemoryItem(kind: MemoryKind, id: string): void {
    if (!this.memoryData || !this.growthData) return;
    const r = forgetItem(this.memoryData, this.growthData, kind, id);
    if (r.growth !== this.growthData) { this.growthData = r.growth; this.save(r.growth); }
    this.saveMemory(r.memory);
  }

  forgetAllMemory(): void {
    if (!this.memoryData || !this.growthData) return;
    const r = forgetAll(this.memoryData, this.growthData);
    this.growthData = r.growth;
    this.save(r.growth);
    this.lastLearned = null;
    this.saveMemory(r.memory);
  }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd app && npx vitest run && npx tsc --noEmit`
Expected: toute la suite PASS.

- [ ] **Step 5: Commit**

```bash
git add app/core/orchestrator.ts app/core/memory.ts app/core/growthLines.ts app/core/phrases.ts app/core/tests/orchestrator.test.ts app/core/tests/memory.test.ts
git commit -m "feat(core): the Sage learns after each task, announces it, and can forget

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Fenêtre « Mémoire », branchement Electron, bout en bout

**Files:**
- Create: `app/ui/memoire.html`, `app/ui/memoireView.ts`, `app/ui/memoire.ts`, `app/electron/memoirePreload.cts`
- Modify: `app/electron/main.ts` (MemoryPort, menu, fenêtre, IPC), `app/electron/fake.ts` (apprentissages de démo), `app/package.json` (build)
- Create: `app/e2e/memoire.test.ts`
- Modify: `app/brain/tests/real.test.ts`
- Test: `app/ui/tests/memoire.test.ts`

**Interfaces:**
- Consumes: `MemoryView`, `MemoryKind` (Task 4) ; `Orchestrator.memorySnapshot/forgetMemoryItem/forgetAllMemory`, `MemoryPort`, `onMemoryChanged` (Task 5) ; `loadMemory`, `saveMemory` (Task 4).
- Produces: `renderMemory(doc: Document, v: MemoryView, act: { forget(kind: MemoryKind, id: string): void; forgetAll(): void }): void`.

- [ ] **Step 1: Write the failing tests**

Create `app/ui/tests/memoire.test.ts`:

```ts
// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderMemory } from "../memoireView.js";

const HTML = readFileSync(join(import.meta.dirname, "../memoire.html"), "utf8");
const view = {
  faits: [{ id: "dicté", texte: "dicté", auto: false }, { id: "<b>appris</b>", texte: "<b>appris</b>", auto: true }],
  projets: [{ id: "/p", resume: "Projet Node." }],
  lecons: [{ id: "utiliser pnpm", texte: "utiliser pnpm", projet: "/p" }],
  habitudes: [],
};

describe("memory window", () => {
  beforeEach(() => {
    document.body.innerHTML = HTML.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
  });

  it("lists the four sections as text, auto-learned facts marked", () => {
    renderMemory(document, view, { forget: () => {}, forgetAll: () => {} });
    const faits = [...document.querySelectorAll("#faits li")];
    expect(faits.map((li) => li.querySelector(".texte")!.textContent)).toEqual(["dicté", "<b>appris</b>"]);
    expect(document.querySelector("#faits b")).toBeNull();
    expect(faits[1].classList.contains("auto")).toBe(true);
    expect(document.querySelector("#projets li .texte")!.textContent).toBe("/p — Projet Node.");
    expect(document.querySelector("#habitudes li.vide")!.textContent).toBe("Rien pour l'instant.");
  });

  it("forgets one item", () => {
    const forget = vi.fn();
    renderMemory(document, view, { forget, forgetAll: () => {} });
    (document.querySelector("#lecons li button") as HTMLButtonElement).click();
    expect(forget).toHaveBeenCalledWith("lecon", "utiliser pnpm");
  });

  it("« Tout oublier » needs a second click", () => {
    const forgetAll = vi.fn();
    renderMemory(document, view, { forget: () => {}, forgetAll });
    const btn = document.getElementById("tout") as HTMLButtonElement;
    btn.click();
    expect(forgetAll).not.toHaveBeenCalled();
    expect(btn.textContent).toBe("Confirmer : tout oublier ?");
    btn.click();
    expect(forgetAll).toHaveBeenCalledTimes(1);
  });
});
```

Create `app/e2e/memoire.test.ts`:

```ts
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("Mémoire window (fake mode)", () => {
  it("shows what the Sage learned after a task, and forgets it", async () => {
    mkdirSync(OUT, { recursive: true });
    const dir = mkdtempSync(join(tmpdir(), "sage-mem-e2e-"));
    const app = await electron.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: { ...process.env, SAGE_FAKE: "1",
      SAGE_MEMOIRE: "1", SAGE_DEMO: "analyse ce projet", SAGE_GROWTH_FILE: join(dir, "croissance.json"), SAGE_MEMORY_FILE: join(dir, "memoire.json") } });
    await app.firstWindow();
    let win = app.windows().find((w) => w.url().endsWith("memoire.html"));
    for (let i = 0; !win && i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      win = app.windows().find((w) => w.url().endsWith("memoire.html"));
    }
    expect(win).toBeDefined();
    await win!.waitForSelector("#faits li.auto", { timeout: 20_000 });
    expect(await win!.textContent("#faits li.auto .texte")).toBe("tu travailles sur un projet TypeScript");
    expect(await win!.textContent("#projets li .texte")).toContain("tests avec npm test");
    await win!.screenshot({ path: join(OUT, "memoire.png") });
    await win!.click("#faits li.auto button");
    await win!.waitForSelector("#faits li.auto", { state: "detached", timeout: 5_000 });
    await app.close();
  }, 60_000);
});
```

Dans `app/brain/tests/real.test.ts`, dans le test « analyses a small project and speaks a Japanese summary », après `expect(outcome.summary.fr).toMatch(/2|deux/);` ajouter :

```ts
    // the learning section comes back well-formed (usually empty)
    expect(outcome.summary.apprentissages).toBeDefined();
    expect(Array.isArray(outcome.summary.apprentissages!.faits)).toBe(true);
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd app && npx vitest run ui/tests/memoire.test.ts`
Expected: FAIL — `../memoire.html` / `../memoireView.js` introuvables.

- [ ] **Step 3: Implement the window**

Create `app/ui/memoire.html`:

```html
<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self' file:; style-src 'self' 'unsafe-inline'" />
    <title>Mémoire — Grand Sage</title>
    <style>
      :root { color-scheme: dark; }
      body { margin: 0; background: #0a1220; color: #d8f6f2; font: 14px -apple-system, "Hiragino Sans", sans-serif; }
      header { position: sticky; top: 0; display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: #0f1b2e; border-bottom: 1px solid #1f3a4f; }
      header h1 { margin: 0 auto 0 0; font: 700 15px "Hiragino Mincho ProN", serif; letter-spacing: 1px; color: #7fe8dc; }
      header p { margin: 0; color: #7b93a8; font-size: 12px; }
      main { padding: 6px 16px 20px; }
      h2 { margin: 18px 0 6px; font: 700 13px Menlo, monospace; letter-spacing: 2px; color: #7fe8dc; }
      ul { list-style: none; margin: 0; padding: 0; }
      li { display: flex; align-items: flex-start; gap: 10px; padding: 7px 10px; border-bottom: 1px solid #13243a; }
      li .texte { flex: 1; overflow-wrap: anywhere; white-space: pre-wrap; }
      li.auto .texte::before { content: "✦ "; color: #ffd27a; }
      li.vide { color: #6d8499; font-style: italic; }
      button { background: #173049; color: #d8f6f2; border: 1px solid #2c5673; border-radius: 6px; padding: 3px 10px; font: inherit; font-size: 12px; cursor: pointer; }
      button:hover { background: #1f4263; }
      #tout[data-armed="1"] { background: #5a1520; border-color: #ff5a6e; }
    </style>
  </head>
  <body>
    <header>
      <h1>記憶 · MÉMOIRE</h1>
      <p>✦ = appris seul · tout reste sur ce Mac</p>
      <button id="tout" type="button">Tout oublier</button>
    </header>
    <main>
      <h2>FAITS SUR TOI</h2><ul id="faits"></ul>
      <h2>PROJETS</h2><ul id="projets"></ul>
      <h2>LEÇONS</h2><ul id="lecons"></ul>
      <h2>HABITUDES (14 DERNIERS JOURS)</h2><ul id="habitudes"></ul>
    </main>
    <script src="memoire.js"></script>
  </body>
</html>
```

Create `app/ui/memoireView.ts`:

```ts
import type { MemoryKind, MemoryView } from "../core/knowledge.js";

export interface MemoryActions {
  forget(kind: MemoryKind, id: string): void;
  forgetAll(): void;
}

function list(doc: Document, id: string, rows: Array<{ text: string; kind: MemoryKind; id: string; auto?: boolean }>, act: MemoryActions): void {
  const ul = doc.getElementById(id);
  if (!ul) return;
  if (!rows.length) {
    const li = doc.createElement("li");
    li.className = "vide";
    li.textContent = "Rien pour l'instant.";
    ul.replaceChildren(li);
    return;
  }
  ul.replaceChildren(...rows.map((r) => {
    const li = doc.createElement("li");
    if (r.auto) li.classList.add("auto");
    const span = doc.createElement("span");
    span.className = "texte";
    span.textContent = r.text; // learned text is shown as text, never as HTML
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.textContent = "Oublier";
    btn.addEventListener("click", () => act.forget(r.kind, r.id));
    li.append(span, btn);
    return li;
  }));
}

let armedTimer: ReturnType<typeof setTimeout> | undefined;

export function renderMemory(doc: Document, v: MemoryView, act: MemoryActions): void {
  list(doc, "faits", v.faits.map((f) => ({ text: f.texte, kind: "fait" as const, id: f.id, auto: f.auto })), act);
  list(doc, "projets", v.projets.map((p) => ({ text: `${p.id} — ${p.resume}`, kind: "projet" as const, id: p.id })), act);
  list(doc, "lecons", v.lecons.map((l) => ({ text: l.texte, kind: "lecon" as const, id: l.id })), act);
  list(doc, "habitudes", v.habitudes.map((h) => ({ text: `${h.libelle} — ${h.fois} fois`, kind: "habitude" as const, id: h.id })), act);
  const all = doc.getElementById("tout");
  if (all && !all.dataset.bound) {
    all.dataset.bound = "1";
    all.addEventListener("click", () => {
      if (all.dataset.armed === "1") {
        clearTimeout(armedTimer);
        all.dataset.armed = "";
        all.textContent = "Tout oublier";
        act.forgetAll();
        return;
      }
      all.dataset.armed = "1";
      all.textContent = "Confirmer : tout oublier ?";
      armedTimer = setTimeout(() => { all.dataset.armed = ""; all.textContent = "Tout oublier"; }, 4000);
    });
  }
}
```

Create `app/ui/memoire.ts`:

```ts
import type { MemoryKind, MemoryView } from "../core/knowledge.js";
import { renderMemory } from "./memoireView.js";

declare global {
  interface Window {
    memoire: { onView(cb: (v: MemoryView) => void): void; forget(kind: MemoryKind, id: string): void; forgetAll(): void };
  }
}

window.memoire.onView((v) => renderMemory(document, v, {
  forget: (kind, id) => window.memoire.forget(kind, id),
  forgetAll: () => window.memoire.forgetAll(),
}));
```

Create `app/electron/memoirePreload.cts`:

```ts
import { contextBridge, ipcRenderer } from "electron";

// Mémoire window: receives the memory view, can only ask to forget.
contextBridge.exposeInMainWorld("memoire", {
  onView: (cb: (view: unknown) => void) => ipcRenderer.on("memoire-view", (_e, view) => cb(view)),
  forget: (kind: string, id: string) => ipcRenderer.send("memoire-forget", String(kind), String(id)),
  forgetAll: () => ipcRenderer.send("memoire-forget-all"),
});
```

`app/package.json`, script `build` : ajouter `&& esbuild ui/memoire.ts --bundle --format=iife --platform=browser --outfile=dist/ui/memoire.js` avant `&& cp`, et ajouter `ui/memoire.html` à la liste copiée.

- [ ] **Step 4: Wire Electron and the fake brain**

`app/electron/main.ts` :
- imports : `import { loadMemory, saveMemory } from "../core/memoryStore.js";`, `import type { MemoryKind } from "../core/knowledge.js";`, et `type MemoryPort` dans l'import de `../core/orchestrator.js`.
- ajouter, à côté de `voiceLogWin` :

```ts
/** Menu ◇ → Mémoire… : what the Sage remembers, each item can be forgotten. */
let memoireWin: BrowserWindow | null = null;
let memorySource: { snapshot(): unknown } | null = null;
function openMemoire(): void {
  if (memoireWin) {
    memoireWin.show();
    memoireWin.focus();
    return;
  }
  memoireWin = new BrowserWindow({
    width: 860, height: 640, title: "Mémoire — Grand Sage", backgroundColor: "#0a1220",
    webPreferences: { preload: join(here, "memoirePreload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  memoireWin.on("closed", () => { memoireWin = null; });
  memoireWin.webContents.once("did-finish-load", () => sendMemory());
  void memoireWin.loadFile(join(here, "../ui/memoire.html"));
  app.focus({ steal: true });
}
function sendMemory(): void {
  const view = memorySource?.snapshot();
  if (view) sendTo(memoireWin, "memoire-view", view);
}
```

- menu : dans `buildTray`, avant `{ label: "Debug", … }`, ajouter `{ label: "Mémoire…", click: openMemoire },`.
- dans `main()`, après la définition de `growth` :

```ts
  // Fake mode never touches the user's real memory.
  const memoryFile = FAKE ? process.env.SAGE_MEMORY_FILE ?? join(tmpdir(), "sage-fake-memoire.json")
    : join(ROOT, "data", "memoire.json");
  const loadedMemory = loadMemory(memoryFile);
  const memory: MemoryPort = {
    load: () => loadedMemory.data,
    save: (m) => saveMemory(memoryFile, m),
    warning: loadedMemory.warning,
    get projectDir() { return loadBrainSettings().projectDir; },
  };
```

- options de l'orchestrateur : ajouter `memory, onMemoryChanged: () => sendMemory(),`.
- après la création de `orch` : `memorySource = { snapshot: () => orch.memorySnapshot() };`
- IPC, à côté de `voicelog-copy` :

```ts
  ipcMain.on("memoire-forget", (_e, kind, id) => orch.forgetMemoryItem(String(kind) as MemoryKind, String(id)));
  ipcMain.on("memoire-forget-all", () => orch.forgetAllMemory());
```

- à côté de `if (FAKE && process.env.SAGE_VOICELOG === "1") openVoiceLog();` : `if (FAKE && process.env.SAGE_MEMOIRE === "1") openMemoire(); // end-to-end test of the Mémoire window` (après la création de `orch` et de `memorySource`, pour que la fenêtre ait une mémoire à afficher).
- le `brain` réel passe le 6ᵉ paramètre : `run: (command, confirmer, onEvent, preferences, context, memory) => runTask({ command, settings: loadBrainSettings(), confirmer, onEvent, preferences, resume: context, memory }),`

`app/electron/fake.ts` : dans le résumé d'analyse réussie (branche `: { status: "success", jp: "解。ファイルは四十二件です。", … }`), ajouter la rubrique :

```ts
            apprentissages: { faits: ["tu travailles sur un projet TypeScript"], projet: "Projet Node/TypeScript : sources dans src/, tests avec npm test.", lecon: null },
```

- [ ] **Step 5: Run everything**

Run: `cd app && npx vitest run && npx tsc --noEmit && npm run build && RUN_E2E=1 npx vitest run e2e`
Expected: toute la suite PASS, dont `memoire.test.ts` (fenêtre, ✦, oublier). Ouvrir `app/e2e/out/memoire.png` et vérifier la fenêtre (quatre rubriques lisibles, ✦ doré sur le fait appris).
Puis : `cd app && RUN_CLAUDE=1 npx vitest run brain/tests/real.test.ts -t "analyses a small project"` → PASS (rubrique `apprentissages` bien formée avec le vrai Claude).

- [ ] **Step 6: Commit**

```bash
git add app/ui/memoire.html app/ui/memoireView.ts app/ui/memoire.ts app/ui/tests/memoire.test.ts app/electron/memoirePreload.cts app/electron/main.ts app/electron/fake.ts app/package.json app/e2e/memoire.test.ts app/brain/tests/real.test.ts
git commit -m "feat: Mémoire window — see and forget what the Sage learned

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

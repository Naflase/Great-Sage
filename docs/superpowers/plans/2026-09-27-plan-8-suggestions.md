# Suggestions et auto-optimisation (projet 3c) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Le Sage détecte ce qu'il pourrait améliorer (ses réglages, tes projets, son propre code), te le propose (à la voix au plus une fois par jour, et dans une fenêtre), et ne l'applique qu'avec ton accord — l'amélioration de son code se faisant dans une copie git séparée, testée, puis validée par toi.

**Architecture:** Deux modules purs : `core/suggestions.ts` (modèle, clés, limites, états, observations) et `core/detectors.ts` (règles de détection). Un magasin `core/suggestionsStore.ts`. Des écrivains de réglages dans `core/appSettings.ts` et la lecture des variantes côté Python. L'orchestrateur observe (variantes, coupures, confirmations), détecte en fin de tâche, propose via une confirmation `sugg:<id>`, et applique ; le réducteur gagne les entrées `suggest` et `run`. `electron/improve.ts` pilote git (worktree, tests, fusion `--ff-only`, nettoyage). Deux fenêtres : Suggestions et Amélioration prête.

**Tech Stack:** TypeScript, Python (service vocal), git, Electron, vitest + happy-dom, pytest, Playwright.

**Spec:** `docs/superpowers/specs/2026-09-27-suggestions-design.md`

## Global Constraints

- Branche `feat/suggestions` (existe, spec commitée). Ne jamais indexer le `.gitignore` racine ni `settings.json` du dépôt ; les écrivains de réglages écrivent le `settings.json` **local** de l'utilisateur à l'exécution (c'est voulu), jamais dans un commit.
- « Rien n'est appliqué sans « oui » (voix ou clic). »
- Voix : au plus **1 suggestion par jour**, **1 par semaine** pour la famille « code », seulement quand une annonce se termine, jamais sur la même fin d'annonce qu'une remarque.
- Refusée : pas de nouvelle proposition de la même clé avant **30 jours** ; **100** suggestions au plus.
- Détections : variante ≥ 3 en 14 j (fenêtre 10 s) ; coupure ≥ 3 en 7 j (< 2 s), silence + 150 ms jusqu'à 1 200 ; confirmation : mode « toujours », ≥ 20 acceptées et 0 refusée en 14 j (raison « modification de fichier ») ; échecs ≥ 3 sur ≥ 2 jours en 14 j.
- Amélioration du code : copie `git worktree` hors du projet, branche `sage/amelioration-<id>`, jamais sur `main` ; **une à la fois** ; tests relancés par l'application ; fusion `--ff-only` seulement après ton accord ; jamais de `git push` sans clic explicite « Publier sur GitHub » ; aucun changement de `.gitignore`, `settings.json` ou `data/` accepté.
- Texte en `textContent` ; commits terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tests depuis `app/` : `npx vitest run`, `npx tsc --noEmit`, `npm run build && RUN_E2E=1 npx vitest run e2e` ; Python depuis la racine : `runtime/rvc-venv/bin/python -m pytest -q voice/tests`.

## Review Focus

1. Le dépôt de l'utilisateur a des modifications locales (`.gitignore`, `settings.json`) et `main` peut avoir bougé pendant l'amélioration → la fusion `--ff-only` échoue proprement, rien ne change, la copie est nettoyée ; jamais de `reset`, `stash` ou écrasement de ses fichiers.
2. Une amélioration dont Claude a touché `.gitignore`, `settings.json` ou `data/`, ou sans aucun changement → refusée automatiquement, jamais montrée comme prête.
3. `settings.json` illisible ou modifié à la main pendant qu'une suggestion de réglage s'applique → rien d'écrit à moitié ; suggestion « échouée ».
4. Deux suggestions acceptées coup sur coup depuis la fenêtre pendant une tâche → aucune tâche lancée par-dessus une autre ; les tâches suggérées attendent le repos.
5. Une variante du nom trop générale (« le », « bon ») ou qui contient le mot « stop » → jamais proposée.

---

### Task 1: Variantes du nom dans le service vocal

**Files:**
- Modify: `voice/config.py` (`ListenSettings.wake_variants`), `voice/keywords.py` (`classify(text, variants=())`), `voice/listen.py` (transmet les variantes)
- Test: `voice/tests/test_keywords.py`, `voice/tests/test_config.py`

**Interfaces:**
- Produces: `ListenSettings.wake_variants: list[str]` (défaut `[]`, depuis `settings.json` → `voice_service.listen.wake_variants`) ; `classify(text: str, variants: Sequence[str] = ()) -> Heard` ; `Listener` utilise `settings.wake_variants`.

- [ ] **Step 1: Write the failing tests**

Ajouter à `voice/tests/test_keywords.py` :

```python
def test_learned_variants_wake_the_sage():
    h = classify("De Vansage, lance YouTube", variants=["de vansage"])
    assert h.wake is True and h.command == "lance YouTube"
    assert classify("de van sage lance les tests", variants=["de vansage"]).wake is False  # exact words only
    assert classify("De Vansage", variants=["de vansage"]).command == ""


def test_too_short_variants_are_ignored():
    assert classify("le chat", variants=["le", " "]).wake is False
```

Ajouter à `voice/tests/test_config.py` :

```python
def test_wake_variants_are_read(tmp_path):
    p = tmp_path / "settings.json"
    p.write_text('{"voice_service": {"listen": {"wake_variants": ["de vansage"]}}}', encoding="utf-8")
    assert load_settings(p).listen.wake_variants == ["de vansage"]
    assert load_settings(tmp_path / "absent.json").listen.wake_variants == []
```

(S'assurer que `load_settings` est importé dans `test_config.py`.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `runtime/rvc-venv/bin/python -m pytest -q voice/tests/test_keywords.py voice/tests/test_config.py`
Expected: FAIL — `classify() got an unexpected keyword argument 'variants'`, attribut absent.

- [ ] **Step 3: Implement**

`voice/config.py`, dans `ListenSettings` (ajouter `field` à l'import de `dataclasses` s'il n'y est pas) :

```python
    wake_variants: list[str] = field(default_factory=list)  # learned mis-hearings of "Grand Sage" (spec 3c §3)
```

`voice/keywords.py` : ajouter `from typing import Sequence` et remplacer `classify` par :

```python
def _variant_pattern(variant: str) -> re.Pattern | None:
    words = normalize(variant).split()
    if not words or sum(len(w) for w in words) < 3:
        return None
    return re.compile(r"\b" + r"[\s,\-]*".join(map(re.escape, words)) + r"\b[\s,.:;!?\-]*", re.IGNORECASE)


def classify(text: str, variants: Sequence[str] = ()) -> Heard:
    match = _WAKE.search(text)
    if match is None:
        for p in filter(None, map(_variant_pattern, variants)):
            match = p.search(text)
            if match:
                break
    wake = match is not None
    command = text[match.end():].strip() if match else ""
    stop = wake and bool(_STOP.match(normalize(command)))
    return Heard(text=text, wake=wake, command=command, stop=stop, confirm=parse_confirmation(text))
```

`voice/listen.py` : dans `Listener.__init__`, ajouter `self.variants = list(getattr(settings, "wake_variants", []))` ; remplacer les deux appels `classify(text)` par `classify(text, self.variants)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `runtime/rvc-venv/bin/python -m pytest -q voice/tests`
Expected: PASS (toute la suite Python).

- [ ] **Step 5: Commit**

```bash
git add voice/config.py voice/keywords.py voice/listen.py voice/tests/test_keywords.py voice/tests/test_config.py
git commit -m "feat(voice): learned variants of the Sage's name

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Écrivains de réglages

**Files:**
- Modify: `app/core/appSettings.ts`
- Test: `app/core/tests/lines-settings.test.ts`

**Interfaces:**
- Produces: `readListen(path?): { silenceMs: number; variants: string[] }` (défauts 700 et `[]`) ; `addWakeVariant(v: string, path?)` ; `setSilenceMs(ms: number, path?)` ; tous deux lèvent une erreur **sans rien écrire** si le fichier n'est pas un JSON valide (comme `saveConfirmation`), et écrivent via fichier temporaire + renommage.

- [ ] **Step 1: Write the failing test**

Ajouter à `app/core/tests/lines-settings.test.ts` (importer `addWakeVariant, readListen, setSilenceMs`) :

```ts
describe("self-tuning writers", () => {
  it("adds a wake variant and changes the silence delay, keeping everything else", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ app: { hotkey: "Alt+S" }, voice_service: { listen: { model: "m", silence_ms: 700 } } }));
    addWakeVariant("de vansage", p);
    addWakeVariant("de vansage", p); // no duplicate
    setSilenceMs(850, p);
    const data = JSON.parse(readFileSync(p, "utf8"));
    expect(data.app).toEqual({ hotkey: "Alt+S" });
    expect(data.voice_service.listen).toEqual({ model: "m", silence_ms: 850, wake_variants: ["de vansage"] });
    expect(readListen(p)).toEqual({ silenceMs: 850, variants: ["de vansage"] });
    expect(readListen(join(tmp(), "absent.json"))).toEqual({ silenceMs: 700, variants: [] });
  });

  it("writes nothing when settings.json is not valid JSON", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, "{ cassé");
    expect(() => addWakeVariant("x y z", p)).toThrow();
    expect(() => setSilenceMs(900, p)).toThrow();
    expect(readFileSync(p, "utf8")).toBe("{ cassé");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && npx vitest run core/tests/lines-settings.test.ts`
Expected: FAIL — fonctions absentes.

- [ ] **Step 3: Implement**

`app/core/appSettings.ts` : ajouter `renameSync` à l'import de `node:fs`, puis :

```ts
/** Read, change and write settings.json atomically; throws (and writes nothing) on invalid JSON. */
function update(path: string, change: (data: Record<string, any>) => void): void {
  const data = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  change(data);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}

const listen = (data: Record<string, any>) => {
  data.voice_service = { ...(data.voice_service ?? {}) };
  data.voice_service.listen = { ...(data.voice_service.listen ?? {}) };
  return data.voice_service.listen as Record<string, any>;
};

export function readListen(path: string = SETTINGS): { silenceMs: number; variants: string[] } {
  const l = readLoose(path).voice_service?.listen ?? {};
  return {
    silenceMs: typeof l.silence_ms === "number" ? l.silence_ms : 700,
    variants: Array.isArray(l.wake_variants) ? l.wake_variants.filter((v: unknown): v is string => typeof v === "string") : [],
  };
}

/** Spec 3c §3: a learned mis-hearing of "Grand Sage", read by the voice service after a reload. */
export function addWakeVariant(variant: string, path: string = SETTINGS): void {
  update(path, (data) => {
    const l = listen(data);
    const list: string[] = Array.isArray(l.wake_variants) ? l.wake_variants : [];
    if (!list.includes(variant)) l.wake_variants = [...list, variant];
  });
}

export function setSilenceMs(ms: number, path: string = SETTINGS): void {
  update(path, (data) => { listen(data).silence_ms = ms; });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && npx vitest run core/tests/lines-settings.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/core/appSettings.ts app/core/tests/lines-settings.test.ts
git commit -m "feat(core): write learned voice settings safely

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Modèle des suggestions et son magasin

**Files:**
- Create: `app/core/suggestions.ts`, `app/core/suggestionsStore.ts`
- Test: `app/core/tests/suggestions.test.ts`

**Interfaces:**
- Produces:
  - `type Famille = "reglage" | "projet" | "code"`, `type Etat = "nouvelle" | "acceptee" | "refusee" | "faite" | "echouee"`
  - `type Action = { type: "variante"; texte: string } | { type: "silence"; ms: number } | { type: "confirmation" } | { type: "cause"; commande: string } | { type: "code"; source: "backlog" | "log"; ligne: string }`
  - `interface Suggestion { id: string; cle: string; famille: Famille; titre: string; detail: string; etat: Etat; date: string; maj: string; proposee?: string; action: Action }`
  - `interface Observations { variantes: Record<string, string[]>; coupures: string[]; confirmations: Array<{ date: string; ok: boolean }> }`
  - `interface SuggestionsData { version: 1; items: Suggestion[]; observations: Observations; voix: { derniere: string | null; derniereCode: string | null } }`, `EMPTY_SUGGESTIONS`
  - `MAX_SUGGESTIONS = 100`, `REFUSAL_DAYS = 30`
  - `addSuggestion(d, s: Omit<Suggestion, "id" | "etat" | "date" | "maj">, now: Date): SuggestionsData` (ignore une clé nouvelle / acceptée / faite existante, ou refusée depuis moins de 30 jours)
  - `setEtat(d, id, etat, now): SuggestionsData`
  - `nextToPropose(d, now): Suggestion | null` (la plus ancienne « nouvelle » jamais proposée, si la voix n'a rien proposé depuis 1 jour — 7 jours pour « code »)
  - `markProposed(d, id, now): SuggestionsData`
  - `observe(d, o: { variante?: string; coupure?: true; confirmation?: boolean }, now): SuggestionsData` (garde 14 jours)
  - `suggestionsStore.ts` : `loadSuggestions(path, now?) → { data, warning }`, `saveSuggestions(path, data)`

- [ ] **Step 1: Write the failing test**

Create `app/core/tests/suggestions.test.ts`:

```ts
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_SUGGESTIONS, MAX_SUGGESTIONS, addSuggestion, markProposed, nextToPropose, observe, setEtat } from "../suggestions.js";
import { loadSuggestions, saveSuggestions } from "../suggestionsStore.js";

const at = (day: number, h = 10) => new Date(2026, 8, day, h);
const s = (cle: string, famille: "reglage" | "projet" | "code" = "reglage") =>
  ({ cle, famille, titre: `titre ${cle}`, detail: "d", action: { type: "confirmation" as const } });

describe("suggestions", () => {
  it("creates a suggestion once per key, and not again within 30 days of a refusal", () => {
    let d = addSuggestion(EMPTY_SUGGESTIONS, s("a"), at(1));
    d = addSuggestion(d, s("a"), at(2));
    expect(d.items).toHaveLength(1);
    expect(d.items[0]).toMatchObject({ cle: "a", etat: "nouvelle" });
    d = setEtat(d, d.items[0].id, "refusee", at(3));
    expect(addSuggestion(d, s("a"), at(20)).items).toHaveLength(1);
    expect(addSuggestion(d, s("a"), at(3 + 31)).items).toHaveLength(2);
  });

  it("proposes by voice at most once a day, and code at most once a week", () => {
    let d = addSuggestion(EMPTY_SUGGESTIONS, s("a"), at(1));
    d = addSuggestion(d, s("b"), at(1));
    d = addSuggestion(d, s("c", "code"), at(1));
    const first = nextToPropose(d, at(1))!;
    expect(first.cle).toBe("a");
    d = markProposed(d, first.id, at(1, 10));
    expect(nextToPropose(d, at(1, 20))).toBeNull(); // same day
    expect(nextToPropose(d, at(2, 11))?.cle).toBe("b");
    d = markProposed(d, nextToPropose(d, at(2, 11))!.id, at(2, 11));
    const code = nextToPropose(d, at(3, 12))!;
    expect(code.cle).toBe("c");
    d = markProposed(d, code.id, at(3, 12));
    d = addSuggestion(d, s("e", "code"), at(4));
    expect(nextToPropose(d, at(5, 12))).toBeNull(); // code: once a week
    expect(nextToPropose(d, at(10, 13))?.cle).toBe("e");
  });

  it("keeps observations for 14 days and at most 100 suggestions", () => {
    let d = observe(EMPTY_SUGGESTIONS, { variante: "de vansage", coupure: true, confirmation: true }, at(1));
    d = observe(d, { variante: "de vansage" }, at(20));
    expect(d.observations.variantes["de vansage"]).toHaveLength(1);
    expect(d.observations.coupures).toHaveLength(0);
    let many = EMPTY_SUGGESTIONS;
    for (let i = 0; i < MAX_SUGGESTIONS + 5; i++) many = addSuggestion(many, s(`k${i}`), at(1));
    expect(many.items).toHaveLength(MAX_SUGGESTIONS);
  });
});

describe("suggestions.json", () => {
  it("saves and loads back, puts an unreadable file aside", () => {
    const p = join(mkdtempSync(join(tmpdir(), "sage-sugg-")), "suggestions.json");
    const d = addSuggestion(EMPTY_SUGGESTIONS, s("a"), at(1));
    saveSuggestions(p, d);
    expect(loadSuggestions(p).data).toEqual(d);
    writeFileSync(p, "{ cassé");
    expect(loadSuggestions(p).warning).toContain("suggestions.json.corrompu-");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && npx vitest run core/tests/suggestions.test.ts`
Expected: FAIL — modules introuvables.

- [ ] **Step 3: Implement**

Create `app/core/suggestions.ts`:

```ts
/** What the Sage proposes (spec 3c): nothing is applied without « oui ». */
export type Famille = "reglage" | "projet" | "code";
export type Etat = "nouvelle" | "acceptee" | "refusee" | "faite" | "echouee";
export type Action =
  | { type: "variante"; texte: string }
  | { type: "silence"; ms: number }
  | { type: "confirmation" }
  | { type: "cause"; commande: string }
  | { type: "code"; source: "backlog" | "log"; ligne: string };

export interface Suggestion {
  id: string;
  cle: string;
  famille: Famille;
  titre: string;
  detail: string;
  etat: Etat;
  date: string;
  maj: string;
  /** When it was proposed by voice (at most once). */
  proposee?: string;
  action: Action;
}

export interface Observations {
  variantes: Record<string, string[]>;
  coupures: string[];
  confirmations: Array<{ date: string; ok: boolean }>;
}

export interface SuggestionsData {
  version: 1;
  items: Suggestion[];
  observations: Observations;
  voix: { derniere: string | null; derniereCode: string | null };
}

export const EMPTY_SUGGESTIONS: SuggestionsData = {
  version: 1, items: [], observations: { variantes: {}, coupures: [], confirmations: [] }, voix: { derniere: null, derniereCode: null },
};
export const MAX_SUGGESTIONS = 100;
export const REFUSAL_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 14;

const age = (iso: string | null | undefined, now: Date) => (iso ? now.getTime() - new Date(iso).getTime() : Infinity);

export function addSuggestion(d: SuggestionsData, s: Omit<Suggestion, "id" | "etat" | "date" | "maj">, now: Date): SuggestionsData {
  const same = d.items.filter((x) => x.cle === s.cle);
  const blocked = same.some((x) => x.etat === "nouvelle" || x.etat === "acceptee" || x.etat === "faite"
    || (x.etat === "refusee" && age(x.maj, now) < REFUSAL_DAYS * DAY));
  if (blocked) return d;
  const iso = now.toISOString();
  const item: Suggestion = { ...s, id: `${now.getTime().toString(36)}-${d.items.length}`, etat: "nouvelle", date: iso, maj: iso };
  let items = [...d.items, item];
  while (items.length > MAX_SUGGESTIONS) {
    const i = items.findIndex((x) => x.etat !== "nouvelle" && x.etat !== "acceptee");
    items.splice(i >= 0 ? i : 0, 1);
  }
  return { ...d, items };
}

export function setEtat(d: SuggestionsData, id: string, etat: Etat, now: Date): SuggestionsData {
  return { ...d, items: d.items.map((x) => (x.id === id ? { ...x, etat, maj: now.toISOString() } : x)) };
}

/** Voice: at most one a day, one a week for the "code" family; each suggestion is proposed once. */
export function nextToPropose(d: SuggestionsData, now: Date): Suggestion | null {
  if (age(d.voix.derniere, now) < DAY) return null;
  const codeOk = age(d.voix.derniereCode, now) >= 7 * DAY;
  return d.items.find((x) => x.etat === "nouvelle" && !x.proposee && (x.famille !== "code" || codeOk)) ?? null;
}

export function markProposed(d: SuggestionsData, id: string, now: Date): SuggestionsData {
  const iso = now.toISOString();
  const code = d.items.find((x) => x.id === id)?.famille === "code";
  return {
    ...d, items: d.items.map((x) => (x.id === id ? { ...x, proposee: iso } : x)),
    voix: { derniere: iso, derniereCode: code ? iso : d.voix.derniereCode },
  };
}

export function observe(d: SuggestionsData, o: { variante?: string; coupure?: true; confirmation?: boolean }, now: Date): SuggestionsData {
  const keep = (dates: string[]) => dates.filter((x) => age(x, now) <= KEEP_DAYS * DAY);
  const iso = now.toISOString();
  const variantes = Object.fromEntries(Object.entries(d.observations.variantes)
    .map(([k, v]) => [k, keep(v)] as const).filter(([, v]) => v.length));
  if (o.variante) variantes[o.variante] = [...(variantes[o.variante] ?? []), iso];
  const coupures = [...keep(d.observations.coupures), ...(o.coupure ? [iso] : [])];
  const confirmations = [...d.observations.confirmations.filter((c) => age(c.date, now) <= KEEP_DAYS * DAY),
    ...(o.confirmation === undefined ? [] : [{ date: iso, ok: o.confirmation }])];
  return { ...d, observations: { variantes, coupures, confirmations } };
}
```

Create `app/core/suggestionsStore.ts`:

```ts
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { EMPTY_SUGGESTIONS, type SuggestionsData } from "./suggestions.js";

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

function coerce(raw: unknown): SuggestionsData | null {
  if (!isObject(raw) || raw.version !== 1) return null;
  const items = (Array.isArray(raw.items) ? raw.items : []).filter((s: unknown) => isObject(s)
    && typeof s.id === "string" && typeof s.cle === "string" && typeof s.titre === "string" && typeof s.etat === "string"
    && isObject(s.action) && typeof s.action.type === "string");
  const o = isObject(raw.observations) ? raw.observations : {};
  const dates = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    version: 1, items,
    observations: {
      variantes: Object.fromEntries(Object.entries(isObject(o.variantes) ? o.variantes : {}).map(([k, v]) => [k, dates(v)])),
      coupures: dates(o.coupures),
      confirmations: (Array.isArray(o.confirmations) ? o.confirmations : [])
        .filter((c: unknown) => isObject(c) && typeof c.date === "string" && typeof c.ok === "boolean"),
    },
    voix: {
      derniere: typeof raw.voix?.derniere === "string" ? raw.voix.derniere : null,
      derniereCode: typeof raw.voix?.derniereCode === "string" ? raw.voix.derniereCode : null,
    },
  };
}

export function loadSuggestions(path: string, now: Date = new Date()): { data: SuggestionsData; warning: string | null } {
  if (!existsSync(path)) return { data: structuredClone(EMPTY_SUGGESTIONS), warning: null };
  try {
    const data = coerce(JSON.parse(readFileSync(path, "utf8")));
    if (data) return { data, warning: null };
  } catch {
    // unreadable JSON: handled below
  }
  const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
  renameSync(path, aside);
  return { data: structuredClone(EMPTY_SUGGESTIONS), warning: `Suggestions illisibles, mises de côté dans ${basename(aside)}.` };
}

export function saveSuggestions(path: string, data: SuggestionsData): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && npx vitest run core/tests/suggestions.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/core/suggestions.ts app/core/suggestionsStore.ts app/core/tests/suggestions.test.ts
git commit -m "feat(core): suggestions model, voice limits, observations and store

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Détecteurs (purs)

**Files:**
- Create: `app/core/detectors.ts`
- Modify: `docs/superpowers/specs/2026-09-27-suggestions-design.md` (§5 : erreurs répétées comptées sur les 2 000 dernières lignes du journal technique, qui n'a pas de dates ; §6 : pas de refus sur des modifications locales non commitées — la fusion `--ff-only` suffit à protéger les fichiers de l'utilisateur)
- Test: `app/core/tests/detectors.test.ts`

**Interfaces:**
- Consumes: `Observations`, `Suggestion` (Task 3) ; `JournalData` (projet 3b) ; `norm` (`quick.ts`).
- Produces:
  - `variantFrom(previous: string, command: string): string | null` (début de la phrase précédente quand elle se termine par la commande ; 3 lettres au moins, 4 mots au plus, jamais « stop »)
  - `type Detected = Omit<Suggestion, "id" | "etat" | "date" | "maj">`
  - `detectSelf(o: Observations, now: Date, current: { silenceMs: number; confirmation: "toujours" | "risque"; variants: string[] }): Detected[]`
  - `detectFailures(j: JournalData, now: Date): Detected[]`
  - `detectCode(backlog: string | null, log: string | null): Detected[]`

- [ ] **Step 1: Write the failing test**

Create `app/core/tests/detectors.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { detectCode, detectFailures, detectSelf, variantFrom } from "../detectors.js";
import { EMPTY_JOURNAL, addEntry } from "../journal.js";
import { EMPTY_SUGGESTIONS, observe } from "../suggestions.js";

const at = (day: number, h = 10) => new Date(2026, 8, day, h);
const current = { silenceMs: 700, confirmation: "toujours" as const, variants: [] as string[] };

describe("variantFrom", () => {
  it("keeps the words said before the command that was then repeated with the right name", () => {
    expect(variantFrom("De Vansage, lance YouTube.", "lance YouTube")).toBe("de vansage");
    expect(variantFrom("lance YouTube", "lance YouTube")).toBeNull(); // nothing before
    expect(variantFrom("le lance YouTube", "lance YouTube")).toBeNull(); // too short
    expect(variantFrom("stop sage lance YouTube", "lance YouTube")).toBeNull(); // never « stop »
    expect(variantFrom("un deux trois quatre cinq lance YouTube", "lance YouTube")).toBeNull(); // too long
    expect(variantFrom("ouvre Discord", "lance YouTube")).toBeNull();
  });
});

describe("detectSelf", () => {
  it("a mis-hearing seen 3 times becomes a variant suggestion", () => {
    let o = EMPTY_SUGGESTIONS;
    for (const d of [20, 21, 22]) o = observe(o, { variante: "de vansage" }, at(d));
    const found = detectSelf(o.observations, at(22), current);
    expect(found).toEqual([expect.objectContaining({ cle: "variante:de vansage", famille: "reglage", action: { type: "variante", texte: "de vansage" } })]);
    expect(detectSelf(o.observations, at(22), { ...current, variants: ["de vansage"] })).toEqual([]);
  });

  it("3 cut sentences in 7 days suggest a longer silence, up to 1.2 s", () => {
    let o = EMPTY_SUGGESTIONS;
    for (const d of [24, 25, 26]) o = observe(o, { coupure: true }, at(d));
    expect(detectSelf(o.observations, at(26), current)).toEqual([expect.objectContaining({ cle: "silence:850", action: { type: "silence", ms: 850 } })]);
    expect(detectSelf(o.observations, at(26), { ...current, silenceMs: 1200 })).toEqual([]);
  });

  it("20 accepted file edits and no refusal suggest confirming only risky actions", () => {
    let o = EMPTY_SUGGESTIONS;
    for (let i = 0; i < 20; i++) o = observe(o, { confirmation: true }, at(20 + (i % 5)));
    expect(detectSelf(o.observations, at(25), current).map((x) => x.cle)).toEqual(["confirmation:risque"]);
    expect(detectSelf(observe(o, { confirmation: false }, at(25)).observations, at(25), current)).toEqual([]);
    expect(detectSelf(o.observations, at(25), { ...current, confirmation: "risque" })).toEqual([]);
  });
});

describe("detectFailures", () => {
  it("the same request failing 3 times over 2 days suggests looking for the cause", () => {
    let j = EMPTY_JOURNAL;
    for (const [d, h] of [[25, 9], [25, 15], [26, 10]]) j = addEntry(j, { type: "tache", texte: "Lance les tests.", issue: "echouee" }, at(d, h));
    expect(detectFailures(j, at(26, 12))).toEqual([expect.objectContaining({ cle: "cause:lance les tests", famille: "projet",
      action: { type: "cause", commande: "Lance les tests." } })]);
    let sameDay = EMPTY_JOURNAL;
    for (const h of [9, 10, 11]) sameDay = addEntry(sameDay, { type: "tache", texte: "x", issue: "echouee" }, at(26, h));
    expect(detectFailures(sameDay, at(26, 12))).toEqual([]);
  });
});

describe("detectCode", () => {
  it("open backlog lines and errors repeated 3 times become code ideas", () => {
    const backlog = "# Améliorations\n- [ ] La remarque « échecs » ignore les commandes longues\n- [x] déjà fait\n";
    const log = ["[voice] prêt", "Error: ENOENT data/x.json", "Error: ENOENT data/x.json", "Error: ENOENT data/x.json", "Error: autre"].join("\n");
    const found = detectCode(backlog, log);
    expect(found.map((f) => [f.cle, f.action])).toEqual([
      ["code:backlog:la remarque echecs ignore les commandes longues", { type: "code", source: "backlog", ligne: "La remarque « échecs » ignore les commandes longues" }],
      ["code:log:error enoent data x json", { type: "code", source: "log", ligne: "Error: ENOENT data/x.json" }],
    ]);
    expect(detectCode(null, null)).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && npx vitest run core/tests/detectors.test.ts`
Expected: FAIL — module introuvable.

- [ ] **Step 3: Implement**

Create `app/core/detectors.ts`:

```ts
import { dayKey, type JournalData } from "./journal.js";
import { norm } from "./quick.js";
import type { Observations, Suggestion } from "./suggestions.js";

export type Detected = Omit<Suggestion, "id" | "etat" | "date" | "maj">;
const DAY = 24 * 60 * 60 * 1000;
const within = (iso: string, now: Date, days: number) => now.getTime() - new Date(iso).getTime() <= days * DAY;

/** « de vansage lance YouTube » then « Grand Sage, lance YouTube » → « de vansage ». */
export function variantFrom(previous: string, command: string): string | null {
  const p = norm(previous), c = norm(command);
  if (!c || !p.endsWith(c) || p === c) return null;
  const prefix = p.slice(0, p.length - c.length).trim();
  const words = prefix.split(" ").filter(Boolean);
  if (!words.length || words.length > 4 || prefix.replace(/ /g, "").length < 3 || words.includes("stop")) return null;
  if (words.every((w) => w.length <= 2)) return null; // « le », « de » alone are too general
  return prefix;
}

export function detectSelf(o: Observations, now: Date,
  current: { silenceMs: number; confirmation: "toujours" | "risque"; variants: string[] }): Detected[] {
  const found: Detected[] = [];
  for (const [variante, dates] of Object.entries(o.variantes)) {
    const n = dates.filter((d) => within(d, now, 14)).length;
    if (n >= 3 && !current.variants.includes(variante)) {
      found.push({ cle: `variante:${variante}`, famille: "reglage", titre: `Ajouter « ${variante} » comme variante de mon nom`,
        detail: `Entendu ${n} fois juste avant que tu répètes « Grand Sage ».`, action: { type: "variante", texte: variante } });
    }
  }
  const cuts = o.coupures.filter((d) => within(d, now, 7)).length;
  if (cuts >= 3 && current.silenceMs < 1200) {
    const ms = Math.min(1200, current.silenceMs + 150);
    found.push({ cle: `silence:${ms}`, famille: "reglage", titre: `Attendre un peu plus avant de considérer ta phrase finie (${ms} ms)`,
      detail: `Je t'ai coupé ${cuts} fois cette semaine.`, action: { type: "silence", ms } });
  }
  const recent = o.confirmations.filter((c) => within(c.date, now, 14));
  if (current.confirmation === "toujours" && recent.filter((c) => c.ok).length >= 20 && !recent.some((c) => !c.ok)) {
    found.push({ cle: "confirmation:risque", famille: "reglage", titre: "Ne demander confirmation que pour les actions risquées",
      detail: `Tu as accepté ${recent.length} modifications de fichiers sans en refuser aucune.`, action: { type: "confirmation" } });
  }
  return found;
}

export function detectFailures(j: JournalData, now: Date): Detected[] {
  const byCommand = new Map<string, { texte: string; days: Set<string>; n: number }>();
  for (const e of j.entries) {
    if (e.type !== "tache" || e.issue !== "echouee" || !within(e.date, now, 14) || e.texte === "(commande masquée)") continue;
    const k = norm(e.texte);
    const v = byCommand.get(k) ?? { texte: e.texte, days: new Set<string>(), n: 0 };
    v.n++;
    v.days.add(dayKey(new Date(e.date)));
    byCommand.set(k, v);
  }
  return [...byCommand].filter(([, v]) => v.n >= 3 && v.days.size >= 2).map(([k, v]) => ({
    cle: `cause:${k}`, famille: "projet" as const, titre: `Chercher pourquoi « ${v.texte} » échoue`,
    detail: `Échec ${v.n} fois sur ${v.days.size} jours.`, action: { type: "cause" as const, commande: v.texte },
  }));
}

/** Open lines of docs/ameliorations.md, and errors repeated 3 times in the last 2000 lines of sage.log. */
export function detectCode(backlog: string | null, log: string | null): Detected[] {
  const found: Detected[] = [];
  for (const m of (backlog ?? "").matchAll(/^- \[ \] (.+)$/gm)) {
    const ligne = m[1].trim();
    found.push({ cle: `code:backlog:${norm(ligne)}`, famille: "code", titre: `Améliorer mon code : ${ligne}`,
      detail: "Point laissé pour plus tard par une revue.", action: { type: "code", source: "backlog", ligne } });
  }
  const counts = new Map<string, { ligne: string; n: number }>();
  for (const raw of (log ?? "").split("\n").slice(-2000)) {
    const l = raw.trim();
    if (!/^(Error|TypeError|RangeError|Uncaught|Traceback)\b/.test(l)) continue;
    const k = norm(l.replace(/\d+/g, ""));
    counts.set(k, { ligne: l.slice(0, 160), n: (counts.get(k)?.n ?? 0) + 1 });
  }
  for (const [k, v] of counts) {
    if (v.n >= 3) found.push({ cle: `code:log:${k}`, famille: "code", titre: `Corriger une erreur répétée : ${v.ligne}`,
      detail: `Vue ${v.n} fois dans mon journal technique.`, action: { type: "code", source: "log", ligne: v.ligne } });
  }
  return found;
}
```

Spec, §5 « Sources des idées », remplacer « vue **≥ 3 fois en 7 jours** » par « vue **≥ 3 fois dans les 2 000 dernières lignes** (le journal technique n'est pas daté) » ; §6, supprimer la ligne « dépôt modifié non commité sur `main` » du tableau et ajouter sous le tableau : « Les modifications locales de l'utilisateur (`settings.json`, `.gitignore`) ne bloquent rien : la fusion `--ff-only` échoue d'elle-même si elle devait les toucher. »

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && npx vitest run core/tests/detectors.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/core/detectors.ts app/core/tests/detectors.test.ts docs/superpowers/specs/2026-09-27-suggestions-design.md
git commit -m "feat(core): detectors for self-tuning, repeated failures and code ideas

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Amélioration du code dans une copie git séparée

**Files:**
- Create: `app/electron/improve.ts`
- Test: `app/electron/tests/improve.test.ts`

**Interfaces:**
- Produces:
  - `interface ImprovePort { prepare(id: string): Promise<string>; verify(dir: string): Promise<{ ok: boolean; reason: string }>; diff(dir: string): Promise<string>; accept(dir: string, ligne: string | null): Promise<{ ok: boolean; reason: string }>; discard(dir: string): Promise<void>; publish(): Promise<{ ok: boolean; reason: string }> }` (déclarée dans `app/core/orchestrator.ts` à la Task 6 ; ici on l'implémente)
  - `makeImprover(o: { repo: string; base: string; checks?: Array<[string, string[]]> }): ImprovePort` — `checks` par défaut `[["npx", ["vitest", "run"]], ["npx", ["tsc", "--noEmit"]]]`, lancés dans `<copie>/app`.

- [ ] **Step 1: Write the failing test**

Create `app/electron/tests/improve.test.ts`:

```ts
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeImprover } from "../improve.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function repo() {
  const root = mkdtempSync(join(tmpdir(), "sage-improve-"));
  const r = join(root, "repo");
  mkdirSync(join(r, "app", "node_modules"), { recursive: true });
  mkdirSync(join(r, "docs"), { recursive: true });
  writeFileSync(join(r, "docs", "ameliorations.md"), "# Améliorations\n- [ ] corriger x\n");
  writeFileSync(join(r, "app", "a.txt"), "1\n");
  writeFileSync(join(r, ".gitignore"), "app/node_modules/\n");
  git(r, "init", "-q", "-b", "main");
  git(r, "-c", "user.email=t@t", "-c", "user.name=t", "add", "-A");
  git(r, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "init");
  writeFileSync(join(r, ".gitignore"), "app/node_modules/\nmaquettes/\n"); // the user's local, uncommitted change
  return { r, base: join(root, "copies") };
}
const ok: Array<[string, string[]]> = [["node", ["-e", "process.exit(0)"]]];
const commitIn = (dir: string, file: string, text: string) => {
  writeFileSync(join(dir, file), text);
  git(dir, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qam", "change");
};

describe("improver", () => {
  it("works in a separate copy, then fast-forwards main, ticks the backlog line and cleans up", async () => {
    const { r, base } = repo();
    const imp = makeImprover({ repo: r, base, checks: ok });
    const dir = await imp.prepare("a1");
    expect(dir.startsWith(base)).toBe(true);
    expect(git(dir, "rev-parse", "--abbrev-ref", "HEAD")).toBe("sage/amelioration-a1");
    expect(existsSync(join(dir, "app", "node_modules"))).toBe(true); // linked, not downloaded
    commitIn(dir, "app/a.txt", "2\n");
    expect(await imp.verify(dir)).toEqual({ ok: true, reason: "" });
    expect(await imp.diff(dir)).toContain("app/a.txt");
    expect(await imp.accept(dir, "corriger x")).toEqual({ ok: true, reason: "" });
    expect(readFileSync(join(r, "app", "a.txt"), "utf8")).toBe("2\n");
    expect(readFileSync(join(r, "docs", "ameliorations.md"), "utf8")).toContain("- [x] corriger x");
    expect(readFileSync(join(r, ".gitignore"), "utf8")).toContain("maquettes/"); // the user's change is untouched
    expect(existsSync(dir)).toBe(false);
    expect(git(r, "branch", "--list", "sage/*")).toBe("");
  });

  it("refuses no change, forbidden files and failing checks", async () => {
    const { r, base } = repo();
    const imp = makeImprover({ repo: r, base, checks: ok });
    const empty = await imp.prepare("b1");
    expect((await imp.verify(empty)).ok).toBe(false);
    await imp.discard(empty);
    const bad = await imp.prepare("b2");
    commitIn(bad, ".gitignore", "x\n");
    expect(await imp.verify(bad)).toEqual({ ok: false, reason: "fichier interdit modifié : .gitignore" });
    await imp.discard(bad);
    const failing = makeImprover({ repo: r, base, checks: [["node", ["-e", "process.exit(1)"]]] });
    const red = await failing.prepare("b3");
    commitIn(red, "app/a.txt", "3\n");
    expect((await failing.verify(red)).ok).toBe(false);
    await failing.discard(red);
    expect(existsSync(red)).toBe(false);
    expect(readFileSync(join(r, "app", "a.txt"), "utf8")).toBe("1\n");
  });

  it("does not merge when main moved meanwhile", async () => {
    const { r, base } = repo();
    const imp = makeImprover({ repo: r, base, checks: ok });
    const dir = await imp.prepare("c1");
    commitIn(dir, "app/a.txt", "2\n");
    commitIn(r, "docs/ameliorations.md", "# Améliorations\n- [ ] corriger x\n- [ ] autre\n");
    const res = await imp.accept(dir, null);
    expect(res.ok).toBe(false);
    expect(readFileSync(join(r, "app", "a.txt"), "utf8")).toBe("1\n");
    await imp.discard(dir);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && npx vitest run electron/tests/improve.test.ts`
Expected: FAIL — module introuvable.

- [ ] **Step 3: Implement**

Create `app/electron/improve.ts`:

```ts
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Result of one command: the app never throws on a failing git or test run. */
function sh(cmd: string, args: string[], cwd: string, timeoutMs = 600_000): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout: timeoutMs, maxBuffer: 20 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0;
      resolve({ code, out: `${stdout}${stderr}` });
    });
  });
}

const FORBIDDEN = (f: string) => f === ".gitignore" || f === "settings.json" || f.startsWith("data/");
const IDENT = ["-c", "user.name=Grand Sage", "-c", "user.email=grand-sage@localhost"];

export interface ImprovePort {
  prepare(id: string): Promise<string>;
  verify(dir: string): Promise<{ ok: boolean; reason: string }>;
  diff(dir: string): Promise<string>;
  accept(dir: string, ligne: string | null): Promise<{ ok: boolean; reason: string }>;
  discard(dir: string): Promise<void>;
  publish(): Promise<{ ok: boolean; reason: string }>;
}

/** Spec 3c §5: a git worktree outside the project, tests by the app, --ff-only merge only after « Accepter ». */
export function makeImprover(o: { repo: string; base: string; checks?: Array<[string, string[]]> }): ImprovePort {
  const checks = o.checks ?? [["npx", ["vitest", "run"]], ["npx", ["tsc", "--noEmit"]]];
  const git = (cwd: string, ...args: string[]) => sh("git", args, cwd);
  const branchOf = async (dir: string) => (await git(dir, "rev-parse", "--abbrev-ref", "HEAD")).out.trim();

  return {
    async prepare(id) {
      mkdirSync(o.base, { recursive: true });
      const dir = join(o.base, id);
      const r = await git(o.repo, "worktree", "add", "-b", `sage/amelioration-${id}`, dir, "main");
      if (r.code !== 0) throw new Error(`copie impossible : ${r.out.trim().slice(0, 200)}`);
      const modules = join(o.repo, "app", "node_modules");
      if (existsSync(modules) && existsSync(join(dir, "app")) && !existsSync(join(dir, "app", "node_modules"))) {
        symlinkSync(modules, join(dir, "app", "node_modules"), "dir");
      }
      return dir;
    },

    async verify(dir) {
      const dirty = (await git(dir, "status", "--porcelain")).out.split("\n").map((l) => l.slice(3).trim()).filter(Boolean)
        .filter((f) => f !== "app/node_modules");
      if (dirty.length) {
        const c = await git(dir, ...IDENT, "add", "-A", "--", ".", ":!app/node_modules");
        if (c.code === 0) await git(dir, ...IDENT, "commit", "-qm", "Amélioration du Grand Sage");
      }
      const files = (await git(dir, "diff", "--name-only", "main...HEAD")).out.split("\n").map((f) => f.trim()).filter(Boolean);
      if (!files.length) return { ok: false, reason: "aucun changement" };
      const forbidden = files.find(FORBIDDEN);
      if (forbidden) return { ok: false, reason: `fichier interdit modifié : ${forbidden}` };
      for (const [cmd, args] of checks) {
        const r = await sh(cmd, args, join(dir, "app"));
        if (r.code !== 0) return { ok: false, reason: `échec de ${[cmd, ...args].join(" ")} : ${r.out.trim().slice(-300)}` };
      }
      return { ok: true, reason: "" };
    },

    async diff(dir) {
      const stat = (await git(dir, "diff", "--stat", "main...HEAD")).out;
      const full = (await git(dir, "diff", "main...HEAD")).out;
      return `${stat}\n${full}`.slice(0, 60_000);
    },

    async accept(dir, ligne) {
      if ((await git(o.repo, "rev-parse", "--abbrev-ref", "HEAD")).out.trim() !== "main") {
        return { ok: false, reason: "le dépôt n'est pas sur main" };
      }
      if (ligne) {
        const md = join(dir, "docs", "ameliorations.md");
        if (existsSync(md)) {
          const text = readFileSync(md, "utf8");
          const done = text.replace(`- [ ] ${ligne}`, `- [x] ${ligne}`);
          if (done !== text) {
            writeFileSync(md, done);
            await git(dir, ...IDENT, "commit", "-qam", `docs: amélioration faite — ${ligne.slice(0, 60)}`);
          }
        }
      }
      const branch = await branchOf(dir);
      const m = await git(o.repo, "merge", "--ff-only", branch);
      if (m.code !== 0) return { ok: false, reason: `fusion impossible (main a bougé ?) : ${m.out.trim().slice(0, 200)}` };
      await this.discard(dir);
      return { ok: true, reason: "" };
    },

    async discard(dir) {
      const branch = existsSync(dir) ? await branchOf(dir) : "";
      await git(o.repo, "worktree", "remove", "--force", dir); // our own scratch copy, never the user's tree
      await git(o.repo, "worktree", "prune");
      if (branch.startsWith("sage/amelioration-")) await git(o.repo, "branch", "-D", branch);
    },

    async publish() {
      const r = await git(o.repo, "push", "origin", "main");
      return r.code === 0 ? { ok: true, reason: "" } : { ok: false, reason: r.out.trim().slice(0, 200) };
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && npx vitest run electron/tests/improve.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/electron/improve.ts app/electron/tests/improve.test.ts
git commit -m "feat(electron): improve the Sage's code in a separate git copy

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: L'orchestrateur observe, détecte, propose et applique

**Files:**
- Modify: `app/core/types.ts` (`PendingConfirm.kind`, entrées `suggest` / `run`, effet `startTask`), `app/core/lines.ts` (`confirmLine`), `app/core/state.ts` (réducteur), `app/core/orchestrator.ts`, `app/core/growthLines.ts`, `app/core/phrases.ts`
- Test: `app/core/tests/state.test.ts`, `app/core/tests/orchestrator.test.ts`

**Interfaces:**
- Consumes: Tasks 2–5 ; journal (3b).
- Produces:
  - `PendingConfirm.kind: "action" | "continue" | "suggestion"` ; `confirmLine` pour « suggestion » : `{ jp: "問。提案があります。", fr: `Suggestion : ${detail}` }`
  - `Input` : `{ type: "suggest"; id: string; titre: string }` (depuis `veille`) et `{ type: "run"; command: string; prompt?: string; workdir?: string }` (depuis `veille`, `annonce` ou `reflexion` sans confirmation en attente)
  - `Effect startTask` : `{ type: "startTask"; command: string; prompt?: string; workdir?: string }`
  - `BrainPort.run(command, confirmer, onEvent, preferences?, context?, memory?, workdir?)` — `command` est ce qui est envoyé à Claude
  - `interface SuggestionsPort { load(): SuggestionsData; save(d: SuggestionsData): void; readonly warning: string | null }`
  - `interface SelfPort { readListen(): { silenceMs: number; variants: string[] }; confirmation(): "toujours" | "risque"; addWakeVariant(v: string): void; setSilenceMs(ms: number): void; setConfirmation(v: "risque"): void; readBacklog(): string | null; readLog(): string | null }`
  - `ImprovePort` (même forme qu'à la Task 5, déclarée ici)
  - `OrchestratorOptions` : `suggestions?`, `self?`, `improve?`, `onSuggestionsChanged?: () => void`, `onImprovementReady?: (v: ImprovementView) => void`, `onUpdateRequested?: () => void`, `onSettingsChanged?: () => void`
  - `interface ImprovementView { id: string; titre: string; resume: string; diff: string }`
  - méthodes publiques : `suggestionsSnapshot(): Suggestion[]`, `acceptSuggestion(id)`, `refuseSuggestion(id)`, `acceptImprovement(id)`, `rejectImprovement(id)`, `publishImprovement()`, `detectAll()`
  - lignes : `SUGGESTION_APPLIED: Line` (「了。設定を変更しました。」), `SUGGESTION_FAILED(reason): Line`, `IMPROVE_STARTED: Line`, `IMPROVE_READY: Line`, `IMPROVE_FAILED(reason): Line`, `IMPROVE_DONE: Line`

- [ ] **Step 1: Write the failing tests**

Ajouter à `app/core/tests/state.test.ts` :

```ts
describe("suggestions in the reducer", () => {
  it("a suggestion is asked like a confirmation from rest, and its answer goes back to thinking", () => {
    const { state, effects } = run([{ type: "suggest", id: "s1", titre: "Ajouter « de vansage »" }]);
    expect(state.phase).toBe("confirmation");
    expect(state.confirms[0]).toMatchObject({ id: "sugg:s1", kind: "suggestion", detail: "Ajouter « de vansage »" });
    expect(effects[0]).toMatchObject({ type: "say", jp: "問。提案があります。" });
    const after = reduce({ ...state, asked: true }, { type: "click", id: "sugg:s1", ok: true }).state;
    expect(after.phase).toBe("reflexion");
    expect(run([{ type: "suggest", id: "s2", titre: "x" }], working()).state.phase).toBe("travail"); // never during a task
  });

  it("run starts a task with its own prompt and folder", () => {
    const { state, effects } = run([{ type: "run", command: "Amélioration : x", prompt: "fais x", workdir: "/copie" }]);
    expect(state.phase).toBe("reflexion");
    expect(effects).toEqual([{ type: "startTask", command: "Amélioration : x", prompt: "fais x", workdir: "/copie" }]);
    expect(run([{ type: "run", command: "y" }], working()).effects).toEqual([]);
  });
});
```

Ajouter à `app/core/tests/orchestrator.test.ts` :
- `setup` accepte `suggestions?: SuggestionsPort; self?: SelfPort; improve?: ImprovePort; onImprovementReady?: (v: ImprovementView) => void; onUpdateRequested?: () => void` et les passe ; `task` capture aussi `workdir` (7ᵉ paramètre de `run`).
- importer `type ImprovePort, type ImprovementView, type SelfPort, type SuggestionsPort` depuis `../orchestrator.js` et `EMPTY_SUGGESTIONS, type SuggestionsData` depuis `../suggestions.js`.

```ts
describe("suggestions", () => {
  function withSuggestions(over: { self?: Partial<SelfPort>; improve?: Partial<ImprovePort>; now?: () => number; seed?: Partial<SuggestionsData> } = {}) {
    const store = { data: { ...EMPTY_SUGGESTIONS, ...over.seed } as SuggestionsData };
    const written: string[] = [];
    const self: SelfPort = {
      readListen: () => ({ silenceMs: 700, variants: [] }), confirmation: () => "toujours",
      addWakeVariant: (v) => { written.push(`variante:${v}`); }, setSilenceMs: (ms) => { written.push(`silence:${ms}`); },
      setConfirmation: (v) => { written.push(`confirmation:${v}`); }, readBacklog: () => null, readLog: () => null, ...over.self,
    };
    const suggestions: SuggestionsPort = { load: () => store.data, save: (d) => { store.data = d; }, warning: null };
    let ready: ImprovementView | null = null;
    let updates = 0;
    const improve: ImprovePort = {
      prepare: async (id) => `/copies/${id}`, verify: async () => ({ ok: true, reason: "" }), diff: async () => "app/a.ts | 2 +-",
      accept: async () => ({ ok: true, reason: "" }), discard: async () => {}, publish: async () => ({ ok: true, reason: "" }), ...over.improve,
    };
    const journal: JournalPort = { load: () => EMPTY_JOURNAL, save: () => {}, warning: null };
    const t = setup({ suggestions, self, improve, journal, now: over.now ?? (() => new Date(2026, 8, 27, 10).getTime()),
      onImprovementReady: (v) => { ready = v; }, onUpdateRequested: () => { updates++; } });
    return { ...t, store, written, ready: () => ready, updates: () => updates };
  }
  const seedVariant = () => ({ observations: { variantes: { "de vansage": ["2026-09-25T08:00:00.000Z", "2026-09-26T08:00:00.000Z", "2026-09-27T07:00:00.000Z"] }, coupures: [], confirmations: [] } });

  it("observes a mis-hearing followed by the right name within 10 s", () => {
    let clock = new Date(2026, 8, 27, 10).getTime();
    const t = withSuggestions({ now: () => clock });
    t.hear({ text: "De Vansage, lance les tests" });
    clock += 4000;
    t.hear({ wake: true, command: "lance les tests" });
    expect(t.store.data.observations.variantes["de vansage"]).toHaveLength(1);
  });

  it("proposes a detected suggestion by voice after an announcement, and applies it on « oui »", async () => {
    const t = withSuggestions({ seed: seedVariant() });
    t.orch.detectAll();
    expect(t.orch.suggestionsSnapshot().map((s) => s.cle)).toEqual(["variante:de vansage"]);
    t.hear({ wake: true, command: "quelle heure est-il" });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id); // the announcement ends
    await tick();
    expect(t.views.at(-1)?.confirm).toMatchObject({ kind: "suggestion", detail: "Ajouter « de vansage » comme variante de mon nom" });
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "oui", confirm: "yes" });
    await tick();
    expect(t.written).toEqual(["variante:de vansage"]);
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("faite");
    expect(t.spoken.at(-1)).toBe("了。設定を変更しました。");
  });

  it("a refused suggestion is kept as refused; nothing is written", async () => {
    const t = withSuggestions({ seed: seedVariant() });
    t.orch.detectAll();
    t.orch.refuseSuggestion(t.orch.suggestionsSnapshot()[0].id);
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("refusee");
    expect(t.written).toEqual([]);
  });

  it("a « cause » suggestion accepted from the window during a task waits for rest", async () => {
    const t = withSuggestions({ seed: { items: [{ id: "c1", cle: "cause:x", famille: "projet", titre: "Chercher pourquoi « x » échoue", detail: "",
      etat: "nouvelle", date: "d", maj: "d", action: { type: "cause", commande: "x" } }] } });
    t.hear({ wake: true, command: "analyse" });
    t.task.emit({ type: "mode", mode: "analyse" });
    t.orch.acceptSuggestion("c1");
    expect(t.task.command).toBe("analyse");
    t.task.emit({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.task.command).toBe("Cherche pourquoi « x » échoue et explique la cause probable.");
  });

  it("a code suggestion works in a copy, is verified, then waits for « Accepter » before merging and updating", async () => {
    const t = withSuggestions({ seed: { items: [{ id: "k1", cle: "code:backlog:x", famille: "code", titre: "Améliorer mon code : x", detail: "",
      etat: "nouvelle", date: "d", maj: "d", action: { type: "code", source: "backlog", ligne: "x" } }] } });
    t.orch.acceptSuggestion("k1");
    await tick(); await tick();
    expect(t.task.workdir).toBe("/copies/k1");
    expect(t.task.command).toContain("x");
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit({ type: "done", mode: "execution", summary: { ...SUMMARY, fr: "J'ai corrigé x." }, estimatedCostUsd: 0 });
    await tick(); await tick();
    expect(t.ready()).toEqual({ id: "k1", titre: "Améliorer mon code : x", resume: "J'ai corrigé x.", diff: "app/a.ts | 2 +-" });
    expect(t.updates()).toBe(0); // nothing merged yet
    await t.orch.acceptImprovement("k1");
    expect(t.updates()).toBe(1);
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("faite");
  });

  it("failing checks discard the copy and mark it failed", async () => {
    let discarded = "";
    const t = withSuggestions({ improve: { verify: async () => ({ ok: false, reason: "tests rouges" }), discard: async (d) => { discarded = d; } },
      seed: { items: [{ id: "k2", cle: "code:log:y", famille: "code", titre: "t", detail: "", etat: "nouvelle", date: "d", maj: "d",
        action: { type: "code", source: "log", ligne: "y" } }] } });
    t.orch.acceptSuggestion("k2");
    await tick(); await tick();
    t.task.emit({ type: "mode", mode: "execution" });
    t.task.emit({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 });
    await tick(); await tick();
    expect(discarded).toBe("/copies/k2");
    expect(t.orch.suggestionsSnapshot()[0].etat).toBe("echouee");
    expect(t.ready()).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd app && npx vitest run core/tests/state.test.ts core/tests/orchestrator.test.ts`
Expected: FAIL — entrées `suggest`/`run` inconnues, ports absents.

- [ ] **Step 3: Implement the reducer part**

`app/core/types.ts` :
- `PendingConfirm.kind: "action" | "continue" | "suggestion";`
- `Input` : ajouter `| { type: "suggest"; id: string; titre: string }` et `| { type: "run"; command: string; prompt?: string; workdir?: string }`
- `Effect` : remplacer `| { type: "startTask"; command: string }` par `| { type: "startTask"; command: string; prompt?: string; workdir?: string }`

`app/core/lines.ts`, `confirmLine` :

```ts
export const confirmLine = (c: PendingConfirm): Line =>
  c.kind === "continue"
    ? { jp: "問。処理に時間がかかっています。続けますか？", fr: "La tâche est longue. Voulez-vous continuer ?" }
    : c.kind === "suggestion"
      ? { jp: "問。提案があります。", fr: `Suggestion : ${c.detail}` }
      : { jp: "問。この操作を実行してもよろしいですか？", fr: `Confirmez-vous ? ${c.reason} — ${c.detail}` };
```

`app/core/state.ts` :
- dans `answer`, la phase devient : `phase: queued.length ? "confirmation" : current.id.startsWith("site:") || current.id.startsWith("sugg:") ? "reflexion" : "travail",`
- dans `reduce`, avant `case "heard":`, ajouter :

```ts
    case "suggest": {
      if (s.phase !== "veille") return same;
      const c = { id: `sugg:${input.id}`, kind: "suggestion" as const, detail: input.titre, reason: "Suggestion" };
      const [state, eff] = ask({ ...rest(s), phase: "confirmation", confirms: [c] }, c);
      return { state, effects: [eff] };
    }
    case "run": {
      const free = s.phase === "veille" || s.phase === "annonce" || (s.phase === "reflexion" && !s.confirms.length && !s.mode);
      if (!free) return same;
      return { state: { ...rest(s), phase: "reflexion", command: input.command },
        effects: [{ type: "startTask", command: input.command, ...(input.prompt ? { prompt: input.prompt } : {}),
          ...(input.workdir ? { workdir: input.workdir } : {}) }] };
    }
```

`app/ui/render.ts` : `confirm-text` pour une suggestion : remplacer la ligne par
`setText(doc, "confirm-text", !c ? "" : c.kind === "continue" ? "Continuer la tâche ?" : c.kind === "suggestion" ? `Suggestion : ${c.detail}` : `${c.reason} — ${c.detail}`);`

- [ ] **Step 4: Implement the orchestrator part**

`app/core/growthLines.ts` : ajouter

```ts
export const SUGGESTION_APPLIED: Line = { jp: "了。設定を変更しました。", fr: "Compris, c'est réglé." };
export const SUGGESTION_FAILED = (reason: string): Line => ({ jp: "告。提案を適用できませんでした。", fr: `Je n'ai pas pu l'appliquer : ${reason}` });
export const IMPROVE_STARTED: Line = { jp: "了。改善を開始します。", fr: "Compris, je travaille sur cette amélioration dans une copie à part." };
export const IMPROVE_READY: Line = { jp: "告。改善の準備ができました。", fr: "L'amélioration est prête et testée : regarde-la avant que je l'applique." };
export const IMPROVE_FAILED = (reason: string): Line => ({ jp: "告。改善は失敗しました。", fr: `Amélioration abandonnée, rien n'a changé : ${reason}` });
export const IMPROVE_DONE: Line = { jp: "了。改善を適用しました。", fr: "Amélioration appliquée. Je me mets à jour." };
```

`app/core/phrases.ts` : ajouter `SUGGESTION_APPLIED.jp`, `SUGGESTION_FAILED("").jp`, `IMPROVE_STARTED.jp`, `IMPROVE_READY.jp`, `IMPROVE_FAILED("").jp`, `IMPROVE_DONE.jp`, et `"問。提案があります。"`.

`app/core/orchestrator.ts` :
- imports : `import { type Suggestion, type SuggestionsData, addSuggestion, markProposed, nextToPropose, observe, setEtat } from "./suggestions.js";`, `import { detectCode, detectFailures, detectSelf, variantFrom } from "./detectors.js";` et les lignes ci-dessus.
- `BrainPort.run` : ajouter le 7ᵉ paramètre `workdir?: string`.
- interfaces (au niveau module) :

```ts
export interface SuggestionsPort {
  load(): SuggestionsData;
  save(d: SuggestionsData): void;
  readonly warning: string | null;
}

/** Reads and writes the Sage's own settings and sources of ideas (spec 3c §3, §5). */
export interface SelfPort {
  readListen(): { silenceMs: number; variants: string[] };
  confirmation(): "toujours" | "risque";
  addWakeVariant(v: string): void;
  setSilenceMs(ms: number): void;
  setConfirmation(v: "risque"): void;
  readBacklog(): string | null;
  readLog(): string | null;
}

export interface ImprovePort {
  prepare(id: string): Promise<string>;
  verify(dir: string): Promise<{ ok: boolean; reason: string }>;
  diff(dir: string): Promise<string>;
  accept(dir: string, ligne: string | null): Promise<{ ok: boolean; reason: string }>;
  discard(dir: string): Promise<void>;
  publish(): Promise<{ ok: boolean; reason: string }>;
}

export interface ImprovementView { id: string; titre: string; resume: string; diff: string }

const improvementPrompt = (ligne: string) => [
  `Améliore le code du Grand Sage (ce dépôt) : ${ligne}`,
  "Fais uniquement ce changement précis. Écris d'abord un test qui échoue, puis le code, puis lance « cd app && npx vitest run ».",
  "Ne modifie jamais .gitignore, settings.json ni le dossier data/. Ne publie rien (pas de git push).",
].join("\n");
```

- `OrchestratorOptions` : ajouter `suggestions?: SuggestionsPort; self?: SelfPort; improve?: ImprovePort; onSuggestionsChanged?: () => void; onImprovementReady?: (v: ImprovementView) => void; onUpdateRequested?: () => void; onSettingsChanged?: () => void;`
- champs :

```ts
  private suggestionsData: import("./suggestions.js").SuggestionsData | null = null;
  private lastHeard: { text: string; at: number } | null = null;
  private taskStartedAt = 0;
  private lastWasRemark = false;
  private announceEnded = false;
  /** Suggested tasks wait for rest when accepted during another task. */
  private pendingRuns: Array<{ command: string; prompt?: string; workdir?: string }> = [];
  private improving: { id: string; dir: string; ligne: string | null; titre: string; resume: string } | null = null;
```

- constructeur : si `opts.suggestions`, `this.suggestionsData = opts.suggestions.load();` et avertissement comme pour les autres magasins (`{ jp: "告。提案データを初期化しました。", fr: warning }`).
- méthodes :

```ts
  private saveSuggestions(d: SuggestionsData): void {
    this.suggestionsData = d;
    this.safely(() => this.opts.suggestions?.save(d));
    this.opts.onSuggestionsChanged?.();
  }

  suggestionsSnapshot(): Suggestion[] {
    return [...(this.suggestionsData?.items ?? [])].reverse();
  }

  /** Runs every detector and records new suggestions (end of task, start-up). */
  detectAll(): void {
    const d = this.suggestionsData, self = this.opts.self;
    if (!d || !self) return;
    const now = new Date(this.now());
    const found = [
      ...detectSelf(d.observations, now, { ...self.readListen(), confirmation: self.confirmation() }),
      ...(this.journalData ? detectFailures(this.journalData, now) : []),
      ...detectCode(self.readBacklog(), self.readLog()),
    ];
    let next = d;
    for (const s of found) next = addSuggestion(next, s, now);
    if (next !== d) this.saveSuggestions(next);
  }

  private startRun(r: { command: string; prompt?: string; workdir?: string }): void {
    const p = this.state.phase;
    if (p === "veille" || p === "annonce") this.dispatch({ type: "run", ...r });
    else this.pendingRuns.push(r);
  }

  acceptSuggestion(id: string): void {
    const d = this.suggestionsData, self = this.opts.self;
    const s = d?.items.find((x) => x.id === id);
    if (!d || !s || s.etat !== "nouvelle") return;
    const now = new Date(this.now());
    const done = (etat: "faite" | "echouee" | "acceptee") => this.saveSuggestions(setEtat(this.suggestionsData!, id, etat, now));
    const a = s.action;
    try {
      if (a.type === "variante" || a.type === "silence" || a.type === "confirmation") {
        if (!self) throw new Error("réglages indisponibles");
        if (a.type === "variante") self.addWakeVariant(a.texte);
        else if (a.type === "silence") self.setSilenceMs(a.ms);
        else self.setConfirmation("risque");
        done("faite");
        this.announce(SUGGESTION_APPLIED);
        if (a.type === "confirmation") this.opts.onSettingsChanged?.();
        else this.reloadPending = true; // the voice service reads its settings at start-up
        return;
      }
      if (a.type === "cause") {
        done("faite");
        this.startRun({ command: `Cherche pourquoi « ${a.commande} » échoue et explique la cause probable.` });
        return;
      }
      if (!this.opts.improve || this.improving) throw new Error(this.improving ? "une amélioration est déjà en cours" : "amélioration indisponible");
      done("acceptee");
      const ligne = a.source === "backlog" ? a.ligne : null;
      this.announce(IMPROVE_STARTED);
      void this.opts.improve.prepare(id).then((dir) => {
        this.improving = { id, dir, ligne, titre: s.titre, resume: "" };
        this.startRun({ command: `Amélioration : ${a.ligne}`, prompt: improvementPrompt(a.ligne), workdir: dir });
      }).catch((e: unknown) => {
        this.saveSuggestions(setEtat(this.suggestionsData!, id, "echouee", new Date(this.now())));
        this.announce(IMPROVE_FAILED(e instanceof Error ? e.message : String(e)));
      });
    } catch (e) {
      done("echouee");
      this.announce(SUGGESTION_FAILED(e instanceof Error ? e.message : String(e)));
    }
  }

  refuseSuggestion(id: string): void {
    if (this.suggestionsData) this.saveSuggestions(setEtat(this.suggestionsData, id, "refusee", new Date(this.now())));
  }

  /** After the improvement task: the app runs the checks itself, then shows the result — nothing is merged yet. */
  private async finishImprovement(success: boolean, resume: string): Promise<void> {
    const imp = this.improving, port = this.opts.improve;
    if (!imp || !port) return;
    const fail = async (reason: string) => {
      this.improving = null;
      await port.discard(imp.dir).catch(() => {});
      this.saveSuggestions(setEtat(this.suggestionsData!, imp.id, "echouee", new Date(this.now())));
      this.announcements.push({ line: IMPROVE_FAILED(reason), celebration: null });
      this.flushAnnouncements();
    };
    if (!success) return fail("la tâche n'a pas abouti");
    const v = await port.verify(imp.dir);
    if (!v.ok) return fail(v.reason);
    const diff = await port.diff(imp.dir);
    this.improving = { ...imp, resume };
    this.announcements.push({ line: IMPROVE_READY, celebration: null });
    this.flushAnnouncements();
    this.opts.onImprovementReady?.({ id: imp.id, titre: imp.titre, resume, diff });
  }

  async acceptImprovement(id: string): Promise<void> {
    const imp = this.improving, port = this.opts.improve;
    if (!imp || imp.id !== id || !port) return;
    this.improving = null;
    const r = await port.accept(imp.dir, imp.ligne);
    if (!r.ok) {
      await port.discard(imp.dir).catch(() => {});
      this.saveSuggestions(setEtat(this.suggestionsData!, id, "echouee", new Date(this.now())));
      this.announce(IMPROVE_FAILED(r.reason));
      return;
    }
    this.saveSuggestions(setEtat(this.suggestionsData!, id, "faite", new Date(this.now())));
    this.announce(IMPROVE_DONE);
    this.opts.onUpdateRequested?.();
  }

  async rejectImprovement(id: string): Promise<void> {
    const imp = this.improving, port = this.opts.improve;
    if (!imp || imp.id !== id || !port) return;
    this.improving = null;
    await port.discard(imp.dir).catch(() => {});
    this.saveSuggestions(setEtat(this.suggestionsData!, id, "refusee", new Date(this.now())));
  }

  async publishImprovement(): Promise<{ ok: boolean; reason: string }> {
    return this.opts.improve ? this.opts.improve.publish() : { ok: false, reason: "indisponible" };
  }
```

- observations (dans `dispatch`, avant `reduce`) :

```ts
    if (input.type === "heard" && this.suggestionsData) {
      const h = input.heard, now = this.now();
      let d = this.suggestionsData;
      if (h.wake && h.command && this.lastHeard && now - this.lastHeard.at <= 10_000) {
        const v = variantFrom(this.lastHeard.text, h.command);
        if (v) d = observe(d, { variante: v }, new Date(now));
      }
      if ((before === "reflexion" || before === "travail") && now - this.taskStartedAt < 2000) d = observe(d, { coupure: true }, new Date(now));
      if (d !== this.suggestionsData) this.saveSuggestions(d);
      this.lastHeard = h.wake ? null : { text: h.text, at: now };
    }
```

  (placer ce bloc après `const before = previous.phase;`).
- confirmations de fichier : dans `run`, case `"answer"`, dans la branche des confirmations normales (là où `record(data, { type: "confirmation" }…)` est appelé), ajouter avant `resolve?.(e.ok)` :

```ts
        const asked = this.state.confirms.find((c) => c.id === e.id) ?? null;
        if (resolve && this.suggestionsData && asked?.reason === "modification de fichier") {
          this.saveSuggestions(observe(this.suggestionsData, { confirmation: e.ok }, new Date(this.now())));
        }
```

  et au tout début du case `"answer"`, gérer les suggestions :

```ts
        if (e.id.startsWith("sugg:")) {
          const id = e.id.slice(5);
          if (e.ok) this.acceptSuggestion(id);
          else { this.refuseSuggestion(id); this.announce({ jp: "了。", fr: "Compris." }); }
          return;
        }
```

  (Note : `this.state.confirms` est lu **avant** que le réducteur ne retire la confirmation — si l'ordre ne le permet pas, mémoriser la raison lors de l'événement `confirm` dans une `Map<id, reason>` et la lire ici ; noter le choix en `Ruling:`.)
- `startTask` (case du `run`) : `this.taskStartedAt = this.now();` ; ne pas observer d'habitude quand `e.workdir` est défini (`if (!e.workdir) this.observe(habitOfCommand(e.command));`) ; appeler `this.brain.run(e.prompt ?? e.command, …, context, memory, e.workdir)` ; ne pas reprendre une conversation pour une tâche d'amélioration (`const c = e.workdir ? null : this.conversation;`).
- fin de tâche : dans le bloc terminal (où `live()` est appelé), ajouter après `live` :

```ts
            if (e.workdir && this.improving?.dir === e.workdir) {
              const ok = event.type === "done" && event.summary.status === "success";
              void this.finishImprovement(ok, event.type === "done" ? event.summary.fr : "");
            } else {
              this.safely(() => this.detectAll());
            }
```

- proposition à la voix : dans `dispatch`, noter les fins d'annonce et les remarques :
  - après `this.state = state;` : `if (before === "annonce" && state.phase === "veille") this.announceEnded = true;`
  - dans `flushAnnouncements`, quand une annonce est retirée de la file, `this.lastWasRemark = next.remark === true;` — ajouter `remark?: boolean` au type des éléments de `announcements` et `remark: true` là où `live()` pousse la remarque ;
  - à la fin de `flushAnnouncements`, quand la file est **vide** et la phase est `veille` :

```ts
    if (!next) {
      const run = this.pendingRuns.shift();
      if (run) return this.dispatch({ type: "run", ...run });
      if (this.announceEnded && !this.lastWasRemark && this.suggestionsData) {
        this.announceEnded = false;
        const s = nextToPropose(this.suggestionsData, new Date(this.now()));
        if (s) {
          this.saveSuggestions(markProposed(this.suggestionsData, s.id, new Date(this.now())));
          this.dispatch({ type: "suggest", id: s.id, titre: s.titre });
        }
      }
      this.lastWasRemark = false;
      return;
    }
```

  (restructurer `flushAnnouncements` pour que ce bloc remplace le `if (!next) return;` actuel).
- Échap / « stop » pendant une confirmation de suggestion : dans case `"stopTask"`, étendre la dernière branche aux identifiants `sugg:` (`id.startsWith("site:") || id.startsWith("sugg:")`).

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd app && npx vitest run && npx tsc --noEmit`
Expected: toute la suite PASS.

- [ ] **Step 6: Commit**

```bash
git add app/core/types.ts app/core/lines.ts app/core/state.ts app/core/orchestrator.ts app/core/growthLines.ts app/core/phrases.ts app/ui/render.ts app/core/tests/state.test.ts app/core/tests/orchestrator.test.ts
git commit -m "feat(core): observe, detect, propose and apply suggestions; improvement flow

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Fenêtres, branchement Electron, liste d'améliorations, bout en bout

**Files:**
- Create: `app/ui/suggestions.html`, `app/ui/suggestionsView.ts`, `app/ui/suggestions.ts`, `app/electron/suggestionsPreload.cts`, `app/ui/amelioration.html`, `app/ui/ameliorationView.ts`, `app/ui/amelioration.ts`, `app/electron/ameliorationPreload.cts`, `docs/ameliorations.md`, `app/e2e/suggestions.test.ts`
- Modify: `app/electron/main.ts`, `app/package.json` (build)
- Test: `app/ui/tests/suggestions.test.ts`

**Interfaces:**
- Consumes: Task 6 (méthodes publiques, ports), Task 5 (`makeImprover`), Task 2 (écrivains).
- Produces: `renderSuggestions(doc, items: Suggestion[], act: { accept(id): void; refuse(id): void })` ; `renderImprovement(doc, v: ImprovementView, act: { accept(): void; refuse(): void; publish(): void }, state: "pret" | "applique" | "publie" | "echec")`.

- [ ] **Step 1: Write the failing tests**

Create `app/ui/tests/suggestions.test.ts`:

```ts
// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderImprovement } from "../ameliorationView.js";
import { renderSuggestions } from "../suggestionsView.js";

const body = (file: string) => readFileSync(join(import.meta.dirname, `../${file}`), "utf8")
  .replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const item = (id: string, etat: string, titre = `<b>${id}</b>`) =>
  ({ id, cle: id, famille: "reglage" as const, titre, detail: "d", etat: etat as never, date: "2026-09-27T10:00:00.000Z", maj: "m", action: { type: "confirmation" as const } });

describe("Suggestions window", () => {
  beforeEach(() => { document.body.innerHTML = body("suggestions.html"); });

  it("lists suggestions as text with their state; only new ones can be accepted or refused", () => {
    const accept = vi.fn(), refuse = vi.fn();
    renderSuggestions(document, [item("a", "nouvelle"), item("b", "faite")], { accept, refuse });
    const rows = [...document.querySelectorAll("#liste li")];
    expect(rows.map((r) => r.querySelector(".titre")!.textContent)).toEqual(["<b>a</b>", "<b>b</b>"]);
    expect(document.querySelector("#liste b")).toBeNull();
    expect(rows[1].querySelector(".etat")!.textContent).toBe("faite");
    expect(rows[1].querySelectorAll("button")).toHaveLength(0);
    (rows[0].querySelector("button.accepter") as HTMLButtonElement).click();
    (rows[0].querySelector("button.refuser") as HTMLButtonElement).click();
    expect(accept).toHaveBeenCalledWith("a");
    expect(refuse).toHaveBeenCalledWith("a");
  });
});

describe("Improvement window", () => {
  beforeEach(() => { document.body.innerHTML = body("amelioration.html"); });

  it("shows summary and changes as text, then offers to publish only after it was applied", () => {
    const act = { accept: vi.fn(), refuse: vi.fn(), publish: vi.fn() };
    const v = { id: "k1", titre: "Améliorer mon code : x", resume: "J'ai corrigé x.", diff: "<script>alert(1)</script>\n+ ligne" };
    renderImprovement(document, v, act, "pret");
    expect(document.getElementById("diff")!.textContent).toContain("<script>alert(1)</script>");
    expect(document.querySelector("#diff script")).toBeNull();
    expect((document.getElementById("publier") as HTMLButtonElement).hidden).toBe(true);
    (document.getElementById("accepter") as HTMLButtonElement).click();
    expect(act.accept).toHaveBeenCalled();
    renderImprovement(document, v, act, "applique");
    expect((document.getElementById("accepter") as HTMLButtonElement).hidden).toBe(true);
    expect((document.getElementById("publier") as HTMLButtonElement).hidden).toBe(false);
  });
});
```

Create `app/e2e/suggestions.test.ts`:

```ts
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");

// Fake mode (no voice, no Claude). `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("Suggestions window (fake mode)", () => {
  it("lists a seeded suggestion and refuses it", async () => {
    mkdirSync(OUT, { recursive: true });
    const dir = mkdtempSync(join(tmpdir(), "sage-sugg-e2e-"));
    writeFileSync(join(dir, "suggestions.json"), JSON.stringify({ version: 1, voix: { derniere: null, derniereCode: null },
      observations: { variantes: {}, coupures: [], confirmations: [] },
      items: [{ id: "s1", cle: "confirmation:risque", famille: "reglage", titre: "Ne demander confirmation que pour les actions risquées",
        detail: "Tu as accepté 20 modifications.", etat: "nouvelle", date: new Date().toISOString(), maj: new Date().toISOString(),
        action: { type: "confirmation" } }] }));
    const app = await electron.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`], env: { ...process.env, SAGE_FAKE: "1",
      SAGE_SUGGESTIONS: "1", SAGE_SUGGESTIONS_FILE: join(dir, "suggestions.json"), SAGE_GROWTH_FILE: join(dir, "c.json"),
      SAGE_MEMORY_FILE: join(dir, "m.json"), SAGE_JOURNAL_FILE: join(dir, "j.json") } });
    await app.firstWindow();
    let win = app.windows().find((w) => w.url().endsWith("suggestions.html"));
    for (let i = 0; !win && i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      win = app.windows().find((w) => w.url().endsWith("suggestions.html"));
    }
    expect(win).toBeDefined();
    await win!.waitForSelector("#liste li button.refuser", { timeout: 10_000 });
    await win!.screenshot({ path: join(OUT, "suggestions.png") });
    await win!.click("#liste li button.refuser");
    await win!.waitForFunction(() => document.querySelector("#liste li .etat")?.textContent === "refusée", undefined, { timeout: 5_000 });
    await app.close();
  }, 60_000);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd app && npx vitest run ui/tests/suggestions.test.ts`
Expected: FAIL — fichiers absents.

- [ ] **Step 3: Implement the windows**

Create `app/ui/suggestions.html`:

```html
<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self' file:; style-src 'self' 'unsafe-inline'" />
    <title>Suggestions — Grand Sage</title>
    <style>
      :root { color-scheme: dark; }
      body { margin: 0; background: #0a1220; color: #d8f6f2; font: 14px -apple-system, "Hiragino Sans", sans-serif; }
      header { position: sticky; top: 0; padding: 12px 16px; background: #0f1b2e; border-bottom: 1px solid #1f3a4f; }
      header h1 { margin: 0; font: 700 15px "Hiragino Mincho ProN", serif; letter-spacing: 1px; color: #7fe8dc; }
      header p { margin: 4px 0 0; color: #7b93a8; font-size: 12px; }
      ul { list-style: none; margin: 0; padding: 6px 16px 20px; }
      li { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; padding: 10px 0; border-bottom: 1px solid #13243a; }
      .titre { font-weight: 600; overflow-wrap: anywhere; }
      .detail { grid-column: 1; color: #9fb4c7; font-size: 12px; }
      .etat { grid-row: 1; grid-column: 2; font: 12px Menlo, monospace; color: #7b93a8; }
      .actions { grid-column: 2; display: flex; gap: 8px; }
      button { background: #173049; color: #d8f6f2; border: 1px solid #2c5673; border-radius: 6px; padding: 3px 10px; font: inherit; font-size: 12px; cursor: pointer; }
      button.accepter { border-color: #3fbf9f; }
      li.vide { display: block; color: #6d8499; font-style: italic; }
    </style>
  </head>
  <body>
    <header>
      <h1>提案 · SUGGESTIONS</h1>
      <p>Rien n'est appliqué sans ton accord.</p>
    </header>
    <ul id="liste"></ul>
    <script src="suggestions.js"></script>
  </body>
</html>
```

Create `app/ui/suggestionsView.ts`:

```ts
import type { Etat, Suggestion } from "../core/suggestions.js";

const ETATS: Record<Etat, string> = { nouvelle: "nouvelle", acceptee: "acceptée", refusee: "refusée", faite: "faite", echouee: "échouée" };

export function renderSuggestions(doc: Document, items: Suggestion[], act: { accept(id: string): void; refuse(id: string): void }): void {
  const ul = doc.getElementById("liste");
  if (!ul) return;
  if (!items.length) {
    const li = doc.createElement("li");
    li.className = "vide";
    li.textContent = "Aucune suggestion pour l'instant.";
    ul.replaceChildren(li);
    return;
  }
  ul.replaceChildren(...items.map((s) => {
    const li = doc.createElement("li");
    const cell = (cls: string, text: string) => {
      const e = doc.createElement("span");
      e.className = cls;
      e.textContent = text; // suggestion text is data, never HTML
      return e;
    };
    li.append(cell("titre", s.titre), cell("etat", ETATS[s.etat] ?? s.etat), cell("detail", s.detail));
    if (s.etat === "nouvelle") {
      const actions = doc.createElement("span");
      actions.className = "actions";
      for (const [cls, label, fn] of [["accepter", "Accepter", act.accept], ["refuser", "Refuser", act.refuse]] as const) {
        const b = doc.createElement("button");
        b.type = "button";
        b.className = cls;
        b.textContent = label;
        b.addEventListener("click", () => fn(s.id));
        actions.append(b);
      }
      li.append(actions);
    }
    return li;
  }));
}
```

Create `app/ui/suggestions.ts`:

```ts
import type { Suggestion } from "../core/suggestions.js";
import { renderSuggestions } from "./suggestionsView.js";

declare global {
  interface Window {
    suggestions: { onView(cb: (items: Suggestion[]) => void): void; accept(id: string): void; refuse(id: string): void };
  }
}

window.suggestions.onView((items) => renderSuggestions(document, items, {
  accept: (id) => window.suggestions.accept(id), refuse: (id) => window.suggestions.refuse(id),
}));
```

Create `app/electron/suggestionsPreload.cts`:

```ts
import { contextBridge, ipcRenderer } from "electron";

// Suggestions window: receives the list, can only accept or refuse.
contextBridge.exposeInMainWorld("suggestions", {
  onView: (cb: (items: unknown) => void) => ipcRenderer.on("suggestions-view", (_e, items) => cb(items)),
  accept: (id: string) => ipcRenderer.send("suggestions-accept", String(id)),
  refuse: (id: string) => ipcRenderer.send("suggestions-refuse", String(id)),
});
```

Create `app/ui/amelioration.html`:

```html
<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self' file:; style-src 'self' 'unsafe-inline'" />
    <title>Amélioration prête — Grand Sage</title>
    <style>
      :root { color-scheme: dark; }
      body { margin: 0; background: #0a1220; color: #d8f6f2; font: 14px -apple-system, "Hiragino Sans", sans-serif; }
      header { position: sticky; top: 0; display: flex; align-items: center; gap: 10px; padding: 12px 16px; background: #0f1b2e; border-bottom: 1px solid #1f3a4f; }
      header h1 { margin: 0 auto 0 0; font: 700 15px "Hiragino Mincho ProN", serif; color: #7fe8dc; }
      main { padding: 12px 16px 24px; }
      #titre { font-weight: 700; }
      #resume { color: #bfe9e3; }
      #statut { color: #9fb4c7; font-size: 12px; }
      pre#diff { background: #060d18; border: 1px solid #1f3a4f; border-radius: 8px; padding: 12px; font: 12px Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
      button { background: #173049; color: #d8f6f2; border: 1px solid #2c5673; border-radius: 6px; padding: 4px 12px; font: inherit; cursor: pointer; }
      #accepter { border-color: #3fbf9f; } #refuser { border-color: #ff5a6e; }
    </style>
  </head>
  <body>
    <header>
      <h1>改善 · AMÉLIORATION PRÊTE</h1>
      <button id="refuser" type="button">Refuser</button>
      <button id="accepter" type="button">Accepter et appliquer</button>
      <button id="publier" type="button" hidden>Publier sur GitHub</button>
    </header>
    <main>
      <p id="titre"></p>
      <p id="resume"></p>
      <p id="statut"></p>
      <pre id="diff"></pre>
    </main>
    <script src="amelioration.js"></script>
  </body>
</html>
```

Create `app/ui/ameliorationView.ts`:

```ts
import type { ImprovementView } from "../core/orchestrator.js";

export type ImprovementState = "pret" | "applique" | "publie" | "echec";
const STATUTS: Record<ImprovementState, string> = {
  pret: "Tous les tests passent. Rien n'est appliqué tant que tu n'acceptes pas.",
  applique: "Appliquée en local. Rien n'est publié sur GitHub sans ton clic.",
  publie: "Publiée sur GitHub.",
  echec: "Rien n'a changé.",
};

const bound = new WeakSet<Element>();

export function renderImprovement(doc: Document, v: ImprovementView,
  act: { accept(): void; refuse(): void; publish(): void }, state: ImprovementState): void {
  const set = (id: string, text: string) => { const e = doc.getElementById(id); if (e) e.textContent = text; };
  set("titre", v.titre);
  set("resume", v.resume);
  set("statut", STATUTS[state]);
  set("diff", v.diff); // shown as text, never interpreted
  const button = (id: string, fn: () => void, visible: boolean) => {
    const b = doc.getElementById(id) as HTMLButtonElement | null;
    if (!b) return;
    b.hidden = !visible;
    if (!bound.has(b)) {
      bound.add(b);
      b.addEventListener("click", () => fn());
    }
  };
  button("accepter", act.accept, state === "pret");
  button("refuser", act.refuse, state === "pret");
  button("publier", act.publish, state === "applique");
}
```

Create `app/ui/amelioration.ts`:

```ts
import type { ImprovementView } from "../core/orchestrator.js";
import { type ImprovementState, renderImprovement } from "./ameliorationView.js";

declare global {
  interface Window {
    amelioration: {
      onView(cb: (v: ImprovementView, state: ImprovementState) => void): void;
      accept(id: string): void; refuse(id: string): void; publish(): void;
    };
  }
}

window.amelioration.onView((v, state) => renderImprovement(document, v, {
  accept: () => window.amelioration.accept(v.id), refuse: () => window.amelioration.refuse(v.id), publish: () => window.amelioration.publish(),
}, state));
```

Create `app/electron/ameliorationPreload.cts`:

```ts
import { contextBridge, ipcRenderer } from "electron";

// Improvement window: shows the verified change; accept, refuse or publish only on click.
contextBridge.exposeInMainWorld("amelioration", {
  onView: (cb: (v: unknown, state: unknown) => void) => ipcRenderer.on("amelioration-view", (_e, v, state) => cb(v, state)),
  accept: (id: string) => ipcRenderer.send("amelioration-accept", String(id)),
  refuse: (id: string) => ipcRenderer.send("amelioration-refuse", String(id)),
  publish: () => ipcRenderer.send("amelioration-publish"),
});
```

`app/package.json`, `build` : ajouter deux `esbuild` (`ui/suggestions.ts` → `dist/ui/suggestions.js`, `ui/amelioration.ts` → `dist/ui/amelioration.js`) et `ui/suggestions.html ui/amelioration.html` à la copie.

Create `docs/ameliorations.md` avec la liste des minors différés des projets 2, 3a et 3b (une ligne `- [ ] …` chacun), en tête :

```markdown
# Améliorations en attente

Petits défauts laissés pour plus tard par les revues. Le Grand Sage peut proposer de les corriger lui-même (projet 3c) :
chaque ligne cochée `- [x]` est faite.

## Écran de travail animé (projet 2)
- [ ] La scène ne suit pas un changement de résolution en cours de route (densité de pixels écoutée une seule fois)
- [ ] L'écriture calligraphique est un peu floue sur écran Retina (sprites rendus à la taille CSS)
- [ ] Environ 30 Mo restent en mémoire au repos (canvas et sprites non libérés en veille)
- [ ] Le nom d'une recherche web est coupé deux fois (« …ore words… »)
- [ ] Un fichier relu ne réaffiche pas son nom
- [ ] Petit saut de l'animation après une confirmation ; un effet arrivé pendant une confirmation n'est jamais dessiné
- [ ] Les chemins Windows (antislash) vont tous dans le même secteur
- [ ] Bref à-coup à la première image de Raphael (trois bandes calligraphiques construites d'un coup)
- [ ] Un nom en bas de l'écran peut passer sous les sous-titres

## Mémoire apprise (projet 3a)
- [ ] Avec plus de 100 préférences dictées, un fait appris est annoncé puis retiré aussitôt, à chaque tâche
- [ ] Annuler un apprentissage de projet après l'avoir oublié dans la fenêtre laisse une entrée sans date
- [ ] Une valeur inattendue venant de la fenêtre Mémoire peut faire planter le processus principal
- [ ] Les habitudes enregistrent les commandes telles quelles, sans filtre des secrets ; « oui » peut devenir une habitude
- [ ] « n'utilise plus pnpm » est pris pour un doublon de « utilise pnpm »
- [ ] Un memoire.json modifié à la main n'est pas raccourci au chargement
- [ ] Une erreur de renommage au démarrage (data/ en lecture seule) n'est pas gérée
- [ ] La fenêtre Mémoire ne se met pas à jour après « retiens que »
- [ ] « Tout oublier » ne coupe pas la conversation en cours

## Conscience (projet 3b)
- [ ] « hier » et « cette semaine » sont décalés d'une heure le jour du changement d'heure
- [ ] La remarque « 3 échecs » ignore les commandes de plus de 80 caractères ou masquées
- [ ] La remarque « échecs » dit toujours « 3 fois » ; une remarque bloquée par les limites est perdue
- [ ] Un récit arrivé après une annonce de l'application pourrait réinitialiser l'écran d'une nouvelle tâche
- [ ] Échap coupe le récit mais la demande à Claude continue jusqu'à 20 s
- [ ] Un projet sorti du journal après 90 jours redevient « nouveau »
- [ ] Plusieurs écritures du journal à chaque fin de tâche
- [ ] Un journal modifié à la main et non trié garde les mauvaises 2 000 entrées
- [ ] La règle « session » mesure les pauses entre fins de tâches
```

- [ ] **Step 4: Wire Electron**

`app/electron/main.ts` :
- imports : `loadSuggestions, saveSuggestions` (`../core/suggestionsStore.js`), `addWakeVariant, readListen, setSilenceMs, saveConfirmation` (`../core/appSettings.js`, compléter l'import existant), `makeImprover` (`./improve.js`), types `ImprovementView, ImprovePort, SelfPort, SuggestionsPort` (`../core/orchestrator.js`), `readFileSync, existsSync` (`node:fs`, compléter).
- fenêtres (même modèle que `openMemoire`/`sendMemory`) : `openSuggestions()` / `sendSuggestions()` avec `suggestionsPreload.cjs`, taille 760×620 ; `openImprovement(v, state)` avec `ameliorationPreload.cjs`, taille 960×720, qui envoie `sendTo(win, "amelioration-view", v, state)` après `did-finish-load` (et à chaque changement d'état).
- menu : `{ label: "Suggestions…", click: openSuggestions },` à côté de « Mémoire… ».
- ports, après `journal` :

```ts
  const suggestionsFile = FAKE ? process.env.SAGE_SUGGESTIONS_FILE ?? join(tmpdir(), "sage-fake-suggestions.json")
    : join(ROOT, "data", "suggestions.json");
  const loadedSuggestions = loadSuggestions(suggestionsFile);
  const suggestions: SuggestionsPort = { load: () => loadedSuggestions.data, save: (d) => saveSuggestions(suggestionsFile, d),
    warning: loadedSuggestions.warning };
  const readIf = (p: string) => { try { return existsSync(p) ? readFileSync(p, "utf8") : null; } catch { return null; } };
  const self: SelfPort = {
    readListen: () => readListen(),
    confirmation: () => loadBrainSettings().confirmation,
    addWakeVariant: (v) => addWakeVariant(v),
    setSilenceMs: (ms) => setSilenceMs(ms),
    setConfirmation: (v) => saveConfirmation(v),
    readBacklog: () => readIf(join(ROOT, "docs", "ameliorations.md")),
    readLog: () => (FAKE ? null : readIf(join(LOG_DIR, "sage.log"))),
  };
  const improve: ImprovePort = makeImprover({ repo: ROOT, base: join(app.getPath("userData"), "ameliorations") });
```

- options de l'orchestrateur : `suggestions, self, improve: FAKE ? undefined : improve, onSuggestionsChanged: () => sendSuggestions(), onImprovementReady: (v) => openImprovement(v, "pret"), onUpdateRequested: () => update(() => orch.announce(UPDATE_FAILED), () => tray?.refreshMenu()), onSettingsChanged: () => tray?.refreshMenu(),`
- après la création de `orch` : `suggestionsSource = { snapshot: () => orch.suggestionsSnapshot() };` puis `orch.detectAll();` (détection au démarrage) et `if (FAKE && process.env.SAGE_SUGGESTIONS === "1") openSuggestions();`
- IPC :

```ts
  ipcMain.on("suggestions-accept", (_e, id) => orch.acceptSuggestion(String(id)));
  ipcMain.on("suggestions-refuse", (_e, id) => orch.refuseSuggestion(String(id)));
  ipcMain.on("amelioration-accept", (_e, id) => void orch.acceptImprovement(String(id)).then(() => setImprovementState("applique")));
  ipcMain.on("amelioration-refuse", (_e, id) => void orch.rejectImprovement(String(id)).then(() => improvementWin?.close()));
  ipcMain.on("amelioration-publish", () => void orch.publishImprovement().then((r) => setImprovementState(r.ok ? "publie" : "echec")));
```

  (`setImprovementState(state)` renvoie la dernière vue avec le nouvel état à la fenêtre ; mémoriser la dernière `ImprovementView` dans une variable de module.)
- le `brain` réel passe `workdir` : `run: (command, confirmer, onEvent, preferences, context, memory, workdir) => runTask({ command, settings: { ...loadBrainSettings(), ...(workdir ? { projectDir: workdir } : {}) }, confirmer, onEvent, preferences, resume: context, memory }),`

- [ ] **Step 5: Run everything**

Run: `cd app && npx vitest run && npx tsc --noEmit && npm run build && RUN_E2E=1 npx vitest run e2e`
Expected: PASS, dont `suggestions.test.ts`. Ouvrir `app/e2e/out/suggestions.png` et vérifier la fenêtre.
Puis, depuis la racine : `runtime/rvc-venv/bin/python -m pytest -q voice/tests` → PASS.

- [ ] **Step 6: Commit**

```bash
git add app/ui/suggestions.html app/ui/suggestionsView.ts app/ui/suggestions.ts app/electron/suggestionsPreload.cts app/ui/amelioration.html app/ui/ameliorationView.ts app/ui/amelioration.ts app/electron/ameliorationPreload.cts app/electron/main.ts app/package.json app/ui/tests/suggestions.test.ts app/e2e/suggestions.test.ts docs/ameliorations.md
git commit -m "feat: Suggestions and Improvement windows; backlog of improvements; wiring

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

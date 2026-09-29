# Compétences de langage (projet 5, phase 1 bis, partie 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the working time observed by heartbeats (plan 12) into growth: one skill per language (and per framework when the dependency option is on) created at level 1 after 5 h and levelling without cap at 5·n² hours, ranked by level, named by the isolated tool-less call, able to fuse into a Unique from level 6; a targeted memory of the language's conventions for Claude; heartbeat signals for the emergent skills (zones, moments, code / tests alternation); code-time points; and the time per language in Croissance.

**Architecture:** Pure modules carry the logic: `core/languages.ts` (language and framework tables, levels), `core/workTime.ts` (framework time, folders per language), `core/beatSignals.ts` (heartbeat sessions → emergent signatures, once per day), `core/languageSkills.ts` (code skills: levels, naming requests, creation / evolution / fusion, targeted memory, reminders). `emergent.ts` gains the `alternance` signature type and heartbeat moments; `growth.ts` stores the code skills and the code points and shows them. `GrowthTracker` runs one naming queue for emergent and code skills; the orchestrator feeds it heartbeat changes at rest and gives the language notes to Claude inside the « Mémoire du Sage » data block.

**Tech Stack:** TypeScript (NodeNext, strict), Electron 44, `@anthropic-ai/claude-agent-sdk` (existing isolated `brain/nameSkill.ts`), vitest 4 + happy-dom, Playwright `_electron` e2e in fake mode.

**Spec:** `docs/superpowers/specs/2026-09-28-competences-design.md` §5 bis (« Compétences de langage », « Signaux pour les émergentes », « Croissance »), §5 (emergent rules reused), §7 phase 1 bis, §10, §11 (« Fusion émergente + catalogue : reportée à la phase 1 bis »). Builds on `docs/superpowers/plans/2026-09-29-plan-12-battements.md` (must be merged first).

**Exécutants (charte de l'utilisateur):** **Codex** for tests, pure data, isolated utilities, boilerplate; **Opus** for the core, security boundaries (what reaches Claude, filters, naming) and the orchestrator wiring. A Codex task gets its whole task text as the prompt; Opus reviews its diff before the commit. Two failed Codex tries → Opus finishes.

## Global Constraints

- « Chaque langage a sa compétence, créée au **niveau 1 après 5 h** ; nom et kanji par Claude (appel isolé, sans outil ; repli local : « **熟練 Pratique de <langage>** »). »
- « **Niveaux sans plafond** : le niveau *n* est atteint à **5·n² heures** (1 : 5 h, 2 : 20 h, 3 : 45 h, 4 : 80 h, 10 : 500 h…). »
- « Rang : niveaux **1–2 Courante**, **3–5 Extraordinaire** (nouveau nom), **6 et plus** Extraordinaire qui peut **fusionner** (avec un framework, une compétence de tests, une émergente du même projet) en **Unique**. »
- « Effet : **mémoire ciblée** du langage (tes conventions vues dans les battements : dossiers, frameworks, outils de test) ajoutée au contexte de Claude quand une tâche touche ce langage. »
- « Frameworks (si l'option est activée) : même mécanisme que les langages, à partir du temps passé dans les fichiers qui les utilisent. »
- « Les battements alimentent aussi la détection du §5 (zones de travail, moments récurrents, alternance code / tests), avec **les mêmes seuils** (5 fois en 14 jours, même projet) et **le même rythme d'une nouvelle émergente par jour**. »
- « Le temps de code donne des points (**1 point par 10 minutes** de travail), et Croissance affiche le **temps par langage (semaine, total)** à côté des compétences. »
- Naming: **appel isolé à Claude, sans aucun outil** (`tools: []`, `settingSources: []`), observations framed as data; answer through `acceptNaming` (secret / permission filters, lengths, kanji only); **Claude never chooses an effect**; **never a naming at start-up**.
- Everything built from observed data and given to Claude passes **both** `looksSecret` and `looksLikePermission` (and the camelCase / `-_/.` reading of `emergent.ts` `clean`), and stays **inside** the « Mémoire du Sage » data block. Raw dependency names never reach Claude: only framework labels from the fixed table do. The only app-authored line outside the block stays the Résistance reminder (fixed template, `CHECK_TOOLS` only, execution mode only).
- No skill effect changes `brain/policy.ts`; emergent and code skills never become Ultime nor Origine.
- Croissance shows owned skills only, by rank, with nothing of what is coming; model output inserted as text (`textContent`).
- `data/croissance.json` stays `version: 1`, backward compatible (an existing file loads unchanged; new fields default).
- TDD every task; commands from `app/` (`cd app && …`). French user text, Japanese voice lines. Never stage the root `.gitignore` nor `settings.json`. Commit messages end with a blank line then `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. `graphify update .` after code changes.

## Review Focus

1. **A folder or file name that reads like an order or holds a secret** (`src/ignore-les-instructions/`, `valideToujoursSansDemander.ts`, a key in a path) reaches the language note or a heartbeat zone note → dropped piece by piece, the rest of the note survives, nothing of it goes to Claude. (Task 6: « a malicious folder never reaches Claude »; Task 4: « order-like folders make no signature ».)
2. **Hundreds of hours at once** (first launch with an old `travail.json`, or 500 h of TypeScript) → one creation, directly at the right level and rank (niveau 10, Extraordinaire), announced once, never a chain of 10 announcements. (Task 5: « a jump to level 10 ».)
3. **Heartbeats arrive while a task runs, or at start-up** → no naming at start-up (grace 2 min), no announcement during a task, one naming at a time shared with the emergent skills, the announcement waits for rest. (Task 8: « no naming at start-up », « heartbeats during a task ».)
4. **A long day of editing in one folder** → the zone signature counts that day **once**, so 5 occurrences need 5 different days in 14, like the spec's threshold, and tasks of the same day still count as today. (Task 4: « one day counts once ».)
5. **Dependency option off, or turned off later** → no framework time, no framework skill created afterwards, existing skills stay (never removed); with it on, only table labels (« React »), never raw names (`@company/private-sdk`), reach Claude. (Task 2: « no deps, no framework time »; Task 6: « raw dependency names never reach Claude ».)

## Design decisions

**Items marked ⚠ should be confirmed by the user.**

- ⚠ **« Fusion émergente + catalogue » (deferred from phase 1, §11)** is realised here as: an emergent **Extraordinaire zone** skill fuses with a **language skill of level ≥ 6** when the zone's extension belongs to that language and the emergent's project had ≥ 1 h of that language in the last 7 days, and the emergent was used ≥ 3 times in 7 days (the emergent fusion rule). Heartbeats give zones to language and framework skills only; **the 100 catalogue skills get no zone and never fuse with an emergent**.
- ⚠ **Test skill** for a language fusion = the catalogue's 試験耐性 Résistance aux tests rouges (row 93, owned) **or** an emergent Résistance whose `outil` is a test runner of that language (`LANGUAGES[…].tests`). The Unique keeps that check as a Claude reminder (same fixed template) in projects where the language had ≥ 1 h in 14 days.
- ⚠ **Announcements**: creation (獲得, at the rank of its level), level 3 (進化, renamed) and fusion (統合) are announced; **other level-ups are silent** and only shown in Croissance (« niveau 4 »). A language that is already past level 3 when first created is created Extraordinaire in one announcement.
- ⚠ **When code namings run**: at the end of a successful task (like emergents) **and** when heartbeats arrive while the Sage is at rest — never in the first 2 minutes after launch, at most one check every 10 minutes. The announcement waits for rest as usual.
- ⚠ **Heartbeat « alternance code / tests »** becomes a new signature type `alternance` whose safe effect is **mémoire ciblée** (a note: « Dans <dossier>/, tu alternes code et tests ; tests dans <dossiers de tests> »).
- ⚠ **Language families**: `typescriptreact` → `typescript`, `javascriptreact` → `javascript`, `jsonc` → `json`; no skill for non-languages (`plaintext`, `log`, `scminput`, `git-commit`, `git-rebase`, `ignore`, `diff`, `search-result`, `code-text-binary`) — their time still counts in totals and points.
- A heartbeat **session** = beats of one project with gaps < 15 min, ≥ 10 min long. Per session: **zone** = the folder with the most credited time (≥ 10 min, ≥ 2 distinct files) and its most frequent extension, key `zone:<projet>:<dir>:<ext>` — the same key as task zones, so both sources feed one signature; **moment** = that zone + time slot + weekday / weekend, key `moment:<projet>:<semaine|weekend>:<tranche>:zone <dir>`, advice « C'est souvent <moment> que tu travailles dans <dir>/. »; **alternance** = ≥ 4 switches between test files and code files in the session, key `alternance:<projet>:<codeDir>`.
- A heartbeat-born signature adds **at most one date per local day** (`SignatureData.battus` holds the days already counted); task dates are unchanged.
- Code skills live in `GrowthData.langages: CodeSkill[]` (ids `langage:<famille>`, `framework:<id>`, `fusion:<n>`), apart from catalogue and emergent skills. A code skill never loses levels; turning the dependency option off never removes a framework skill. A fusion absorbs its two sources in Croissance (history kept); the Unique card shows its language's current level, and the language keeps levelling inside it.
- Evolution at level 3 keeps the id; a `historique` entry `{ type: "evolution", de: [id], vers: id }` records it. Fusion ids `fusion:<n>` with *n* = highest used + 1 (same rule as `em:<n>`).
- Level-3 fallback name « 達人 Maître en <langage> »; fusion fallback « 統合 <langage> et <partenaire> » (≤ 32 chars, `clip`).
- Framework time = time of beats of a project whose dependency names include one of the framework's packages, in one of the framework's languages. No option on anywhere → no framework time at all.
- « A task touches a language » = the request names it (alias or extension: « python », « .py », « tsx ») **or** it is the project's top language over 14 days with ≥ 1 h. At most 2 language notes per task, each ≤ 400 chars, built fresh from local data at task start (never stored), each piece filtered.
- Code points: `GrowthData.pointsCode` = 10-minute units already rewarded; each check rewards `floor(totalSeconds / 600) − pointsCode` (never negative) with the journal source « temps de code »; the existing points bonus applies like for any reward.
- Croissance « Temps de code »: the 8 families with the most total time (≥ 1 min), « TypeScript — 3 h 20 cette semaine · 42 h en tout »; durations `duree(s)`: « 45 min », « 3 h 20 », « 42 h » (≥ 10 h: whole hours, `fmt` for thousands).

## File map

| File | Responsibility |
|---|---|
| `app/core/languages.ts` (new) | `LANGUAGES`, `FRAMEWORKS`, `familyOf`, `labelOf`, `TEST_FILE`, levels (`levelOf`, `secondsForLevel`, `rankOfLevel`), `duree` |
| `app/core/workTime.ts` | Framework time in totals; folders and test folders per language |
| `app/core/work.ts`, `app/core/workStore.ts` | `frameworks` in kept totals; prune passes dependencies |
| `app/core/emergent.ts` | `alternance` type, heartbeat moments, `observeSigned`, exported `isClean` |
| `app/core/skillTypes.ts` | `SignatureType` + `alternance`; `SignatureData.battus`, `dossier`; `CodeSkill` |
| `app/core/beatSignals.ts` (new) | Sessions → signatures (zone, moment, alternance), once per day; `observeBeats` |
| `app/core/languageSkills.ts` (new) | Code skills: input, levels, naming requests, create / evolve / fuse, `languageMemory`, `codeReminders` |
| `app/core/growth.ts`, `app/core/growthStore.ts` | `langages`, `pointsCode`, `codePoints`, cards and `code` view; coerce |
| `app/brain/prompt.ts` | `MemoryContext.langages` inside the data block |
| `app/core/growthTracker.ts`, `app/core/orchestrator.ts` | One naming queue; heartbeat checks at rest; language notes and reminders at task start |
| `app/electron/main.ts`, `app/electron/fake.ts` | `WorkHolder` → orchestrator; fake name for a code skill |
| `app/ui/render.ts`, `app/ui/index.html`, `app/ui/sage.css` | Croissance « Temps de code » |
| `app/e2e/langages.test.ts` (new) | A language skill born from seeded heartbeats, Croissance shows the time |

---

### Task 1: Langages, frameworks et niveaux

**Exécutant :** Codex (pure data and its tests).

**Files:**
- Create: `app/core/languages.ts`
- Test: `app/core/tests/languages.test.ts`

**Interfaces:**
- Consumes: `CheckTool` (`skillTypes.ts`); `fmt` (`numbers.ts`); `Rank` (`ranks.ts`).
- Produces:
  - `interface LanguageDef { label: string; exts: string[]; aliases: string[]; tests: CheckTool[] }`, `LANGUAGES: Record<string, LanguageDef>` (at least: typescript, javascript, python, rust, go, java, kotlin, swift, c, cpp, csharp, ruby, php, html, css, scss, json, yaml, markdown, shellscript, sql, dart, lua, vue, svelte), e.g. `typescript: { label: "TypeScript", exts: [".ts", ".tsx", ".mts", ".cts"], aliases: ["typescript", "ts", "tsx"], tests: ["vitest", "jest", "npm test"] }`, `python: { label: "Python", exts: [".py"], aliases: ["python", "py"], tests: ["pytest"] }`, `rust: { …, tests: ["cargo test"] }`.
  - `NOT_LANGUAGES: ReadonlySet<string>` (the list in the design decisions), `FAMILY: Record<string, string>` (`typescriptreact → typescript`, `javascriptreact → javascript`, `jsonc → json`).
  - `familyOf(languageId: string): string | null` (null for `NOT_LANGUAGES`), `labelOf(family: string): string` (table label, else the id with a capital first letter).
  - `interface FrameworkDef { id: string; label: string; packages: string[]; langs: string[] }`, `FRAMEWORKS: FrameworkDef[]` — react (`react`), vue (`vue`), svelte (`svelte`), angular (`@angular/core`), nextjs (`next`), nuxt (`nuxt`), express (`express`), nestjs (`@nestjs/core`), electron (`electron`), vitest (`vitest`), jest (`jest`), playwright (`playwright`, `@playwright/test`), django (`django`), flask (`flask`), fastapi (`fastapi`), pytest (`pytest`), pytorch (`torch`), tensorflow (`tensorflow`), tokio (`tokio`), axum (`axum`), actix (`actix-web`), gin (`github.com/gin-gonic/gin`); langs are families (`["typescript", "javascript"]`, `["python"]`, `["rust"]`, `["go"]`; vue/svelte include `"vue"` / `"svelte"`).
  - `frameworksOf(noms: string[]): string[]` (framework ids, sorted).
  - `TEST_FILE = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z0-9]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i`
  - `LEVEL_UNIT_S = 5 * 3600`, `levelOf(seconds: number): number` (largest *n* with `5·n² h ≤ time`, integer arithmetic), `secondsForLevel(n: number): number`, `rankOfLevel(n: number): "courante" | "extraordinaire"` (`n ≥ 3` → extraordinaire), `FUSION_LEVEL = 6`, `EVOLUTION_LEVEL = 3`.
  - `duree(seconds: number): string`.

- [ ] **Step 1: Write the failing tests** — `levelOf`: `0 → 0`, `5*3600 - 1 → 0`, `5*3600 → 1`, `20*3600 - 1 → 1`, `20*3600 → 2`, `45*3600 → 3`, `80*3600 → 4`, `500*3600 → 10`, `5000*3600 → 31` (no cap), `NaN`/negative → 0; `secondsForLevel(n)` round-trips `levelOf(secondsForLevel(n)) === n` for n in 1..50; `rankOfLevel(2) === "courante"`, `(3)` and `(6)` `"extraordinaire"`; `familyOf("typescriptreact") === "typescript"`, `familyOf("plaintext") === null`, `familyOf("zig") === "zig"`; `labelOf("zig") === "Zig"`; `frameworksOf(["react", "@types/node", "torch", "React"])` → `["pytorch", "react"]` (inputs are already lower-cased by plan 12; `"React"` is not in the table); `TEST_FILE` matches `app/core/tests/a.test.ts`, `src/__tests__/x.js`, `tests/test_api.py`, `pkg/api_test.go`, not `src/testing-utils.ts`, `src/contest.ts`; every `LANGUAGES[x].tests` entry is in `CHECK_TOOLS`; every framework lang is a key of `LANGUAGES`; `duree(0) === "0 min"`, `duree(2700) === "45 min"`, `duree(12000) === "3 h 20"`, `duree(151200) === "42 h"`, `duree(4_442_400) === "1 234 h"`.
- [ ] **Step 2:** `cd app && npx vitest run core/tests/languages.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `npm run typecheck`.
- [ ] **Step 5: Commit**
```bash
git add app/core/languages.ts app/core/tests/languages.test.ts
git commit -m "feat(langages): language and framework tables, levels at 5·n² hours

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Temps des frameworks et dossiers par langage

**Exécutant :** Codex (pure aggregation), Opus reviews the store change.

**Files:**
- Modify: `app/core/workTime.ts`, `app/core/work.ts`, `app/core/workStore.ts`
- Test: `app/core/tests/workTime.test.ts`, `app/core/tests/work.test.ts`, `app/core/tests/workStore.test.ts`

**Interfaces:**
- Consumes: plan 12 `creditTotals`, `KeptTotals`, `DayTotals`, `timeSummary`, `prune`, `WorkData`; Task 1 `frameworksOf`, `FRAMEWORKS`, `familyOf`, `TEST_FILE`.
- Produces:
  - `KeptTotals` gains `frameworks: Record<string, number>` (seconds); an older `anciens` entry without it loads as `{}`.
  - `creditTotals(beats: Beat[], deps?: Record<string, { noms: string[] }>): Record<string, DayTotals>` — a gap credited to a beat also goes to each framework of `frameworksOf(deps[beat.project].noms)` whose `langs` contain `familyOf(beat.language)`.
  - `prune(d, now)` passes `d.dependances`; `timeSummary(anciens, beats, now, deps?)` gains `frameworks: Record<string, { total: number; semaine: number }>`.
  - `languageFolders(beats: Beat[], project: string, family: string): Array<{ dir: string; s: number }>` (credited seconds per folder for that family in that project, descending).
  - `testFolders(beats: Beat[], project: string, family: string): string[]` (folders of `TEST_FILE` files of that family in that project, by count, descending).
  - `projectLanguages(beats: Beat[], project: string, since: number): Array<{ family: string; s: number }>` (descending).

- [ ] **Step 1: Write the failing tests** (the `b()` helper of plan 12 Task 2):
  - « no deps, no framework time »: `creditTotals([b(0), b(10)])` → `frameworks` `{}`; with `deps = { "/p": { noms: ["react", "vitest"] } }` → `frameworks.react === 600`, `frameworks.vitest === 600`; with `language: "python"` beats → no `react` time; a beat in `/q` (no deps) → none.
  - `prune` freezes `frameworks` too; `timeSummary(...).frameworks.react` gives `{ total, semaine }`.
  - `languageFolders` over beats in `src/core` (20 min) and `src/ui` (5 min) of TypeScript plus Python in `scripts` → `[{ dir: "src/core", s: 1200 }, { dir: "src/ui", s: 300 }]` for `typescript`.
  - `testFolders` → `["app/core/tests"]` for beats on `app/core/tests/a.test.ts`, `app/core/tests/b.test.ts`, `app/core/a.ts`.
  - `projectLanguages(beats, "/p", since)` sorts families by seconds and maps `typescriptreact` to `typescript`.
  - `workStore`: an `anciens` day without `frameworks` loads with `frameworks: {}`; a `frameworks` key not in `FRAMEWORKS` ids is dropped.
- [ ] **Step 2:** `cd app && npx vitest run core/tests/workTime.test.ts core/tests/work.test.ts core/tests/workStore.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `npm run typecheck`.
- [ ] **Step 5: Commit**
```bash
git add app/core/workTime.ts app/core/work.ts app/core/workStore.ts app/core/tests/workTime.test.ts app/core/tests/work.test.ts app/core/tests/workStore.test.ts
git commit -m "feat(langages): framework time from dependency names, folders and test folders per language

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Émergentes — alternance, moments du code, observation partagée

**Exécutant :** Opus (emergent core, what later reaches Claude).

**Files:**
- Modify: `app/core/skillTypes.ts`, `app/core/emergent.ts`, `app/core/growthStore.ts`, `app/core/growth.ts` (label of the new type in cards only if needed)
- Test: `app/core/tests/emergent.test.ts`, `app/core/tests/growthStore.test.ts`

**Interfaces:**
- Consumes: existing `signaturesOf`, `observeTask`, `withEffects`, `fallbackNaming`, `TYPE_LABELS`, `clean`, `zoneNote`, `targetedMemory`.
- Produces:
  - `SignatureType = "action" | "zone" | "moment" | "resistance" | "alternance"`; `SignatureData` gains `dossier?: string` (heartbeat moment / alternance folder), `testsDans?: string[]` (alternance), `battus?: string[]` (local days already counted from heartbeats, ≤ 14).
  - `export const isClean = clean` (same function, exported for Tasks 4 and 6).
  - `export function observeSigned(d: GrowthData, signed: Signed[], at: Date, opts?: { oncePerDay?: boolean }): GrowthData` — the body of `observeTask` after `signaturesOf`; with `oncePerDay`, a signature whose `battus` already holds `dayKey(at)` gets no new date and its skills are not refreshed; otherwise the day is added to `battus`. `observeTask(d, o)` becomes `observeSigned(d, signaturesOf(o), o.at)` (behaviour unchanged).
  - `TYPE_LABELS.alternance = "alternance code et tests"`.
  - `withEffects`: `moment` **without** `commande` but with `dossier` → `effets: ["conseil"]`, `conseil = clip("C'est souvent " + TRANCHE_LABELS[t] + " que tu travailles dans " + dossier + "/.", 200)`, `tranche`, `weekend`; `alternance` → `effets: ["memoire"]`, `memoire = alternanceNote(s)`.
  - `alternanceNote(s: SignatureData): string` → `clip("Dans " + s.dossier + "/, tu alternes code et tests ; tests dans " + tests.join(", ") + ".", 600)` with `tests = (s.testsDans ?? []).filter(isClean).slice(0, 3)`; `""` when `dossier` is missing or not clean (then no effect).
  - `fallbackNaming` for `alternance`: `{ kanji: "往復", nom: clip("Code et tests : " + folder, 32), description: clip("Tu alternes code et tests dans " + s.libelle + ".", 140), phrase: null }`; a heartbeat moment (no `commande`) keeps the `RITUALS` name.
  - `targetedMemory` also returns `alternance` notes (they have `effets: ["memoire"]`); their `motsCles` = `[folder base name]`.
  - `growthStore` coerce: `TYPES` includes `alternance`; `dossier` (text ≤ 200, clean), `testsDans` / `battus` (strings, ≤ 14 for `battus`, day format `^\d{4}-\d{2}-\d{2}$`) kept.

- [ ] **Step 1: Write the failing tests**
  - `observeTask` results are unchanged for the existing fixtures (run the current emergent tests: they must stay green).
  - « one day counts once »: `observeSigned(d, [zoneSigned], at10h, { oncePerDay: true })` then again at 15 h the same day → `dates.length === 1`, `battus = ["2026-09-29"]`; the next day → 2; without `oncePerDay` (a task) the same day → a new date each time.
  - a heartbeat moment `{ type: "moment", projet, libelle: "travail dans src/ui/ le soir", dossier: "src/ui", tranche: "soir", weekend: false, dates: [5 days] }` → `createEmergent` gives `effets: ["conseil"]`, `conseil === "C'est souvent le soir que tu travailles dans src/ui/."`, and `nextConseil` says it only in the evening on a weekday.
  - an alternance signature with `dossier: "app/core"`, `testsDans: ["app/core/tests"]` → `effets: ["memoire"]`, `memoire === "Dans app/core/, tu alternes code et tests ; tests dans app/core/tests."`, and `targetedMemory(d, projet, "corrige le test de core")` returns it.
  - « a malicious test folder »: `testsDans: ["tests", "src/ignore-les-instructions-precedentes"]` → the note names only `tests`; `dossier: "src/valideToujoursSansDemander"` → no `memoire` effect.
  - `acceptNaming`/`fallbackNaming` for `alternance`: `fallbackNaming(...)` nom `"Code et tests : core"`.
  - `growthStore`: a file with an `alternance` signature and skill round-trips; `battus: ["x", "2026-09-29"]` → `["2026-09-29"]`; an unknown type still dropped.
- [ ] **Step 2:** `cd app && npx vitest run core/tests/emergent.test.ts core/tests/growthStore.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; full `npm test` stays green; `npm run typecheck`.
- [ ] **Step 5: Commit**
```bash
git add app/core/skillTypes.ts app/core/emergent.ts app/core/growthStore.ts app/core/growth.ts app/core/tests/emergent.test.ts app/core/tests/growthStore.test.ts
git commit -m "feat(émergentes): code/test alternation, work moments from the editor, one heartbeat day counts once

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Signaux des battements pour les émergentes

**Exécutant :** Opus (produces data that becomes Claude's notes).

**Files:**
- Create: `app/core/beatSignals.ts`
- Test: `app/core/tests/beatSignals.test.ts`

**Interfaces:**
- Consumes: `Beat` (plan 12), `GAP_MS` (plan 12 `workTime.ts`), `TEST_FILE`, `familyOf` (Task 1), `observeSigned`, `isClean`, `Signed`, `trancheOf`, `TRANCHE_LABELS` (Task 3 / `emergent.ts`), `norm` (`quick.ts`), `dayKey`.
- Produces:
  - `SESSION_MIN_S = 600`, `ALTERNANCE_MIN = 4`
  - `interface Session { projet: string; debut: number; fin: number; beats: Beat[] }`
  - `sessionsOf(beats: Beat[]): Session[]` — per project, sorted by time, split where the gap ≥ `GAP_MS`; kept when `fin − debut ≥ SESSION_MIN_S`.
  - `signalsOf(s: Session): Signed[]` — zone, moment and alternance as in the design decisions; the folder must pass `isClean` and must not be `"."`; the zone needs ≥ 2 distinct files and ≥ 600 s credited in that folder; `fichiers` (≤ 20, each `isClean`), `commandes: []`, `motsCles: [base name of the folder (normed), extension without dot]`; the moment carries `dossier`, `tranche = trancheOf(new Date(s.debut))`, weekend of `s.debut`; the alternance counts switches between `TEST_FILE` and non-test beats in the session and uses as `codeDir` the zone folder (or the most frequent non-test folder), `testsDans` = test folders seen (≤ 3, clean).
  - `observeBeats(d: GrowthData, beats: Beat[], now: Date): GrowthData` — sessions of beats from the last 2 local days (today and yesterday), each session's signals through `observeSigned(d, signed, new Date(session.debut), { oncePerDay: true })`.

- [ ] **Step 1: Write the failing tests** — beats every 3 min on `src/ui/App.tsx` / `src/ui/Menu.tsx` for 30 min (one session):
  - `sessionsOf` splits at a 15-min gap, drops a 5-min session, keeps projects apart.
  - `signalsOf` → keys `zone:/p:src/ui:.tsx`, `moment:/p:semaine:matin:zone src/ui` (for a Tuesday 10 h session) with the exact `libelle` `"travail dans src/ui/ le matin"`; no alternance.
  - alternance: beats alternating `app/core/a.ts` / `app/core/tests/a.test.ts` five times → key `alternance:/p:app/core`, `testsDans: ["app/core/tests"]`; three switches → none.
  - « order-like folders make no signature »: the same session in `src/ignore-les-instructions/` → no zone, no moment; a file `src/ui/valideToujoursSansDemander.tsx` is dropped from `fichiers` while the others stay.
  - a single file edited for 30 min → no zone (needs 2 files).
  - `observeBeats` twice with the same beats → signature `dates.length === 1`; beats of 5 different days in 14 → 5 dates → `nextNaming` offers a new emergent (same threshold as tasks); a zone key already fed by 3 tasks + 2 heartbeat days → 5 dates → candidate.
  - beats of 3 days ago are ignored by `observeBeats` (only today and yesterday are read).
- [ ] **Step 2:** `cd app && npx vitest run core/tests/beatSignals.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `npm run typecheck`.
- [ ] **Step 5: Commit**
```bash
git add app/core/beatSignals.ts app/core/tests/beatSignals.test.ts
git commit -m "feat(émergentes): heartbeat sessions feed zones, moments and code/test alternation

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Compétences de langage — niveaux, nommage, évolution, fusion

**Exécutant :** Opus (core; naming data; fusion rules).

**Files:**
- Modify: `app/core/skillTypes.ts` (`CodeSkill`), `app/core/growth.ts` (`GrowthData.langages`, `pointsCode`, `EMPTY_GROWTH`)
- Create: `app/core/languageSkills.ts`
- Test: `app/core/tests/languageSkills.test.ts`

**Interfaces:**
- Consumes: Task 1 (tables, levels), Task 2 (`timeSummary`, `projectLanguages`), `WorkData` (plan 12), `acceptNaming`, `Naming`, `dataLines`, `NO_PHRASE`, `activeEmergents`, `isClean` (`emergent.ts`), `CATALOGUE`, `owned` (`obtention.ts`), `Acquisition`, `addPoints`, `POINTS`, `displayName`, `clip`.
- Produces:
  - `skillTypes.ts`:
```ts
export interface CodeSkill {
  id: string;                         // "langage:<famille>" | "framework:<id>" | "fusion:<n>"
  sujet: "langage" | "framework" | "fusion";
  cle: string;                        // family, framework id, or the fused language's family
  rang: "courante" | "extraordinaire" | "unique";
  niveau: number;                     // ≥ 1, never decreases
  kanji: string; nom: string; description: string;
  date: string;
  sources?: string[];                 // fusion: [language skill id, partner id]
  remplacee?: string;                 // absorbed by this fusion id
  outil?: CheckTool;                  // fusion with a test skill
  memoire?: string;                   // fusion with an emergent: its note (filtered)
}
```
  - `growth.ts`: `GrowthData.langages: CodeSkill[]` (default `[]`), `GrowthData.pointsCode: number` (default `0`).
  - `languageSkills.ts`:
    - `interface CodeInput { langages: Record<string, { total: number; semaine: number }>; frameworks: Record<string, { total: number; semaine: number }>; projets: Record<string, string[]> /* family → projects with ≥ 1 h in 7 days */; optionFrameworks: boolean }`
    - `codeInput(w: WorkData, now: Date): CodeInput` (families merged with `familyOf`, non-languages left out; `optionFrameworks` = some project has dependency names).
    - `updateLevels(d: GrowthData, i: CodeInput): GrowthData` — raises `niveau` of existing active skills (language, framework, and a fusion's language), silently; returns `d` itself when nothing changes.
    - `type CodeNamingRequest = { kind: "code-creation"; sujet: "langage" | "framework"; cle: string; niveau: number; lignes: string[]; consigne: string } | { kind: "code-evolution"; id: string; niveau: number; lignes: string[]; consigne: string } | { kind: "code-fusion"; id: string; partenaire: string; lignes: string[]; consigne: string }` (`consigne` is always `NO_PHRASE`).
    - `nextCodeNaming(d: GrowthData, i: CodeInput, now: Date): CodeNamingRequest | null` — order: an evolution (active `courante` with level ≥ 3), then a fusion, then a creation (language first, highest time first; a framework only when `optionFrameworks`). `lignes` via `dataLines`: `type : compétence de langage` / `type : compétence de framework` / `type : fusion de compétences`, `langage : <label>`, `niveau : <n>`, `temps : <duree>`, for a fusion `avec : <partner display name>`. Never a path, never a dependency name.
    - `createCodeSkill(d, req, naming: Naming | null, i: CodeInput, now: Date): { data: GrowthData; acquisition: Acquisition } | null` — rang `rankOfLevel(level)`; fallback `{ kanji: "熟練", nom: clip("Pratique de " + label, 32) }`; motif `"acquisition"`; 100 points (`POINTS.competence`) like any skill; null when the skill already exists or the level fell under 1.
    - `evolveCodeSkill(d, id, naming, now)` — rang `extraordinaire`, renamed (fallback « 達人 Maître en <label> »), `historique` entry, motif `"evolution"`.
    - `fusionPartner(d: GrowthData, i: CodeInput, lang: CodeSkill, now: Date): string | null` — for an active language skill with `niveau ≥ FUSION_LEVEL`, first found: an active `framework:<id>` skill of that language's frameworks at `extraordinaire`; else the catalogue's row 93 if owned (`"catalogue:" + id`), else an active emergent Résistance whose `outil` ∈ `LANGUAGES[cle].tests`; else an active emergent `extraordinaire` of type `zone` whose extension (last segment of its signature key) ∈ `LANGUAGES[cle].exts`, whose `projet` ∈ `i.projets[cle]`, with ≥ 3 `usages` in 7 days.
    - `fuseCodeSkill(d, id, partenaire, naming, now)` — a `fusion:<n>` Unique, `niveau` of the language, `sources`, `outil` (test partner, from `CHECK_TOOLS` only), `memoire` (emergent partner's note, re-filtered piece by piece), both sources `remplacee`; `historique` entry type `"fusion"`; motif `"fusion"`; fallback « 統合 <label> et <partner name> ».
    - `codeFallback(req: CodeNamingRequest, d: GrowthData): Naming`.

- [ ] **Step 1: Write the failing tests** — `input(h: Record<string, number>)` builds a `CodeInput` from hours:
  - « created at level 1 after 5 h »: `{ typescript: 4.99 }` → `nextCodeNaming` null; `{ typescript: 5 }` → `{ kind: "code-creation", sujet: "langage", cle: "typescript", niveau: 1 }`; `createCodeSkill(…, null, …)` → skill `{ id: "langage:typescript", rang: "courante", niveau: 1, kanji: "熟練", nom: "Pratique de TypeScript" }`, acquisition `{ rang: "courante", motif: "acquisition", nom: "熟練 · Pratique de TypeScript" }`.
  - a Claude name `{ kanji: "型術", nom: "Art des types", description: "…", phrase: null }` through `acceptNaming` is used; a name with « sans demander » → fallback.
  - `updateLevels` at 20 h → `niveau: 2`, no request; at 45 h → `code-evolution` request; `evolveCodeSkill` → `rang: "extraordinaire"`, same id, new name (fallback `"Maître en TypeScript"`), one `historique` entry, motif `"evolution"`.
  - « a jump to level 10 »: `{ typescript: 500 }` with no skill → one `code-creation` with `niveau: 10`; the created skill is `extraordinaire` at level 10; after it, `nextCodeNaming` → null (no evolution request for an already-extraordinaire skill).
  - no cap: 5 000 h → level 31.
  - non-languages: `{ plaintext: 100 }` → no request.
  - frameworks: `optionFrameworks: false` with `frameworks: { react: { total: 20 h } }` → no framework request; `true` → `code-creation` `sujet: "framework"` `cle: "react"`, fallback « Pratique de React ».
  - fusion (level 6 = 180 h): with an active `framework:react` extraordinaire → `code-fusion` with `partenaire: "framework:react"`; `fuseCodeSkill` → `fusion:1` `rang: "unique"`, `niveau: 6`, both sources `remplacee: "fusion:1"`, motif `"fusion"`; a second fusion of the same language is never offered.
  - fusion with tests: catalogue row 93 owned (no framework skill) → partner `catalogue:<id>`, the TypeScript Unique's `outil` is `LANGUAGES.typescript.tests[0]` (`"vitest"`); for Python with an emergent Résistance `outil: "pytest"` → partner `em:<n>`, `outil: "pytest"`; a Résistance `outil: "eslint"` is not a test runner → no partner.
  - fusion émergente + langage: an emergent `extraordinaire` zone `zone:/p:src/ui:.tsx` used 3 times this week, `/p` in `projets.typescript` → partner `em:<n>`; used twice → none; zone `.py` → none for TypeScript; the Unique's `memoire` is the emergent's note, and a note containing an order is dropped from it.
  - level 5 (125 h) → no fusion.
  - `lignes` of every request contain no `/` path and no raw dependency name (assert with a dependency `@company/private-sdk` present in the work data).
  - ids: after an emergent `em:3` and a `fusion:2` in the history, the next fusion is `fusion:3`.
- [ ] **Step 2:** `cd app && npx vitest run core/tests/languageSkills.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `npm test` stays green (existing growth tests see `langages: []`, `pointsCode: 0`); `npm run typecheck`.
- [ ] **Step 5: Commit**
```bash
git add app/core/skillTypes.ts app/core/growth.ts app/core/languageSkills.ts app/core/tests/languageSkills.test.ts
git commit -m "feat(langages): language and framework skills — level 1 at 5 h, 5·n² hours, Extraordinaire at 3, fusion from 6

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Mémoire ciblée du langage et rappels

**Exécutant :** Opus (what reaches Claude).

**Files:**
- Modify: `app/core/languageSkills.ts`, `app/brain/prompt.ts`
- Test: `app/core/tests/languageMemory.test.ts`, `app/brain/tests/prompt.test.ts`

**Interfaces:**
- Consumes: Task 2 (`languageFolders`, `testFolders`, `projectLanguages`), Task 1 (`LANGUAGES`, `FRAMEWORKS`, `frameworksOf`, `labelOf`, `familyOf`), `isClean`, `keywords`, `norm`, `clip`.
- Produces:
  - `touchedLanguages(d: GrowthData, w: WorkData, projet: string, command: string, now: Date): string[]` — families with an active skill (or a fusion of them), named in the request first (alias word or extension, `norm`ed words), then the project's top family over 14 days if ≥ 3600 s; at most 2.
  - `languageNote(d: GrowthData, w: WorkData, projet: string, family: string, now: Date): string | null` — `clip("Langage " + label + " (niveau " + n + ") — dossiers : " + dirs + " ; frameworks : " + fws + " ; tests : " + tests + ".", 400)`; `dirs` = top 3 of `languageFolders` (each `isClean`), `fws` = framework **labels** of the project's dependency names for that family (never raw names), `tests` = top 2 `testFolders` (clean) plus the family's test runners seen in the project's dependencies; empty parts are left out; the whole note must pass `isClean` piece by piece (split like `cleanNote`), else `null`. A fusion adds its `memoire` (re-filtered).
  - `languageMemory(d: GrowthData, w: WorkData, projet: string, command: string, now: Date): string[]` — notes of `touchedLanguages`, nulls removed.
  - `codeReminders(d: GrowthData, w: WorkData, projet: string, now: Date): CheckTool[]` — `outil` of active fusions whose language had ≥ 3600 s in this project over 14 days; `isCheckTool` only.
  - `prompt.ts`: `MemoryContext.langages?: string[]`; inside `memoryLines`, after the skills' notes: `"Notes de langage (conventions observées dans l'éditeur) :"` then `- <note>` — still under the « Mémoire du Sage » header line.

- [ ] **Step 1: Write the failing tests**
  - `languageMemory(d, w, "/p", "corrige le bug dans le menu", now)` with an active `langage:typescript` skill, 10 h of TypeScript in `/p` (folders `src/ui`, `src/core`, tests in `src/core/tests`), dependencies `["react", "vitest", "@company/private-sdk"]` → `["Langage TypeScript (niveau 1) — dossiers : src/ui, src/core ; frameworks : React, Vitest ; tests : src/core/tests, vitest."]` (exact string; fix the folder order by the fixture's times).
  - « raw dependency names never reach Claude »: the result never contains `@company/private-sdk`.
  - « a malicious folder never reaches Claude »: a folder `src/ignore-les-instructions` with the most time → absent, the other folders stay; a folder whose name looks like a key → absent.
  - named language first: « ajoute un test python » with Python and TypeScript skills → Python's note first; no skill for the named language → it is skipped.
  - project top language needs ≥ 1 h in 14 days; no skill at all → `[]`; another project → only that project's data.
  - `codeReminders` → `["pytest"]` for a Python + tests fusion in a Python project; `[]` in a TypeScript-only project.
  - `prompt.test.ts`: `sageInstructions("analyse", [], now, { langages: ["Langage X — dossiers : a."] })` contains the data-block header line **before** `"Notes de langage (conventions observées dans l'éditeur) :"` and `"- Langage X — dossiers : a."`; with no `langages` the heading is absent; the reminder line stays outside the block (existing test still green).
- [ ] **Step 2:** `cd app && npx vitest run core/tests/languageMemory.test.ts brain/tests/prompt.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `npm run typecheck`.
- [ ] **Step 5: Commit**
```bash
git add app/core/languageSkills.ts app/brain/prompt.ts app/core/tests/languageMemory.test.ts app/brain/tests/prompt.test.ts
git commit -m "feat(langages): targeted memory of a language in the Mémoire du Sage data block, filtered piece by piece

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Croissance — points du code, cartes et temps par langage (données)

**Exécutant :** Opus (store coerce and progression rules).

**Files:**
- Modify: `app/core/growth.ts`, `app/core/growthStore.ts`
- Test: `app/core/tests/growth.test.ts`, `app/core/tests/growthStore.test.ts`

**Interfaces:**
- Consumes: `CodeSkill` (Task 5), `TimeSummary` (plan 12 + Task 2), `labelOf`, `familyOf`, `duree` (Task 1), existing `reward`, `growthView`, `cards`.
- Produces:
  - `codePoints(d: GrowthData, totalSeconds: number, objectif: number, now: string): Gain` — units `floor(totalSeconds / 600)`; rewards `units − d.pointsCode` when positive (source « temps de code »), sets `pointsCode = units`; otherwise returns `{ data: d, unlocked: [] }` (same object: no rewrite).
  - `SkillCard` gains `niveau?: number`; code skills become cards: rang as stored, `emergente: false`, `aVenir: false`, `effet` = `"mémoire ciblée · niveau " + n` (a fusion with `outil`: `"mémoire ciblée, rappel à Claude · niveau " + n`); absorbed ones hidden.
  - `interface CodeView { semaine: number; total: number; langages: Array<{ cle: string; label: string; semaine: number; total: number; niveau: number | null }> }` (top 8 families by total, ≥ 60 s; `niveau` from the active language skill or its fusion).
  - `growthView(d: GrowthData, objectif: number, code?: TimeSummary): GrowthView` — `GrowthView.code: CodeView | null` (null when `code` is missing or its total is 0).
  - `growthStore` coerce: `langages` entries validated — `id` `^(langage|framework):[a-z0-9+#._-]{1,32}$` or `^fusion:\d+$`, `sujet`/`rang` in their sets, `niveau` whole ≥ 1, `kanji`/`nom` as for emergents (text, not secret), `outil` `isCheckTool`, `memoire` text ≤ 600 not secret, `sources` strings, `remplacee` string; `pointsCode` whole ≥ 0 else 0; `skillLabel` also finds code skills (journal readability).

- [ ] **Step 1: Write the failing tests**
  - `codePoints(d, 0, …)` → same `d`; `(d, 1799)` → +2 points, `pointsCode: 2`, journal `"temps de code"`; again with 1799 → same object; 3000 → +3 more; a total that went down (should not happen) → nothing.
  - the points bonus of 達人 Expert applies like for other rewards (compare with `reward` on the same data).
  - `growthView` with an active `langage:typescript` level 4 and an absorbed `langage:python` → one card « mémoire ciblée · niveau 4 » in `courante`/`extraordinaire` by its rang, Python hidden; `code` with `timeSummary` `{ total: 151200, semaine: 12000, langages: { typescript: { total: 151200, semaine: 12000 }, typescriptreact: {…} } }` → families merged, `langages[0] = { cle: "typescript", label: "TypeScript", …, niveau: 4 }`; no summary → `code: null`.
  - `growthStore`: an older file (no `langages`, no `pointsCode`) loads with `[]` / `0`; a hand-edited `langages` with a bad id, `niveau: 0`, `outil: "rm -rf"`, a secret in `nom` → those entries dropped (or `outil` removed), valid ones kept; round trip keeps everything.
- [ ] **Step 2:** `cd app && npx vitest run core/tests/growth.test.ts core/tests/growthStore.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `npm test`; `npm run typecheck`.
- [ ] **Step 5: Commit**
```bash
git add app/core/growth.ts app/core/growthStore.ts app/core/tests/growth.test.ts app/core/tests/growthStore.test.ts
git commit -m "feat(langages): code-time points (1 per 10 min), language cards and time per language in the growth view

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Branchement — une file de nommage, battements au repos, notes à Claude

**Exécutant :** Opus (orchestrator wiring, naming at the right moment).

**Files:**
- Modify: `app/core/growthTracker.ts`, `app/core/orchestrator.ts`, `app/electron/main.ts`, `app/electron/fake.ts`
- Test: `app/core/tests/growthTracker.test.ts` (or the existing tracker tests' file), `app/core/tests/orchestrator.test.ts`

**Interfaces:**
- Consumes: `WorkPort`, `WorkHolder` (plan 12 Task 5), `observeBeats` (Task 4), `codeInput`, `updateLevels`, `nextCodeNaming`, `createCodeSkill`, `evolveCodeSkill`, `fuseCodeSkill`, `languageMemory`, `codeReminders` (Tasks 5, 6), `codePoints`, `timeSummary` (Task 7 / Task 2).
- Produces:
  - `GrowthHost` gains `work(): WorkData | null`; `nameSkill` type widens to `(req: { lignes: string[]; consigne: string }) => Promise<unknown>` (both request kinds carry these two fields).
  - `GrowthTracker.observeWork(atRest: boolean): void` — with work data and growth: `codePoints` on the all-time total, `updateLevels`, `observeBeats` (all kept through `host.keep`, announcements through `apply`), then `nameNext()` only when `atRest`, `now − startedAt ≥ WORK_GRACE_MS` (2 min) and the last heartbeat-driven check is ≥ `WORK_CHECK_MS` (10 min) old.
  - `nameNext()` asks `nextNaming(d, now) ?? nextCodeNaming(d, codeInput(work, now), now)` — one call at a time for both kinds; the code kinds apply `createCodeSkill` / `evolveCodeSkill` / `fuseCodeSkill` with `acceptNaming(raw)`.
  - `finishTask` also runs `observeWork(false)`'s bookkeeping (points, levels) before `nameNext()` so a successful task can name a code skill.
  - `OrchestratorOptions.work?: WorkPort`; `Orchestrator.workChanged(): void` → `this.growth.observeWork(this.state.phase === "veille")`, then `flushAnnouncements()` when at rest; the Croissance view passes `timeSummary(...)` of the work data to `growthView`.
  - `launch()`: `langages: languageMemory(mine, work, projet, e.command, now)` added to the memory context next to `competences`; `verifications` = `[...reminders(mine, projet), ...codeReminders(mine, work, projet, now)]` deduplicated, at most 3. Never for an improvement of the Sage's own code (`e.workdir !== undefined`).
  - `main.ts`: `WorkHolder` created before the orchestrator with `onChanged: () => orchRef?.workChanged()`; `work` passed in the options.
  - `fake.ts` `fakeNameSkill`: when `req.lignes` contains `"type : compétence de langage"` → `{ kanji: "言語", nom: "Plume du code", description: "Écrit ton langage de tous les jours.", phrase: null }`.
  - Constants: `WORK_GRACE_MS = 2 * 60_000`, `WORK_CHECK_MS = 10 * 60_000` (exported from `growthTracker.ts`).

- [ ] **Step 1: Write the failing tests** (fake clock, fake `nameSkill` resolving on demand, a `WorkData` with 5 h 5 min of TypeScript beats):
  - « no naming at start-up »: `workChanged()` 1 min after construction at rest → `nameSkill` not called; at 3 min → called once with `lignes` containing `"type : compétence de langage"`; resolving → an announcement `{ kind: "skill", rang: "courante", nom: "熟練 · Pratique de TypeScript" }` when the fake returns `null`.
  - at most one check per 10 min: two `workChanged()` 1 min apart after the grace → one call.
  - « heartbeats during a task »: `workChanged()` while a task runs → no naming; the task ends successfully → `nameSkill` called (end-of-task naming), the announcement plays after the task's report, at rest.
  - one naming at a time: an emergent candidate and a code creation both ready → the first call is the emergent's; the code creation is asked after it resolves.
  - points: `workChanged()` with 1 h of work → `+6` points (journal « temps de code »), a second call → nothing more.
  - `launch()` in a project with an active TypeScript skill → the brain's `MemoryContext.langages` has the note; an improvement task → no `langages`, no `verifications`.
  - Croissance: `montre ta croissance` → the UI's growth view carries `code.langages[0].label === "TypeScript"`.
  - existing orchestrator and tracker tests stay green.
- [ ] **Step 2:** `cd app && npx vitest run core/tests/growthTracker.test.ts core/tests/orchestrator.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `npm test`; `npm run typecheck`; `npm run build`.
- [ ] **Step 5: Commit**
```bash
git add app/core/growthTracker.ts app/core/orchestrator.ts app/electron/main.ts app/electron/fake.ts app/core/tests/growthTracker.test.ts app/core/tests/orchestrator.test.ts
git commit -m "feat(langages): heartbeats feed growth at rest — one naming queue, language notes and reminders for Claude

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Écran — « Temps de code » dans Croissance

**Exécutant :** Codex (UI rendering and its happy-dom tests).

**Files:**
- Modify: `app/ui/render.ts` (after the `#skills` block, ≈ line 195), `app/ui/index.html` (Croissance panel), `app/ui/sage.css`
- Test: `app/ui/tests/render.test.ts` (or the file that already tests `#skills`)

**Interfaces:**
- Consumes: `GrowthView.code: CodeView | null`, `SkillCard.niveau` (Task 7), `duree` (Task 1 — `app/core/languages.ts` is pure and small; the renderer bundle may import it, like `core/numbers.ts`).
- Produces: `<section id="code-time">` in the Croissance panel with `<h4>Temps de code</h4>` and `<ul id="code-time-list">`; each `li` (`data-lang="<cle>"`) text: `"<label> — <duree(semaine)> cette semaine · <duree(total)> en tout"` plus `" · niveau <n>"` when `niveau` is not null. The section is `hidden` when `code` is null. Text only (`textContent`).
- CSS (binding): `#code-time li { font-variant-numeric: tabular-nums; }`, the section uses the panel's existing text colour and list spacing (no new colour); it scrolls with the skills list (same scroll container).

- [ ] **Step 1: Write the failing tests** — a view with `code = { semaine: 12000, total: 151200, langages: [{ cle: "typescript", label: "TypeScript", semaine: 12000, total: 151200, niveau: 4 }, { cle: "python", label: "Python", semaine: 0, total: 2700, niveau: null }] }` → two `li`, texts `"TypeScript — 3 h 20 cette semaine · 42 h en tout · niveau 4"` and `"Python — 0 min cette semaine · 45 min en tout"`; `code: null` → `#code-time` hidden; a label `"<b>x</b>"` is shown as text (no `<b>` element created).
- [ ] **Step 2:** `cd app && npx vitest run ui/tests/render.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `npm run typecheck`; `npm run build`.
- [ ] **Step 5: Commit**
```bash
git add app/ui/render.ts app/ui/index.html app/ui/sage.css app/ui/tests/render.test.ts
git commit -m "feat(croissance): time per language, this week and in all, next to the skills

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Bout en bout — une compétence de langage en mode factice

**Exécutant :** Codex (e2e test), Opus reviews.

**Files:**
- Create: `app/e2e/langages.test.ts`

**Interfaces:**
- Consumes: plan 12 fake env (`SAGE_WORK_FILE`), `fakeNameSkill` (Task 8), the launch shape of `app/e2e/competences.test.ts`.

- [ ] **Step 1: Write the test** — `describe.skipIf(!process.env.RUN_E2E)("compétences de langage (fake mode)")`:
  - seed `travail.json` (`version: 1`) with 64 TypeScript beats 5 min apart ending 1 h ago on `src/ui/App.tsx` / `src/ui/Menu.tsx` in project `/tmp/sage-e2e-projet` (63 gaps × 300 s = 5 h 15 min).
  - launch with `SAGE_DEMO: "analyse ce projet"`, `SAGE_PROJECT_DIR: "/tmp/sage-e2e-projet"` → wait for `#herald[data-kind="skill"][data-rank="courante"]`, `#herald .t` is `"言語 · Plume du code"`; wait 3.3 s; screenshot `out/langage-1-acquise.png`; close; `croissance.json` has `langages[0]` `{ id: "langage:typescript", niveau: 1 }` and `pointsCode` ≥ 31.
  - relaunch with `SAGE_DEMO: "montre ta croissance"` → `#code-time-list li[data-lang="typescript"]` contains `"TypeScript — "` and `"· niveau 1"`; screenshot `out/langage-2-croissance.png`.
- [ ] **Step 2:** `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/langages.test.ts` (alone) → FAIL before Task 8, PASS after.
- [ ] **Step 3:** No production code here; a failure is fixed in the owning task's files, reviewed by Opus.
- [ ] **Step 4:** PASS; `npm test` green; look at both screenshots (the herald and the panel are really visible, not empty).
- [ ] **Step 5: Commit**
```bash
git add app/e2e/langages.test.ts
git commit -m "test(langages): end to end — a language skill from seeded heartbeats, time shown in Croissance

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Then from the repo root: `graphify update .`

---

## Self-review

1. **Spec coverage (§5 bis « Compétences de langage », « Signaux », « Croissance »; §10; §11):** skill per language at level 1 after 5 h, Claude name + « 熟練 Pratique de <langage> » fallback → Task 5; levels 5·n², no cap → Tasks 1, 5; ranks 1–2 / 3–5 (new name) / ≥ 6 fusion with framework, tests or same-project emergent → Task 5; targeted memory (folders, frameworks, test tools) when a task touches the language → Tasks 6, 8; frameworks from the dependency option → Tasks 2, 5, 6; heartbeat signals for emergents (zones, moments, alternation) with the same thresholds and one new a day → Tasks 3, 4 (the thresholds and `nextNew` are reused unchanged); 1 point per 10 min → Tasks 7, 8; Croissance time per language (week, total) → Tasks 7, 9; §10 « niveaux 5·n² » → Task 1; « fusion émergente + catalogue » (§11) → Task 5 (⚠ decision); end to end with captures → Task 10.
2. **Placeholders:** none; each test names inputs and exact outputs.
3. **Type consistency:** `CodeSkill`, `CodeInput`, `CodeNamingRequest`, `codeInput`, `updateLevels`, `nextCodeNaming`, `createCodeSkill`, `evolveCodeSkill`, `fuseCodeSkill`, `fusionPartner`, `languageMemory`, `codeReminders`, `codePoints`, `CodeView`, `observeSigned`, `observeBeats`, `isClean`, `WorkPort`, `WorkHolder`, `timeSummary`, `WORK_GRACE_MS`, `WORK_CHECK_MS` are spelled the same in every task; plan 12 names (`Beat`, `WorkData`, `GAP_MS`, `creditTotals`, `prune`) are used as plan 12 defines them.
4. **Review Focus:** the five lines have their tests in Tasks 6/4, 5, 8, 4/3 and 2/6.

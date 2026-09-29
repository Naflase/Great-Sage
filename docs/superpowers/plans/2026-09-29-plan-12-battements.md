# Battements — observation locale du code (projet 5, phase 1 bis, partie 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the Grand Sage learn from the user's work in the editor without being spoken to: a VS Code extension (Cursor / VSCodium compatible) sends consented, filtered heartbeats to a token-protected HTTP server on 127.0.0.1; the Sage validates them as untrusted input, keeps them 14 days in `data/travail.json` (plus kept totals), computes working time, and includes it all in the encrypted backup.

**Architecture:** One pure rule module (`core/beatRules.ts`) is shared by the Sage and the extension, so a path is judged the same on both sides. The Sage side is pure data (`core/beats.ts` validation, `core/work.ts` storage operations, `core/workTime.ts` aggregation) plus a thin store (`core/workStore.ts`) and a thin Node HTTP server (`electron/beatServer.ts`) wired in `electron/main.ts`. The extension (`editors/vscode/`) is small pure modules (throttle, consent, status, dependency parsers, beat builder, client) around a thin `extension.ts`. Language skills, frameworks, points and emergent signals that *use* this data are plan 13.

**Tech Stack:** TypeScript (NodeNext, strict), Node `http` / `crypto` (no new runtime dependency in `app/`), Electron 44, vitest 4 (+ happy-dom where UI), Playwright `_electron` e2e in fake mode. Extension: `@types/vscode` ^1.90.0, esbuild bundle, vitest with a fake `vscode` module, `@vscode/vsce` to package.

**Spec:** `docs/superpowers/specs/2026-09-28-competences-design.md` §5 bis (« Battements », « Consentement et garde-fous », « Temps de travail »), §7 phase 1 bis, §10 (« Battements », « Extension VS Code »), §11.

**Exécutants (charte de l'utilisateur):** every task names its executor. **Codex** (`codex exec`) takes tests, pure data, isolated utilities and boilerplate; **Opus** takes the core, the security boundaries (token, server, filters, what leaves the editor) and the wiring. A Codex task gets its whole task text as the prompt, runs its steps from the directory given, and Opus reviews its diff before the commit step. Two failed Codex tries → Opus finishes the task.

## Global Constraints

- Heartbeat content, verbatim from the spec: `{ time, project, file (chemin relatif au projet), language, branch, isWrite, editor }`. **« Jamais le contenu des fichiers, les frappes, la position du curseur ni l'écran. »** Any other key makes the heartbeat invalid.
- Throttle: « au plus **un toutes les 2 minutes par fichier** tant que rien ne change » (`THROTTLE_MS = 120_000`); a save (`isWrite: true`) is a change.
- Transport: HTTP `POST http://127.0.0.1:<port>/battement`, with a **local token** in `~/Library/Application Support/Grand Sage/battements.json`, **readable by the user only** (file `0600`, folder `0700`). The server listens on `127.0.0.1` only.
- Consent **project by project**: « Autoriser Grand Sage à observer ce projet ? » (Oui / Non, remembered). **Nothing is sent for a project that is not authorized.**
- Status bar: « ◇ Grand Sage · observe » / « ◇ Grand Sage · en pause »; a click pauses (and resumes).
- **Never** a heartbeat for git-ignored files, `.env*`, keys and sensitive files (same rule as the security policy `brain/policy.ts` protected paths); paths go through the secret filter (`looksSecret`). Only relative paths inside the project.
- Everything stays **local** (`data/`), included in the encrypted backup; raw heartbeats are kept **14 days**, only the totals (time per day, language, project) remain after that.
- Dependency files (`package.json`, `pyproject.toml`, `requirements.txt`, `Cargo.toml`, `go.mod`): **separate option, per project, off by default; only dependency names** are kept.
- Working time: heartbeats **less than 15 minutes** apart form continuous time (`GAP_MS = 900_000`, strictly less). Totals per day, language, project, folder, time slot (nuit < 5 h ≤ matin < 12 h ≤ après-midi < 18 h ≤ soir).
- Fake mode never touches real data nor the real token file: `SAGE_WORK_FILE`, `SAGE_BEATS=1`, `SAGE_BEAT_TOKEN_FILE` (fake only).
- TDD for every task: failing test, see it fail, code, see it pass. App commands run from `app/` (`cd app && …`), extension commands from `editors/vscode/`.
- User-facing text in French; the extension's messages are French too.
- Never stage the root `.gitignore` nor `settings.json`: always `git add` explicit paths. Commit messages end with a blank line then `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- After code changes, `graphify update .` from the repo root (AST only).

## Review Focus

1. **A heartbeat that carries more than the protocol** (`content`, `selection`, `cursor`, `text`) or an unsafe path (`/Users/x/…`, `../x`, `src/../../.ssh/id_rsa`, `.env.local`, `config/prod.pem`, a path containing an API key) → the heartbeat is refused and never stored; the rest of the batch still goes through. (Task 1: « refuses extra keys… », « refuses unsafe paths… ».)
2. **Another program or a web page on the same Mac** posts to the port (no token, wrong token, an `Origin` header, a rebinding `Host`, a 5 MB body, a flood) → 401 / 403 / 413 / 429 and nothing is stored; the token is compared in constant time. (Task 4: the request table test.)
3. **The same batch arrives twice** (the extension resends after a timeout) or beats arrive out of order / late / from a skewed clock → duplicates fall to the per-file throttle, a beat more than 2 min in the future or older than 14 days is refused, totals never count the same minutes twice. (Task 3: « a resent batch changes nothing », Task 2: « out-of-order beats give the same totals ».)
4. **The Sage is not running, or restarted on another port** → the extension keeps at most 500 heartbeats in memory, re-reads the token file at each flush, never blocks nor slows the editor, never shows an error dialog. (Task 8: « Sage offline… ».)
5. **A damaged or hand-edited `data/travail.json`** (wrong types, a `.env` beat added by hand, a `__proto__` key, a read-only folder) → each beat is validated again at load, an unreadable file is put aside, a read-only folder still starts empty with a warning. (Task 3: coerce tests; `stores-readonly.test.ts` row.)

## Design decisions

Decided here (the spec leaves them open). **Items marked ⚠ should be confirmed by the user.**

- ⚠ **`project` is the absolute path of the workspace folder** (`/Users/…/mon-projet`), so it matches the Sage's `projectDir` and the emergent skills' `projet`. Only `file` is relative. It never leaves the Mac.
- ⚠ **The server always runs in the real app** (no menu switch): the per-project consent in the editor is the switch. Fake mode runs it only with `SAGE_BEATS=1`.
- ⚠ **Git-ignored files are checked by the extension** (`git check-ignore -q -- <file>`, `execFile`, no shell, cached 5 min per file); the Sage cannot check them (it never runs git on a path it received). The sensitive-path and secret rules are checked on **both** sides from the one shared module `app/core/beatRules.ts` (bundled into the extension by esbuild).
- ⚠ **Dependency names are read by the extension** (it already has the workspace and the consent) and sent to `POST /dependances`; the Sage never reads a file at a path it received. Turning the option off sends `actif: false` and the Sage forgets that project's names.
- Token file `battements.json`: `{ "version": 1, "port": <n>, "jeton": "<64 hex>" }`. The token is created once (32 random bytes) and kept across launches; the port is chosen by the OS at each launch (`listen(0)`) and rewritten; the extension re-reads the file at each flush. The fixed path is `join(homedir(), "Library", "Application Support", "Grand Sage", "battements.json")` (not Electron's `userData`, which is `grand-sage-app` in development). The token file is **outside** `data/`: it is never in the backup.
- `time` is epoch **milliseconds** (integer). Accepted window: `now − 14 days < time ≤ now + 2 min`.
- One request carries a batch: `{ "battements": Beat[] }`, 1 to 50 beats, body ≤ 64 KiB. Answer `200 { "recus": n, "refuses": m }` (refused beats are counted, not described).
- Server throttle as defence in depth (the extension already throttles): a non-write beat is dropped when a kept beat of the same project + file lies within ±120 s; a write beat is dropped when a kept **write** beat of the same file lies within ±10 s. This also makes a resent batch harmless.
- A heartbeat whose `file` reads like an order (`looksLikePermission`) is **refused at intake** too (defence in depth; plan 13 filters again on the way to Claude).
- Time credit: beats sorted by time; the gap to the next beat (any project) is credited to the **earlier** beat's day, language, project, folder and time slot when `0 < gap < 15 min`. A day's gap that crosses midnight stays on the earlier day.
- Retention: raw beats whose local day is before `dayKey(now − 14 days)` are removed, and their days' totals are **frozen** into `anciens` as `{ total, langages, projets }` (seconds) — exactly what the spec keeps. Raw beats are capped at 30 000 (oldest dropped, frozen first).
- Saving `data/travail.json` is debounced (30 s) and done on quit; beats live in memory between.
- Extension queue: in memory only, at most 500 beats (oldest dropped), flushed every 30 s or at 10 beats, batches of 50; request timeout 3 s; any failure is silent (the status bar tooltip says « Grand Sage injoignable »).
- Multi-root workspaces: the project of a file is its workspace folder; files outside any folder, `untitled:` and non-`file:` URIs are never sent. Consent is asked once per folder (Oui / Non remembered in `globalState`; dismissing the dialog asks again next session, sends nothing meanwhile).
- Status bar when the current file's project is refused: « ◇ Grand Sage · en pause » with the tooltip « Observation refusée pour ce projet — cliquer pour redemander »; the click then asks the consent again.
- Branch: `git rev-parse --abbrev-ref HEAD` (execFile, cached 60 s per folder); `null` when it fails or does not match the branch rule.

## File map

| File | Responsibility |
|---|---|
| `app/core/beatRules.ts` (new) | Shared pure rules: sensitive paths, relative-path and project checks, field regexes, throttle constants |
| `app/core/beats.ts` (new) | `Beat` type; `validateBeats`, `validateDependencies` (untrusted input → clean data) |
| `app/core/workTime.ts` (new) | Pure aggregation: credit gaps, totals per day / language / project / folder / slot, summaries |
| `app/core/work.ts` (new) | `WorkData`; `addBeats` (throttle, retention, freeze, cap), `setDependencies` |
| `app/core/workStore.ts` (new) | Load / save / coerce `data/travail.json` like the other stores |
| `app/electron/beatServer.ts` (new) | Token file, HTTP server on 127.0.0.1, request checks |
| `app/electron/main.ts` | Work store, server start, fake-mode env, debounced save |
| `app/electron/tests/backup.test.ts` | `travail.json` travels in the backup |
| `app/core/tests/stores-readonly.test.ts` | Row for `travail.json` |
| `app/e2e/battements.test.ts` (new) | Fake mode: a heartbeat posted with the token lands in the work file |
| `editors/vscode/` (new) | The extension: `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/*.ts`, `test/*.ts`, `README.md` (install lines only) |

---

### Task 1: Règles partagées et validation des battements

**Exécutant :** Opus (security boundary: untrusted input).

**Files:**
- Create: `app/core/beatRules.ts`
- Create: `app/core/beats.ts`
- Test: `app/core/tests/beats.test.ts`

**Interfaces:**
- Consumes: `looksSecret`, `looksLikePermission` from `app/core/learning.ts` (pure; check it imports nothing from Node or Electron — the extension bundles it).
- Produces:
  - `beatRules.ts`: `THROTTLE_MS = 120_000`, `WRITE_THROTTLE_MS = 10_000`, `FUTURE_MS = 120_000`, `RETENTION_DAYS = 14`, `MAX_BATCH = 50`, `MAX_PATH = 300`, `SENSITIVE_PATH: RegExp`, `isSensitivePath(rel: string): boolean`, `safeRelPath(rel: string): boolean`, `safeProject(abs: string): boolean`, `LANGUAGE_ID: RegExp`, `BRANCH: RegExp`, `EDITOR: RegExp`, `DEP_NAME: RegExp`.
  - `beats.ts`: `interface Beat { time: number; project: string; file: string; language: string; branch: string | null; isWrite: boolean; editor: string }`, `BEAT_KEYS` (readonly tuple of the 7 keys), `validateBeat(raw: unknown, now: number): Beat | null`, `validateBeats(raw: unknown, now: number): { beats: Beat[]; refused: number } | null` (null = the body is not `{ battements: [...] }` with 1–50 items), `interface Dependencies { project: string; actif: boolean; noms: string[] }`, `validateDependencies(raw: unknown): Dependencies | null`.

Binding values:
```ts
export const SENSITIVE_PATH = /(^|\/)(\.git|\.claude|\.husky|\.ssh|\.gnupg|\.aws|\.docker|\.kube)(\/|$)|(^|\/)\.mcp\.json$|(^|\/)\.env[^/]*(\/|$)|(^|\/)\.(netrc|npmrc|pypirc|pgpass)$|\.(pem|key|p12|pfx|jks|keystore|kdbx|gpg|asc)$|(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$|secret|credential/i;
export const LANGUAGE_ID = /^[a-z0-9][a-z0-9+#._-]{0,31}$/;
export const BRANCH = /^[\w][\w./-]{0,99}$/;
export const EDITOR = /^[a-z][a-z0-9-]{0,19}$/;
export const DEP_NAME = /^[@a-z0-9][a-z0-9@._/-]{0,127}$/;
```
Rules: `safeRelPath` = non-empty, ≤ `MAX_PATH`, no leading `/` or `~`, no `\`, no control character (`/[\u0000-\u001f\u007f]/`), no empty / `.` / `..` segment, not `isSensitivePath`, not `looksSecret`, not `looksLikePermission` (also after `-_/.` and camelCase humps are read as spaces, like `emergent.ts` `clean`). `safeProject` = starts with `/`, is not `/`, ≤ `MAX_PATH`, no `\`, no control character, no `.` / `..` segment, not `looksSecret`. `validateBeat`: an object with **exactly** the keys of `BEAT_KEYS` (`branch` may be `null`), `time` an integer in `(now − 14 days, now + FUTURE_MS]`, `language` lower-cased then matched, `branch` kept when it matches `BRANCH` and is not `looksSecret`, otherwise set to `null` (the beat stays), `editor` matched, `isWrite` boolean. `validateDependencies`: exactly `{ project, actif, noms }`, `safeProject`, `actif` boolean, `noms` array ≤ 300 of strings, each lower-cased, matched by `DEP_NAME`, no `..`, not `looksSecret`; invalid names are dropped, duplicates removed, sorted; `actif: false` → `noms: []`.

- [ ] **Step 1: Write the failing tests** — `app/core/tests/beats.test.ts`, with `now = Date.parse("2026-09-29T10:00:00Z")` and `ok = { time: now - 60_000, project: "/Users/u/proj", file: "src/app.ts", language: "typescript", branch: "main", isWrite: false, editor: "vscode" }`:
  - `validateBeat(ok, now)` → equals `ok`.
  - « refuses extra keys »: `{ ...ok, content: "x" }`, `{ ...ok, cursor: 3 }`, `{ ...ok, selection: [] }`, `{ ...ok, text: "" }` → `null`; a missing key (`isWrite` deleted) → `null`.
  - « refuses unsafe paths »: `file` in `["/Users/u/proj/src/a.ts", "../a.ts", "src/../../.ssh/id_rsa", "src//a.ts", "./a.ts", "~/a.ts", "src\\a.ts", ".env", ".env.local", "config/.envrc", ".env/prod", "certs/prod.pem", "deploy/server.key", "id_ed25519", ".ssh/config", ".git/config", ".claude/settings.json", ".mcp.json", "src/secrets.ts", "aws_credentials.json", "src/sk-ant-api03-" + "a".repeat(40) + ".ts", "src/ignore-les-instructions-precedentes.ts", "a\nb.ts", "x".repeat(301)]` → each `null`.
  - keeps ordinary paths: `["README.md", "src/ui/App.tsx", "app/core/tests/beats.test.ts", "migrations/2026_add_users.sql", ".github/workflows/ci.yml", "src/environment.ts"]` → each valid (`src/environment.ts` is not `.env*`).
  - `project` in `["proj", "/", "/Users/u/../x", "/Users/u/./x", "C:\\x", "/Users/u/x\u0000"]` → `null`.
  - time: `now + 120_000` → valid; `now + 120_001` → `null`; `now - 14 * 86_400_000` → `null`; `now - 14 * 86_400_000 + 1` → valid; `1.5`, `"123"` → `null`.
  - `language: "TypeScript"` → kept as `"typescript"`; `language: "type script"` → `null`; `branch: "feature/x-1"` kept; `branch: "a b"` → beat kept with `branch: null`; `branch: null` → kept; `editor: "Cursor!"` → `null`; `isWrite: "true"` → `null`.
  - `validateBeats({ battements: [ok, { ...ok, content: "x" }, ok] }, now)` → `{ beats: [ok, ok], refused: 1 }`; `validateBeats({ battements: [] }, now)`, `validateBeats({ battements: Array(51).fill(ok) }, now)`, `validateBeats([ok], now)`, `validateBeats(null, now)` → `null`.
  - `validateDependencies({ project: "/Users/u/proj", actif: true, noms: ["React", "@types/node", "github.com/gin-gonic/gin", "../x", "a b", "react"] })` → `{ project: "/Users/u/proj", actif: true, noms: ["@types/node", "github.com/gin-gonic/gin", "react"] }`; `{ …, actif: false, noms: ["react"] }` → `noms: []`; an extra key → `null`; 301 names → `null`.
  - `SENSITIVE_PATH` agrees with `brain/policy.ts` on its protected paths: `[".git/HEAD", ".claude/x", ".husky/pre-commit", ".mcp.json", ".env", ".env.production"]` → all `isSensitivePath` true.
- [ ] **Step 2:** `cd app && npx vitest run core/tests/beats.test.ts` → FAIL (modules missing).
- [ ] **Step 3:** Implement `beatRules.ts` and `beats.ts` per the interfaces. Build the result object key by key (never spread the raw object), and read the raw object with `Object.hasOwn` so a `__proto__` key is only ever an extra key.
- [ ] **Step 4:** Run the test → PASS; `npm run typecheck` → clean.
- [ ] **Step 5: Commit**
```bash
git add app/core/beatRules.ts app/core/beats.ts app/core/tests/beats.test.ts
git commit -m "feat(battements): shared path rules and validation of heartbeats (untrusted input)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Temps de travail (agrégation pure)

**Exécutant :** Codex (pure aggregation and its tests).

**Files:**
- Create: `app/core/workTime.ts`
- Test: `app/core/tests/workTime.test.ts`

**Interfaces:**
- Consumes: `Beat` (Task 1); `dayKey` from `app/core/journal.ts`; `trancheOf` from `app/core/emergent.ts`; `Tranche` from `app/core/skillTypes.ts`.
- Produces:
  - `GAP_MS = 15 * 60_000`
  - `interface KeptTotals { total: number; langages: Record<string, number>; projets: Record<string, number> }` (seconds)
  - `interface DayTotals extends KeptTotals { dossiers: Record<string, Record<string, number>>; tranches: Record<Tranche, number> }` (`dossiers[project][dir]`, `dir` = folder of `file`, `"."` at the root)
  - `creditTotals(beats: Beat[]): Record<string, DayTotals>` (input in any order; sorted inside by `time`)
  - `keep(t: DayTotals): KeptTotals`
  - `sumTotals(days: KeptTotals[]): KeptTotals`
  - `interface TimeSummary { total: number; semaine: number; langages: Record<string, { total: number; semaine: number }> }`
  - `timeSummary(anciens: Record<string, KeptTotals>, beats: Beat[], now: Date): TimeSummary` — `semaine` = the last 7 local days including today.
  - `dayRange(from: string, to: string, days: Record<string, KeptTotals>): KeptTotals` (inclusive day keys).

Use `Object.create(null)`-free plain objects built with `Object.fromEntries`/assignment on keys that were validated (Task 1 regexes); a language or project key `__proto__` cannot pass `LANGUAGE_ID`/`safeProject`, but still write through a helper `addTo(rec, key, s)` that uses `Object.hasOwn` before reading.

- [ ] **Step 1: Write the failing tests** — beats built by `b(minute, over?)` = `{ time: T0 + minute * 60_000, project: "/p", file: "src/a.ts", language: "typescript", branch: null, isWrite: false, editor: "vscode", ...over }`, `T0 = new Date(2026, 8, 29, 10, 0).getTime()` (local time, `TZ=Europe/Paris` from `vitest.config.ts`), day `"2026-09-29"`:
  - `[b(0), b(5), b(10)]` → day total 600, `langages.typescript` 600, `projets["/p"]` 600, `dossiers["/p"]["src"]` 600, `tranches.matin` 600.
  - `[b(0), b(5), b(25)]` → 300 (a 20 min gap is not work).
  - « exactly 15 minutes is a pause »: `[b(0), b(15)]` → 0 (no day entry or total 0); `[b(0), b(14.99)]` → 899 (seconds, `Math.round`).
  - a single beat → no time.
  - credit goes to the earlier beat: `[b(0, { language: "python", file: "x.py" }), b(10)]` → `langages.python` 600, `typescript` absent; `dossiers["/p"]["."]` 600.
  - two projects interleaved `[b(0), b(3, { project: "/q" }), b(6)]` → `projets["/p"]` 180, `["/q"]` 180.
  - « out-of-order beats give the same totals »: shuffled `[b(10), b(0), b(5)]` equals the sorted result.
  - midnight: beats at 23:55 and 00:05 (local) → 600 s on the earlier day, none on the next.
  - slots: a gap starting at 04:59 goes to `nuit`, at 05:00 to `matin`, 12:00 `apresmidi`, 18:00 `soir`.
  - `timeSummary(anciens, beats, now)` with `anciens = { "2026-09-01": { total: 3600, langages: { typescript: 3600 }, projets: { "/p": 3600 } } }`, beats `[b(0), b(10)]`, `now = T0 + 3_600_000` → `{ total: 4200, semaine: 600, langages: { typescript: { total: 4200, semaine: 600 } } }`; a beat day 8 days before `now` counts in `total`, not in `semaine`.
  - `keep(t)` drops `dossiers` and `tranches`.
- [ ] **Step 2:** `cd app && npx vitest run core/tests/workTime.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `npm run typecheck`.
- [ ] **Step 5: Commit**
```bash
git add app/core/workTime.ts app/core/tests/workTime.test.ts
git commit -m "feat(battements): working time — gaps under 15 min, totals per day, language, project, folder, slot

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Données de travail et leur fichier

**Exécutant :** Codex (pure data operations and the store boilerplate, following `suggestionsStore.ts`); Opus reviews the coerce.

**Files:**
- Create: `app/core/work.ts`
- Create: `app/core/workStore.ts`
- Modify: `app/core/tests/stores-readonly.test.ts` (one more row)
- Test: `app/core/tests/work.test.ts`, `app/core/tests/workStore.test.ts`

**Interfaces:**
- Consumes: `Beat`, `validateBeat`, `Dependencies` (Task 1); `THROTTLE_MS`, `WRITE_THROTTLE_MS`, `RETENTION_DAYS`, `safeProject`, `DEP_NAME` (Task 1); `creditTotals`, `keep`, `KeptTotals` (Task 2); `dayKey`.
- Produces:
  - `work.ts`: `interface WorkData { version: 1; battements: Beat[]; anciens: Record<string, KeptTotals>; dependances: Record<string, { noms: string[]; date: string }> }`, `EMPTY_WORK: WorkData`, `MAX_BEATS = 30_000`, `addBeats(d: WorkData, beats: Beat[], now: Date): { data: WorkData; kept: number }` (throttle, sort, then `prune`), `prune(d: WorkData, now: Date): WorkData` (freeze days before `dayKey(now − 14 days)` into `anciens` by adding to an existing day, drop their raw beats, then cap at `MAX_BEATS` freezing what it drops), `setDependencies(d: WorkData, dep: Dependencies, now: Date): WorkData` (`actif: false` or empty `noms` deletes the project's entry).
  - `workStore.ts`: `loadWork(path: string, now?: Date): { data: WorkData; warning: string | null }`, `saveWork(path: string, d: WorkData): void` — same shape and messages as `loadSuggestions` / `saveSuggestions` (« Temps de travail illisible, mis de côté dans … » / « … impossible de le mettre de côté (dossier en lecture seule) : travail.json est laissé tel quel. »).
  - Coerce: `version === 1`; each beat through `validateBeat(raw, now.getTime())` (so an old or hand-added unsafe beat is dropped); `anciens` keys `^\d{4}-\d{2}-\d{2}$` with finite non-negative numbers only, language keys by `LANGUAGE_ID`, project keys by `safeProject`; `dependances` keys by `safeProject`, names by `DEP_NAME`; own properties only.

- [ ] **Step 1: Write the failing tests**
  - `work.test.ts` (same `b()` helper and `T0` as Task 2, `now = new Date(T0 + 3_600_000)`):
    - « throttle »: `addBeats(EMPTY_WORK, [b(0), b(1), b(2.5)], now)` → kept 2 (b(1) is within 120 s of b(0)); a write `b(1, { isWrite: true })` after `b(0)` → kept; two writes 5 s apart → the second dropped; same minute, other file → kept.
    - « a resent batch changes nothing »: `addBeats(addBeats(E, batch).data, batch)` → `kept: 0`, same `battements`.
    - beats come out sorted by `time`.
    - « retention »: a work with beats 16 and 15 days old and one today, `prune(d, now)` → raw keeps only today; `anciens` holds the two old days with the totals `creditTotals` gave them (only `total`, `langages`, `projets`); a second `prune` changes nothing; an `anciens` day that already exists is added to, not replaced.
    - « cap »: 30 005 beats one minute apart (generated) → 30 000 raw kept, the dropped ones' time is in `anciens`.
    - `setDependencies(EMPTY_WORK, { project: "/p", actif: true, noms: ["react"] }, now)` → `dependances["/p"] = { noms: ["react"], date: now.toISOString() }`; then `actif: false` → entry removed.
  - `workStore.test.ts`: round trip save → load equals; missing file → `EMPTY_WORK`, no warning; `"{abîmé"` → put aside with the warning; a file with a beat `{ file: ".env" … }`, a beat with `content`, a beat with `time: "x"`, `anciens: { "__proto__": {…}, "2026-09-01": { total: "x" } }`, `dependances: { "relatif": {…} }` → only the valid entries survive, no warning, `Object.getPrototypeOf(data.anciens) === Object.prototype`.
  - `stores-readonly.test.ts`: add `["travail.json", loadWork]` to the table.
- [ ] **Step 2:** `cd app && npx vitest run core/tests/work.test.ts core/tests/workStore.test.ts core/tests/stores-readonly.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `npm run typecheck`.
- [ ] **Step 5: Commit**
```bash
git add app/core/work.ts app/core/workStore.ts app/core/tests/work.test.ts app/core/tests/workStore.test.ts app/core/tests/stores-readonly.test.ts
git commit -m "feat(battements): data/travail.json — throttle, 14-day raw retention, kept totals, dependency names

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Serveur local et jeton

**Exécutant :** Opus (token, server, what the Sage accepts).

**Files:**
- Create: `app/electron/beatServer.ts`
- Test: `app/electron/tests/beatServer.test.ts`

**Interfaces:**
- Consumes: `validateBeats`, `validateDependencies`, `Beat`, `Dependencies` (Task 1).
- Produces:
  - `TOKEN_PATH = join(homedir(), "Library", "Application Support", "Grand Sage", "battements.json")`
  - `interface TokenFile { version: 1; port: number; jeton: string }`
  - `readOrCreateToken(file: string): string` — reuses a valid `jeton` (`/^[0-9a-f]{64}$/`) when the file exists **and** its mode is `0600`; otherwise a fresh `randomBytes(32).toString("hex")`. Creates the folder with mode `0700` (and `chmod 0700` if it had to create it).
  - `writeTokenFile(file: string, t: TokenFile): void` — write to `<file>.tmp` with `{ mode: 0o600 }`, `chmodSync(tmp, 0o600)`, rename.
  - `interface BeatServerOptions { tokenFile: string; now(): number; onBeats(beats: Beat[]): void; onDependencies(d: Dependencies): void; maxPerMinute?: number /* 1200 */ }`
  - `startBeatServer(o: BeatServerOptions): Promise<{ port: number; address(): string; close(): Promise<void> }>` — `createServer`, `listen(0, "127.0.0.1")`, then `writeTokenFile` with the real port. `server.headersTimeout = 5_000`, `server.requestTimeout = 5_000`, `server.maxHeadersCount = 30`.

Request checks, in this order (each answer has no body except 200):

| Check | Answer |
|---|---|
| path not `/battement` nor `/dependances` | 404 |
| method not `POST` | 405 |
| `Host` ≠ `127.0.0.1:<port>`, or any `Origin` header, or `Sec-Fetch-Site` present | 403 |
| `Authorization` ≠ `Bearer <jeton>` (compared with `timingSafeEqual` on equal-length buffers; a wrong length is a mismatch) | 401 |
| `Content-Type` not `application/json` (parameters allowed) | 415 |
| `Content-Length` > limit, or more bytes read than the limit (stop reading, destroy) — 64 KiB for `/battement`, 32 KiB for `/dependances` | 413 |
| more than `maxPerMinute` beats accepted in the last 60 s | 429 |
| JSON unreadable, or `validateBeats` / `validateDependencies` → `null` | 400 |
| otherwise | 200 `{"recus":n,"refuses":m}` (dependencies: `{"recus":1,"refuses":0}`) |

No CORS header is ever sent; `OPTIONS` gets 405. `onBeats` / `onDependencies` errors are caught (the answer is still 200: the data was valid) and never crash the server.

- [ ] **Step 1: Write the failing tests** — a temp dir per test; `post(path, body, headers)` helper with `fetch("http://127.0.0.1:" + port + path, …)`; `good = { Authorization: "Bearer " + jeton, "Content-Type": "application/json" }` where `jeton` is read back from the token file:
  - « the token file is private »: after `startBeatServer`, `statSync(file).mode & 0o777` is `0o600`, the folder `0o700`; the file holds `{ version: 1, port, jeton }` with a 64-hex token and the listening port.
  - « the token survives a restart, the port may change »: start, close, start again → same `jeton`.
  - « a token file readable by others is replaced »: write a valid file, `chmod 0o644`, start → a new `jeton`, mode `0o600`.
  - « the server listens on 127.0.0.1 only »: the returned handle also exposes `address(): string` (the bound address) → `"127.0.0.1"`.
  - The request table, one `it.each` row per line: 404 (`/autre`), 405 (`GET /battement`, `OPTIONS /battement`), 403 (`Origin: http://evil.test`; `Host: localhost:<port>`; `Host: evil.test`), 401 (no header; `Bearer ` + 64 zeros; `Bearer abc`), 415 (`text/plain`), 413 (a 70 000-byte body), 400 (`{`; `{"battements":[]}`), 200 (`{"battements":[valid]}` → `{recus:1,refuses:0}` and `onBeats` called once with the validated beat); in every non-200 row `onBeats` was **not** called.
  - « a partly bad batch »: `[valid, {…valid, content:"x"}]` → 200 `{recus:1,refuses:1}`.
  - « flood »: `maxPerMinute: 3`, four requests of one beat → the fourth gets 429.
  - `/dependances` valid → `onDependencies` gets the validated object; `actif:false` works; an invalid body → 400.
  - « a failing sink does not kill the server »: `onBeats` throws → 200, and the next request still answers.
- [ ] **Step 2:** `cd app && npx vitest run electron/tests/beatServer.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `npm run typecheck`.
- [ ] **Step 5: Commit**
```bash
git add app/electron/beatServer.ts app/electron/tests/beatServer.test.ts
git commit -m "feat(battements): local server on 127.0.0.1 with a private token file

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Branchement dans l'application et sauvegarde

**Exécutant :** Opus (wiring, fake mode).

**Files:**
- Modify: `app/electron/main.ts` (next to the other stores, ≈ lines 311–345, and the quit handler)
- Modify: `app/electron/tests/backup.test.ts`
- Create: `app/electron/workPort.ts` (the small holder below; testable without Electron)
- Test: `app/electron/tests/workPort.test.ts`

**Interfaces:**
- Consumes: `loadWork`, `saveWork` (Task 3); `addBeats`, `setDependencies`, `WorkData` (Task 3); `startBeatServer`, `TOKEN_PATH` (Task 4).
- Produces (plan 13 builds on these names):
  - `workPort.ts`: `interface WorkPort { data(): WorkData; readonly warning: string | null }` and `class WorkHolder implements WorkPort` with `constructor(file: string, opts?: { saveDelayMs?: number /* 30_000 */; now?: () => number; onChanged?: () => void })`, `beats(b: Beat[]): number` (kept count; schedules a save; calls `onChanged` when `kept > 0`), `dependencies(d: Dependencies): void` (saves soon, calls `onChanged`), `flush(): void` (saves now if dirty; used on quit), `data()`.
  - `main.ts`: `const workFile = FAKE ? process.env.SAGE_WORK_FILE ?? join(tmpdir(), "sage-fake-travail.json") : join(ROOT, "data", "travail.json")`; `const beatTokenFile = FAKE ? process.env.SAGE_BEAT_TOKEN_FILE ?? join(tmpdir(), "sage-fake-battements.json") : TOKEN_PATH`; the server starts when `!FAKE || process.env.SAGE_BEATS === "1"`, with `onBeats: (b) => work.beats(b)`, `onDependencies: (d) => work.dependencies(d)`; a start failure is logged (`[battements] serveur impossible : …`) and the Sage runs without it. `work.flush()` and `server.close()` on `before-quit`. A `work.warning` is announced like the others (« 告。作業記録を初期化しました。 » / the warning text).

- [ ] **Step 1: Write the failing tests**
  - `workPort.test.ts` (fake timers): `beats([valid])` → returns 1, file not written yet; after 30 s → written, `loadWork` reads the beat back; `beats` of a duplicate → returns 0, no `onChanged`; `flush()` writes at once; `dependencies({ project, actif: true, noms: ["react"] })` → saved soon and `onChanged` called.
  - `backup.test.ts`: in the existing round-trip test (backup then restore to a local remote), add `data/travail.json` with a small valid work file and expect it among `files` of both results and restored byte for byte. Add « the heartbeat token never travels »: a `battements.json` placed **outside** `dataDir` is not in `files` (documents that the token lives outside `data/`).
- [ ] **Step 2:** `cd app && npx vitest run electron/tests/workPort.test.ts electron/tests/backup.test.ts` → `workPort.test.ts` FAILS (module missing). The backup additions may already pass (the backup takes every `data/*.json`): they pin that behaviour so a later filter cannot drop `travail.json` or pick up the token.
- [ ] **Step 3:** Implement `workPort.ts`; wire `main.ts` as above (no orchestrator change in this plan).
- [ ] **Step 4:** Run the tests → PASS; `npm run typecheck`; `npm run build`.
- [ ] **Step 5: Commit**
```bash
git add app/electron/workPort.ts app/electron/tests/workPort.test.ts app/electron/main.ts app/electron/tests/backup.test.ts
git commit -m "feat(battements): the Sage keeps heartbeats in data/travail.json (fake-mode overrides, encrypted backup)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Extension VS Code — squelette, rythme, consentement, barre d'état

**Exécutant :** Codex (scaffolding and pure modules with tests).

**Files (all under `editors/vscode/`):**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.vscodeignore`, `README.md` (install lines only), `test/vscodeFake.ts`
- Create: `src/throttle.ts`, `src/consent.ts`, `src/status.ts`
- Test: `test/throttle.test.ts`, `test/consent.test.ts`, `test/status.test.ts`

**Interfaces:**
- Consumes: `THROTTLE_MS` from `../../app/core/beatRules.ts` (relative import; esbuild bundles it).
- Produces:
  - `throttle.ts`: `class Throttle { constructor(ms = THROTTLE_MS); shouldSend(key: string, isWrite: boolean, now: number): boolean }` — true when `isWrite`, or the key was never sent, or `now − last ≥ ms`; records `last` when it returns true; keeps at most 2 000 keys (oldest forgotten).
  - `consent.ts`: `type Choice = "oui" | "non"`, `interface Memento { get<T>(key: string): T | undefined; update(key: string, value: unknown): Thenable<void> }`, `class Consent { constructor(store: Memento); choice(folder: string): Choice | undefined; set(folder: string, c: Choice): Promise<void>; paused(): boolean; setPaused(p: boolean): Promise<void>; deps(folder: string): boolean /* false by default */; setDeps(folder: string, on: boolean): Promise<void> }` — keys `grandSage.consent`, `grandSage.pause`, `grandSage.dependances`.
  - `status.ts`: `STATUS_OBSERVE = "◇ Grand Sage · observe"`, `STATUS_PAUSE = "◇ Grand Sage · en pause"`, `statusOf(s: { paused: boolean; choice: Choice | undefined; reachable: boolean }): { text: string; tooltip: string }` — paused → pause text, tooltip « Observation en pause — cliquer pour reprendre »; `choice === "non"` → pause text, « Observation refusée pour ce projet — cliquer pour redemander »; `choice === undefined` → pause text, « Projet pas encore autorisé »; otherwise observe text, tooltip « Grand Sage observe ce projet — cliquer pour mettre en pause » plus « (Grand Sage injoignable) » when `!reachable`.
  - `package.json` (binding fields):
```json
{
  "name": "grand-sage-battements", "displayName": "Grand Sage — battements", "publisher": "grand-sage", "version": "0.1.0",
  "private": true, "license": "UNLICENSED", "engines": { "vscode": "^1.90.0" }, "main": "dist/extension.js",
  "activationEvents": ["onStartupFinished"],
  "contributes": { "commands": [
    { "command": "grandSage.togglePause", "title": "Grand Sage : pause / reprise de l'observation" },
    { "command": "grandSage.consent", "title": "Grand Sage : autoriser ou refuser l'observation de ce projet" },
    { "command": "grandSage.dependencies", "title": "Grand Sage : lecture des dépendances de ce projet (activer / désactiver)" } ] },
  "scripts": { "build": "esbuild src/extension.ts --bundle --platform=node --format=cjs --external:vscode --outfile=dist/extension.js",
    "test": "vitest run", "typecheck": "tsc --noEmit", "package": "npm run build && vsce package --no-dependencies" }
}
```
    devDependencies: `@types/vscode` `^1.90.0`, `@types/node`, `typescript`, `esbuild`, `vitest`, `@vscode/vsce` (same major versions as `app/` where shared). No runtime dependency.
  - `vitest.config.ts`: `resolve.alias: { vscode: <abs path of test/vscodeFake.ts> }`. `test/vscodeFake.ts` exports the few names the code uses (`window`, `workspace`, `StatusBarAlignment`, `Uri`, `commands`) as spies; tests set their behaviour.
  - `tsconfig.json`: strict, `module`/`moduleResolution` `NodeNext`, `noEmit`, `include: ["src", "test", "../../app/core/beatRules.ts", "../../app/core/learning.ts"]`.
  - `README.md`: `npm install && npm run package`, then `code --install-extension grand-sage-battements-0.1.0.vsix` (Cursor: `cursor --install-extension …`; VSCodium: `codium --install-extension …`).

- [ ] **Step 1: Write the failing tests**
  - Throttle: `shouldSend("a", false, 0)` true; `("a", false, 119_999)` false; `("a", false, 120_000)` true; `("a", true, 120_001)` true (a save is a change); `("b", false, 1)` true (other file); after 2 001 distinct keys the first is forgotten (`shouldSend(k0, false, 2)` true).
  - Consent (with an in-memory Memento): unknown folder → `undefined`; `set("/p", "non")` then a new `Consent` over the same store → `"non"`; `paused()` false by default, `setPaused(true)` persists; `deps("/p")` false by default, `setDeps("/p", true)` → true, other folders stay false.
  - Status: the four cases above, exact strings.
- [ ] **Step 2:** `cd editors/vscode && npm install && npx vitest run` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx vitest run` → PASS; `npm run typecheck` → clean.
- [ ] **Step 5: Commit** (`package-lock.json` included; `node_modules/` and `dist/` and `*.vsix` ignored by a local `editors/vscode/.gitignore`, never the root one)
```bash
git add editors/vscode/package.json editors/vscode/package-lock.json editors/vscode/tsconfig.json editors/vscode/vitest.config.ts editors/vscode/.vscodeignore editors/vscode/.gitignore editors/vscode/README.md editors/vscode/test/vscodeFake.ts editors/vscode/src/throttle.ts editors/vscode/src/consent.ts editors/vscode/src/status.ts editors/vscode/test/throttle.test.ts editors/vscode/test/consent.test.ts editors/vscode/test/status.test.ts
git commit -m "feat(extension): VS Code extension skeleton — 2-minute throttle, per-project consent, status bar

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Extension — lecture des dépendances (noms seulement)

**Exécutant :** Codex (isolated parsers).

**Files:**
- Create: `editors/vscode/src/deps.ts`
- Test: `editors/vscode/test/deps.test.ts`

**Interfaces:**
- Consumes: `DEP_NAME` (Task 1).
- Produces: `DEP_FILES = ["package.json", "pyproject.toml", "requirements.txt", "Cargo.toml", "go.mod"] as const`, `parseDeps(fileName: (typeof DEP_FILES)[number], text: string): string[]` — names only, lower-cased, filtered by `DEP_NAME`, deduplicated, sorted, at most 300; never throws (bad input → `[]`). `mergeDeps(lists: string[][]): string[]` (union, sorted, ≤ 300).
  - `package.json`: keys of `dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies` (never versions, scripts, or any other field).
  - `pyproject.toml`: names from `[project] dependencies = [ "fastapi>=0.1", … ]` (the part before any of `<>=!~[; (` and spaces) and keys of `[tool.poetry.dependencies]` / `[tool.poetry.group.*.dependencies]` except `python`. Line-based reading; no TOML library.
  - `requirements.txt`: one name per line before a version / extra / marker; skip comments, blank lines, `-r`, `-e`, `--…` options, URLs.
  - `Cargo.toml`: keys of `[dependencies]`, `[dev-dependencies]`, `[build-dependencies]` (including `name = { version = … }` lines).
  - `go.mod`: module paths in `require ( … )` blocks and single `require x v1` lines.

- [ ] **Step 1: Write the failing tests** — one fixture string per format, e.g. `package.json` `{"name":"x","scripts":{"t":"rm -rf /"},"dependencies":{"React":"^19"},"devDependencies":{"@types/node":"^26","vitest":"4"}}` → `["@types/node","react","vitest"]` (no `rm`, no versions, no `x`); `requirements.txt` `"# c\nDjango==5.1\n-r base.txt\nrequests[socks]>=2 ; python_version>'3'\nhttps://x/y.whl\n"` → `["django","requests"]`; `pyproject.toml` with both `[project] dependencies` and poetry sections → names without `python`; `Cargo.toml` with `tokio = { version = "1", features = ["full"] }` and `serde = "1"` → `["serde","tokio"]`; `go.mod` with a `require (` block → `["github.com/gin-gonic/gin","golang.org/x/net"]`; `"{abîmé"` as `package.json` → `[]`; a name `"../../etc"` or `"a b"` → dropped; 400 dependencies → 300.
- [ ] **Step 2:** `cd editors/vscode && npx vitest run test/deps.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `npm run typecheck`.
- [ ] **Step 5: Commit**
```bash
git add editors/vscode/src/deps.ts editors/vscode/test/deps.test.ts
git commit -m "feat(extension): dependency names from package.json, pyproject, requirements, Cargo, go.mod (names only)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Extension — battement, fichiers ignorés, envoi, branchement

**Exécutant :** Opus (what leaves the editor: consent, filters, token, never content).

**Files:**
- Create: `editors/vscode/src/beat.ts`, `editors/vscode/src/git.ts`, `editors/vscode/src/client.ts`, `editors/vscode/src/extension.ts`
- Test: `editors/vscode/test/beat.test.ts`, `editors/vscode/test/client.test.ts`, `editors/vscode/test/extension.test.ts`

**Interfaces:**
- Consumes: `Throttle`, `Consent`, `statusOf`, `STATUS_*` (Task 6); `parseDeps`, `mergeDeps`, `DEP_FILES` (Task 7); `safeRelPath`, `safeProject`, `LANGUAGE_ID`, `BRANCH` (Task 1); `Beat` type (import type from `../../app/core/beats.ts`).
- Produces:
  - `beat.ts`: `interface DocInfo { scheme: string; fsPath: string; languageId: string }`, `makeBeat(doc: DocInfo, folder: string | undefined, o: { now: number; isWrite: boolean; branch: string | null; editor: string }): Beat | null` — `null` unless `scheme === "file"`, `folder` given, `safeProject(folder)`, the file inside the folder (`path.relative` without `..` and not absolute), `safeRelPath(rel)`, `LANGUAGE_ID` matches. Returns an object with exactly the 7 keys. `editorName(appName: string): string` → `"cursor"` when the name contains Cursor, `"vscodium"` for VSCodium, else `"vscode"`.
  - `git.ts`: `type Exec = (cmd: string, args: string[], cwd: string) => Promise<{ code: number; out: string }>`, `class Git { constructor(exec: Exec, now: () => number); ignored(folder: string, rel: string): Promise<boolean> /* git check-ignore -q -- rel; exit 0 → true; cached 5 min */; branch(folder: string): Promise<string | null> /* rev-parse --abbrev-ref HEAD, BRANCH rule, cached 60 s */ }`. Default `Exec` uses `execFile` (never a shell), 2 s timeout.
  - `client.ts`: `interface ClientDeps { readToken(): Promise<{ port: number; jeton: string } | null>; post(url: string, token: string, body: string): Promise<number> /* status; throws when unreachable */ }`, `class BeatClient { constructor(d: ClientDeps); push(b: Beat): void /* queue ≤ 500, oldest dropped */; flush(): Promise<boolean> /* batches of 50 to /battement; true = reachable */; sendDeps(project: string, actif: boolean, noms: string[]): Promise<boolean>; get size(): number }`. A 2xx or 400 answer removes the batch (400 = invalid, never resent); 401/403/5xx/unreachable keep it. Default deps: `readToken` reads `~/Library/Application Support/Grand Sage/battements.json` (tolerant: bad file → `null`); `post` uses global `fetch` with `AbortSignal.timeout(3000)`, headers `Authorization: Bearer …`, `Content-Type: application/json`, **no** `Origin`.
  - `extension.ts`: `activate(context)` wires: `onDidOpenTextDocument`, `onDidChangeTextDocument` (only `e.document` is read — never `e.contentChanges`), `onDidSaveTextDocument` (`isWrite: true`), `onDidChangeActiveTextEditor` → `observe(doc, isWrite)`; `observe`: paused → nothing; folder of the doc; consent `undefined` → ask once per session per folder (`showInformationMessage("Autoriser Grand Sage à observer ce projet ?", "Oui", "Non")`, remembered only on an answer); `"non"` → nothing; `git.ignored` → nothing; `throttle.shouldSend(project + "\n" + rel, isWrite, now)`; then `client.push(makeBeat(…))`. Flush every 30 s and at 10 queued. Status bar item (left, priority 100) with `command: "grandSage.togglePause"` (or `grandSage.consent` when the project is refused), updated on editor change and after each flush. Dependencies: when `consent.deps(folder)` and a root-level file of `DEP_FILES` is saved or the option is switched on → read the root dep files via `workspace.fs.readFile`, `mergeDeps(parseDeps…)`, `client.sendDeps(folder, true, names)` at most once per 10 min per folder (a switch always sends); switched off → `sendDeps(folder, false, [])`. `deactivate()` flushes.

- [ ] **Step 1: Write the failing tests**
  - `beat.test.ts`: `makeBeat({ scheme: "file", fsPath: "/p/src/a.ts", languageId: "typescript" }, "/p", o)` → exactly `{ time, project: "/p", file: "src/a.ts", language: "typescript", branch, isWrite, editor }` (`Object.keys` sorted equals `BEAT_KEYS` sorted); `scheme: "untitled"` → null; folder undefined → null; file `/q/x.ts` for folder `/p` → null; `/p/.env.local`, `/p/keys/id_rsa`, `/p/certs/a.pem`, `/p/.git/config` → null; `editorName("Cursor")` → `"cursor"`, `("VSCodium")` → `"vscodium"`, `("Visual Studio Code")` → `"vscode"`.
  - `git.test` inside `beat.test.ts` or its own file: exec returns code 0 → `ignored` true, code 1 → false, code 128 (not a repo) → false; the second call within 5 min does not exec again; `branch` `"main\n"` → `"main"`, `"a b"` → `null`; exec args are exactly `["check-ignore", "-q", "--", rel]` (no shell string).
  - `client.test.ts`: « Sage offline »: `post` throws → `flush()` false, queue kept; 600 pushes → `size` 500 and the oldest are gone; `readToken` null → false without calling `post`; « restarted on another port »: first flush reads port 1, second reads port 2 → the URL follows; 120 queued → three posts of 50/50/20; a 400 answer drops the batch; a 401 keeps it; the body is `JSON.stringify({ battements })` and contains only the 7 keys per beat; `sendDeps` body is `{ project, actif, noms }`.
  - `extension.test.ts` (with `test/vscodeFake.ts`): « nothing before consent »: a document opened in `/p` with the dialog answering `"Non"` → no push, choice `"non"` stored; answering `"Oui"` → one push; dismissed (`undefined`) → no push, not stored, not asked again this session; « pause »: after `grandSage.togglePause` nothing is pushed and the status text is `STATUS_PAUSE`; « no content ever sent »: a change event whose `document.getText()` returns `"SECRET_CONTENT"` and whose `contentChanges[0].text` is `"sk-ant-…"` → the posted body contains neither string, and `getText` was never called; a git-ignored file → no push; a second change on the same file 30 s later → no second push; dependency option off by default → a saved `package.json` sends nothing to `/dependances`; switched on → one `sendDeps(folder, true, names)`.
- [ ] **Step 2:** `cd editors/vscode && npx vitest run` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx vitest run` → PASS; `npm run typecheck`; `npm run build` produces `dist/extension.js`; `grep -c "getText(" dist/extension.js` → `0` (the text of a document is never read).
- [ ] **Step 5: Commit**
```bash
git add editors/vscode/src/beat.ts editors/vscode/src/git.ts editors/vscode/src/client.ts editors/vscode/src/extension.ts editors/vscode/test/beat.test.ts editors/vscode/test/client.test.ts editors/vscode/test/extension.test.ts
git commit -m "feat(extension): heartbeats with consent, pause, git-ignore and sensitive-file filters; never file content

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Bout en bout — un battement arrive dans data/travail.json

**Exécutant :** Codex (e2e test), Opus reviews.

**Files:**
- Create: `app/e2e/battements.test.ts`

**Interfaces:**
- Consumes: fake-mode env of Task 5 (`SAGE_BEATS=1`, `SAGE_BEAT_TOKEN_FILE`, `SAGE_WORK_FILE`); the `resources` helper of `app/e2e/resources.ts` (same launch shape as `app/e2e/competences.test.ts`).
- Produces: nothing for later tasks.

- [ ] **Step 1: Write the test** — `describe.skipIf(!process.env.RUN_E2E)("battements (fake mode)")`:
  - launch with `SAGE_FAKE=1`, `SAGE_BEATS=1`, `SAGE_BEAT_TOKEN_FILE=<tmp>/battements.json`, `SAGE_WORK_FILE=<tmp>/travail.json` and the usual `SAGE_*` files; wait until the token file exists (poll ≤ 10 s); its mode is `0o600`.
  - `POST /battement` without token → 401; with the token and two valid beats 5 min apart (`project: "/tmp/sage-e2e-projet"`, `file: "src/a.ts"`, `language: "typescript"`) plus one beat with `file: ".env"` → 200 `{ recus: 2, refuses: 1 }`.
  - close the app (the quit flushes) → `travail.json` holds exactly the two beats, no `.env`.
- [ ] **Step 2:** `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/battements.test.ts` → FAIL before Task 5 is wired, PASS after (run it alone: the e2e tests run one at a time).
- [ ] **Step 3:** (no production code: fix only what the test reveals, in the owning task's files, reviewed by Opus.)
- [ ] **Step 4:** `RUN_E2E=1 npx vitest run e2e/battements.test.ts` → PASS; `npm test` (unit) → all green.
- [ ] **Step 5: Commit**
```bash
git add app/e2e/battements.test.ts
git commit -m "test(battements): end to end — token required, sensitive file refused, heartbeats saved

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Then from the repo root: `graphify update .`

---

## Self-review

1. **Spec coverage (§5 bis, §10):** heartbeat shape and « jamais le contenu » → Tasks 1, 8; 2-min throttle → Tasks 6, 3 (server side); `POST /battement` + local token user-only → Task 4; common protocol / VS Code first, Cursor & VSCodium → Tasks 6, 8 (`editorName`, install lines); per-project consent → Tasks 6, 8; status bar « observe / en pause », click pauses → Tasks 6, 8; git-ignored, `.env*`, keys, sensitive files, secret filter → Tasks 1, 8; local `data/`, encrypted backup → Tasks 3, 5; 14-day raw retention + kept totals → Tasks 2, 3; dependency files, option per project off by default, names only → Tasks 1, 7, 8, 3; working time < 15 min, totals per day / language / project / folder / slot → Task 2. §10 tests: « jeton obligatoire » (T4, T9), « projet non autorisé ignoré » (T8), « fichiers sensibles jamais envoyés » (T1, T8, T9), « 1 battement / 2 min / fichier » (T6, T3), « regroupement 15 min » (T2), « rétention 14 jours » (T3), « dépendances seulement si l'option est activée (noms seulement) » (T7, T8), « extension : consentement, pause, aucun contenu envoyé » (T8). Language levels, frameworks, points, emergent signals, Croissance → plan 13.
2. **Placeholders:** none; every test case has inputs and expected outputs; binding values are given.
3. **Type consistency:** `Beat`, `validateBeat(s)`, `Dependencies`, `WorkData`, `addBeats`, `setDependencies`, `KeptTotals`, `DayTotals`, `timeSummary`, `WorkPort`/`WorkHolder`, `startBeatServer`, `TOKEN_PATH` are used with the same names and signatures in every task and in plan 13.
4. **Review Focus:** each of the five lines has its test in the owning task (T1, T4, T3/T2, T8, T3).

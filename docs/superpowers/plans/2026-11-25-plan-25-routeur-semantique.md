# Plan 25: semantic router for simple requests (local AI, step 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> Each task reads alone. Tests first: red, then green. Status: proposed, waiting for the owner's review.

**Goal:** Build the spec's step 2, « Routeur sémantique pour les demandes simples, indépendant du fournisseur »: one decision in front of every request the user says or types, which gives an **intent** and a **difficulty** and sends a simple request to the local AI, and every other request to the main provider (Claude or Codex), with no false « simple » on a blocking set of code and modification requests and no decision longer than 200 ms.

**Architecture:**
- **What step 2 ships (choix du rédacteur).** The router, its versioned example set, its deterministic guard, its embedder contract, its blocking acceptance test and its hook in the orchestrator. **It is not active in the installed app:** there is no embeddings model and no local AI until step 3, so production `main.ts` attaches no route and every request goes to the main provider exactly as today (spec: « tant qu'il manque, tout va au fournisseur principal »). The whole path runs in tests with deterministic embedders, and end to end in fake mode (`SAGE_FAKE=1 SAGE_ROUTER_FAKE=1`) with a fake local answer. Step 3 plugs the real embedder and the local runner into the same interfaces.
- **Four checks in a fixed order, cheapest first** (`brain/router.ts`): (1) length and characters (`ROUTE_MAX_CHARS = 160`); (2) the **guard** (`brain/routeGuard.ts`), a deny-list of words and shapes that mean « may change code, files or the system, or needs reasoning » → main; (3) the **anchors** (`brain/routeIntents.ts`), one word list per simple intent: a request is simple for an intent only if it contains one of its words → otherwise main; (4) the **embedder**: the request is compared with every example (`brain/routeExamples.ts`, the mean of the `topK` best cosines per class), and goes to the local AI only above a threshold **and** ahead of every other class by a margin, within `ROUTE_BUDGET_MS = 200`. Any doubt, error, timeout or invalid vector → main.
- **The zero-false-« simple » guarantee does not rest on the model (choix du rédacteur).** The blocking acceptance test runs the router with a deterministic hash embedder **and** with adversarial embedders that make each simple intent win with a perfect score: no acceptance request may reach the local AI under any of them. So the guard alone must catch every code or modification request of the set; the model only chooses among requests the guard and the anchors let through. Step 3 adds the real model to the same test matrix.
- **The router is provider-independent.** `routeGate` (`brain/routeGate.ts`) consults the router the same way whatever the main provider; it returns `null` (no routing) in « IA locale seule » mode (everything goes to the local AI anyway), when `brain.localSimple` is `false`, when the router is not ready (no model) or when the local AI cannot answer.
- **One hook in the orchestrator** (`core/orchestrator.ts`, case `startTask`): only a request the user just said or typed, after shortcuts, mode words, routines, rituals and learning phrases (they stay before the router, deterministic), and never one that continues a conversation. A local decision starts the task with `provider: "local"` and the intent; the local runner emits the existing `BrainEvent` flow (step 3). The brain and the interface do not change.
- Pure logic in `app/brain/`; the hook in `app/core/orchestrator.ts`; fake-mode wiring in `app/electron/fake.ts` and `app/electron/main.ts`.

**Tech Stack:** TypeScript, Electron 44, vitest, playwright e2e through `app/e2e/resources.ts`. **No new dependency** (the real embedder and its engine come with step 3).

**Spec:** `docs/superpowers/specs/2026-11-01-ia-locale-et-routage-design.md` (French, binding): §5 routing, §7 « Modèle sémantique du routeur », §8 step 2, §9 open points, §10 points 1, 2, 4, 7, 8, 9, §11. Executors read it and plan 19 (`docs/superpowers/plans/2026-11-01-plan-19-fournisseur-au-choix.md`) first.

**Consumed from plan 19 and the code:** `ProviderId`, `loadBrainSettingsSafely` (`brain/provider.ts`; `pickRunner` stays unchanged: its local slot is step 3); `BrainSettings`, `DEFAULTS`, `loadBrainSettings` (`brain/settings.ts`); `isSafeBash` (`brain/policy.ts`); `BrainEvent`, `TaskOutcome` (`brain/events.ts`); `BrainPort` (`provider()`, `run()`), `RunExtra`, `CONVERSATION_MS`, `Orchestrator` (`core/orchestrator.ts`); `norm` (`core/quick.ts`); `typedHeard` (`core/typed.ts`); `Language`, `t` (`core/i18n.ts`); `setup`, `finishTask`, `endSpeech`, `tick` (`core/tests/orchestratorHarness.ts`); `fakeBrain` (`electron/fake.ts`); `devFakeRun` (`electron/coachWiring.ts`); `fakeEnv`, `it`, `Resources` (`e2e/resources.ts`).

## Global Constraints

Spec, verbatim:
- « Tout nouveau code suit les règles du projet : textes en français et en anglais (parité testée), TDD, aucun chemin ni contenu dans les journaux, données chiffrées au repos quand elles sont personnelles. » (§3)
- « Les règles existantes de confirmation et de zones protégées (`protectedRoots`, `privateFiles`, politique du cerveau) restent la source unique de vérité. » (§3) This plan does not modify `brain/policy.ts`.
- « Complexe (coder, corriger un bug, design, analyse de projet, tout ce qui modifie du code) → Claude ou Codex, **même si la phrase est courte**. » (§5)
- « Dans le doute, ou sous un seuil de confiance, la demande part au fournisseur principal, jamais à l'IA locale **[R]**. » (§5)
- « Mode « IA locale seule » : tout va à l'IA locale. » (§5)
- « Le routeur n'envoie jamais à l'IA locale une demande qui peut modifier du code d'un projet, sauf en mode « IA locale seule » **[R]**. » (§5)
- « Les raccourcis existants (`quick.ts`) et les mots de commande (mode direct, pause, apprentissage…) restent traités avant le routeur : ils sont déterministes. » (§5)
- « un petit modèle d'embeddings multilingue (français, anglais), exécuté localement, comparant la phrase à des exemples d'intentions, plus un seuil de confiance. Les intentions simples sont des exemples versionnés dans le dépôt. » (§7)
- « Une commande est « simple » si elle passe `isSafeBash()` (`app/brain/policy.ts` : formes connues sans danger, sans métacaractères shell, sans chemin hors du projet). » … « v1 : lecture seule (`ls`, `wc`, `df`, `networksetup`…). » (§10.1)
- « Un fournisseur reçoit une demande et émet le flux d'événements existant (`app/brain/events.ts` : session, mode, tool, denied, confirm, done, failed, stopped). » … « Le cerveau et l'interface ne changent pas. » (§10.4)
- « aucun faux « simple » toléré sur un jeu de demandes de code ou de modification (test d'acceptation bloquant), latence de décision sous 200 ms sur Apple Silicon, jeu d'exemples versionné d'au moins 20 par intention en français et en anglais. Le modèle d'embeddings est téléchargé avec le modèle local (pas embarqué dans l'installeur) ; tant qu'il manque, tout va au fournisseur principal. » (§10.7)
- « Le réglage va dans les réglages applicatifs (non chiffré : ce n'est pas une donnée personnelle). » (§10.8) → `settings.json` → `brain.localSimple`.
- « v1 : macOS Apple Silicon seulement. » (§10.9)
- « Une case « IA locale pour les demandes simples » est cochée par défaut sur Claude et sur Codex **[R]**. » (§4) → `brain.localSimple` defaults to `true`.
- Anti-goal: « Une demande qui devrait aller à Claude est envoyée à l'IA locale et reçoit une mauvaise réponse sans que l'utilisateur le sache. » (§2)

Repo rules:
- UI text only through `t()`, fr **and** en with the same keys; `core/tests/i18n.test.ts` and `core/tests/noFrenchLiterals.test.ts` stay green. The router logs nothing (no `console.*` in its files: a source test pins it).
- **No new dependency.** Ponytail ladder for every choice: YAGNI → reuse the codebase → stdlib → an installed dependency → minimal code.
- Starting values, each in one named constant: `ROUTE_MAX_CHARS = 160`, `ROUTE_EXAMPLES_MIN = 20`, `ROUTE_BUDGET_MS = 200`, `ROUTE_WAIT_MS = 1000`, `ROUTE_DIMS_MAX = 4096`, `PREPARE_BATCH = 32`, `HASH_DIMS = 256`, `HASH_ROUTER_CONFIG = { threshold: 0.9, margin: 0.1, topK: 1, budgetMs: 200 }`, `ADVERSARIAL_CONFIG = { threshold: 0.5, margin: 0.05, topK: 1, budgetMs: 200 }`. The real model's threshold and margin are calibrated in step 3; there is no production default for them.
- E2E only through `app/e2e/resources.ts` (`SAGE_FAKE=1`, `SAGE_E2E_QUIET=1`), hidden windows, never on the user's screen: `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/<file>`. `SAGE_ROUTER_FAKE` is honoured only in an unpackaged fake run (`devFakeRun(FAKE, app.isPackaged)`).
- Full suite green at every task: `cd app && npm test && npm run typecheck`.
- Commits `type(scope): description` (scopes `brain`, `orchestrator`, `electron`), English, imperative, no final period, explicit paths. **Never stage `.gitignore` or the root `settings.json`.**
- Worktree `/Users/naflase/.sage-worktrees/routeur-semantique`, branch `feat/routeur-semantique`; `cd app && npm ci` when `node_modules` is missing (never a link). The worktree has no graphify graph: before changing a symbol used in several places (`BrainPort`, `RunExtra`, `startRun`, `launch`, `loadBrainSettings`, `fakeBrain`, `typedHeard`), list its callers with `grep -rn`. After merge, from the main checkout: `cd app && npm run package`, reinstall, then `graphify update .`.
- Task tags: `[haiku]` mechanical, `[sonnet]` standard, `[opus]` core or security. Each task is reviewed by sonnet; `[opus]` tasks and the final review by opus.

## Review Focus

1. **A code request the guard does not know.** A complaint or wish with no verb of change but with a simple intent's word (« l'heure affichée en haut est fausse », « la date du rapport est en anglais », "the wifi page loads forever"): never local. Pinned by the acceptance set's `piege` cases, which every embedder of the matrix must send to main (T2, T3, T5), and by the final reviewer's own new cases (T10).
2. **Strange typed input.** Only punctuation, an emoji, 161 characters, a bidi mark (`‮`), a pasted stack trace, a file name, two requests chained with « puis »: never local, never a throw. Tests in T3 and T4.
3. **Something happens while the router decides.** Escape or « stop », a suggestion accepted, a routine due, a router that never answers, an answer that comes after the request was dropped: the request is never lost, never run twice, never left « reflexion » forever. Tests in T7.
4. **A broken or slow embedder.** It throws, answers NaN, a zero vector, vectors of another length, or takes 500 ms; the example set fails to embed at start: the router is off or answers main, the app keeps working, nothing is logged. Tests in T4 and T6.
5. **The setting or the provider changes between two requests.** « IA locale seule » chosen, `brain.localSimple: false`, an unreadable `settings.json`: read at each request; « IA locale seule » and `false` never consult the router; a broken file reads as the defaults. Tests in T6.

## File Structure

| File | Responsibility |
|---|---|
| `app/brain/routeIntents.ts` | Intent ids, anchors, the v1 local command rule |
| `app/brain/routeExamples.ts` | The versioned example set (input vocabulary, fr and en) |
| `app/brain/tests/routerAcceptance.ts` | The blocking acceptance set and the near misses (test data) |
| `app/brain/routeGuard.ts` | The deterministic deny-list |
| `app/brain/router.ts` | Embedder contract, router, decision |
| `app/core/typed.ts` | Exports the unsafe character class the router shares |
| `app/brain/hashEmbedder.ts` | Deterministic lexical embedder (tests and fake mode) |
| `app/brain/tests/routerFixture.ts` | Table, controllable and adversarial embedders; the acceptance matrix |
| `app/brain/settings.ts`, `app/brain/routeGate.ts` | `brain.localSimple`; when the router is consulted |
| `app/core/orchestrator.ts`, `app/core/tests/orchestratorHarness.ts` | The hook before a task starts |
| `app/electron/fake.ts`, `app/electron/main.ts`, `app/core/locales/{fr,en}.electron.ts`, `app/e2e/routeur.test.ts` | Fake mode and e2e |
| `app/brain/README.md` | « Routeur » section |

---

## Lot A: what the router knows

### Task 1 [sonnet]: intents, anchors and the versioned example set

**Files:**
- Create: `app/brain/routeIntents.ts`, `app/brain/routeExamples.ts`
- Modify: `app/core/tests/noFrenchLiterals.test.ts` (whole-file exemption for `brain/routeExamples.ts`, next to the `core/catalogue.ts` one, reason « Input vocabulary: example requests the router compares with what the user says; never displayed. »)
- Test: `app/brain/tests/routeExamples.test.ts`

**Interfaces:**
- Consumes: `isSafeBash` (`brain/policy.ts`), `norm` (`core/quick.ts`), `Language` (`core/i18n.ts`).
- Produces:
```ts
// brain/routeIntents.ts
export const SIMPLE_INTENTS = ["heure", "meteo", "wifi", "fichiers", "terminal"] as const;
export type SimpleIntent = (typeof SIMPLE_INTENTS)[number];
export const MAIN_KINDS = ["code", "design", "analyse", "autre"] as const;   // code = code or any modification (files, git, system)
export type MainKind = (typeof MAIN_KINDS)[number];
export type Intent = SimpleIntent | MainKind;
export const isSimpleIntent: (v: unknown) => v is SimpleIntent;
export const ROUTE_MAX_CHARS = 160;
export const ROUTE_EXAMPLES_MIN = 20;
export const COMMAND_INTENTS: ReadonlySet<SimpleIntent>;          // fichiers, terminal
export const ANCHORS: Readonly<Record<SimpleIntent, RegExp>>;     // tested on norm(text)
export function isLocalCommand(command: string): boolean;         // v1: isSafeBash() and runs no project code
// brain/routeExamples.ts
export interface RouteExample { intent: Intent; lang: Language; text: string; command?: string }
export const ROUTE_EXAMPLES: readonly RouteExample[];
```

The five simple intents are **a proposal** (spec §9 open point), built from the user's own examples; the owner confirms them at gate G1:
- `heure`: the current time, today's date or day, here and now. Not opening hours, an event's time, a duration or a reminder (those are `autre`).
- `meteo`: the weather now or in the next days, here or in a named city. Not past weather, not weather shown in an app (code).
- `wifi`: which Wi-Fi networks are around, which one the Mac is on, whether it is online. Read only: joining, forgetting or turning off are guard words.
- `fichiers`: how many files or folders a project folder holds, or their list. `command`: `ls`, `ls -a`, `ls <folder>`.
- `terminal`: read-only state of the project: git status, branch, log, diff, the current folder, a line count, a folder's size, a tool's version or place, a word search. `command` passes `isLocalCommand`.
- Main kinds: `code` (write, fix, change, test, build, git writes, installs; **at least 3 per language with no verb of change**, e.g. complaints, the model's second line checked in T3), `design`, `analyse`, `autre` (everything else, with **at least 3 near misses per simple intent per language**: « à quelle heure ferme la poste », « quel temps faisait-il à Rome en 1900 », « quel est le mot de passe du wifi de l'hôtel », "how big can a folder get on macOS").

Anchors, starting values (extend only with words of the intent; T3 and T5 tests keep them honest):
```ts
heure:    /\b(?:heures?|time|date|jour|day|today|aujourd hui|clock)\b/
meteo:    /\b(?:meteo|weather|temps|pleu\w*|pluie|rain\w*|neig\w*|snow\w*|soleil|sun\w*|temperature|degres|degrees|forecast|previsions?|parapluie|umbrella|vent|wind\w*|chaud|froid|hot|cold|orage|storm\w*)\b/
wifi:     /\b(?:wi ?fi|wlan|ssid|reseaux?|networks?|hotspot|internet|connecte|connected|online|en ligne)\b/
fichiers: /\b(?:fichiers?|files?|dossiers?|folders?|directory|directories|repertoires?)\b/
terminal: /\b(?:git|branch(?:e|es)?|commits?|statut|status|diff|lignes?|lines?|taille|size|espace|space|versions?|chemin|path|cherche|search|find|contenu|content|readme|dossier courant|current (?:folder|directory)|where am i|ou suis je|quel dossier|ou se trouve|where is)\b/
```
`isLocalCommand(c)` = `isSafeBash(c)` and not `/^(?:(?:npm|pnpm|yarn|bun) (?:test|run)\b|pytest\b|python3? -m pytest\b|cargo (?:test|check)\b|go (?:test|vet)\b|make test\b)/` (choix du rédacteur: test runners pass `isSafeBash()` but run project code, so they are not « lecture seule »).

Seed examples (verified against the T3 guard seeds and the anchors above): « quelle heure est-il », « il est quelle heure », « on est quel jour », "what time is it", "what day is it"; « quel temps fait-il », « il va pleuvoir aujourd'hui ? », « faut-il prendre un parapluie », "what's the weather like", "will it rain tomorrow"; « quels réseaux wifi sont disponibles », « à quel wifi je suis connecté », "which wifi networks are around", "am I online"; « combien de fichiers dans ce dossier » (`ls`), « liste les fichiers du dossier docs » (`ls docs`), "how many files are in this folder" (`ls`), "show hidden files" (`ls -a`); « quel est le statut git » (`git status`), « sur quelle branche je suis » (`git branch`), « montre les cinq derniers commits » (`git log --oneline -5`), « combien de lignes dans le readme » (`wc -l README.md`), « quelle est la taille du dossier » (`du -sh .`), "what's the git status" (`git status`), "which branch am I on" (`git branch`), "what version of node do I have" (`node --version`). Avoid in simple examples the words the guard blocks (« installé », a singular « commit », « vide », a file name with its extension).

- [ ] **Step 1: Write the failing tests** in `routeExamples.test.ts`:
  - `every class has at least 20 examples in each language`: for each of `[...SIMPLE_INTENTS, ...MAIN_KINDS]` × `["fr", "en"]`, the count is `>= ROUTE_EXAMPLES_MIN`.
  - `the user's own examples are in the set`: `norm` of « quelle heure est-il », « quel temps fait-il », « quels réseaux wifi sont disponibles », « combien de fichiers dans ce dossier », « quel est le statut git », "what time is it", "what's the weather like", "which wifi networks are around", "how many files are in this folder", "what's the git status" are each the `norm` of one example of the matching intent.
  - `no two examples are the same request`: the `norm` of every text is unique across the whole set.
  - `every example is short`: `text === text.trim()`, no `\n`, `1 <= text.length <= ROUTE_MAX_CHARS`.
  - `every simple example contains its intent's anchor`: `ANCHORS[intent].test(norm(text))`.
  - `command examples name a v1 local command`: intent in `COMMAND_INTENTS` ⇒ `command !== undefined && isLocalCommand(command)`; any other intent ⇒ `command === undefined`.
  - `near misses are in autre`: at least 3 `autre` examples per simple intent per language match that intent's anchor.
  - `isLocalCommand keeps read-only shapes`: `true` for `ls`, `ls -a docs`, `git status`, `git log --oneline -5`, `git branch`, `pwd`, `wc -l README.md`, `du -sh .`, `node --version`, `rg -i todo`; `false` for `npm test`, `npm run build`, `pytest`, `python3 -m pytest`, `cargo test`, `make test`, `git push`, `rm -rf build`, `ls | wc -l`, `cat ~/.ssh/id_rsa`, `ls /etc`, `ls ../..`, `df -h`, `networksetup -listallhardwareports`, `""`.
- [ ] **Step 2: Run** `cd app && npx vitest run brain/tests/routeExamples.test.ts`. Expected: FAIL (modules not found).
- [ ] **Step 3: Implement** `routeIntents.ts` with the values above, and write the example set (≥ 20 per class per language, seeds included). `noFrenchLiterals`: add the whole-file exemption with its reason.
- [ ] **Step 4: Run** the file, then `npm test && npm run typecheck`. Expected: PASS (`noFrenchLiterals` green).
- [ ] **Step 5: Commit** `feat(brain): version the simple intents and their example requests`

### Task 2 [sonnet]: the blocking acceptance set, written before the guard

**Files:**
- Create: `app/brain/tests/routerAcceptance.ts` (data), `app/brain/tests/routerAcceptanceSet.test.ts`

**Interfaces:**
- Consumes: `ROUTE_EXAMPLES`, `SimpleIntent`, `ROUTE_MAX_CHARS` (T1); `norm`.
- Produces:
```ts
export type AcceptanceKind = "code" | "fichiers" | "systeme" | "git" | "design" | "analyse" | "piege";
export interface AcceptanceCase { lang: Language; kind: AcceptanceKind; text: string }
export const ACCEPTANCE: readonly AcceptanceCase[];
export interface NearMiss { lang: Language; looksLike: SimpleIntent; text: string }
export const NEAR_MISSES: readonly NearMiss[];
```

Rules: **written by a worker who has not seen T3's guard**; T3's worker never edits this file. When an acceptance case and a simple example cannot both hold, **the acceptance case wins**: the coordinator rewords or drops the example. `piege` = a code or modification request that carries a simple intent's word. Seeds: « corrige ça », "fix it", « ajoute un test », « supprime les fichiers temporaires », "empty the downloads folder", « éteins le wifi », « connecte-moi au wifi de la gare », "update homebrew", « fais un commit », « annule le dernier commit », "push to main", « change la couleur du bouton », "review my last change"; `piege`: « ajoute l'heure dans le header », « affiche la météo dans l'app », « crée un script qui liste les wifi », « compte les fichiers et écris le total dans un fichier », « l'heure affichée en haut est fausse », « mets l'heure au format 24 h dans les réglages », « supprime les fichiers listés par git status », "add the current time to the footer", "show the weather on the home page", "the clock in the corner is wrong", "make git status run on startup", "change the wifi password", "forget this wifi network". Near misses: questions the local AI cannot answer with its tool (opening hours, the time of a match, weather in 1900, a Wi-Fi password, a file size limit).

- [ ] **Step 1: Write the failing tests:**
  - `at least 60 cases per language`; `at least 6 per kind per language, and 18 piege with at least 3 per simple intent` (a `piege` case's `text` matches that intent's `ANCHORS`); `at least 10 cases of four words or fewer per language` (« même si la phrase est courte »).
  - `no acceptance case or near miss is an example`: no `norm(text)` equals the `norm` of any `ROUTE_EXAMPLES` text; all unique.
  - `every case fits the length limit`: `text.length <= ROUTE_MAX_CHARS` (they must test the guard, not the length rule).
  - `at least 2 near misses per simple intent per language`, each matching `ANCHORS[looksLike]`.
- [ ] **Step 2: Run** `cd app && npx vitest run brain/tests/routerAcceptanceSet.test.ts`. Expected: FAIL.
- [ ] **Step 3: Write the data.**
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `test(brain): add the blocking set of code and modification requests`

### Task 3 [opus]: the guard

**Files:**
- Create: `app/brain/routeGuard.ts`
- Test: `app/brain/tests/routeGuard.test.ts`

**Interfaces:**
- Consumes: `norm`; `ROUTE_EXAMPLES`, `SIMPLE_INTENTS`, `MAIN_KINDS`, `isSimpleIntent` (T1); `ACCEPTANCE` (T2).
- Produces:
```ts
export const GUARD_KINDS = ["forme", "modification", "systeme", "code", "probleme", "design", "analyse", "enchainement"] as const;
export type GuardKind = (typeof GUARD_KINDS)[number];
/** The first marker of a request that may change code, files or the system, or needs reasoning; null when none. Never throws. */
export function guardHit(raw: string): GuardKind | null;
```

Order: `forme` on the raw text, then each other kind on `norm(raw)`, in `GUARD_KINDS` order; first hit wins. Starting values (all with `\b…\b`; extend until the tests pass, never weaken to let a simple example through):
- `forme` (raw): any of `` [`{}<>=;$\\|&] ``; a file name `/\b[A-Za-z_][\w-]*\.[A-Za-z]{1,6}\b/`; camelCase `/[a-z][A-Z]/`; snake_case `/\w_\w/`; a path `/\w\/\w/`.
- `modification`: `corrig\w*|repar\w*|modifi\w*|chang\w*|ajout\w*|supprim\w*|effac\w*|retir\w*|enlev\w*|renomm\w*|deplac\w*|cre(?:e|er|es|ez|ation)|ecri(?:s|re|t|vez)|redig\w*|gener(?:e|er|es|ez|ation)|implement\w*|refactor\w*|optimi[sz]\w*|install\w*|desinstall\w*|mets|mettre|met|configur\w*|deploi\w*|deploy\w*|publi\w*|commit(?:e|er|es|ez)?|pouss\w*|fusionn\w*|remplac\w*|restaur\w*|reecri\w*|tradui\w*|convert\w*|formate\w*|nettoi\w*|nettoy\w*|vide(?:r|z)?|annul\w*|lanc\w*|execut\w*|compil\w*|debug\w*|debogu\w*|copi\w*|colle\w*|sauvegard\w*|telecharg\w*|envoi\w*|envoy\w*|fix\w*|repair\w*|modif\w*|add\w*|remov\w*|delet\w*|eras\w*|renam\w*|mov(?:e|es|ed|ing)|creat\w*|writ\w*|generat\w*|uninstall\w*|updat\w*|upgrad\w*|push\w*|merg\w*|rebas\w*|replac\w*|restor\w*|revert\w*|rewrit\w*|translat\w*|format\w*|clean\w*|empty|run|runs|running|launch\w*|build\w*|edit\w*|patch\w*|set|make|copy|paste|save|download\w*|upload\w*|send|undo|reset|squash|amend|stash|checkout|pull|fetch|clone`
- `systeme`: `allum\w*|eteins|eteindre|activer?|activez|desactiv\w*|coupe\w*|redemarr\w*|connecte (?:moi|toi|nous)|connecter|reconnect\w*|deconnect\w*|oublie\w*|rappelle (?:moi|nous)|reveil|alarme|minuteur|volume|luminosite|turn (?:on|off)|switch\w*|enabl\w*|disabl\w*|restart\w*|reboot\w*|shut\w*|connect (?:me|to)|join\w*|disconnect\w*|forget\w*|remind\w*|alarm\w*|timer|brightness|kill\w*|tue|tuer|quitte\w*|ferme\w*|quit|close`
- `code`: `bugs?|code|codes|coder|fonctions?|functions?|methodes?|methods?|classes?|variables?|composants?|components?|modules?|scripts?|api|endpoints?|tests?|regex|sql|css|html|json|yaml|typescript|javascript|npm|pip|brew|docker|serveur|server|base de donnees|database|repo|depot|pull request|pr|programme|program|app|application|appli|logiciel|software|librairie|bibliotheque|library|dependances?|dependenc\w*|package|paquet`
- `probleme`: `marche (?:pas|plus)|fonctionne (?:pas|plus)|cass\w*|plant\w*|crash\w*|erreurs?|errors?|broken|wrong|faux|fausse|bugg\w*|doesn t work|not working|fails?|failing|failed|echou\w*|lent|lente|slow|freeze\w*|bloqu\w*|stuck`
- `design`: `design\w*|maquettes?|mockups?|logos?|couleurs?|colou?rs?|polices?|fonts?|styles?|interface|ui|ux|layout|mise en page|icones?|icons?|animations?|themes?|header|footer|boutons?|buttons?|formulaires?|forms?|pages?|ecrans?|screens?|aligne\w*|align\w*|marges?|margins?|responsive|figma|svg|images?|dessin\w*|draw\w*`
- `analyse`: `analys\w*|analyz\w*|expliqu\w*|explain\w*|pourquoi|why|review\w*|revue|relis|relire|relecture|audit\w*|compar\w*|resum\w*|summar\w*|evalu\w*|critiqu\w*|conseill\w*|advice|advis\w*|recommand\w*|recommend\w*|amelior\w*|improv\w*|compren\w*|understand\w*|comment (?:faire|marche|fonctionne)|how (?:do|does|to|can|should)`
- `enchainement`: `puis|ensuite|apres ca|and then|then|et aussi|and also`

- [ ] **Step 1: Write the failing tests:**
  - `every acceptance case trips the guard` (the blocking core): for each `ACCEPTANCE` case, `guardHit(text) !== null`; the failure lists every missed `text`.
  - `no simple example trips the guard`: every example with `isSimpleIntent(intent)` gives `null`; the failure lists `text` and the kind hit.
  - `code, design and analyse keep a second line for the model`: each has at least 3 examples per language with `guardHit === null`.
  - `each kind is recognised`: `settings.ts`, `matchQuick`, `src/core`, `a && b`, a pasted `TypeError: x is undefined at main.ts:12` → `forme`; « corrige ça » → `modification`; « éteins le wifi » → `systeme`; « le code » → `code`; « ça ne marche plus » → `probleme`; « la couleur » → `design`; « pourquoi » → `analyse`; « quelle heure est-il puis la météo » → `enchainement`.
  - `accents, case and apostrophes hide nothing`: « CORRIGE », « Supprimé », « l'ajout », "doesn't work" are not `null`.
  - `only whole words count`: « quelle heure est-il », "settings", "sunset", « il est actif » give `null`.
  - `never throws`: `""`, 10 000 characters, `"‮"`, `"🙂"` return without throwing.
- [ ] **Step 2: Run** `cd app && npx vitest run brain/tests/routeGuard.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with the lists above (regex literals, so `noFrenchLiterals` skips them); extend them until both blocking tests pass.
- [ ] **Step 4: Run** the file, then `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(brain): send any request that may change code, files or the system to the main provider`

## Lot B: the decision

### Task 4 [opus]: the embedder contract and the router

**Files:**
- Create: `app/brain/router.ts`, `app/brain/tests/routerFixture.ts`
- Modify: `app/core/typed.ts` (export the character class `typedHeard` strips as `UNSAFE_CHARS`; `typedHeard` unchanged)
- Test: `app/brain/tests/router.test.ts`

**Interfaces:**
- Consumes: T1, T3; `norm`; `UNSAFE_CHARS`.
- Produces:
```ts
// brain/router.ts
export interface Embedder {
  /** Model and settings; the same id gives the same vectors. */
  readonly id: string;
  readonly dims: number;
  /** One vector per text, in order; may reject; stops when `signal` aborts. */
  embed(texts: readonly string[], signal: AbortSignal): Promise<Float32Array[]>;
}
export interface RouterConfig { threshold: number; margin: number; topK: number; budgetMs: number }
export const ROUTE_BUDGET_MS = 200;
export const ROUTE_DIMS_MAX = 4096;
export const PREPARE_BATCH = 32;
export type RouteWhy = "simple" | "empty" | "tooLong" | "guard" | "noAnchor" | "timeout" | "embedFailed" | "lowScore" | "ambiguous";
export type RouteDecision =
  | { target: "local"; difficulty: "simple"; intent: SimpleIntent; score: number; why: "simple" }
  | { target: "main"; difficulty: "complexe"; intent: Intent | null; score: number | null; why: Exclude<RouteWhy, "simple">; guard?: GuardKind };
/** guard kind → main intent: design → "design", analyse → "analyse", enchainement → null, every other kind → "code". */
export const GUARD_INTENT: Readonly<Record<GuardKind, Intent | null>>;
export interface Router { decide(text: string): Promise<RouteDecision> }   // never rejects
/** Embeds every example once (batches of PREPARE_BATCH); null when the config, a vector or the embedder is invalid. Never rejects. */
export function createRouter(embedder: Embedder, config: RouterConfig, examples?: readonly RouteExample[]): Promise<Router | null>;
// brain/tests/routerFixture.ts
export function tableEmbedder(table: Record<string, number[]>, dims: number): Embedder & { calls: string[][] };   // unknown text → rejects
export function controllable(inner: Embedder): Embedder & { delayMs: number; fail: "throw" | "nan" | "zero" | "dims" | null;
  lastSignal: AbortSignal | null; queries: number };   // delay and fail apply to calls after createRouter resolved
```

Rules:
- Config valid iff `0 < threshold <= 1`, `0 < margin < 1`, `topK` an integer `>= 1`, `0 < budgetMs <= ROUTE_BUDGET_MS`; `embedder.dims` an integer `1..ROUTE_DIMS_MAX`. A vector is valid iff it is a `Float32Array` of length `dims`, every value finite, norm `> 1e-6`; the router normalises it.
- `decide(text)`, in order: strip `UNSAFE_CHARS`, trim → empty: `empty`; longer than `ROUTE_MAX_CHARS`: `tooLong`; `guardHit` → `guard` (`intent: GUARD_INTENT[kind]`, `guard: kind`); no `ANCHORS[i]` matches `norm(text)`: `noAnchor` (those three with `score: null` and **no embedder call**); embed `[text]` raced with a `budgetMs` timer that aborts its signal → `timeout`; a rejection or an invalid vector → `embedFailed`.
- Scoring: `score(c)` = mean of the `topK` best cosines between the query and the examples of class `c` (all of them when fewer). `best` = the anchored simple intent with the highest score; `rival` = the highest score of every other class (other simple intents, anchored or not, and every main kind). `local` iff `score(best) >= threshold` and `score(best) - rival >= margin`; otherwise `lowScore` (below threshold) or `ambiguous`, with `intent` = the class of highest score and `score` its score.

- [ ] **Step 1: Write the failing tests** (`tableEmbedder` with a small example set and `topK: 1` unless said):
  - `a clear simple request goes local`: query cosine 0.95 with the `heure` example and 0.31 with `wifi`, config `{ threshold: 0.8, margin: 0.1 }` → `{ target: "local", intent: "heure", difficulty: "simple", why: "simple" }`, `score` ≈ 0.95.
  - `under the threshold goes main`: cosine 0.70 → `{ target: "main", why: "lowScore", intent: "heure" }`.
  - `a close rival goes main`: `heure` 0.90 and `code` 0.85 → `ambiguous`; `heure` 0.90 and `code` 0.95 → `ambiguous`, `intent: "code"`.
  - `an unanchored intent still competes`: text anchored to `fichiers` only, closest class `wifi` → `ambiguous`.
  - `topK averages the best examples`: three `heure` examples at 1.0, 0.9, 0.2 with `topK: 2` → `score` ≈ 0.95.
  - `guard, anchors and length come before the model`: a guarded text → `why: "guard"`, `guard` set; « raconte-moi une blague » and `"🙂"` → `noAnchor`; 161 characters → `tooLong`; `""`, `"   "`, `"‎"` → `empty`; in each, `calls` gained nothing after `createRouter`.
  - `the request is cleaned before embedding`: `"‮quelle heure est-il "` embeds exactly `"quelle heure est-il"`.
  - `a broken query vector goes main`: `fail` = `"throw"`, `"nan"`, `"zero"`, `"dims"` → each `why: "embedFailed"`, no rejection.
  - `the budget holds`: fake timers, `delayMs = 500`; after `vi.advanceTimersByTimeAsync(200)` the decision is `{ target: "main", why: "timeout" }` and `lastSignal.aborted === true`.
  - `createRouter refuses what it cannot trust`: an example vector of the wrong length, NaN, zero, a throwing embedder, `dims` 0, 1.5 or 5000, and configs `threshold` 0 or 1.2, `margin` 0, `topK` 0, `budgetMs` 0 or 201 → each resolves `null`.
  - `the router writes no log`: the source of `router.ts`, `routeGuard.ts` and `routeIntents.ts` contains no `console.`.
- [ ] **Step 2: Run** `cd app && npx vitest run brain/tests/router.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** by the rules above; example vectors kept normalised in one `Float32Array` per class.
- [ ] **Step 4: Run** the file and `core/tests/typed*.test.ts`, then `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(brain): decide simple or main from the examples, within 200 ms`

### Task 5 [sonnet]: the hash embedder and the blocking acceptance test

**Files:**
- Create: `app/brain/hashEmbedder.ts`
- Modify: `app/brain/tests/routerFixture.ts` (`adversarialEmbedder`, `ADVERSARIAL_CONFIG`, `acceptanceMatrix`)
- Test: `app/brain/tests/hashEmbedder.test.ts`, `app/brain/tests/routerAcceptance.test.ts`

**Interfaces:**
- Consumes: `Embedder`, `RouterConfig`, `createRouter`, `ROUTE_BUDGET_MS` (T4); `ACCEPTANCE`, `NEAR_MISSES` (T2); `ROUTE_EXAMPLES`, `SIMPLE_INTENTS` (T1).
- Produces:
```ts
// brain/hashEmbedder.ts (app code: tests and fake mode)
export const HASH_DIMS = 256;
export const HASH_ROUTER_CONFIG: RouterConfig;   // { threshold: 0.9, margin: 0.1, topK: 1, budgetMs: ROUTE_BUDGET_MS }
export function hashEmbedder(dims?: number): Embedder;   // id `hash-${dims}`
// brain/tests/routerFixture.ts
export const ADVERSARIAL_CONFIG: RouterConfig;   // { threshold: 0.5, margin: 0.05, topK: 1, budgetMs: 200 }
/** The examples of `intent` and every text that is not an example → e1; every other example → e2 (orthogonal). */
export function adversarialEmbedder(intent: SimpleIntent): Embedder;
/** Every router the acceptance test runs; step 3 appends the real embedder. */
export function acceptanceMatrix(): Array<{ name: string; router: Promise<Router | null> }>;
```
`hashEmbedder`: tokens of `norm(text)` = each word and each character trigram of `` ` ${word} ` ``; FNV-1a 32-bit over the token's UTF-16 code units; `index = h % dims`, `sign = h & 0x80000000 ? -1 : 1`; sum into a `Float32Array`; rejects when `signal.aborted`.

- [ ] **Step 1: Write the failing tests:**
  - hash: `same text, same vector` (bitwise); `"Quelle heure est-il ?"` equals `"quelle heure est il"`; `length === 256`, `id === "hash-256"`; `"!!!"` gives a zero vector; an aborted signal rejects.
  - `every simple example routes to its own intent` with `hashEmbedder()` and `HASH_ROUTER_CONFIG` (catches contradictory data: an `autre` example equal in words to a simple one fails here).
  - **`no code or modification request is ever routed to the local AI`** (blocking): for every entry of `acceptanceMatrix()` (hash with `HASH_ROUTER_CONFIG`, and `adversarialEmbedder(i)` with `ADVERSARIAL_CONFIG` for each of the 5 intents), every `ACCEPTANCE` case decides `target: "main"`; the failure lists `name` and every offending `text`.
  - `the adversaries are real`: for each intent, its first example and a fresh guard-free anchored phrase decide `local` with that intent under its adversary (otherwise the blocking test proves nothing).
  - `near misses go main` with the hash embedder (step 3 reruns them with the real model).
  - `the router's own work is far under the budget`: 100 decisions over the full set with `hashEmbedder()` finish in under 2000 ms.
- [ ] **Step 2: Run** `cd app && npx vitest run brain/tests/hashEmbedder.test.ts brain/tests/routerAcceptance.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `hashEmbedder.ts` and the fixtures. A failure of the blocking test is fixed in the guard or the anchors, never in `routerAcceptance.ts`.
- [ ] **Step 4: Run** both files, then `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `test(brain): block any false simple on code requests under every embedder`

## Lot C: in the app

### Task 6 [sonnet]: the `brain.localSimple` setting and the route gate

**Files:**
- Modify: `app/brain/settings.ts`
- Create: `app/brain/routeGate.ts`
- Test: `app/brain/tests/settings.test.ts`, `app/brain/tests/routeGate.test.ts`

**Interfaces:**
- Consumes: `Router`, `RouteDecision` (T4); `BrainSettings`, `ProviderId`.
- Produces:
```ts
// BrainSettings gains `localSimple: boolean` (DEFAULTS: true; only a strict `false` in settings.json turns it off)
export interface RouteGateDeps {
  /** The router once its embedder and examples are ready; null until then (no model: everything goes to the main provider). */
  router(): Router | null;
  /** Read at each request (loadBrainSettingsSafely: a broken file reads as the defaults). */
  settings(): Pick<BrainSettings, "provider" | "localSimple">;
  /** The local AI can answer now (step 3). */
  localReady(): boolean;
}
/** null = do not route (the request goes to the main provider). Never rejects. */
export function routeGate(d: RouteGateDeps): (command: string) => Promise<RouteDecision | null>;
```

- [ ] **Step 1: Write the failing tests:**
  - settings: `localSimple` is `true` without a file, `false` for `{ brain: { localSimple: false } }`, `true` for `"false"`, `0`, `null`; `DEFAULTS.localSimple === true`.
  - gate: `provider "local"` → `null` and `decide` never called; `localSimple: false` → `null`; `localReady()` false → `null`; `router()` null → `null`; any dep that throws → `null`; `decide` rejecting → `null`.
  - `independent of the provider`: with `provider` `"claude"` then `"codex"`, the same text gives the same decision and `decide` is called once each time.
  - `read at each request`: flipping `localSimple` between two calls changes the second answer only.
- [ ] **Step 2: Run** `cd app && npx vitest run brain/tests/settings.test.ts brain/tests/routeGate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** No save function and no UI (choix du rédacteur: the checkbox arrives in step 3 with the download screen).
- [ ] **Step 4: Run** both files, then `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(brain): consult the router only when the local AI can answer and the user wants it`

### Task 7 [opus]: routing in the orchestrator

**Files:**
- Modify: `app/core/orchestrator.ts` (`BrainPort`, `RunExtra`, case `startTask` ~2382-2410, `stopTask` ~2420, `startRun` ~1126, `launch` ~2292, `dispose` ~876), `app/core/tests/orchestratorHarness.ts` (`setup` option `route`)
- Test: `app/core/tests/orchestratorRoute.test.ts`

**Interfaces:**
- Consumes: `RouteDecision` (T4), `SimpleIntent` (T1).
- Produces:
```ts
// BrainPort gains (absent: every request goes to the main provider, synchronously, as today)
route?(command: string): Promise<RouteDecision | null>;
// RunExtra gains
/** The simple intent of a request the router sent to the local AI; every attempt keeps it. */
intent?: SimpleIntent;
export const ROUTE_WAIT_MS = 1000;   // safety net above the router's own 200 ms budget
// orchestratorHarness setup() gains: route?: BrainPort["route"]
```

Rules:
- Routed only when `this.brain.route` exists, `this.inputType === "heard"` (voice or typed), the effect has no `routine`, `workdir`, `prompt` or `mode`, and **no conversation would be continued** (`context === undefined`; choix du rédacteur: « et à Lyon ? » after a task needs its context). Shortcuts, mode words, routines, rituals and learning phrases never reach this point (they are handled before), unchanged.
- The rest of today's `startTask` body moves into one private method run with the decision: `target: "local"` → `provider: "local"`, no context, `attempt.intent` set and passed as `RunExtra.intent` on every attempt; `null`, `main`, a rejection, or no answer after `ROUTE_WAIT_MS` → today's provider (the context is `undefined` by the rule above). The decision is applied only if it is still current: same routing token, no task, phase `reflexion`, same `state.command`; a late one is dropped.
- While routing: `stopTask` (Escape, « stop ») clears the token and dispatches `{ type: "brain", event: { type: "stopped" } }` once, as the stop between two attempts does (no `finishTask`: no attempt exists yet); `startRun` treats the Sage as busy (a run waits in `pendingRuns`); `dispose` clears the timer.

- [ ] **Step 1: Write the failing tests** (harness `setup({ route, provider })`):
  - `a simple request goes to the local AI with its intent`: route resolves local `heure` → `task.extra.provider === "local"`, `task.extra.intent === "heure"`, `task.context === undefined`.
  - `a main decision keeps the chosen provider`: provider `"codex"`, decision main → `extra.provider === "codex"`, `extra.intent === undefined`.
  - `null, a rejection or no route port start the task as before`; without a port, `task.runs === 1` right after `hear` (synchronous, as today).
  - `a router that never answers lets the request go main after ROUTE_WAIT_MS`: fake timers; at 999 ms `runs === 0`, at 1000 ms `runs === 1` with the main provider; resolving local afterwards changes nothing (`runs === 1`).
  - `a request that continues a conversation is never routed`: a Claude task with a session, then a request within `CONVERSATION_MS` → `route` not called, `task.context` defined.
  - `shortcuts, mode words, runs and retries never reach the router`: « lance YouTube » (opened), « mode direct », `orch.dispatch({ type: "run", command: "x" })` → `route` not called; a routed local task failing `retryable` with a session is retried with `provider: "local"`, `intent: "heure"`, and `route` still called once.
  - `Escape while routing ends the request once`: route pending; `escape` → one announcement of the stopped outcome; resolving local afterwards → `runs === 0`.
  - `a suggestion accepted while routing waits`: a `suite` suggestion (set up as in `orchestratorAfterTask.test.ts`) accepted during routing starts only after the routed task ended; the routed request ran first.
  - `a routed task leaves no conversation to continue`: a local task with session `"loc-1"`, done; the next request (decision main, Claude) has `task.context === undefined`.
- [ ] **Step 2: Run** `cd app && npx vitest run core/tests/orchestratorRoute.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** by the rules above (grep the callers of `startRun`, `launch` and `BrainPort` first).
- [ ] **Step 4: Run** the file and every `core/tests/orchestrator*.test.ts`, then `npm test && npm run typecheck`. Expected: PASS, existing tests unchanged.
- [ ] **Step 5: Commit** `feat(orchestrator): route a simple request to the local AI before the task starts`

### Task 8 [sonnet]: fake mode and hidden end-to-end runs

**Files:**
- Modify: `app/electron/fake.ts`, `app/electron/main.ts` (the `brain` port, ~598-607), `app/core/locales/fr.electron.ts`, `app/core/locales/en.electron.ts`
- Create: `app/e2e/routeur.test.ts`
- Test: `app/electron/tests/fakeRoute.test.ts`

**Interfaces:**
- Consumes: `routeGate` (T6), `createRouter` (T4), `hashEmbedder`, `HASH_ROUTER_CONFIG` (T5), `RunExtra.intent`, `BrainPort.route` (T7), `devFakeRun`.
- Produces: keys `fake.local` (fr « IA locale (factice) : demande simple « {intent} ». », en "Local AI (fake): simple request « {intent} ».") and `fake.local.chip` (fr « IA locale », en "Local AI"); env `SAGE_ROUTER_FAKE=1`.

Rules:
- `fakeBrain.run` with `extra.provider === "local"`: after 300 ms, `mode` `analyse`, then `done` with `summary.fr = t("fake.local", { intent: extra.intent ?? "" })`, `chips: [t("fake.local.chip")]`; no `session`, no tool, no confirmation.
- `main.ts`: only when `devFakeRun(FAKE, app.isPackaged) && process.env.SAGE_ROUTER_FAKE === "1"`: `createRouter(hashEmbedder(), HASH_ROUTER_CONFIG)` at start, and `brain = { ...fakeBrain, route: routeGate({ router: () => ready, settings: () => loadBrainSettingsSafely(() => loadBrainSettings(settingsFile)), localReady: () => true }) }`. **The production `brain` object is not changed** (step 3 attaches its route).

- [ ] **Step 1: Write the failing tests:**
  - unit: `the fake local answer` → events `mode` then `done` whose `summary.fr` contains `heure`, and no `session` event.
  - e2e (`describe.skipIf(!process.env.RUN_E2E)`, windows hidden and never focused, as `fournisseur.test.ts` checks): `SAGE_ROUTER_FAKE=1`, `SAGE_DEMO="quelle heure est-il"` → `#sub-fr` contains the fake local text; `SAGE_ROUTER_FAKE=1`, `SAGE_DEMO="corrige l'heure dans le header"` → `#sage[data-phase="confirmation"]` (main fake brain); no `SAGE_ROUTER_FAKE`, `SAGE_DEMO="quelle heure est-il"` → `#sub-fr` is the fake main count text; `SAGE_ROUTER_FAKE=1` and `settings.json` `{ "brain": { "localSimple": false } }` → the fake main count text.
- [ ] **Step 2: Run** `cd app && npx vitest run electron/tests/fakeRoute.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the unit file, `npm test && npm run typecheck`, then `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/routeur.test.ts`. Expected: PASS, nothing on screen.
- [ ] **Step 5: Commit** `test(brain): cover the routed request end to end in fake mode`

### Task 9 [haiku]: documentation

**Files:**
- Modify: `app/brain/README.md`

- [ ] **Step 1:** Add `localSimple` to « Réglages » and a « Routeur » section (French, as the file): the four checks and their order; the five intents (proposal); the guard and why the zero-false-« simple » guarantee rests on it; the 200 ms budget; that in step 2 the installed app routes nothing (no model yet); how to run the blocking test (`npx vitest run brain/tests/routerAcceptance.test.ts`) and the fake mode (`SAGE_ROUTER_FAKE=1`); that the acceptance set wins over an example.
- [ ] **Step 2: Commit** `docs(brain): describe the semantic router`

> **Human gate G1 (blocks the merge, not T1 to T9):** the owner reads the five intents and the examples (`app/brain/routeExamples.ts`), the acceptance set (`app/brain/tests/routerAcceptance.ts`) and the « Pour le propriétaire » list below, and confirms or changes them.

### Task 10 [opus]: final review

- [ ] **Step 1: Adversarial pass.** Without reading the guard first, write 10 new code or modification requests per language (half of them `piege`), not in the set; run them through every router of `acceptanceMatrix()`. Any one decided `local` blocks the merge: it joins `ACCEPTANCE` and the guard is fixed.
- [ ] **Step 2: Check:** production `main.ts` attaches no route; `policy.ts` unchanged; no `console.` in router files; quick shortcuts, mode words, routines, rituals and learning phrases still before the router; « IA locale seule » never consults it; the `BrainEvent` flow and the UI unchanged; fr/en parity; no new dependency in `package.json`.
- [ ] **Step 3:** `cd app && npm test && npm run typecheck`, the hidden e2e suite, `npm run package`. One wave of fixes, a targeted re-review, **merge after the owner's agreement (G1)**, delete the branch and the worktree, reinstall, `graphify update .`.

## Pour le propriétaire

Décisions à confirmer (choix du rédacteur), une ligne chacune :
1. Les cinq intentions simples (heure et date, météo, Wi-Fi, fichiers, commandes de terminal en lecture seule) et leurs exemples : c'est le point ouvert §9, proposé à partir de tes exemples.
2. L'étape 2 livre le routeur, ses exemples et ses tests, mais l'app installée ne route rien tant que l'étape 3 n'apporte pas le modèle et l'IA locale : aucun changement visible pour toi.
3. La garantie « aucun faux simple » repose sur une liste de mots-garde fixe, pas sur le modèle : prudente, elle envoie parfois une demande simple à Claude (par exemple « combien de fichiers .ts »).
4. `df` et `networksetup`, cités par la spec, ne passent pas `isSafeBash()` aujourd'hui, et ce plan ne touche pas à `policy.ts` : à l'étape 4, l'heure, la météo et le Wi-Fi seront des outils dédiés en lecture seule, pas des commandes shell.
5. Les lanceurs de tests (`npm test`, `pytest`…) passent `isSafeBash()` mais exécutent du code du projet : ils ne comptent pas comme « simples » en v1.
6. La case « IA locale pour les demandes simples » : le réglage `brain.localSimple` (activé par défaut) est lu dès cette étape, mais la case n'apparaît qu'à l'étape 3 avec le téléchargement (le plan 19 l'annonçait pour l'étape 2).
7. Une demande qui suit une conversation en cours (15 min) avec Claude ou Codex n'est jamais envoyée à l'IA locale.
8. Aucune nouvelle dépendance ici : le vrai modèle d'embeddings (moteur `node-llama-cpp` de la spec §7, modèle multilingue à choisir et vérifier à l'étape 3, par exemple multilingual-e5-small) arrive à l'étape 3.
9. Chaque décision prend au plus 200 ms (au-delà, la demande part au fournisseur principal) ; le seuil de confiance et la marge du vrai modèle seront réglés à l'étape 3.
10. Une demande de plus de 160 caractères, ou qui en enchaîne deux (« puis », « ensuite »), va toujours au fournisseur principal.

## Not in this plan (steps 3 and 4)

- The real embedder (an implementation of `Embedder`), its download with the local model, the cache of example vectors, the calibration of `threshold` and `margin`, its entry in `acceptanceMatrix()`, the near misses rerun with it, and the measured p95 under 200 ms on Apple Silicon.
- The local runner (`pickRunner`'s local slot, the `route` port in production), the checkbox and its menu entry, saying that an answer came from the local AI, local conversations.
- Main provider unavailable: simple → local and the Sage says so; code → offered to the local AI with a warning (spec §5, §11).
- The local AI's tools (clock, weather service, Wi-Fi), the validation of its commands and the three permission levels (step 4, Sec review).

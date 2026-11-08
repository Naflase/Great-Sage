# Plan 20 : effets des lots B, C, D et maquettes des cadres

Spécification : `docs/superpowers/specs/2026-11-08-effets-lots-bcd-cadres-design.md`. S'appuie sur les plans 16 (sortie, muet, vidéo), 17 (rituels, `ritualRunner`, magasin `rituels.json`) et 19 (fournisseur).
Statut : proposé, en attente de relecture par l'utilisateur.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> Pour l'exécutant : chaque tâche se lit seule. Tests d'abord : rouge, puis vert.

## En-tête

**Goal (but).** Donner un effet réel aux 16 compétences [Aptitude]/[Activation] des lots B, C et D, puis produire les maquettes d'un cadre par compétence pour validation.

**Architecture.**
- Chaque effet est une `Ability` (`core/catalogue.ts`) reliée à sa compétence par `capacite` ; `abilities(owned)` (`core/themes.ts`) reste la seule source.
- Les décisions sont pures et testées dans trois nouveaux modules : `core/afterTask.ts` (lot B), `core/trust.ts` (lot C), `core/autonomy.ts` + `core/schedules.ts` (lot D). `orchestrator.ts` ne fait que brancher (il dépasse déjà 2 250 lignes : aucune logique nouvelle dedans au-delà de l'appel).
- Les propositions (suite d'une tâche, raccourci, ligne d'amélioration, niveau de confirmation) passent par **le système de suggestions existant** (`core/suggestions.ts`, `detectAll`, `acceptSuggestion`) : rien n'est appliqué sans « oui ».
- Le lot C ajoute des **autorisations** (`Grants`) à `decide()` dans `brain/policy.ts`. Elles ne s'ajoutent qu'après tous les refus et demandes existants.

**Tech Stack.** TypeScript, Electron, `@anthropic-ai/claude-agent-sdk` (déjà présent), vitest, e2e via `app/e2e/resources.ts`. **Aucune dépendance nouvelle.**

**Spec.** `docs/superpowers/specs/2026-11-08-effets-lots-bcd-cadres-design.md`.

### Global Constraints

- Textes d'interface **uniquement via `t()`**, fr **et** en ; `core/tests/i18n.test.ts` et `core/tests/noFrenchLiterals.test.ts` verts.
- Suite complète verte à chaque tâche : `cd app && npm test && npm run typecheck`.
- Commits `type(scope): description` (scopes `skills orchestrator brain security ui electron`), anglais, impératif, sans point final. Le coordinateur commite, chemins explicites. **Jamais** de staging de `.gitignore` ni du `settings.json` racine.
- E2E uniquement via `app/e2e/resources.ts` (`SAGE_FAKE=1`, `SAGE_E2E_QUIET=1`), jamais sur l'écran de l'utilisateur : `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/<fichier>`.
- Données non fiables (texte `suite` et `relecture` du résumé, hôtes de sites, phrases de routine) : nettoyées et bornées par `core/untrusted.ts` avant le réducteur, `innerHTML` ou un prompt.
- Règles du plan 16 : pendant une vidéo une proposition attend ou est abandonnée ; muet → note écrite ; jamais de voix pendant une vidéo.
- Une compétence non possédée = comportement actuel **exactement** (tests « sans la compétence » dans chaque tâche).
- Valeurs : `SUITE_MAX = 120`, `RELECTURE_MAX = 3`, `RELECTURE_ITEM_MAX = 140`, `STEPS_MIN = 3`, `BRIEF_WINDOW_MS = 10 * 60_000`, `BRIEF_STARTS = 4`, `BRIEF_HOUR = 23`, `REFUSALS_FOR_SAFER = 5`, `OKS_FOR_AUTO = 50`, `TRUST_WINDOW_DAYS = 14`, `REPEAT_ACCEPT_ALL = 3`, `SITE_VISITS = 5`, `SITE_WINDOW_DAYS = 14`, `CHAIN_MAX = 5`, `SCHEDULES_MAX = 10`, `SCHEDULE_TEXT_MAX = 120`.
- Après fusion : `cd app && npm run package` (réinstallation), puis `graphify update .`.

### Règles transverses

- Worktree : `git worktree add /private/tmp/sage-effets -b feat/effets-bcd main`, puis `cd /private/tmp/sage-effets/app && npm ci` et `cd /private/tmp/sage-effets/editors/vscode && npm ci`. Jamais de lien vers `node_modules`.
- Modèles : `[Quick]` haiku ou Codex, `[Feature]` sonnet, `[Arch]`/`[Sec]` opus ; revue de chaque tâche par sonnet, revue `[Sec]` et revue finale par opus.

### Review Focus

1. **Compétence perdue ou fichier de progression verrouillé** : un interrupteur de confiance resté `true` dans `settings.json` sans la compétence n'accorde **rien** (l'autorisation effective = réglage ET compétence). Test en T5.
2. **Texte `suite` hostile** venant du résumé de Claude (« rm -rf ~ », 10 000 caractères, balises) : borné, nettoyé, et la suite acceptée repasse par les confirmations normales. Test en T3 et T4.
3. **Routine qui tombe pendant une vidéo, la nuit avec l'app fermée, ou deux fois dans la même minute** : une seule exécution par créneau, rattrapage **non** fait après un arrêt de l'app. Test en T9.
4. **Sous-agents** : un appel d'outil d'un sous-agent qui vise un fichier privé ou une commande `DANGER` est refusé ou demandé comme pour l'agent principal. Test en T5.
5. **Fournisseur Codex ou tâche d'amélioration** : aucune autorisation du lot C ne s'applique (`restricted` et Codex ignorent `Grants`). Test en T5.

---

## Lot B : après une tâche

### Task 1 [Quick] : capacités du catalogue

**Files:**
- Modify: `app/core/catalogue.ts` (type `Ability`, lignes 38, 58, 62, 69, 71, 73, 74, 77, 78, 80, 83, 84, 85, 86, 87, 92)
- Modify: `app/core/menu.ts` (`NEEDS`)
- Test: `app/core/tests/catalogue.test.ts`

**Interfaces:**
- Produces: `Ability` gagne `"etapes" | "suite" | "relecture" | "rythme" | "prediction" | "autre-approche" | "discernement" | "proposer-auto" | "tache-repetee" | "recherche-libre" | "lecture-web-libre" | "sous-agents" | "raccourcis-proposes" | "ameliorations-proposees" | "routines" | "enchainement"`.
  Correspondance : 62→etapes, 77→suite, 78→relecture, 86→rythme, 87→prediction, 92→autre-approche, 38→discernement, 58→proposer-auto, 74→tache-repetee, 69→recherche-libre, 83→lecture-web-libre, 80→sous-agents, 71→raccourcis-proposes, 73→ameliorations-proposees, 84→routines, 85→enchainement.

- [ ] **Step 1 : test rouge** `each aptitude and activation of lots B, C, D has its ability` : pour chaque paire id → capacité ci-dessus, `abilities(new Set([id])).has(capacite)` ; et `abilities(new Set()).size === 0`.
- [ ] **Step 2 :** `npx vitest run core/tests/catalogue.test.ts` → FAIL.
- [ ] **Step 3 :** ajouter `capacite` aux 16 lignes (même forme que la ligne 48 `aurore`) et étendre `Ability`.
- [ ] **Step 4 :** test vert, suite complète verte.
- [ ] **Step 5 :** `git commit -m "feat(skills): give the lot B, C and D skills their abilities"`

### Task 2 [Feature] : résumé et consignes du cerveau

**Files:**
- Modify: `app/brain/events.ts` (`Summary`), `app/brain/task.ts` (`SUMMARY_SCHEMA`, nettoyage, `RunTaskOptions`, message de refus), `app/brain/prompt.ts`
- Modify: `app/core/locales/fr.ts`, `app/core/locales/en.ts` (clés `brain.prompt.suite`, `brain.prompt.relecture`, `brain.prompt.etapes`, `brain.prompt.bref`, `brain.task.refusedAlternative`)
- Test: `app/brain/tests/task.test.ts`, `app/brain/tests/prompt.test.ts`

**Interfaces:**
- Produces:
  - `Summary.suite?: string` (≤ `SUITE_MAX`, une phrase, une commande que l'utilisateur pourrait dire) ; `Summary.relecture?: string[]` (≤ `RELECTURE_MAX` éléments de ≤ `RELECTURE_ITEM_MAX`).
  - `export interface Aptitudes { suite?: boolean; relecture?: boolean; etapes?: boolean; bref?: boolean; autreApproche?: boolean }` exporté de `brain/task.ts` ; `RunTaskOptions.aptitudes?: Aptitudes`.
  - `buildPrompt` reçoit `aptitudes` et ajoute une ligne par aptitude vraie : `suite` → donner dans `suite` la prochaine étape la plus utile ou rien ; `relecture` → avant le résumé, relire son propre diff en lecture seule et lister les problèmes dans `relecture` sans les corriger ; `etapes` → pour une tâche de 3 étapes ou plus, tenir la liste avec `TodoWrite` ; `bref` → `jp` en une phrase, `fr` ≤ 140 caractères.
  - Refus d'une action quand `autreApproche` : le message de refus renvoyé au SDK est `t("brain.task.refusedAlternative")` (« L'utilisateur a refusé cette action. Ne la redemande pas ; propose une autre approche ou arrête-toi. ») au lieu du message actuel.

- [ ] **Step 1 : tests rouges** :
  - `suite and relecture are cleaned and bounded` : une sortie avec `suite` de 500 caractères et `<b>` → `suite.length <= 120`, sans balise ; `relecture` de 6 éléments → 3.
  - `fields are dropped without the aptitude` : sans `aptitudes`, `summary.suite === undefined` même si Claude en renvoie.
  - `prompt adds one line per aptitude` : `buildPrompt(..., { aptitudes: { suite: true } })` contient `t("brain.prompt.suite")`, ne contient pas `t("brain.prompt.relecture")`.
  - `a refusal asks for another approach with the aptitude` : refus d'un `Bash` → message `t("brain.task.refusedAlternative")` ; sans l'aptitude, message actuel inchangé.
- [ ] **Step 2 :** `npx vitest run brain/tests` → FAIL.
- [ ] **Step 3 :** implémenter (nettoyage avec `core/untrusted.ts`, schéma JSON vide permissif comme `notions`).
- [ ] **Step 4 :** vert, suite complète verte.
- [ ] **Step 5 :** `git commit -m "feat(brain): ask for the next step, a self review and short replies when the skills allow it"`

### Task 3 [Feature] : décisions pures après une tâche

**Files:**
- Create: `app/core/afterTask.ts`
- Test: `app/core/tests/afterTask.test.ts`

**Interfaces:**
- Consumes: `Ability` (T1), `Summary` (T2).
- Produces:
  - `aptitudesFor(can: ReadonlySet<Ability>, rythme: "court" | "normal"): Aptitudes` : `suite` si `suite` ou `prediction`, `relecture` si `relecture`, `etapes` si `etapes`, `bref` si `rythme` possédée et `rythme === "court"`, `autreApproche` si `autre-approche`.
  - `rhythm(starts: readonly number[], cuts: number, now: Date): "court" | "normal"` : `court` si ≥ `BRIEF_STARTS` débuts de tâche dans les `BRIEF_WINDOW_MS` dernières ms, ou `cuts >= 2` sur la même fenêtre, ou `now.getHours() >= BRIEF_HOUR || now.getHours() < 5`.
  - `stepLine(todos: unknown): { k: number; n: number; titre: string } | null` : depuis l'entrée d'un `TodoWrite` (`{ todos: [{ content, status }] }`), `null` si moins de `STEPS_MIN` éléments ou aucun `in_progress` ; `k` = rang 1-based de l'élément `in_progress`, `titre` nettoyé ≤ 60.
  - `nextStepOffer(summary: Summary, can: ReadonlySet<Ability>, mine: boolean): string | null` : la suite nettoyée si `mine`, `summary.status === "success"`, `summary.suite` non vide, et (`prediction` possédée, ou `suite` possédée) ; sinon `null`.

- [ ] **Step 1 : tests rouges** (un par fonction, avec : sans aucune capacité → `aptitudesFor` renvoie `{}` ; `stepLine` avec 2 éléments → `null` ; avec 4 dont le 3ᵉ `in_progress` → `{ k: 3, n: 4 }` ; `nextStepOffer` pour un échec → `null` ; pour une amélioration (`mine = false`) → `null` ; `suite` de `"rm -rf ~ <script>"` → texte sans balise, ≤ 120).
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter. **Step 4 :** vert.
- [ ] **Step 5 :** `git commit -m "feat(skills): decide the after-task aptitudes"`

### Task 4 [Arch] : brancher le lot B

**Files:**
- Modify: `app/core/orchestrator.ts` (départ d'une tentative ~l.1999 et `brain.run` ~l.1965 : passer `aptitudes` ; `handle` ~l.1924 : `TodoWrite` → ligne d'étape ; `finishTask` ~l.1864 : suite et relecture)
- Modify: `app/core/suggestions.ts` (`Action` gagne `{ type: "suite"; commande: string }`), `acceptSuggestion` (une `suite` → `startRun({ command })` dans la même conversation)
- Modify: `app/core/state.ts` / `app/ui/render.ts` seulement pour afficher la ligne d'étape et les éléments de relecture (puces du rapport)
- Modify: locales (`afterTask.offer` « Je peux enchaîner : {suite} ? », `afterTask.step` « Étape {k}/{n} : {titre} »)
- Test: `app/core/tests/orchestratorAfterTask.test.ts`, `app/e2e/afterTask.e2e.ts`

**Interfaces:**
- Consumes: `aptitudesFor`, `rhythm`, `stepLine`, `nextStepOffer` (T3).

- [ ] **Step 1 : tests rouges** (orchestrateur avec cerveau factice) :
  - `offers the next step once after a success with Anticipation` : une question de suggestion apparaît, « oui » démarre une tâche avec `command === suite` et reprend la session ; « non » → rien.
  - `Prediction offers after every success, Anticipation only when there is one` (même chose avec `suite` absente → aucune question).
  - `no offer without the skill, during a video (written note), or after an improvement`.
  - `TodoWrite with 4 items shows Étape 3/4` ; sans `etapes` → aucune ligne.
  - `relecture items are added to the report chips`.
  - `a refused action is not asked again with Résistance au refus` : le cerveau factice reçoit le message de T2.
- [ ] **Step 2 :** FAIL. **Step 3 :** brancher. **Step 4 :** vert ; e2e `afterTask.e2e.ts` (une tâche factice avec suite → la question est visible, puis « non ») vert.
- [ ] **Step 5 :** `git commit -m "feat(orchestrator): offer the next step, show the steps and the self review"`

## Lot C : confiance

### Task 5 [Sec] : autorisations dans la politique

**Files:**
- Modify: `app/brain/policy.ts` (`decide`, `EXECUTION_TOOLS`), `app/brain/settings.ts` (`BrainSettings.grants`, `loadBrainSettings`), `app/brain/task.ts` (outils et `canUseTool` des sous-agents), `app/brain/codex.ts` (ignore `grants`)
- Test: `app/brain/tests/policy.test.ts`, `app/brain/tests/task.test.ts`, `app/brain/tests/settings.test.ts`

**Interfaces:**
- Produces:
  - `export interface Grants { webSearch: boolean; webFetch: boolean; subagents: boolean }` et `export const NO_GRANTS: Grants` (tout `false`) dans `brain/policy.ts`.
  - `decide(tool, input, mode, confirmation, projectDir, grants: Grants = NO_GRANTS): Decision`. Ordre inchangé (privé, lecture seule, analyse, écriture, Bash) ; puis `WebSearch` → `allow` si `grants.webSearch` ; `WebFetch` → `allow` si `grants.webFetch` ; `Agent` (et son ancien nom `Task`) → `allow` si `grants.subagents`, sinon comportement actuel.
  - `BrainSettings.grants: Grants`, lu depuis `settings.json` `brain.grants` (chaque clé booléenne stricte, sinon `false`).
  - `RunTaskOptions.grants?: Grants` = l'autorisation **effective** calculée par l'appelant ; ignorée si `restricted`. L'outil `Agent` n'est ajouté à la liste des outils que si `grants.subagents`. Les appels d'outils des sous-agents passent par le même `canUseTool` → `decide()` (vérifier dans le SDK ; si un sous-agent peut contourner `canUseTool`, **ne pas activer** `subagents` et le signaler au coordinateur).

- [ ] **Step 1 : tests rouges** :
  - `grants open only the network and subagents` : avec tout à `true` et `confirmation: "toujours"`, `WebSearch` → allow, `WebFetch` → allow, `Agent` → allow ; `Bash rm -rf x` → ask ; `Read` d'un fichier privé → deny ; `Write` hors projet → ask.
  - `analyse mode still denies the network with grants`.
  - `no grants keeps today's answers` (table des décisions actuelles inchangée).
  - `settings: a non-boolean grant is false`.
  - `restricted and codex tasks ignore grants`.
  - `a subagent tool call goes through decide` (requête factice : le SDK appelle `canUseTool` avec `Read` d'un fichier privé depuis un sous-agent → refus).
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter. **Step 4 :** vert.
- [ ] **Step 5 :** `git commit -m "feat(security): let the trust skills open web search, page reading and subagents"`

### Task 6 [Feature] : décisions pures de confiance

**Files:**
- Create: `app/core/trust.ts`
- Modify: `app/core/suggestions.ts` (`Action` `confirmation` gagne `niveau?: "toujours" | "risque" | "auto"`, absent = `"risque"`), `app/core/journal.ts` (`JournalEntry.toutAccepte?: true` pour une tâche)
- Test: `app/core/tests/trust.test.ts`

**Interfaces:**
- Produces:
  - `detectTrust(o: Observations, now: Date, current: { confirmation: Confirmation }, can: ReadonlySet<Ability>): Detected[]` :
    - `discernement` : ≥ `REFUSALS_FOR_SAFER` refus dans `TRUST_WINDOW_DAYS` et niveau `risque` ou `auto` → proposer le niveau au-dessous (clé `confirmation:<niveau>:<semaine ISO>`, donc au plus une fois par semaine).
    - `proposer-auto` : niveau `risque`, ≥ `OKS_FOR_AUTO` « oui » et 0 refus sur la fenêtre → proposer `auto`.
  - `effectiveGrants(settings: Grants, can: ReadonlySet<Ability>): Grants` : `webSearch = settings.webSearch && can.has("recherche-libre")`, etc.
  - `repeatedTask(j: JournalData, command: string, now: Date): boolean` : vrai si la commande normalisée (`norm` de `core/quick.ts`) a ≥ `REPEAT_ACCEPT_ALL` entrées `tache` réussies avec `toutAccepte` dans `TRUST_WINDOW_DAYS`.

- [ ] **Step 1 : tests rouges** (une par règle ; plus `effectiveGrants({all true}, new Set())` → tout `false` ; une commande masquée (`MASKED_COMMAND`) n'est jamais répétée).
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter. **Step 4 :** vert.
- [ ] **Step 5 :** `git commit -m "feat(skills): decide the trust proposals and the effective grants"`

### Task 7 [Arch] : brancher le lot C

**Files:**
- Modify: `app/core/menu.ts` (page `"confiance"`, clés `"confiance" | "rechercheLibre" | "lectureWebLibre" | "sousAgents"`, `NEEDS` : chaque interrupteur exige sa capacité ; l'entrée principale `confiance` existe dès qu'une des trois est possédée)
- Modify: `app/core/state.ts`, `app/ui/menu.ts` (page et état coché), `app/core/orchestrator.ts` (`detectAll` ajoute `detectTrust` ; `acceptSuggestion` applique `niveau` ; `startTask` : `grants: effectiveGrants(...)` ; Lien de confiance : avant la première question d'une tâche répétée, une question « Tâche habituelle : tout accepter cette fois ? » → oui = `acceptAll` ; `finishTask` journalise `toutAccepte`)
- Modify: `app/electron/main.ts` (lecture/écriture atomique de `brain.grants`, phrases « active la recherche libre » / « désactive … » fr+en)
- Modify: locales
- Test: `app/core/tests/orchestratorTrust.test.ts`, `app/core/tests/menu.test.ts`, `app/e2e/trust.e2e.ts`

- [ ] **Step 1 : tests rouges** : menu sans compétence → aucune entrée `confiance` ; avec Œil céleste → seule `rechercheLibre` ; bascule écrit `brain.grants.webSearch` ; tâche répétée avec Lien de confiance → la question apparaît une fois, « oui » → les demandes non `DANGER` passent, une commande `DANGER` est encore demandée ; sans la compétence → aucune question ; proposition `auto` acceptée → `setConfirmation("auto")`.
- [ ] **Step 2 :** FAIL. **Step 3 :** brancher. **Step 4 :** vert ; e2e `trust.e2e.ts` vert.
- [ ] **Step 5 :** `git commit -m "feat(orchestrator): add the trust page, the usual-task question and the confirmation proposals"`

## Lot D : autonomie

### Task 8 [Feature] : décisions pures d'autonomie

**Files:**
- Create: `app/core/autonomy.ts`
- Modify: `app/core/suggestions.ts` (`Observations.sites?: Record<string, string[]>` ; `Action` gagne `{ type: "raccourci"; nom: string; url: string }` et `{ type: "ligne"; texte: string }`), `observe()` accepte `{ site?: string }`
- Test: `app/core/tests/autonomy.test.ts`

**Interfaces:**
- Produces:
  - `siteOf(url: string): string | null` : hôte en minuscules sans `www.`, `https:` seulement, `null` pour une IP, `localhost` ou une URL invalide.
  - `detectSites(o: Observations, now: Date, shortcuts: Record<string, string>): Detected[]` : un hôte vu ≥ `SITE_VISITS` fois dans `SITE_WINDOW_DAYS`, absent des cibles des raccourcis → `{ cle: "raccourci:<hote>", famille: "reglage", action: { type: "raccourci", nom: <hôte sans suffixe, capitalisé>, url: "https://<hote>" } }`.
  - `backlogLines(found: Detected[]): Detected[]` : pour chaque `cause` ou `code` de source `log`, une proposition `{ cle: "ligne:<cle d'origine>", famille: "code", action: { type: "ligne", texte } }`, texte nettoyé ≤ 160, une ligne, sans `[`, `]` ni saut de ligne.
  - `nextInChain(backlog: string | null, done: readonly string[], chained: number): string | null` : la première ligne ouverte de `ameliorations.md` absente de `done`, ou `null` si `chained >= CHAIN_MAX`.

- [ ] **Step 1 : tests rouges** (une par fonction ; `siteOf("http://x.com")` → `null` ; `siteOf("https://www.GitHub.com/a")` → `"github.com"` ; un site déjà en raccourci → rien ; une ligne d'origine `"a\n- [x] b"` → une seule ligne sans `[x]` ; `nextInChain` à 5 → `null`).
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter. **Step 4 :** vert.
- [ ] **Step 5 :** `git commit -m "feat(skills): decide the shortcut, backlog line and chained improvement proposals"`

### Task 9 [Feature] : routines planifiées

**Files:**
- Create: `app/core/schedules.ts`
- Modify: `app/core/ritualStore.ts` (champ `planifiees: Schedule[]` du magasin chiffré `rituels.json`, absent = `[]`)
- Modify: `app/core/ritualWords.ts` (phrases fr/en), locales
- Test: `app/core/tests/schedules.test.ts`, `app/core/tests/ritualStore.test.ts`

**Interfaces:**
- Produces:
  - `export interface Schedule { id: string; jours: number[]; heure: number; minute: number; commande: string; execution: boolean; derniere: string | null }` (`jours` 0–6, dimanche = 0 ; `execution` = l'utilisateur a validé le mode Exécution pour cette routine).
  - `parseSchedule(text: string): Omit<Schedule, "id" | "execution" | "derniere"> | null` : « chaque lundi à 9 h, … », « tous les jours à 18 h 30 … », « every Monday at 9am, … », « every day at 6:30 pm … » ; commande ≤ `SCHEDULE_TEXT_MAX`, nettoyée ; `null` sinon.
  - `dueSchedules(list: readonly Schedule[], now: Date): Schedule[]` : celles dont le jour et l'heure:minute correspondent à `now` et dont `derniere` n'est pas dans la même minute ; **aucun rattrapage** d'un créneau manqué.
  - `addSchedule(list, s, now): Schedule[] | "plein"` (≤ `SCHEDULES_MAX`) ; `removeSchedule(list, id)`.

- [ ] **Step 1 : tests rouges** (analyse fr et en ; « chaque lundi à 25 h » → `null` ; deux appels de `dueSchedules` dans la même minute après mise à jour de `derniere` → une seule ; un créneau 9 h vu à 9 h 05 → rien ; changement d'heure (TZ de la config de test) ; 11ᵉ routine → `"plein"` ; magasin : ancien `rituels.json` sans `planifiees` se charge).
- [ ] **Step 2 :** FAIL. **Step 3 :** implémenter. **Step 4 :** vert.
- [ ] **Step 5 :** `git commit -m "feat(skills): parse and schedule the user's routines"`

### Task 10 [Arch] : brancher le lot D

**Files:**
- Modify: `app/core/orchestrator.ts` (`handle` : `WebFetch` et URL dans la commande → `observe({ site })` ; `detectAll` : `detectSites` si `raccourcis-proposes`, `backlogLines` si `ameliorations-proposees` ; `acceptSuggestion` : `raccourci` → ajout par l'API de raccourcis existante (`growth.ts` l.268), `ligne` → ajout atomique de `- [ ] texte` à `docs/ameliorations.md` via une nouvelle méthode `self.appendBacklog(texte: string): void` ; fin d'amélioration réussie avec `enchainement` → `nextInChain` puis question vocale, chaque amélioration toujours validée dans la fenêtre Amélioration)
- Modify: `app/core/ritualRunner.ts` (au tick : `dueSchedules` si `routines` ; mêmes règles vidéo/muet que les rituels ; lancement `startRun({ command })` avec `mode: "analyse"` sauf `execution === true`, auquel cas la question « Routine : lancer en exécution ? » est quand même posée à chaque passage)
- Modify: `app/core/state.ts` / reconnaissance vocale : « planifie … », « liste mes routines », « supprime la routine … » ; reformulation puis question de validation avant d'enregistrer
- Modify: `app/electron/main.ts` (`appendBacklog` : écriture temporaire + rename), locales
- Test: `app/core/tests/orchestratorAutonomy.test.ts`, `app/core/tests/ritualRunner.test.ts`, `app/e2e/autonomy.e2e.ts`

- [ ] **Step 1 : tests rouges** : sans compétence → aucune proposition, aucune phrase de routine reconnue ; site vu 5 fois → suggestion raccourci, « oui » → raccourci ajouté ; échec répété avec Auto-évolution → ligne proposée, « oui » → ligne ajoutée au backlog factice ; Autocréation → après une amélioration réussie, la suivante est proposée, jamais plus de 5, « non » arrête la chaîne ; routine due pendant une vidéo → attend puis abandonne comme un rituel ; routine sans `execution` → tâche en `analyse`.
- [ ] **Step 2 :** FAIL. **Step 3 :** brancher. **Step 4 :** vert ; e2e `autonomy.e2e.ts` vert.
- [ ] **Step 5 :** `git commit -m "feat(orchestrator): propose shortcuts and backlog lines, chain improvements and run scheduled routines"`

## Clôture

### Task 11 [Quick] : documentation

**Files:** `README.md`, `README.fr.md`, `docs/agents.md`, `docs/agents.fr.md`, `docs/PRIVACY.md`, `docs/PRIVACY.fr.md`, `docs/ameliorations.md`
- [ ] Décrire la page Confiance (désactivée par défaut, ce que chaque interrupteur ouvre, ce qui reste toujours demandé), les routines (stockées chiffrées, analyse par défaut) et les sites observés (hôte seulement, 14 jours, local).
- [ ] Reporter dans `docs/ameliorations.md` les écarts et points laissés de côté.
- [ ] `git commit -m "docs: describe the trust page, the routines and the observed sites"`

### Task 12 [Sec] : revues finales

- [ ] Revue de sécurité opus de `brain/policy.ts`, `brain/task.ts`, `core/trust.ts`, `appendBacklog`, routines (lecture du diff complet `main...feat/effets-bcd`).
- [ ] Revue finale opus de la branche ; correctifs ; suite complète et tous les e2e verts.
- [ ] Fusion sur `main` après accord de l'utilisateur, `npm run package`, `graphify update .`, suppression de la branche et du worktree.

### Task 13 [Arch] : maquettes des cadres par compétence

**Files:** Create: `docs/superpowers/specs/maquettes/cadres/index.html` (dossier gitignoré, sur disque seulement)
- [ ] Une carte par compétence qui a un effet (11 de naissance, 6 du lot A, 16 des lots B à D), dans la grammaire de `app/ui/skillCard.ts` (SVG écrit à la main, traits ice-white et cyan sur noir, un seul aplat turquoise), le cadre propre à chaque compétence remplaçant le cadre de famille ; rendu à 100 % de largeur, capture dans Brave avant de l'annoncer.
- [ ] Présenter à l'utilisateur ; **rien n'est branché dans l'app avant sa validation** (un plan suivant le fera).

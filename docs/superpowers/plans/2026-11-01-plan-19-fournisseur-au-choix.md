# Plan 19 : fournisseur au choix (étape 1 de l'IA locale) : plan d'implémentation

> **Pour les exécutants :** sous-compétence obligatoire : `superpowers:subagent-driven-development` (recommandé) ou `superpowers:executing-plans`. Les étapes utilisent des cases `- [ ]`. Convention de ce projet : une ligne « Exécutant » par tâche (haiku = mécanique ; sonnet = standard, composition UI, revues de tâche ; opus = cœur, sécurité, processus externes ; Codex = pur, brief fermé, toujours avec revue croisée).

**But :** l'utilisateur choisit au premier lancement (et dans les réglages) qui fait le travail, Claude ou Codex ; le cerveau route vers le bon fournisseur par le même flux d'événements.

**Architecture :** `BrainSettings.provider` (`claude` | `codex` | `local`) ; un sélecteur `pickRunner` choisit `runTask` (Claude, inchangé) ou `runCodexTask` (nouveau, CLI `codex exec --json` en lecture seule) ; `local` est reconnu mais renvoie un échec « bientôt » (étapes 3 et 4). Un détecteur `detectProviders` alimente un nouvel écran de premier lancement (trois cartes, maquette A) et une entrée de menu.

**Stack :** TypeScript (Electron), Vitest, CLI `codex` 0.166 (`/opt/homebrew/bin/codex`), Claude Agent SDK existant.

**Spec :** `docs/superpowers/specs/2026-11-01-ia-locale-et-routage-design.md` (§4 écran de choix, §5 routage, §7 Codex, §10 points 4, 5, 8, 9). Ce plan couvre l'étape 1 du §8 ; les étapes 2 à 4 auront leurs plans.

## Contraintes globales

- Textes en français et en anglais, parité testée (`core/tests/i18n.test.ts`) ; tutoiement ; clés `a.b.c`.
- Le flux d'événements `BrainEvent` (`app/brain/events.ts`) ne change pas ; `done`, `failed` et `stopped` restent exclusifs et derniers.
- Aucun chemin ni contenu de projet dans les journaux. Aucune commande construite par concaténation de chaîne : arguments en tableau.
- Codex tourne **toujours** avec `-s read-only`, jamais avec `--dangerously-bypass-approvals-and-sandbox` ni `--approve-for-me` (test qui l'impose).
- Le réglage va dans `settings.json` → `brain.provider` (non chiffré : pas une donnée personnelle). Défaut `claude`.
- macOS Apple Silicon seulement ; la carte « IA locale » est affichée « bientôt » et non sélectionnable.
- Ne jamais stager le `.gitignore` racine ni `settings.json`. Commits `type(scope): description` (scopes : brain, ui, electron, orchestrator, security), en anglais.
- Les tests e2e ne prennent jamais l'écran (`SAGE_E2E_QUIET=1`, `e2e/resources.ts`).

## Revue : cas à ne pas rater

- Codex choisi mais non installé ou non connecté au moment d'une demande : un événement `failed` clair et non réessayable (jamais un blocage ni une boucle de reprises), avec la phrase qui propose de repasser à Claude.
- Codex ne passe pas par `canUseTool` : la protection `privateFiles` du cerveau ne s'applique pas à lui. L'écran le dit en clair ; Codex reste en lecture seule dans le dossier du projet. Risque assumé et signalé à l'utilisateur.
- Un `settings.json` avec `brain.provider` inconnu ou absent : retombe sur `claude`, sans erreur.
- Réponse de Codex tronquée, JSONL mal formé ou processus tué : un seul événement terminal, `failed` ou `stopped`, jamais deux.
- Installation existante : aucun écran forcé au démarrage ; l'écran s'affiche une fois, ignorable (Échap), et ignorer garde Claude.

---

### T1 : capturer le vrai format de sortie de `codex exec --json` · [Quick][Arch]

**Exécutant :** sonnet (une seule vraie requête). Revue : opus.

**Fichiers :** Créer `app/brain/tests/fixtures/codex-exec.jsonl`, `app/brain/tests/fixtures/codex-exec-schema.md`.

- [ ] Lancer une fois, depuis un dossier temporaire vide : `codex exec --json --skip-git-repo-check -s read-only --ephemeral -C <tmp> "Liste les fichiers du dossier puis réponds OK." < /dev/null > fixtures/codex-exec.jsonl`, en suivant le même geste avec `--output-schema` (un schéma `{status, jp, fr, chips}` copié de `SUMMARY_SCHEMA`) pour une seconde capture `codex-exec-summary.jsonl`.
- [ ] Documenter dans `codex-exec-schema.md` : les types d'événements vus (démarrage de session, message de l'agent, appel d'outil / commande, fin, erreur), les champs utiles, et où se trouve le message final. Noter aussi : `codex login status` existe-t-il et son code de sortie quand on est connecté ; l'état en cas de limite d'usage.
- [ ] Remplacer tout chemin absolu ou identifiant de compte par des valeurs neutres dans les fixtures. Commit `test(brain): record the codex exec json output`.

### T2 : réglage `brain.provider` · [Feature][Test]

**Exécutant :** Codex (medium). Revue : sonnet.

**Fichiers :** Modifier `app/brain/settings.ts`, `app/core/appSettings.ts`. Créer `app/brain/provider.ts` (types seuls). Tests : `app/brain/tests/settings.test.ts`, `app/core/tests/appSettings.test.ts`.

**Interfaces (produit) :**
```ts
// app/brain/provider.ts
export const PROVIDERS = ["claude", "codex", "local"] as const;
export type ProviderId = (typeof PROVIDERS)[number];
export const isProvider = (v: unknown): v is ProviderId => PROVIDERS.includes(v as ProviderId);
// app/brain/settings.ts : BrainSettings gagne `provider: ProviderId` (défaut "claude")
// app/core/appSettings.ts
export function saveProvider(path: string, provider: ProviderId): void; // écrit data.brain.provider via update()/plain()
```

- [ ] Tests : `loadBrainSettings` rend `provider: "claude"` sans réglage ; `"codex"` si valide ; `"claude"` si valeur inconnue (`"gpt"`, `3`, `null`) ; `saveProvider` écrit seulement `brain.provider` et conserve les autres champs de `brain` et du fichier.
- [ ] Implémenter, `npm test` + `npm run typecheck` ; commit `feat(brain): read and save the provider setting`.

### T3 : détection des fournisseurs · [Feature][Test]

**Exécutant :** Codex (medium). Revue : sonnet.

**Fichiers :** Créer `app/core/providers.ts`. Test : `app/core/tests/providers.test.ts`.

**Interfaces (produit) :**
```ts
export type ProviderStatus = "connecte" | "installe" | "absent";
export interface ProviderReport { claude: ProviderStatus; codex: ProviderStatus }
export interface DetectDeps {
  which(cmd: string): Promise<string | null>;                    // chemin du binaire dans PATH, sinon null
  run(cmd: string, args: string[]): Promise<{ code: number }>;   // délai 3 s, jamais d'exception
  exists(path: string): boolean;                                 // ~/.claude
}
export function detectProviders(d: DetectDeps): Promise<ProviderReport>;
export function recommend(r: ProviderReport): "claude" | "codex"; // claude si connecté ; sinon codex si connecté ; sinon claude
```
Règles : `codex` : `which("codex")` null → `absent` ; `run("codex", ["login","status"])` code 0 → `connecte`, sinon `installe` (utiliser la commande réellement validée en T1). `claude` : `which("claude")` ou `exists(~/.claude)` → au moins `installe` ; `connecte` seulement si T1/T3 confirme une commande de statut réelle (sinon `installe`, et l'écran le dit « trouvé »).

- [ ] Tests : les 6 combinaisons absent / installé / connecté pour chaque agent via des dépendances factices ; `recommend` (claude connecté → claude ; seul codex connecté → codex ; rien → claude) ; un `run` qui dépasse 3 s ou échoue donne `installe`, jamais une exception.
- [ ] Implémenter avec `execFile` (tableau d'arguments, délai 3 s, `PATH` de l'application) ; commit `feat(electron): detect which providers are available`.

### T4 : fournisseur Codex (lecture seule) · [Sec][Arch][Feature]

**Exécutant :** opus (processus externe, frontière de sécurité). Revue : Codex (lecture seule), puis sonnet.

**Fichiers :** Créer `app/brain/codex.ts`. Exporter `RunTaskOptions` et `SUMMARY_SCHEMA` depuis `app/brain/task.ts` s'ils ne le sont pas. Test : `app/brain/tests/codex.test.ts` (utilise les fixtures de T1).

**Interfaces (produit) :**
```ts
import type { RunTaskOptions, TaskHandle } from "./task.js";
export type Spawn = typeof import("node:child_process").spawn;
export function runCodexTask(o: RunTaskOptions, spawnFn?: Spawn): TaskHandle;
export function codexArgs(o: RunTaskOptions, schemaFile: string): string[];
```
Comportement : émet `mode` `"analyse"` d'emblée ; lance `codex` avec `["exec","--json","--skip-git-repo-check","-s","read-only","--ephemeral","--output-schema",schemaFile,"-C",o.settings.projectDir, prompt]` où `prompt` = `sageInstructions("analyse", …)` (`app/brain/prompt.ts`) suivi de la demande ; stdin fermé (`< /dev/null`) ; mappe le JSONL (types vus en T1) vers `tool`, puis `done` avec `Summary` validé par `parseSummary` ; `stop()` tue le processus (SIGTERM puis SIGKILL après 2 s) et émet `stopped` ; garantie « terminal en dernier » par le même schéma `emit`/`finish` que `runTask`.

- [ ] Tests (Vitest, `spawn` factice rejouant les fixtures) :
  - « read-only always » : `codexArgs` contient `-s` suivi de `read-only` et ne contient jamais `--dangerously-bypass-approvals-and-sandbox` ni `--approve-for-me` ni `danger-full-access`.
  - « arguments are an array » : une demande contenant `; rm -rf ~ $(x)` apparaît comme un seul argument, intacte.
  - « tools and done » : la fixture produit des événements `tool` puis un `done` dont `summary.status` est valide.
  - « only one terminal event » : JSONL tronqué ou illisible → un seul `failed` non réessayable ; processus tué → un seul `stopped` ; sortie code ≠ 0 → `failed`.
  - « not installed » : `spawn` émet `ENOENT` → `failed` avec la clé `brain.provider.codexMissing`.
  - « no content in logs » : aucun `console.*` dans le fichier (test de source).
- [ ] Implémenter, `npm test` + `npm run typecheck` ; commit `feat(brain): run tasks through the codex cli in read-only mode`.

### T5 : sélection du fournisseur dans le cerveau · [Arch][Feature]

**Exécutant :** opus. Revue : Codex (lecture seule).

**Fichiers :** Modifier `app/brain/provider.ts`, `app/electron/main.ts` (autour des lignes 557-561), `app/core/locales/fr.brain.ts`, `en.brain.ts`. Tests : `app/brain/tests/provider.test.ts`.

**Interfaces (produit) :**
```ts
export type RunTask = (o: RunTaskOptions) => TaskHandle;
export function pickRunner(provider: ProviderId, runners: { claude: RunTask; codex: RunTask }): RunTask;
// "local" → un runner qui émet `mode`, puis `failed` (reason = t("brain.provider.localSoon"), retryable:false)
```
Clés i18n (fr et en) : `brain.provider.localSoon`, `brain.provider.codexMissing` (« Codex n'est pas installé ou pas connecté. Dis « utilise Claude » ou change le fournisseur dans les réglages. »), `brain.provider.codexFailed`.

- [ ] Tests : `pickRunner("claude")` rend le runner Claude, `"codex"` celui de Codex, `"local"` un échec avec la phrase « bientôt » et un seul événement terminal.
- [ ] Dans `main.ts`, remplacer l'appel direct à `runTask` par `pickRunner(loadBrainSettings().provider, { claude: runTask, codex: runCodexTask })(…)` avec les mêmes options (`settings`, `confirmer`, `onEvent`, `preferences`, `resume`, `memory`, `restricted`, `taskModes(extra)`). Le chemin `SAGE_FAKE` (fake brain) ne change pas.
- [ ] Commit `feat(orchestrator): route a task to the chosen provider`.

### T6 : écran « Qui doit réfléchir pour toi ? » au premier lancement · [Feature]

**Exécutant :** sonnet (reproduit la maquette A). Revue : opus (IPC, texte de confidentialité).

**Fichiers :** Modifier `app/ui/onboardingState.ts`, `app/ui/onboardingView.ts`, `app/ui/onboarding.ts`, `app/ui/onboardingText.ts`, `app/ui/onboardingBridge.ts`, `app/electron/onboardingIpc.ts`, `app/electron/onboardingPreload.cjs`, `app/electron/main.ts` (canaux, ligne ~764). Tests : `app/ui/tests/onboardingState.test.ts`, `app/ui/tests/onboardingEntry.test.ts`, `app/electron/tests/onboardingIpc.test.ts`.

**Interfaces (produit) :**
```ts
// onboardingState.ts : OnboardingStep gagne "provider", placée entre "intro" et "voice"
//   OnboardingState gagne `provider: ProviderId | null` et `report: ProviderReport | null`
//   OnboardingAction gagne { type: "providerChosen"; provider: "claude" | "codex" } | { type: "providerSkip" }
//   introDone/introSkip → "provider" ; providerChosen/providerSkip → "voice"
// onboardingBridge.ts
providers(): Promise<{ report: ProviderReport; recommended: "claude" | "codex" }>;
setProvider(provider: "claude" | "codex"): Promise<void>;   // saveProvider(SETTINGS, provider)
```
Contenu de l'écran (maquette A) : trois cartes ; la recommandée a le contour turquoise « ◆ recommandé » ; badge d'état (« trouvé et connecté », « non installé », « trouvé ») ; carte Codex avec la mention « ce que Codex lit part chez OpenAI » ; carte IA locale grisée « bientôt », non cliquable ; pied de page : « Tu pourras changer ce choix dans les réglages. ». Échap = `providerSkip` (garde `claude`).

- [ ] Tests : transitions du réducteur (intro → provider → voice, y compris `introSkip`) ; Échap sur l'écran = ignorer et conserver `claude` ; la carte « IA locale » ne produit aucune action ; l'IPC `setProvider` refuse `"local"` et toute valeur inconnue ; textes fr/en (parité).
- [ ] Vérification visuelle : capture de l'écran dans Brave, comparée à `.superpowers/brainstorm/…/fournisseur-choix.html` (le dossier peut ne plus exister : se fier à la description ci-dessus). Commit `feat(ui): ask who thinks for you on first launch`.

### T7 : entrée de menu et commande vocale · [Feature][Test]

**Exécutant :** Codex (medium). Revue : sonnet.

**Fichiers :** Modifier `app/core/menu.ts`, `app/core/orchestrator.ts` (liste d'entrées ~1570-1595 et gestionnaire de touches), `app/core/locales/fr.ui.ts`, `en.ui.ts`. Tests : `app/core/tests/menu.test.ts`, `app/core/tests/orchestrator.test.ts`.

- [ ] Entrée `fournisseur` (valeur affichée : « Claude » ou « Codex ») ; la touche bascule claude ↔ codex et persiste via `saveProvider` ; mots vocaux « utilise Claude » / « utilise Codex » / « use Codex » / « use Claude » qui font la même chose hors d'une tâche en cours.
- [ ] Tests : bascule persistée ; changement refusé pendant une tâche en cours (« termine d'abord la tâche en cours ») ; `local` n'est jamais atteint depuis le menu.
- [ ] Commit `feat(orchestrator): switch provider from the menu or by voice`.

### T8 : installations existantes · [Feature]

**Exécutant :** sonnet. Revue : opus.

**Fichiers :** Modifier `app/core/onboardingStore.ts`, `app/ui/onboardingState.ts` (état initial `only: "provider"`), `app/electron/main.ts` (lignes ~526-530, 780). Tests : `app/core/tests/onboardingStore.test.ts`, `app/ui/tests/onboardingState.test.ts`.

- [ ] `data/onboarding.json` gagne `providerAsked: boolean` (absent = `false` pour les anciens fichiers, sans migration destructive). Au démarrage d'une installation terminée (`done: true`) avec `providerAsked !== true`, la fenêtre s'ouvre une seule fois avec **seulement** l'étape provider ; Échap la ferme, la met à `providerAsked: true` et garde `claude`. Une installation neuve ne reçoit pas cette séquence en plus de l'onboarding complet.
- [ ] Tests : ancienne installation → écran une fois, jamais deux ; « ignorer » garde `claude` ; fichier corrompu → renommé comme avant, pas d'écran en plus ; `replayOnboarding` montre bien l'étape.
- [ ] Commit `feat(ui): offer the provider choice once to existing installs`.

### T9 : e2e masqués · [Test]

**Exécutant :** Codex (medium) écrit ; le coordinateur lance. Revue : sonnet.

**Fichiers :** Créer `app/e2e/fournisseur.test.ts`.

- [ ] Scénarios (`resources.launch`, `SAGE_FAKE=1`, `SAGE_E2E_QUIET=1`, jamais l'écran) : premier lancement → l'écran provider s'affiche après l'intro, choisir Codex écrit `brain.provider` ; Échap garde `claude` ; la carte IA locale n'est pas cliquable ; l'entrée de menu bascule le fournisseur ; installation existante → l'écran une fois seulement.
- [ ] Coordinateur : `cd app && npm run build && SAGE_E2E_QUIET=1 SAGE_FAKE=1 RUN_E2E=1 npx vitest run e2e/fournisseur.test.ts` puis toute la suite e2e. Commit `test(ui): cover the provider choice end to end`.

### T10 : documentation · [Quick]

**Exécutant :** Codex (low). Revue : sonnet.

- [ ] `docs/PRIVACY.md` et `docs/PRIVACY.fr.md` : avec Codex, la demande et les fichiers que Codex lit partent chez OpenAI ; Codex tourne en lecture seule dans le dossier du projet ; il n'applique pas les protections de fichiers privés du Sage ; le réglage est dans `settings.json` → `brain.provider`. `app/brain/README.md` : section « Fournisseurs ». Commit `docs: describe the provider choice`.

### T11 : revue finale · [Audit][Sec]

**Exécutant :** opus (revue de branche) + Codex (lecture seule, sécurité).

- [ ] Vérifier : `-s read-only` toujours ; aucun drapeau de contournement ; arguments en tableau ; un seul événement terminal ; aucun journal de contenu ; `local` jamais sélectionnable ; défaut `claude` partout ; textes fr/en ; écran ignorable ; installations existantes non bloquées.
- [ ] Suite complète : `cd app && npm test && npm run typecheck`, e2e masqués, packaging. Une vague de corrections, revue ciblée, **fusion après accord de l'utilisateur**, suppression de la branche, `cd app && npm run package`, `graphify update .`.

## Choix du rédacteur à valider (marqués dans le plan)

- L'écran s'insère **après l'intro et avant la voix**, pas avant l'intro (T6) ; facile à déplacer.
- Menu : bascule simple claude ↔ codex plutôt qu'un sous-menu (T7).
- La case « IA locale pour les demandes simples » du §4 n'existe pas dans cette étape : sans IA locale, elle serait vide. Elle arrive à l'étape 2.
- En cas de panne du fournisseur choisi, le Sage dit comment changer ; la bascule automatique vers l'IA locale arrive à l'étape 3.
- Codex est limité à l'analyse en lecture seule (spec §10 point 5) ; l'exécution par Codex n'est pas dans ce plan.

# Plan 16 : base commune — contexte, retour de veille, mode muet, mode apprendre

Spécification : `docs/superpowers/specs/2026-10-20-base-contexte-muet-design.md` (§1 à §7, précisions §5.5 du 2026-10-20).
Statut : proposé, en attente de validation par l'utilisateur.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> Pour l'exécutant : chaque tâche se lit seule (extraits de tâche, jamais le plan entier). Tests d'abord : rouge, puis vert.

## En-tête

**Goal (but).** Donner au Grand Sage les signaux « ouverture » et « retour », une catégorie d'activité (`video`, `jeu`, `code`, `autre`) tirée de l'application au premier plan, un mode muet (manuel et automatique en `jeu`) qui écrit au lieu de parler, un silence total en `video` (confirmations en pause, délai suspendu), le réglage direct / apprendre et une mémoire de progression chiffrée.

**Architecture.**
- Lot A (pur, testé, sans Electron) : mots vocaux (`voice/keywords.py` + jumeau TS `core/modeWords.ts`), validation des données non fiables (`core/untrusted.ts`), classement (`core/activity.ts`), règles de sortie (`core/outputMode.ts`), moments de parole (`core/moments.ts`), pile de messages écrits (`core/notes.ts`), magasin chiffré de progression (`core/progressionStore.ts`), réglages (`core/appSettings.ts`), textes fr/en.
- Lot B (cerveau, détection) : délai de confirmation suspendable (`brain/confirm.ts`), consigne « apprendre » et champ `notions` de la sortie structurée (`brain/prompt.ts`, `brain/task.ts`), lecture du premier plan par `lsappinfo` et du titre d'onglet par `osascript` (`electron/frontApp.ts`).
- Lot C (câblage) : réducteur et menu (`core/state.ts`, `core/menu.ts`), canal de sortie et attente en `video` dans l'orchestrateur, progression, pile de messages dans l'écran de l'orbe (`ui/notes.ts`), câblage `main.ts` (`powerMonitor`, tray, IPC, export), documentation, e2e masqués.
- Seule la catégorie quitte `electron/frontApp.ts` ; le nom d'app et le titre n'atteignent ni disque, ni journal, ni Claude, ni Python.

**Tech Stack.** TypeScript, Electron (`powerMonitor`, `dialog`, `Tray`), vitest (+ happy-dom), Playwright via `app/e2e/resources.ts`, Python 3 + pytest, outils macOS déjà présents (`/usr/bin/lsappinfo`, `/usr/bin/osascript`). **Aucune dépendance nouvelle.**

**Spec.** `docs/superpowers/specs/2026-10-20-base-contexte-muet-design.md`.

### Global Constraints

- Textes d'interface **uniquement via `t()`**, en français **et** en anglais (`app/core/locales/{fr,en}{,.ui,.electron,.brain}.ts`) ; tests de parité existants verts (`core/tests/i18n.test.ts` « en has exactly the keys of fr », « every message names the same {params} in both languages ») et garde `core/tests/noFrenchLiterals.test.ts` verte (identifiants internes sans accent : `video`, `jeu`, `code`, `autre`, `muet`, `aide`, `direct`, `apprendre`, `ouverture`, `retour`).
- **Tests d'abord**, puis suite complète verte : `cd app && npm test` et `cd voice && pytest` ; `cd app && npm run typecheck` à chaque tâche.
- Commits `type(scope): description` ; types `feat fix refactor test docs ci` ; scopes `voice brain orchestrator ui skills memory heartbeat extension electron security` ; anglais, impératif, sans point final ; un changement logique par commit. Les agents ne commitent pas : le coordinateur commite avec le message indiqué.
- **Jamais de staging** du `.gitignore` racine ni du `settings.json` racine (`git add` avec chemins explicites uniquement).
- **E2E jamais sur l'écran de l'utilisateur** : uniquement via `app/e2e/resources.ts` (`fakeEnv` pose `SAGE_FAKE=1` et `SAGE_E2E_QUIET=1`, `installQuietMode`) ; lancés par le coordinateur : `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/<fichier>`. Aucune demande de permission macOS ni appel `osascript`/`lsappinfo` en mode factice.
- **Aucune nouvelle dépendance npm** : `powerMonitor`, `dialog`, `child_process.execFile` (sans shell), `lsappinfo`, `osascript` suffisent.
- **Confort visuel** : aucun flash, aucun clignotement, apparition ≤ 200 ms en fondu doux, rien d'animé sous `prefers-reduced-motion: reduce` ni sous `app.animations = "reduit"` ; thème et style des sous-titres existants.
- Confidentialité (spec §4, §5.2) : nom d'app, titre de fenêtre et étiquette de notion sont **non fiables** ; validés par `core/untrusted.ts` avant tout réducteur, chemin, `innerHTML` ou prompt ; nom et titre ne sortent jamais de `electron/frontApp.ts` (ni `log`, ni `console`, ni disque, ni IPC).
- Détection du premier plan : sondage **toutes les 2 000 ms** (`FRONT_POLL_MS = 2000`), jamais plus vite.
- Moments : `resume` et `unlock-screen` regroupés, `MOMENT_MERGE_MS = 60_000`. Messages écrits : ordinaire `NOTE_MS = 30_000`, `NOTE_MAX = 3` visibles. Annonces retenues en `video` : `HELD_MAX = 3`, les plus anciennes abandonnées.
- Après fusion : `cd app && npm run package` (réinstallation), puis `graphify update .`.

### Règles transverses

- **Worktree dédié** préparé par le coordinateur : `git worktree add /private/tmp/sage-contexte -b feat/base-contexte-muet main`, puis `cd /private/tmp/sage-contexte/app && npm ci` (Codex n'a pas de réseau). Jamais de lien symbolique vers `node_modules`.
- **Revue croisée** : chaque diff écrit par Claude (haiku, sonnet, opus) reçoit une revue en lecture seule de Codex ; chaque diff de Codex reçoit une revue de Claude (sonnet, opus pour la sécurité). Pas de tâche dédiée : la revue fait partie de chaque tâche.
- **Codex** : lancé via un agent haiku titré, `codex exec -s workspace-write -C /private/tmp/sage-contexte -o <rapport> "<brief>" < /dev/null` ; sans réseau ni Electron : e2e et paquet vérifiés par le coordinateur. 2 essais Codex, puis le coordinateur corrige.
- Orientation : chaque brief commence par `graphify query "<question>" --budget 1500` / `graphify affected "<fichier>" --depth 2` ; chaque rapport finit par « graphify: N queries ».
- Tâches parallèles dans un seul worktree : pour un exécutant, seules les erreurs de typage dans **ses** fichiers comptent ; le coordinateur relance `npm run typecheck` avant chaque commit.

### Décisions prises pour ce plan (points laissés au constructeur, §7)

- **D1 · « tais-toi »** : aujourd'hui un mot d'arrêt (`_STOP`, `typed.ts`). La spec en fait un mot du mode muet : il **quitte `_STOP`** et devient `mute`. « stop », « arrête », « halte » restent l'arrêt. Une tâche en cours n'est donc plus annulée par « tais-toi » (elle continue, par écrit).
- **D2 · Mots de mode = commande entière** : un mot de mode ne compte que s'il forme toute la commande après le mot d'éveil (ou toute la phrase en écoute). « apprends-moi la récursion » reste une demande normale envoyée à Claude.
- **D3 · Premier plan** : `lsappinfo front` puis `lsappinfo info <ASN>` (aucune permission, `execFile` sans shell, délai 1 500 ms). Titre d'onglet : `osascript` avec un script **fixe par navigateur** (Safari, Google Chrome, Brave Browser, Arc, Microsoft Edge) — le nom non fiable n'est jamais interpolé. Firefox et les autres navigateurs : `autre`. Jeux Steam : chemin du paquet contenant `/steamapps/common/`.
- **D4 · Le Sage au premier plan** (clic sur l'orbe, saisie) ne change pas la catégorie (sinon cliquer pendant une vidéo ferait parler le Sage).
- **D5 · Permission du titre** : une boîte native avec la phrase d'explication s'affiche la première fois qu'un navigateur passe au premier plan après l'onboarding ; la réponse est notée dans `settings.json` (`contexte.titresNavigateur: "oui" | "non"`) et la question n'est jamais reposée. Refus (bouton ou erreur `-1743` de macOS) = navigateur compté `autre`. `NSAppleEventsUsageDescription` ajouté au paquet.
- **D6 · Micro occupé par une autre application : abandonné** pour ce projet. macOS n'expose qu'un drapeau par périphérique (`kAudioDevicePropertyDeviceIsRunningSomewhere`), toujours vrai puisque le Sage écoute en continu ; l'état par processus (`kAudioProcessPropertyIsRunningInput`, macOS 14.2+) demande une aide native compilée. Noté dans `docs/ameliorations.md` (T19), comme le prévoit §5.3.
- **D7 · Motifs de titre** = sous-chaînes sans casse (pas d'expressions régulières venant de `settings.json`, pas de ReDoS).
- **D8 · Attente en `video`** : dans l'orchestrateur, les événements du cerveau sont mis en file dès qu'arrive une confirmation (`confirm`, `kind` `action` ou `continue`) ou un échec (`failed`) pendant `video`, et **tout le flux qui suit** reste en file (ordre conservé) jusqu'à la sortie de la vidéo. La réponse finale (`done`) d'une tâche sans confirmation passe tout de suite, par écrit. Le délai de refus automatique est suspendu par une `PauseGate` tant que la sortie vaut `silence`, puis repart **de zéro**.
- **D9 · Confirmation écrite** : le panneau de confirmation existant reste la surface de sécurité (inchangé) ; en mode écrit, la question devient en plus une note **importante** liée à l'identifiant de confirmation, avec les boutons Oui / Non (/ Oui pour tout si `auto`), qui envoient l'IPC `click` existant. La note disparaît quand la confirmation est résolue, quel que soit le canal (clic, voix, délai).
- **D10 · Étiquette de notion** : champ optionnel `notions` de la sortie structurée existante (`SUMMARY_SCHEMA`) : `[{ nom, difficulte: 1 | 2 | 3 }]`, au plus 3 ; demandé seulement en mode apprendre ; jamais affiché ; enregistré seulement en mode apprendre et pour une tâche de l'utilisateur. `difficulte` stockée = moyenne des valeurs reçues (2 décimales).
- **D11 · Ouverture** : émise au démarrage si l'onboarding n'a pas lieu, sinon à sa fin (`release`) ; si l'écran est verrouillé au démarrage (`powerMonitor.getSystemIdleState(1) === "locked"`), l'ouverture attend le premier `unlock-screen` / `resume` et compte pour lui. Rendue observable par `Orchestrator.moment()` (journal `log("[moments] <kind>")`, sans donnée personnelle) et, en mode factice seulement, `globalThis.__sageMoments`.
- **D12 · `Heard.mode` optionnel** (`mode?: ModeWord | null`) : les fixtures existantes et `FakeVoice` restent valides.

### Review Focus (entrées et échecs que la spécification n'exerce pas)

1. **« tais-toi » pendant une tâche** (ancien mot d'arrêt) : l'utilisateur veut le silence, pas perdre son travail. → muet activé, tâche poursuivie, aucun `stopTask`. Test : T14 « tais-toi during a task mutes without stopping it ».
2. **« stop » pendant une confirmation retenue en `video`** : la file d'événements doit se vider sans jamais montrer la question ni laisser de délai actif. → la tâche s'arrête, la question n'apparaît pas à la sortie, aucune note ne reste. Test : T15 « stop while a confirmation is held: the task ends and the question never shows ».
3. **Alt-tab rapide vidéo ↔ autre** (dix bascules par minute) : fuite d'écouteurs de `PauseGate`, annonces livrées en double, délai qui repart mal. → un seul écouteur par confirmation, délai plein après chaque sortie, annonces livrées une fois. Tests : T11 « 100 pause flips keep one listener and still refuse after a full delay », T15 « flapping between video and code delivers each held announcement once ».
4. **Le Sage lui-même au premier plan pendant une vidéo** (clic sur l'orbe, barre de saisie) : sans garde, la catégorie passerait à `autre` et le Sage parlerait. → catégorie inchangée. Test : T13 « the Sage's own window keeps the previous category ».
5. **`osascript` lent, refusé ou absent ; `lsappinfo` qui renvoie un texte inattendu ou un titre hostile** (caractères de contrôle, `<script>`, 10 000 caractères, fausse confirmation « oui ») : rien ne doit casser ni fuir. → délai 1 500 ms, refus mémorisé pour la session, catégorie `autre`, aucun texte journalisé ni transmis. Tests : T13 « a refused or slow title read counts as autre and is not retried », « never logs nor returns the name or the title » ; T4 « hostile titles are cut, stripped and never throw ».

---

## Carte des fichiers

| Fichier | Rôle | Tâches |
|---|---|---|
| `voice/keywords.py`, `voice/tests/test_keywords.py` (modifiés) | mots de mode, `Heard.mode`, « tais-toi » hors `_STOP` | T1 |
| `voice/tests/mode_phrases.json` (nouveau) | phrases partagées Python / TS (parité) | T1, T2 |
| `voice/README.md` (modifié) | champ `mode` du message `heard` | T19 |
| `app/core/modeWords.ts` (nouveau) | jumeau TS des mots de mode | T2 |
| `app/core/types.ts` (modifié) | `Heard.mode` (T2) ; `Effect` `setMode`, `View.output` (T14) | T2, T14 |
| `app/core/typed.ts`, `app/core/voiceClient.ts` (modifiés) | `mode` pour la saisie et le service vocal | T2 |
| `app/core/untrusted.ts` (nouveau) | validation nom d'app, titre, clés de règles, notions | T4 |
| `app/core/activity.ts` (nouveau) | catégories, valeurs par défaut, classement | T3 |
| `app/core/outputMode.ts` (nouveau) | `Output`, `Channel`, `AideCode`, `keepNewest` | T5 |
| `app/core/moments.ts` (nouveau) | `MomentGate` (ouverture, retour, fusion 60 s) | T6 |
| `app/core/notes.ts` (nouveau) | pile de messages écrits | T7 |
| `app/core/progressionStore.ts` (nouveau), `app/core/secureFile.ts` (modifié) | mémoire de progression chiffrée | T8 |
| `app/core/locales/*.ts` (modifiés) | textes fr + en | T9 |
| `app/core/appSettings.ts` (modifié) | `muet`, `aideCode`, `contexte` | T10 |
| `app/brain/confirm.ts`, `app/brain/task.ts` (modifiés) | `PauseGate`, délai suspendable | T11 |
| `app/brain/prompt.ts`, `app/brain/task.ts`, `app/brain/events.ts` (modifiés) | consigne apprendre, `notions` | T12 |
| `app/electron/frontApp.ts` (nouveau), `app/scripts/package.ts` (modifié) | premier plan, titre d'onglet, permission | T13 |
| `app/core/state.ts`, `app/core/menu.ts`, `app/core/orchestrator.ts` (modifiés) | mots de mode, menu muet / aide | T14 |
| `app/core/tests/orchestratorHarness.ts` (nouveau) | `setup` partagé, extrait de `orchestrator.test.ts` | T14 |
| `app/core/orchestrator.ts` (modifié) | canal de sortie, notes, attente `video`, moments | T15 |
| `app/core/orchestrator.ts` (modifié) | aide → cerveau, notions → progression, effacement | T16 |
| `app/ui/notes.ts` (nouveau), `ui/index.html`, `ui/sage.css`, `ui/render.ts`, `ui/main.ts`, `electron/preload.cts` (modifiés) | pile de messages, indicateur de muet | T17 |
| `app/electron/main.ts` (modifié) | `powerMonitor`, veilleur, tray, IPC, export, progression | T18 |
| `app/e2e/menu.test.ts` (modifié) | 12 nœuds au lieu de 10 | T14 |
| `docs/ameliorations.md`, `docs/PRIVACY.md`, `docs/PRIVACY.fr.md` (modifiés) | micro abandonné, confidentialité du contexte | T19 |
| `app/e2e/contexte.test.ts` (nouveau) | e2e masqués | T20 |

## Séquence et parallélisme

```
A : T1 ‖ T3 ‖ T4 ‖ T5 ‖ T6 ‖ T7 ‖ T9          (fichiers disjoints, tous en parallèle)
    T1 → T2 ; T4 → T8 ; (T3, T4, T5) → T10
B : T11 → T12 (même fichier task.ts)   ‖   T13 (après T3, T4)   ‖   T17 (après T7, T9)   ‖   T19 (à tout moment)
C : T14 (après T2, T5, T9, T10) → T15 (après T6, T7, T11, T14) → T16 (après T8, T12, T15) → T18 (après T13, T16, T17) → T20 → T21
```

- Groupe parallèle 1 : T1, T3, T4, T5, T6, T7, T9.
- Groupe parallèle 2 : T2, T8, T10 (dès que leurs dépendances sont là).
- Groupe parallèle 3 : T11→T12, T13, T17, T19.
- T14, T15, T16 et T18 touchent `orchestrator.ts` / `main.ts` : séquentiels.

---

## Lot A : briques pures

### T1 : mots du mode muet et du mode apprendre (Python) · [Feature][Test]

**Exécutant :** Codex (medium) — mots-clés + pytest, brief fermé, sans Electron. Revue : sonnet.

**Files**
- Modify : `voice/keywords.py` (`_STOP` l. 9, `Heard` l. 17-23, `classify` l. 58-76)
- Create : `voice/tests/mode_phrases.json`
- Test : `voice/tests/test_keywords.py`

**Interfaces**
- Produces :
  ```python
  ModeWord = Literal["mute", "unmute", "learn", "direct"]
  def parse_mode(text: str) -> str | None   # phrase ENTIÈRE normalisée, sinon None
  @dataclass
  class Heard: text; wake; command; stop; confirm; mode: str | None = None
  ```
  `classify` : `mode = parse_mode(command) if wake else parse_mode(text)` ; `asdict(heard)` envoie donc `mode` à l'app sans autre changement de `server.py`.
- Mots (après `normalize`, ancrés `^…$`) :
  - `mute` : `mode muet`, `passe en mode muet`, `tais toi`, `mute`, `mute mode`
  - `unmute` : `tu peux parler`, `mode voix`, `unmute`, `speak`, `you can speak`
  - `learn` : `apprends moi`, `apprend moi`, `mode apprendre`, `teach me`, `learning mode`
  - `direct` : `mode direct`, `direct mode`
- `_STOP` devient `^(?:stop|cancel|arrete(?: toi)?|halte)\b` (D1).
- `mode_phrases.json` : `[{"text": "...", "mode": "mute" | ... | null}]`, au moins 24 entrées : chaque mot ci-dessus, avec accents et ponctuation (« Tais-toi ! », « Apprends-moi. », « Mode muet »), et des non-mots (`"apprends moi la recursion"` → null, `"mode muet et ouvre safari"` → null, `"muet"` → null, `"parler"` → null).

- [ ] **Étape 1 : tests qui échouent** (`voice/tests/test_keywords.py`) :
  ```python
  PHRASES = json.loads((Path(__file__).parent / "mode_phrases.json").read_text())

  @pytest.mark.parametrize("case", PHRASES, ids=lambda c: c["text"])
  def test_parse_mode_shared_phrases(case):
      assert parse_mode(case["text"]) == case["mode"]

  def test_mode_after_wake_word():
      h = classify("Grand Sage, tais-toi !")
      assert (h.wake, h.mode, h.stop) == (True, "mute", False)

  def test_mode_without_wake_word_reads_the_whole_text():
      assert classify("mode direct").mode == "direct"

  def test_mode_requires_the_whole_command():
      assert classify("Grand Sage, apprends-moi la récursion").mode is None

  def test_tais_toi_is_no_longer_stop():
      assert classify("Grand Sage, tais-toi").stop is False

  def test_heard_message_carries_mode():
      assert asdict(classify("Great Sage, unmute"))["mode"] == "unmute"
  ```
  Retirer « tais-toi » d'un éventuel paramètre de `test_stop` (aujourd'hui absent).
- [ ] **Étape 2 :** `cd voice && pytest tests/test_keywords.py -q` → FAIL (`parse_mode` inconnu).
- [ ] **Étape 3 :** implémenter `parse_mode` (une table `{mode: re}` sur `normalize(text)`), le champ `mode`, `_STOP`.
- [ ] **Étape 4 :** `cd voice && pytest -q` → PASS (suite complète).
- [ ] **Étape 5 (coordinateur) :** `git add voice/keywords.py voice/tests/test_keywords.py voice/tests/mode_phrases.json && git commit -m "feat(voice): recognise mute, unmute, learn and direct mode words"`

### T2 : mots de mode côté app (saisie et service vocal) · [Feature][Test]

**Exécutant :** Codex (low) — jumeau TS piloté par la même liste de phrases. Revue : sonnet.

**Files**
- Create : `app/core/modeWords.ts`
- Modify : `app/core/types.ts` (`Heard` l. 17-23), `app/core/typed.ts` (`STOP` l. 5, `typedHeard`), `app/core/voiceClient.ts` (l. 197-201)
- Test : `app/core/tests/modeWords.test.ts` (nouveau), `app/core/tests/typed.test.ts` (l. 27), `app/core/tests/voiceClient.test.ts`

**Interfaces**
- Consumes : `voice/tests/mode_phrases.json` (T1).
- Produces :
  ```ts
  export type ModeWord = "mute" | "unmute" | "learn" | "direct";            // core/modeWords.ts
  export const isModeWord: (v: unknown) => v is ModeWord;
  export function modeOf(text: string): ModeWord | null;                     // norm(text) entier, mêmes motifs que T1
  // core/types.ts
  export interface Heard { text: string; wake: boolean; command: string; stop: boolean; confirm: "yes" | "no" | "all" | null; mode?: ModeWord | null }
  ```
  `typedHeard` ajoute `mode: modeOf(text)` ; `STOP` de `typed.ts` perd `tais toi`. `voiceClient` : `mode: isModeWord(m.mode) ? m.mode : null` (toute autre valeur venant du service = `null`).

- [ ] **Étape 1 : tests qui échouent.**
  - `modeWords.test.ts` : lit `../../../voice/tests/mode_phrases.json` (chemin relatif à `import.meta.url`) ; `it.each(PHRASES)("modeOf(%s) matches the Python reading", (c) => expect(modeOf(c.text)).toBe(c.mode))`.
  - `typed.test.ts` : retirer `"tais-toi"` de « translates stop » ; ajouter `it("typed « tais-toi » is the mute word, not stop", () => expect(typedHeard("tais-toi")).toMatchObject({ stop: false, mode: "mute" }))`.
  - `voiceClient.test.ts` : `it("keeps a known mode and drops anything else", …)` : message `heard` avec `mode: "learn"` → `h.mode === "learn"` ; avec `mode: "rm -rf"` ou `42` → `null`.
- [ ] **Étape 2 :** `cd app && npx vitest run core/tests/modeWords.test.ts core/tests/typed.test.ts core/tests/voiceClient.test.ts` → FAIL.
- [ ] **Étape 3 :** implémenter `modeOf` / `isModeWord`, le champ et les deux lectures.
- [ ] **Étape 4 :** mêmes tests → PASS ; `npm run typecheck`.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(voice): read mode words from typed text and the voice service"` (chemins explicites).

### T3 : classement de l'activité · [Feature][Test]

**Exécutant :** Codex (medium) — classificateur pur, cas exacts. Revue : opus (frontière de confidentialité).

**Files**
- Create : `app/core/activity.ts`
- Test : `app/core/tests/activity.test.ts`

**Interfaces**
- Consumes : `CleanFront` (T4) — **type seul** ; T3 le déclare en `import type` et peut démarrer en parallèle (le coordinateur fusionne T4 avant de lancer le typage).
- Produces :
  ```ts
  export type Category = "video" | "jeu" | "code" | "autre";
  export const isCategory: (v: unknown) => v is Category;
  export interface ContextRules { applications: Record<string, Category>; titres: Record<string, Category> } // clés en minuscules
  export const DEFAULT_RULES: ContextRules;
  export type BrowserKind = "safari" | "chromium";
  export const BROWSERS: Readonly<Record<string, BrowserKind>>; // "safari", "google chrome", "brave browser", "arc", "microsoft edge"
  export function mergeRules(user: Partial<ContextRules>): ContextRules;   // l'utilisateur l'emporte clé par clé
  export function classifyFront(front: CleanFront | null, rules: ContextRules): Category;
  ```
- Valeurs par défaut (spec §5.2) : `applications` = `iina, vlc, quicktime player, tv, netflix` → `video` ; `league of legends, league client, riot client, steam` → `jeu` ; `visual studio code, code, cursor, terminal, iterm2, iterm, xcode` → `code`. `titres` = `youtube, netflix, prime video, disney+, twitch, crunchyroll` → `video`.
- Ordre : `front === null` → `autre` ; nom connu (minuscules) → sa catégorie ; `front.steamGame` → `jeu` ; navigateur (`BROWSERS`) avec `title` contenant un motif (`title.toLowerCase().includes(motif)`, premier motif trouvé dans l'ordre d'insertion) → sa catégorie ; sinon `autre`. Les tables sont lues avec `Object.hasOwn` (une clé `__proto__` ne classe rien).

- [ ] **Étape 1 : tests qui échouent** (`activity.test.ts`) :
  ```ts
  const f = (name: string, title: string | null = null, steamGame = false) => ({ name, title, steamGame });
  it("default apps", () => {
    expect(classifyFront(f("IINA"), DEFAULT_RULES)).toBe("video");
    expect(classifyFront(f("QuickTime Player"), DEFAULT_RULES)).toBe("video");
    expect(classifyFront(f("League of Legends"), DEFAULT_RULES)).toBe("jeu");
    expect(classifyFront(f("Cursor"), DEFAULT_RULES)).toBe("code");
    expect(classifyFront(f("Finder"), DEFAULT_RULES)).toBe("autre");
  });
  it("a browser tab title names the video site", () => {
    expect(classifyFront(f("Safari", "Lo-fi beats - YouTube"), DEFAULT_RULES)).toBe("video");
    expect(classifyFront(f("Brave Browser", "Disney+ | Accueil"), DEFAULT_RULES)).toBe("video");
    expect(classifyFront(f("Google Chrome", "Pull request #12"), DEFAULT_RULES)).toBe("autre");
  });
  it("a title only counts for a browser", () => expect(classifyFront(f("Notes", "YouTube ideas"), DEFAULT_RULES)).toBe("autre"));
  it("a browser without a readable title is autre", () => expect(classifyFront(f("Safari", null), DEFAULT_RULES)).toBe("autre"));
  it("Steam games count as jeu", () => expect(classifyFront(f("Hades", null, true), DEFAULT_RULES)).toBe("jeu"));
  it("user rules win key by key", () => {
    const r = mergeRules({ applications: { vlc: "autre", obsidian: "code" }, titres: { "coursera": "video" } });
    expect(classifyFront(f("VLC"), r)).toBe("autre");
    expect(classifyFront(f("Obsidian"), r)).toBe("code");
    expect(classifyFront(f("Arc", "Coursera – Week 2"), r)).toBe("video");
    expect(classifyFront(f("IINA"), r)).toBe("video");
  });
  it("prototype keys classify nothing", () => expect(classifyFront(f("__proto__"), DEFAULT_RULES)).toBe("autre"));
  it("null front is autre", () => expect(classifyFront(null, DEFAULT_RULES)).toBe("autre"));
  ```
- [ ] **Étape 2 :** `cd app && npx vitest run core/tests/activity.test.ts` → FAIL.
- [ ] **Étape 3 :** implémenter.
- [ ] **Étape 4 :** PASS ; `npm run typecheck`.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(orchestrator): classify the foreground app into video, game, code or other"`

### T4 : validation des données non fiables · [Sec][Test]

**Exécutant :** opus — frontière de sécurité (nom d'app, titre, clés de réglage, étiquette de notion). Revue : Codex (lecture seule).

**Files**
- Create : `app/core/untrusted.ts`
- Test : `app/core/tests/untrusted.test.ts`

**Interfaces**
- Produces :
  ```ts
  export interface CleanFront { name: string; title: string | null; steamGame: boolean }
  export interface Notion { nom: string; difficulte: 1 | 2 | 3 }
  export function cleanAppName(raw: unknown): string | null;  // NFC, contrôles/bidi retirés, trim, 1..80 car., sans "/" ni ":"
  export function cleanTitle(raw: unknown): string | null;    // NFC, contrôles/bidi/retours retirés, trim, coupé à 300 car., "" → null
  export function cleanRuleKey(raw: unknown): string | null;  // clés de settings : /^[\p{L}\p{N} .+&'’-]{1,60}$/u après trim, en minuscules
  export function cleanNotion(raw: unknown): string | null;   // minuscules NFC, /^\p{L}[\p{L}\p{M}' -]{1,31}$/u, ≤ 3 mots, pas de chiffre
  export function cleanNotions(raw: unknown): Notion[];       // tableau ≤ 3 objets { nom, difficulte ∈ {1,2,3} } ; le reste est ignoré, doublons fusionnés
  ```
  Caractères retirés : `U+0000–001F`, `U+007F–009F`, `U+200B–200F`, `U+2028–202E`, `U+2066–2069`, `U+FEFF`. Aucune fonction ne lève d'exception.

- [ ] **Étape 1 : tests qui échouent** (`untrusted.test.ts`) :
  - `it("app names: trimmed, controls stripped, length and separators bounded")` : `cleanAppName("  Safari‎ ")` → `"Safari"` ; `"a".repeat(81)`, `"../x"`, `"a:b"`, `""`, `42`, `null` → `null`.
  - `it("hostile titles are cut, stripped and never throw")` : `cleanTitle("<script>alert(1)</script>‮")` → `"<script>alert(1)</script>"` (le texte n'est jamais interprété, seulement comparé) ; `cleanTitle("x".repeat(10_000))!.length === 300` ; `cleanTitle("a\nb\u0000c")` → `"abc"` ; `cleanTitle({})` → `null`.
  - `it("rule keys are short, lowercased names")` : `"VLC"` → `"vlc"`, `"Disney+"` → `"disney+"`, `"__proto__"` → `null`, `".*"` → `null`, `"a".repeat(61)` → `null`.
  - `it("a notion is a short word group, never code nor a path")` : `"Récursion"` → `"récursion"`, `"tri rapide"` → `"tri rapide"` ; `"src/app.ts"`, `"x = 1"`, `"for (i)"`, `"\`ls\`"`, `"un deux trois quatre"`, `"tests2"`, `"__proto__"`, `"a"` → `null`.
  - `it("cleanNotions keeps at most three valid tags with a difficulty of 1 to 3")` : entrée de 5 objets dont `{nom:"tests",difficulte:4}`, `{nom:"src/x",difficulte:1}`, `{nom:"Tests",difficulte:2}`, `{nom:"tri",difficulte:1}`, `{nom:"graphes",difficulte:3}` → `[{nom:"tests",difficulte:2},{nom:"tri",difficulte:1},{nom:"graphes",difficulte:3}]` ; `"oops"` → `[]`.
- [ ] **Étape 2 :** `cd app && npx vitest run core/tests/untrusted.test.ts` → FAIL.
- [ ] **Étape 3 :** implémenter.
- [ ] **Étape 4 :** PASS ; `npm run typecheck`.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(security): validate untrusted app names, window titles and notion tags"`

### T5 : règles de sortie (voix, écrit, silence) · [Feature][Test]

**Exécutant :** Codex (low) — réducteur pur. Revue : sonnet.

**Files**
- Create : `app/core/outputMode.ts`
- Test : `app/core/tests/outputMode.test.ts`

**Interfaces**
- Consumes : `Category` (T3, `import type`).
- Produces :
  ```ts
  export type Output = "voix" | "ecrit" | "silence";
  export type Channel = "voix" | "ecrit" | "attente";
  export type AideCode = "direct" | "apprendre";
  export const isAideCode: (v: unknown) => v is AideCode;
  export interface OutputState { manual: boolean; category: Category }
  export const HELD_MAX = 3;
  export function outputOf(s: OutputState): Output;               // video → silence ; manual || jeu → ecrit ; sinon voix
  export function autoMuted(s: OutputState): boolean;             // category === "jeu"
  export function channelFor(out: Output, solicited: boolean): Channel;
  export function keepNewest<T>(queue: readonly T[], max?: number): T[]; // garde les `max` (défaut HELD_MAX) plus récents, ordre conservé
  ```

- [ ] **Étape 1 : tests qui échouent** :
  - `it("video wins over mute, mute over normal")` : table complète `manual × category` (8 cas) → `outputOf` attendu (`video` → `silence` quel que soit `manual`).
  - `it("only a solicited line goes out during video, in writing")` : `channelFor("silence", true) === "ecrit"`, `channelFor("silence", false) === "attente"`, `channelFor("ecrit", false) === "ecrit"`, `channelFor("voix", false) === "voix"`.
  - `it("auto mute is the game only")` : `autoMuted({manual:false,category:"jeu"})` vrai, `"code"` faux.
  - `it("keepNewest drops the oldest")` : `keepNewest([1,2,3,4,5])` → `[3,4,5]` ; `keepNewest([1])` → `[1]` ; l'entrée n'est pas modifiée.
- [ ] **Étape 2 → 4 :** `cd app && npx vitest run core/tests/outputMode.test.ts` FAIL, implémenter, PASS.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(orchestrator): decide between voice, writing and silence"`

### T6 : moments de parole · [Feature][Test]

**Exécutant :** Codex (low) — réducteur pur à horloge injectée. Revue : sonnet.

**Files**
- Create : `app/core/moments.ts`
- Test : `app/core/tests/moments.test.ts`

**Interfaces**
- Produces :
  ```ts
  export type MomentKind = "ouverture" | "retour";
  export interface Moment { kind: MomentKind; at: number }
  export const MOMENT_MERGE_MS = 60_000;
  export class MomentGate {
    constructor(o: { startLocked: boolean });
    /** App ready and onboarding over: « ouverture », or null while the screen was locked at start (held for the first wake). */
    open(at: number): Moment | null;
    /** powerMonitor resume / unlock-screen: the held opening, else « retour » unless a moment was emitted < 60 s ago. */
    wake(at: number): Moment | null;
  }
  ```
  `open` n'émet qu'une fois par instance ; `wake` avant `open` ne fait rien (l'onboarding n'est pas fini).

- [ ] **Étape 1 : tests qui échouent** :
  - `it("opening once at launch")` : `new MomentGate({startLocked:false}).open(0)` → `{kind:"ouverture",at:0}` ; second `open(5)` → `null`.
  - `it("resume then unlock within 60 s is one return")` : après `open(0)`, `wake(100_000)` → retour ; `wake(130_000)` → `null` ; `wake(190_001)` → retour.
  - `it("a wake within 60 s of the opening is merged into it")` : `open(0)`, `wake(30_000)` → `null`.
  - `it("locked at start: the opening waits and becomes the first unlock")` : `startLocked:true` ; `open(0)` → `null` ; `wake(5_000)` → `{kind:"ouverture",at:5_000}` ; `wake(20_000)` → `null`.
  - `it("no wake before the opening")` : `wake(1)` avant `open` → `null`.
- [ ] **Étape 2 → 4 :** FAIL, implémenter, PASS.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(orchestrator): emit opening and return moments with a 60 s merge"`

### T7 : pile de messages écrits · [Feature][Test]

**Exécutant :** Codex (medium) — réducteur pur. Revue : opus (une confirmation ne doit jamais disparaître).

**Files**
- Create : `app/core/notes.ts`
- Test : `app/core/tests/notes.test.ts`

**Interfaces**
- Produces :
  ```ts
  export interface NoteConfirm { kind: "action" | "continue"; allowAll: boolean }
  export interface Note { id: string; jp: string; fr: string; important: boolean; at: number; confirm?: NoteConfirm }
  export interface NoteStack { visible: Note[]; waiting: Note[] }  // visible : du plus ancien au plus récent
  export const NOTE_MS = 30_000;
  export const NOTE_MAX = 3;
  export const EMPTY_NOTES: NoteStack;
  export function pushNote(s: NoteStack, n: Note): NoteStack;
  export function closeNote(s: NoteStack, id: string): NoteStack;           // remonte le premier `waiting`
  export function expireNotes(s: NoteStack, now: number): NoteStack;        // ordinaires dont at + NOTE_MS <= now
  export function nextExpiry(s: NoteStack): number | null;
  export function keepConfirms(s: NoteStack, open: ReadonlySet<string>): NoteStack; // ferme les notes `confirm` dont l'id n'est plus ouvert
  ```
  Règles : même `id` → remplacé sur place ; pile pleine → l'ordinaire visible le plus ancien sort ; s'il n'y a que des importants : un nouvel important va dans `waiting` (jamais perdu), un nouvel ordinaire est abandonné. Aucune fonction ne modifie son entrée.

- [ ] **Étape 1 : tests qui échouent** :
  - `it("an ordinary note leaves after 30 s, an important one stays")`.
  - `it("at most three visible; the oldest ordinary leaves first")` : pousser `o1, i1, o2, o3` → visibles `[i1, o2, o3]`.
  - `it("three important notes: a fourth waits and shows when one closes, an ordinary one is dropped")`.
  - `it("a confirmation note never disappears by time")` : `expireNotes(s, at + 10 * NOTE_MS)` la garde.
  - `it("keepConfirms closes answered confirmations only")`.
  - `it("same id replaces in place")` ; `it("nextExpiry is the earliest ordinary deadline, null without one")`.
- [ ] **Étape 2 → 4 :** `cd app && npx vitest run core/tests/notes.test.ts` FAIL, implémenter, PASS.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(ui): keep a stack of written messages that never drops a confirmation"`

### T8 : mémoire de progression chiffrée · [Feature][Test]

**Exécutant :** Codex (medium) — magasin avec tests, sur le modèle de `memoryStore.ts`. Revue : opus (chiffrement, export).

**Files**
- Create : `app/core/progressionStore.ts`
- Modify : `app/core/secureFile.ts:110` (`PROTECTED_DATA_FILES` += `"progression.json"`)
- Test : `app/core/tests/progressionStore.test.ts`, `app/core/tests/noPlainAccess.test.ts` (`STORES` += `progressionStore.ts`, `PATH_VARS` += `progressionFile`), `app/core/tests/protectedStores.test.ts`

**Interfaces**
- Consumes : `readProtected`, `writeProtected` (`protectedStore.ts`) ; `Notion`, `cleanNotion` (T4).
- Produces :
  ```ts
  export interface NotionStat { vues: number; dernier: string; difficulte: number }  // ISO ; moyenne 1..3, 2 décimales
  export interface ProgressionData { version: 1; notions: Record<string, NotionStat> }
  export const EMPTY_PROGRESSION: ProgressionData;
  export const MAX_NOTIONS = 200;
  export function recordNotions(d: ProgressionData, notions: Notion[], now: Date): ProgressionData; // au-delà de 200 : le plus ancien `dernier` sort
  export function loadProgression(path: string, now?: Date): { data: ProgressionData; warning: string | null; locked?: true };
  export function saveProgression(path: string, d: ProgressionData): boolean;
  ```
  `coerce` relit chaque clé par `cleanNotion` (clé refusée = ignorée), `vues` entier ≥ 1, `difficulte` dans [1, 3]. Messages d'avertissement : clés existantes `memoryStore.locked`, `memoryStore.setAside`, `memoryStore.cannotSetAside` (aucun nouveau texte). Fichier JSON abîmé : mis de côté comme `loadMemory`.

- [ ] **Étape 1 : tests qui échouent** :
  - `it("records a notion: count, last seen, mean difficulty")` : `récursion` 3 puis 1 → `{ vues: 2, difficulte: 2 }`.
  - `it("keeps at most 200 notions, the least recently seen leaves")`.
  - `it("round trip through the codec, file mode 0600, no plaintext")` (même forme que `protectedStores.test.ts` l. 54).
  - `it("a locked file is never written")` ; `it("hand-edited bad keys and values are dropped")` (`"src/x"`, `vues: -1`, `difficulte: 9`).
  - `noPlainAccess` : les gardes existantes passent avec les nouvelles entrées.
- [ ] **Étape 2 → 4 :** `cd app && npx vitest run core/tests/progressionStore.test.ts core/tests/noPlainAccess.test.ts core/tests/protectedStores.test.ts` FAIL, implémenter, PASS.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(memory): add the encrypted learning progress store"`

### T9 : textes fr / en · [Feature][Test]

**Exécutant :** Codex (low) — chaînes i18n, parité vérifiée par les tests existants. Revue : sonnet (ton du Sage).

**Files**
- Modify : `app/core/locales/fr.ts`, `en.ts`, `fr.ui.ts`, `en.ui.ts`, `fr.electron.ts`, `en.electron.ts`, `fr.brain.ts`, `en.brain.ts`
- Test : `app/core/tests/i18n.test.ts` (existant, inchangé)

**Interfaces** — clés exactes (fr / en) :

| Clé | fr | en |
|---|---|---|
| `orchestrator.mute.on` | Mode muet : je t'écris au lieu de parler. | Mute mode: I'll write instead of speaking. |
| `orchestrator.mute.off` | Je reparle à voix haute. | Speaking aloud again. |
| `orchestrator.mute.stillAuto` | Je reste muet tant que le jeu est ouvert. | I'll stay quiet while the game is open. |
| `orchestrator.aide.apprendre` | Mode apprendre : je t'explique le pourquoi et je te guide par indices. | Learning mode: I'll explain the why and guide you with hints. |
| `orchestrator.aide.direct` | Mode direct : je te donne la réponse. | Direct mode: I'll give you the answer. |
| `menu.mute` | Mode muet | Mute mode |
| `menu.on` / `menu.off` | activé / désactivé | on / off |
| `menu.aide` | Aide au code | Coding help |
| `menu.aide.direct` / `menu.aide.apprendre` | Direct / Apprendre | Direct / Learn |
| `ui.notes.close` | Fermer | Close |
| `ui.notes.yes` / `ui.notes.no` / `ui.notes.all` | Oui / Non / Oui pour tout | Yes / No / Yes to all |
| `ui.notes.muted` | Muet | Muted |
| `ui.notes.label` | Messages du {name} | Messages from the {name} |
| `tray.mute` | Mode muet | Mute mode |
| `tray.aide` / `tray.aide.direct` / `tray.aide.apprendre` | Aide au code / Direct / Apprendre | Coding help / Direct / Learn |
| `dialog.titles.message` | Savoir quand tu regardes une vidéo ? | Know when you're watching a video? |
| `dialog.titles.detail` | Pour se taire pendant YouTube, Netflix…, le {name} lit seulement le titre de l'onglet actif de ton navigateur. Il reste en mémoire vive : jamais enregistré, journalisé ni envoyé. macOS va te demander l'autorisation. | To stay quiet during YouTube, Netflix…, the {name} only reads the active tab's title in your browser. It stays in memory: never saved, logged or sent. macOS will ask for permission. |
| `dialog.titles.allow` / `dialog.titles.deny` | Continuer / Pas maintenant | Continue / Not now |
| `brain.prompt.apprendre` | Mode APPRENDRE : l'utilisateur veut progresser. Explique le pourquoi, guide-le par indices et questions courtes ; n'écris pas la solution complète sauf s'il la demande explicitement. | LEARNING mode: the user wants to improve. Explain the why, guide with hints and short questions; do not write the full solution unless explicitly asked. |
| `brain.prompt.notions` | - notions : 0 à 3 notions de programmation abordées (1 à 3 mots, sans code ni chemin), chacune avec difficulte 1 (facile), 2 ou 3 (difficile) pour l'utilisateur. | - notions: 0 to 3 programming notions covered (1 to 3 words, no code or path), each with difficulte 1 (easy), 2 or 3 (hard) for the user. |

`{name}` suit la règle existante du nom (« Grand Sage » / « Great Sage », test « the character's name follows the language »).

- [ ] **Étape 1 :** ajouter les clés en fr seulement → `cd app && npx vitest run core/tests/i18n.test.ts` → FAIL « en has exactly the keys of fr ».
- [ ] **Étape 2 :** ajouter l'anglais → PASS ; `npx vitest run core/tests/noFrenchLiterals.test.ts` → PASS.
- [ ] **Étape 3 (coordinateur) :** `git commit -m "feat(ui): add mute, coding help and tab title texts in French and English"`

### T10 : réglages `muet`, `aideCode`, `contexte` · [Feature][Test]

**Exécutant :** Codex (medium) — schéma de réglages avec tests. Revue : opus (entrées hostiles de `settings.json`).

**Files**
- Modify : `app/core/appSettings.ts` (`AppSettings`, `APP_DEFAULTS`, `loadAppSettings`, nouvelles fonctions `save*`)
- Test : `app/core/tests/appSettings.test.ts`

**Interfaces**
- Consumes : `Category`, `isCategory`, `ContextRules` (T3) ; `cleanRuleKey` (T4) ; `AideCode`, `isAideCode` (T5).
- Produces :
  ```ts
  // AppSettings +=
  muet: boolean;                       // settings.json app.muet (manuel, mémorisé) — défaut false
  aideCode: AideCode;                  // app.aideCode — défaut "direct"
  contexte: Partial<ContextRules>;     // contexte.applications / contexte.titres validés — défaut {}
  titresNavigateur: "oui" | "non" | null; // contexte.titresNavigateur — défaut null (jamais demandé)
  export function saveMuet(on: boolean, path?: string): void;
  export function saveAideCode(v: AideCode, path?: string): void;      // RangeError, rien écrit, hors enum
  export function saveTitresNavigateur(v: "oui" | "non", path?: string): void;
  ```
  Validation de `contexte.applications` / `titres` : objet, au plus 100 entrées chacun, clé passée par `cleanRuleKey`, valeur `isCategory` ; tout le reste ignoré sans erreur. Écriture atomique par `update` existant, autres clés intactes.

- [ ] **Étape 1 : tests qui échouent** :
  - `it("defaults: not muted, direct help, no context rules, titles never asked")`.
  - `it("reads muet, aideCode and valid context rules")`.
  - `it("hostile context rules are dropped: bad categories, regex-like keys, __proto__, more than 100")` (`{"__proto__":"video"}`, `{".*":"jeu"}`, `{"vlc":"film"}`, 150 entrées → 100 gardées).
  - `it("saveMuet / saveAideCode / saveTitresNavigateur change only their key")` ; `it("saveAideCode refuses an unknown value and writes nothing")`.
- [ ] **Étape 2 → 4 :** `cd app && npx vitest run core/tests/appSettings.test.ts` FAIL, implémenter, PASS.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(orchestrator): persist mute, coding help mode and context rules"`

---

## Lot B : cerveau et détection

### T11 : délai de confirmation suspendable · [Feature][Test]

**Exécutant :** opus — logique de pause / délai des confirmations (sécurité : un refus par défaut ne doit jamais se perdre). Revue : Codex.

**Files**
- Modify : `app/brain/confirm.ts` (`withTimeout` l. 16-33), `app/brain/task.ts` (`RunTaskOptions`, l. 101), `app/core/orchestrator.ts` (`RunExtra` l. 72-77, type seul)
- Test : `app/brain/tests/confirmPause.test.ts` (nouveau), `app/brain/tests/task.test.ts`

**Interfaces**
- Produces :
  ```ts
  export interface PauseGate { paused(): boolean; onChange(cb: (paused: boolean) => void): () => void } // renvoie le désabonnement
  export function withTimeout(confirmer: Confirmer, ms: number, gate?: PauseGate): Confirmer;
  // RunTaskOptions += pause?: PauseGate ; RunExtra += pause?: PauseGate ; aide?: AideCode (lu par T12/T16)
  ```
  Règle : le minuteur ne tourne que si `!gate.paused()` ; passage en pause = minuteur annulé ; sortie de pause = **nouveau** minuteur de `ms` entiers ; `abort` refuse tout de suite même en pause ; désabonnement à la fin (réponse, abort, délai). Sans `gate` : comportement actuel identique.

- [ ] **Étape 1 : tests qui échouent** (`confirmPause.test.ts`, `vi.useFakeTimers()`, porte factice `{ paused, set(v) }`) :
  ```ts
  it("does not count down while paused and restarts from zero on release", async () => {
    gate.set(true);
    const p = withTimeout(never, 30_000, gate)(req, ctrl.signal);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(settled(p)).toBe(false);
    gate.set(false);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(settled(p)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toBe(false);
  });
  it("a pause mid-wait throws away the elapsed time", …);   // 20 s, pause, reprise : refus à 20 + 30 s, pas à 30 s
  it("abort refuses at once even while paused", …);
  it("an answer during the pause still resolves", …);     // confirmer résout true pendant la pause → true
  it("100 pause flips keep one listener and still refuse after a full delay", …); // compteur d'abonnés ≤ 1, 0 après la fin
  it("without a gate, unchanged", …);                      // 30 ms → false
  ```
  `task.test.ts` : `it("passes the pause gate to the confirmation timeout")` — `confirmTimeoutMs: 30`, porte en pause, `never` : aucun `confirmed` après 100 ms ; reprise : `confirmed ok:false` après 30 ms.
- [ ] **Étape 2 :** `cd app && npx vitest run brain/tests/confirmPause.test.ts brain/tests/task.test.ts` → FAIL.
- [ ] **Étape 3 :** implémenter dans `confirm.ts` ; `runTask` passe `o.pause`.
- [ ] **Étape 4 :** PASS ; `npm run typecheck`.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(brain): suspend the confirmation timeout while a video is in front"`

### T12 : consigne « apprendre » et étiquettes de notion · [Sec][Test]

**Exécutant :** opus — modification du prompt et de la sortie structurée (données non fiables vers le magasin). Revue : Codex.

**Files**
- Modify : `app/brain/prompt.ts` (`sageInstructions` l. 56), `app/brain/task.ts` (`SUMMARY_SCHEMA` l. 12-31, `parseSummary` l. 59-67, appel l. 191), `app/brain/events.ts` (`Summary`)
- Test : `app/brain/tests/prompt.test.ts`, `app/brain/tests/promptLanguage.test.ts`, `app/brain/tests/task.test.ts`

**Interfaces**
- Consumes : `AideCode` (T5), `cleanNotions`, `Notion` (T4), clés `brain.prompt.apprendre`, `brain.prompt.notions` (T9), `RunTaskOptions.aide` (ajouté ici).
- Produces :
  ```ts
  export function sageInstructions(mode: Mode, preferences?: string[], now?: Date, memory?: MemoryContext, aide?: AideCode): string; // défaut "direct"
  // Summary += notions?: Notion[]   (jamais affiché)
  // SUMMARY_SCHEMA.properties.notions = { type: "array", maxItems: 3, items: { type: "object",
  //   properties: { nom: { type: "string", maxLength: 40 }, difficulte: { type: "integer", enum: [1, 2, 3] } },
  //   required: ["nom", "difficulte"], additionalProperties: false } }   — PAS dans `required`
  ```
  En `apprendre` : `brain.prompt.apprendre` est inséré juste après la ligne de mode (`analyse` / `execution`), `brain.prompt.notions` juste après `brain.prompt.chips`. En `direct` : chaîne **identique octet pour octet** à aujourd'hui. Le texte d'une notion n'entre jamais dans un prompt.

- [ ] **Étape 1 : tests qui échouent** :
  - `prompt.test.ts` : `it("direct mode is byte-identical to the current prompt")` (comparer `sageInstructions("execution", [], NOW, {})` et `sageInstructions("execution", [], NOW, {}, "direct")`) ; `it("learning mode adds the guidance after the mode line and asks for notions")` (indices des lignes).
  - `promptLanguage.test.ts` : `it("learning lines follow the interface language")` (en : contient « LEARNING mode »).
  - `task.test.ts` : `it("SUMMARY_SCHEMA does not require notions")` ; `it("parseSummary keeps up to three clean notions and drops code, paths and long tags")` (`[{nom:"src/a.ts",difficulte:1},{nom:"Récursion",difficulte:3}]` → `[{nom:"récursion",difficulte:3}]`) ; `it("a summary without notions has no notions key")` ; `it("runTask passes the coding help mode to the system prompt")`.
- [ ] **Étape 2 → 4 :** `cd app && npx vitest run brain/tests` FAIL, implémenter, PASS.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(brain): add the learning mode guidance and notion tags"`

### T13 : lecture du premier plan et du titre d'onglet · [Sec][Test]

**Exécutant :** opus — frontière de confidentialité (nom et titre ne quittent jamais ce module) et permission macOS. Revue : Codex.

**Files**
- Create : `app/electron/frontApp.ts`
- Modify : `app/scripts/package.ts:93-96` (`NSAppleEventsUsageDescription`)
- Test : `app/electron/tests/frontApp.test.ts`

**Interfaces**
- Consumes : `cleanAppName`, `cleanTitle`, `CleanFront` (T4) ; `classifyFront`, `BROWSERS`, `ContextRules`, `Category` (T3).
- Produces :
  ```ts
  export const FRONT_POLL_MS = 2000;
  export const EXEC_TIMEOUT_MS = 1500;
  export type Exec = (cmd: "/usr/bin/lsappinfo" | "/usr/bin/osascript", args: string[], timeoutMs: number) => Promise<string>; // rejette en cas d'erreur ; err.code / stderr porte -1743
  export function parseFront(info: string): { name: string | null; bundlePath: string | null }; // 1re ligne `"Nom" ASN:…`, ligne `bundle path="…"`
  export function titleArgs(kind: BrowserKind, app: "Safari" | "Google Chrome" | "Brave Browser" | "Arc" | "Microsoft Edge"): string[]; // ["-e", <script fixe>]
  export interface TitleAccess { state(): "oui" | "non" | null; ask(): Promise<"oui" | "non"> } // ask : boîte native T9 + saveTitresNavigateur (T18)
  export class ContextWatcher {
    constructor(o: { exec: Exec; rules: () => ContextRules; titles: TitleAccess; onCategory: (c: Category) => void;
      selfNames: readonly string[]; mayAsk: () => boolean; intervalMs?: number });
    start(): void; stop(): void;
    /** One poll (tests and the timer). */ tick(): Promise<void>;
  }
  ```
  Comportement : `lsappinfo front` → ASN validé `^ASN:0x[0-9a-f]+-0x[0-9a-f]+:$` → `lsappinfo info <ASN>` → `parseFront` → `cleanAppName` ; `steamGame = bundlePath?.includes("/steamapps/common/")`. Nom dans `selfNames` (« Grand Sage », « Great Sage », « Electron ») → aucun appel `onCategory` (D4). Navigateur connu : titre lu seulement si `titles.state() === "oui"` ; si `null` et `mayAsk()` → `await titles.ask()` une fois ; erreur `-1743` → refus mémorisé pour la session. `onCategory` appelé **seulement quand la catégorie change**. Une seule lecture en vol (pas de chevauchement). Aucun `console`, aucun `log`, aucune exception sortante ; seule la catégorie sort.
  `scripts/package.ts` : `NSAppleEventsUsageDescription: "Le Grand Sage lit seulement le titre de l'onglet actif pour se taire pendant une vidéo. Rien n'est enregistré ni envoyé."` (texte de paquet, déjà en français comme `NSMicrophoneUsageDescription`, permis par la liste existante de `noFrenchLiterals` ; sinon l'y ajouter avec la raison « Info.plist »).

- [ ] **Étape 1 : tests qui échouent** (`frontApp.test.ts`, `exec` factice qui enregistre ses appels) :
  - `it("parses lsappinfo output, quotes and bundle path")` (sortie réelle relevée : `"Warp" ASN:0x0-0x996996: (in front)` / `bundle path="/Applications/Warp.app"`) ; `it("unexpected text gives nulls")`.
  - `it("reports a category only when it changes")` : IINA, IINA, Cursor → `["video", "code"]`.
  - `it("the Sage's own window keeps the previous category")` : IINA puis « Grand Sage » → `["video"]`.
  - `it("reads the tab title only after a yes, with a fixed script")` : Safari + `state:"oui"` → appel `osascript` dont les arguments ne contiennent **pas** le nom renvoyé par `lsappinfo` mais le script fixe Safari ; titre « x - YouTube » → `video`.
  - `it("asks once, only when allowed, and never when refused")` : `state:null`, `mayAsk:false` → aucun `ask`, `autre` ; `mayAsk:true` → `ask` appelé une fois sur trois ticks.
  - `it("a refused or slow title read counts as autre and is not retried")` : `osascript` rejette avec `-1743` → `autre`, ticks suivants : aucun nouvel appel `osascript` ; délai dépassé → `autre`.
  - `it("never logs nor returns the name or the title")` : espions `console.*`, `process.stdout.write`, `process.stderr.write` jamais appelés ; `onCategory` reçoit seulement des `Category`.
  - `it("a malformed ASN is never passed on")` : `lsappinfo front` → `"; rm -rf /"` → aucun second appel.
  - `it("polls every 2 s, never faster, and one read at a time")` (fake timers, `exec` lent).
- [ ] **Étape 2 → 4 :** `cd app && npx vitest run electron/tests/frontApp.test.ts` FAIL, implémenter, PASS ; `npm run typecheck`.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(electron): read the foreground app and the active tab title without keeping them"`

### T17 : pile de messages et indicateur de muet dans l'écran de l'orbe · [Feature][Test]

**Exécutant :** sonnet — composition d'interface ordinaire. Revue : Codex. Validation visuelle de l'utilisateur sur capture (spec §7).

**Files**
- Create : `app/ui/notes.ts`
- Modify : `app/ui/index.html` (près de `#subtitle` l. 94 : `<div id="notes" aria-live="polite"></div>` et `<span id="mute-mark" hidden></span>` dans l'orbe), `app/ui/sage.css`, `app/ui/render.ts` (`root.dataset.output`, `#mute-mark`), `app/ui/main.ts` (`onNotes`), `app/electron/preload.cts`
- Test : `app/ui/tests/notes.test.ts` (happy-dom), `app/ui/tests/render.test.ts`, `app/ui/tests/animationRules.test.ts`

**Interfaces**
- Consumes : `Note` (T7), clés `ui.notes.*` (T9), `View.output?: Output` (déclaré ici dans `core/types.ts` si T14 n'est pas encore fusionné ; T14 le réutilise).
- Produces :
  ```ts
  export function showNotes(doc: Document, notes: readonly Note[], act: { close(id: string): void; answer(id: string, ok: boolean, all: boolean): void }): void;
  // preload : onNotes(cb: (notes: unknown) => void) sur le canal "notes" ; closeNote(id: string) → ipcRenderer.send("note-close", String(id))
  // les réponses Oui / Non / Oui pour tout passent par l'existant window.sage.click(id, ok, all)
  ```
  Rendu : `li.note[data-id][data-important]` avec `.jp` et `.fr` en `textContent` (jamais `innerHTML`) ; bouton Fermer sur les notes importantes sans `confirm` ; boutons Oui / Non (et Oui pour tout si `allowAll`) sur les notes `confirm` ; empilement vertical sous l'orbe, le plus récent en bas ; style des sous-titres (police, couleurs du thème). Indicateur : `#mute-mark` visible si `view.output === "ecrit"`, petit et discret (forme proposée : kanji 黙 dans un cercle fin, opacité 0.7), `aria-label = t("ui.notes.muted")`. Apparition : fondu 180 ms, aucun mouvement ; `@media (prefers-reduced-motion: reduce)` et `[data-animations="reduit"]` → aucune transition.

- [ ] **Étape 1 : tests qui échouent** :
  - `it("renders notes as text only")` : `fr: "<img src=x onerror=1>"` → aucun élément `img`, `textContent` égal.
  - `it("a confirmation note offers yes and no, and yes to all only when allowed")` ; clic Oui → `answer("c1", true, false)`.
  - `it("an important note can be closed; an ordinary one has no button")`.
  - `it("re-rendering the same notes keeps the nodes (no flash)")` : même `id` → même nœud DOM.
  - `render.test.ts` : `it("the mute mark shows only in writing mode")`.
  - `animationRules.test.ts` : la règle existante couvre `#notes` (pas d'animation sous mouvement réduit).
- [ ] **Étape 2 → 4 :** `cd app && npx vitest run ui/tests/notes.test.ts ui/tests/render.test.ts ui/tests/animationRules.test.ts` FAIL, implémenter, PASS.
- [ ] **Étape 5 :** capture masquée par l'e2e T20 (`page.screenshot` sur la fenêtre cachée) montrée à l'utilisateur pour valider la forme de l'indicateur et de la pile.
- [ ] **Étape 6 (coordinateur) :** `git commit -m "feat(ui): show written messages and a quiet mute mark near the orb"`

---

## Lot C : câblage

### T14 : mots de mode dans le réducteur et menu muet / aide · [Feature][Test]

**Exécutant :** opus — câblage de l'orchestrateur et du réducteur (un mot ne doit jamais approuver ni annuler par erreur). Revue : Codex.

**Files**
- Create : `app/core/tests/orchestratorHarness.ts` (extrait `setup`, `say`, `endSpeech`, `askConfirm`, `tick` de `orchestrator.test.ts` l. 55-106, exportés ; `setup(opts: Partial<OrchestratorOptions> & {...})`, `ui.notes` capturé)
- Modify : `app/core/tests/orchestrator.test.ts` (importe le harnais), `app/core/types.ts` (`Effect`, `View.output`), `app/core/state.ts` (cas `heard` l. 323-348), `app/core/menu.ts` (`MenuKey`, `WORDS.main`), `app/core/orchestrator.ts` (`SelfPort`, `menuView` l. 1001-1015, `run` : `setMode`), `app/e2e/menu.test.ts:20` (10 → 12)
- Test : `app/core/tests/state.test.ts`, `app/core/tests/menuWords.test.ts`, `app/core/tests/orchestratorModes.test.ts` (nouveau)

**Interfaces**
- Consumes : `ModeWord` (T2), `AideCode`, `outputOf`, `autoMuted` (T5), clés T9, `saveMuet`/`saveAideCode` (T10, via `SelfPort`).
- Produces :
  ```ts
  // core/types.ts
  | { type: "setMode"; mode: ModeWord }                               // Effect
  // View += output?: Output; aide?: AideCode
  // core/menu.ts : MenuKey += "muet" | "aide" ; WORDS.main += ["muet", /\b(?:muet|mute)\b/], ["aide", /\b(?:aide au code|coding help|apprendre|learn)\b/]
  // SelfPort += muet?(): boolean; setMuet?(on: boolean): void; aideCode?(): AideCode; setAideCode?(v: AideCode): void;
  // Orchestrator : private output: OutputState (manual lu de self.muet?() au constructeur, category "autre") ; private aide: AideCode
  // Orchestrator (public) : setMode(mode: ModeWord): void — même traitement que l'effet setMode (tray, T18)
  ```
  Réducteur : un `heard` avec `mode` non nul, quand il forme la commande (`h.wake && h.command` ou phase `ecoute`, ou phases actives `reflexion`/`travail`/`confirmation` avec `h.wake`), renvoie `{ state: <inchangé, ou rest(s) depuis ecoute>, effects: [{ type: "setMode", mode }] }` — jamais `stopTask`, jamais `answer`. Menu : `muet` bascule (`mute` ↔ `unmute`), `aide` bascule (`learn` ↔ `direct`), tous deux via `setMode` (menu fermé ensuite comme `theme`). Orchestrateur `setMode` : met à jour l'état, persiste (`safely`), `onSettingsChanged`, annonce `orchestrator.mute.on|off|stillAuto` ou `orchestrator.aide.*` (jp : « 了。 »). Nœuds : `muet` (k « 黙 », v `menu.on|off`), `aide` (k « 学 », v `menu.aide.direct|apprendre`), placés après `export`.

- [ ] **Étape 1 : tests qui échouent** :
  - `state.test.ts` : `it("a mode word at rest gives setMode and starts no task")` ; `it("a mode word while listening returns to rest with setMode")` ; `it("a mode word during a task never stops it nor answers a confirmation")` (phase `confirmation`, `asked: true`, `h.confirm: null`, `mode:"mute"` → effets `[setMode]`).
  - `menuWords.test.ts` : `it("main page knows muet and aide")` (« mode muet », « mute », « aide au code », « apprendre »).
  - `orchestratorModes.test.ts` :
    - `it("tais-toi during a task mutes without stopping it")` : tâche lancée, `hear({ wake: true, command: "tais-toi", mode: "mute" })` → `task.stopped === false`, `self.setMuet` appelé avec `true`, vue `output === "ecrit"`.
    - `it("unmute while a game is in front keeps writing and says so")` (catégorie forcée par `orch.setCategory("jeu")`, défini en T15 : ce test est marqué `it.todo` ici et activé en T15).
    - `it("learn and direct persist the coding help mode")`.
    - `it("the menu shows muet and aide with their values and toggles them")`.
  - `e2e/menu.test.ts:20` : `toBe(12)`.
- [ ] **Étape 2 → 4 :** `cd app && npx vitest run core/tests/state.test.ts core/tests/menuWords.test.ts core/tests/orchestratorModes.test.ts core/tests/orchestrator.test.ts` FAIL, implémenter, PASS ; `npm run typecheck`.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(orchestrator): switch mute and coding help by voice and from the ring menu"`

### T15 : canal de sortie, messages écrits et attente pendant une vidéo · [Feature][Test]

**Exécutant :** opus — câblage de l'orchestrateur, pause des confirmations, aucune perte de message. Revue : Codex.

**Files**
- Modify : `app/core/orchestrator.ts` (`UiPort`, `say` l. 1435-1449, `greet` l. 1411-1433, `flushAnnouncements` l. 390-430, `dispatch` l. 1020-1068, `launch` l. 1197-1249)
- Test : `app/core/tests/orchestratorOutput.test.ts` (nouveau), `app/core/tests/orchestratorModes.test.ts` (active le `todo` de T14)

**Interfaces**
- Consumes : `outputOf`, `channelFor`, `keepNewest`, `HELD_MAX` (T5) ; `Moment` (T6) ; `NoteStack`, `pushNote`, `closeNote`, `expireNotes`, `nextExpiry`, `keepConfirms` (T7) ; `PauseGate` (T11) ; `Category` (T3).
- Produces :
  ```ts
  // UiPort += notes?(visible: Note[]): void
  // Orchestrator (public)
  setCategory(c: Category): void;     // seul point d'entrée du contexte ; à la sortie de video : file d'événements, puis keepNewest(announcements), puis flush
  moment(m: Moment): void;            // garde `lastMoment`, appelle opts.onMoment?.(m) ; ne dit rien (projet 2)
  closeNote(id: string): void;        // IPC "note-close" ; une note `confirm` ne se ferme pas ainsi (la confirmation reste ouverte)
  get pauseGate(): PauseGate;         // paused() = outputOf(...) === "silence" ; onChange notifié par setCategory
  get lastMoment(): Moment | null;
  // OrchestratorOptions += onMoment?: (m: Moment) => void
  ```
  Règles :
  - `say` : canal `channelFor(output, true)`. `voix` = comportement actuel. `ecrit` = pas de `voice.speak`, pas de `setListening(false)`, `this.subtitle = null`, `pushNote({ id, jp, fr, important, at })` puis `ui.play(id, null, captionMs(...))` (le réducteur avance comme aujourd'hui). `important` = phase `confirmation` (alors `confirm: { kind, allowAll: confirm.auto === true }` et `id` = l'id de la confirmation), ou `state.outcome?.type === "failed"`, ou `state.retry?.stage === "failed"`.
  - `greet` suit la même règle (ligne sans voix déjà écrite : note ordinaire en mode écrit).
  - `flushAnnouncements` : ne fait rien tant que `output === "silence"` (file gardée en mémoire seulement).
  - `launch` : file `held: BrainEvent[]` ; un événement va dans la file si `held.length > 0` ou si (`output === "silence"` et `event.type === "confirm" || event.type === "failed"`). La sortie de `video` rejoue la file **dans l'ordre** par le même chemin que l'événement direct. Une tâche arrêtée (`stopTask`) vide la file sans la rejouer, sauf l'événement terminal `stopped`. `extra.pause = this.pauseGate` est passé à `brain.run`.
  - Après chaque `dispatch` : `keepConfirms(notes, ids de state.confirms)` ; minuteur unique sur `nextExpiry` ; `ui.notes?.(visible)` seulement si la pile a changé.
  - Passage `ecrit` → `voix` : les notes visibles restent jusqu'à leur fin normale.

- [ ] **Étape 1 : tests qui échouent** (`orchestratorOutput.test.ts`, harnais T14, `spoken`, `notes` capturés) :
  - `it("muted: an answer becomes a written note, nothing is spoken and the mic stays open")`.
  - `it("game in front mutes by itself and the end of the game speaks again")`.
  - `it("video: an unsolicited announcement waits and at most three are delivered at the exit, newest kept")` (5 annonces poussées, sortie : 3 dernières, ordre conservé).
  - `it("video: a requested answer is written over the video, without sound")`.
  - `it("video: a confirmation is held, the task waits, and the question shows at the exit")` : `askConfirm` pendant `video` → phase ≠ `confirmation`, aucune note ; `setCategory("code")` → phase `confirmation`, question dite.
  - `it("video: a stray « oui » approves nothing while the question is held")`.
  - `it("stop while a confirmation is held: the task ends and the question never shows")`.
  - `it("video: a failure waits like a confirmation")`.
  - `it("the pause gate is paused exactly while a video is in front")` (`extra.pause.paused()` suivant `setCategory`).
  - `it("muted confirmation: an important note with yes/no that closes when answered by voice")`.
  - `it("flapping between video and code delivers each held announcement once")` (10 bascules).
  - `it("moment() records the last moment and calls onMoment without speaking")`.
  - `orchestratorModes.test.ts` : le `todo` « unmute while a game is in front keeps writing and says so » devient un test actif.
- [ ] **Étape 2 → 4 :** `cd app && npx vitest run core/tests/orchestratorOutput.test.ts core/tests/orchestratorModes.test.ts core/tests/orchestrator.test.ts` FAIL, implémenter, PASS ; `npm run typecheck`.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(orchestrator): write instead of speaking when muted and hold everything during a video"`

### T16 : mode apprendre jusqu'au cerveau et progression · [Feature][Test]

**Exécutant :** opus — câblage orchestrateur, données non fiables vers un magasin chiffré, effacement. Revue : Codex.

**Files**
- Modify : `app/core/orchestrator.ts` (`launch` : `extra.aide` ; traitement de `done` ; `forgetAllMemory` l. 777-792 ; `OrchestratorOptions.progression`)
- Test : `app/core/tests/orchestratorProgression.test.ts` (nouveau)

**Interfaces**
- Consumes : `Summary.notions` (T12), `RunExtra.aide` (T11), `ProgressionData`, `recordNotions` (T8).
- Produces :
  ```ts
  export interface ProgressionPort { load(): ProgressionData; save(d: ProgressionData): boolean | void; readonly warning: string | null }
  // OrchestratorOptions += progression?: ProgressionPort
  ```
  `launch` passe `aide: this.aide` dans `extra` pour toute tâche de l'utilisateur (`e.workdir === undefined`) ; une amélioration du Sage passe toujours `"direct"`. Sur `done` : si `this.aide === "apprendre"`, tâche de l'utilisateur et `summary.notions?.length` → `recordNotions` puis `save` (échec d'écriture annoncé une fois, comme `MEMORY_SAVE_FAILED`). Jamais affiché, jamais mis dans `memoryContext`. `forgetAllMemory` remet aussi la progression à `EMPTY_PROGRESSION` (fichier verrouillé : même avertissement que la mémoire, rien d'effacé).

- [ ] **Étape 1 : tests qui échouent** :
  - `it("learning mode reaches the brain; an improvement of the Sage stays direct")` (`task.extra.aide`).
  - `it("notions are recorded only in learning mode and only for the user's tasks")`.
  - `it("notions never reach the screen nor the next prompt")` (vues et `task.memory` sans le texte de la notion).
  - `it("forget all memory also empties the progression")`.
- [ ] **Étape 2 → 4 :** `cd app && npx vitest run core/tests/orchestratorProgression.test.ts` FAIL, implémenter, PASS.
- [ ] **Étape 5 (coordinateur) :** `git commit -m "feat(memory): record learning progress in learning mode"`

### T18 : câblage `main.ts` · [Feature][Test]

**Exécutant :** opus — moments, veilleur de contexte, permission, IPC, export et effacement (frontière de confidentialité). Revue : Codex.

**Files**
- Modify : `app/electron/main.ts` (imports ; `buildTray` l. 250-304 ; `main()` : après l. 571 `new Orchestrator`, `release` l. 595, IPC l. 768-778, `exportSources` l. 661-669, `unlockData`, `will-quit` l. 793)
- Test : `app/electron/tests/frontApp.test.ts` (inchangé), e2e T20 ; `npm run typecheck`

**Interfaces**
- Consumes : `MomentGate` (T6) ; `ContextWatcher`, `FRONT_POLL_MS`, `TitleAccess` (T13) ; `mergeRules`, `DEFAULT_RULES` (T3) ; `saveMuet`, `saveAideCode`, `saveTitresNavigateur`, `loadAppSettings` (T10) ; `loadProgression`, `saveProgression` (T8) ; `Orchestrator.setCategory`, `moment`, `closeNote`, `pauseGate` (T15) ; `ProgressionPort` (T16) ; `UiPort.notes` (T15).
- Produces (comportement) :
  - `UiPort.notes = (n) => win.webContents.send("notes", n)` ; `ipcMain.on("note-close", (e, id))` : expéditeur = fenêtre principale, `typeof id === "string" && /^[\w:.-]{1,64}$/.test(id)`, sinon ignoré.
  - `SelfPort` : `muet`, `setMuet` (→ `saveMuet`), `aideCode`, `setAideCode` (→ `saveAideCode`).
  - Tray : case à cocher « Mode muet » (`tray.mute`) et sous-menu radio « Aide au code » (`tray.aide.*`), qui appellent `orch.setMode("mute" | "unmute" | "learn" | "direct")` (T14 : même chemin que la voix, persistance et annonce comprises) ; `refreshMenu` suit `onSettingsChanged`.
  - Moments : `const gate = new MomentGate({ startLocked: !FAKE && powerMonitor.getSystemIdleState(1) === "locked" })` ; `open(Date.now())` quand l'onboarding n'a pas lieu, sinon dans `release` ; `powerMonitor.on("resume" | "unlock-screen", () => gate.wake(Date.now()))` ; chaque moment non nul → `orch.moment(m)` et `log(\`[moments] ${m.kind}\n\`)`. `FAKE` : `globalThis.__sageMoments: MomentKind[]` alimenté (lu par l'e2e).
  - Contexte : hors `FAKE`, `new ContextWatcher({ exec: execFile sans shell avec timeout, rules: () => mergeRules(loadAppSettings().contexte), titles, onCategory: (c) => orch.setCategory(c), selfNames: [app.getName(), "Grand Sage", "Great Sage", "Electron"], mayAsk: () => !onboardingActive })`, démarré après l'onboarding, arrêté dans `will-quit`. `titles.ask()` : `dialog.showMessageBox` avec `dialog.titles.*` (T9), réponse → `saveTitresNavigateur`. En `FAKE` : aucun veilleur ; `globalThis.__sageFakeFront = (category: unknown) => isCategory(category) && orch.setCategory(category)` (seule la catégorie, comme en vrai).
  - Progression : `progressionFile` à côté de `memoryFile` (`SAGE_PROGRESSION_FILE` en `FAKE`), dans la liste de `unlockData`, dans `exportSources` (`{ name: "progression.json", protected: true }`) ; la sauvegarde GitHub la prend via `PROTECTED_DATA_FILES` (T8). `progression: ProgressionPort` passé à l'orchestrateur.
  - Brain : `brain.run` transmet `extra.pause` et `extra.aide` à `runTask` (`pause`, `aide`).
  - `app/e2e/resources.ts` : `fakeEnv` ajoute `SAGE_PROGRESSION_FILE: join(dir, "progression.json")`.

- [ ] **Étape 1 :** test de typage : `npm run typecheck` échoue tant que `UiPort.notes`, `SelfPort.setMuet`… ne sont pas fournis (fait office de test rouge pour le câblage) ; les comportements sont prouvés par T20.
- [ ] **Étape 2 :** implémenter ; `cd app && npm run typecheck && npm test` → PASS (suite complète).
- [ ] **Étape 3 (coordinateur) :** `npm run build && RUN_E2E=1 npx vitest run e2e/menu.test.ts e2e/smoke.test.ts` → PASS.
- [ ] **Étape 4 (coordinateur) :** `git commit -m "feat(electron): wire speaking moments, activity context, mute and learning progress"`

### T19 : documentation · [Quick]

**Exécutant :** haiku — documentation mécanique. Revue : Codex.

**Files**
- Modify : `docs/ameliorations.md` (entrée « Muet automatique quand une autre application utilise le micro » : abandonné, raison D6, piste : aide native CoreAudio `kAudioProcessPropertyIsRunningInput`, macOS 14.2+, en excluant le PID du service vocal) ; `docs/PRIVACY.md` + `docs/PRIVACY.fr.md` (section « Contexte d'activité » : seule la catégorie est gardée ; nom d'app et titre en mémoire vive, jamais écrits, journalisés ni envoyés ; permission Automation facultative ; `progression.json` chiffré, exporté, effacé avec la mémoire, sauvegardé) ; `voice/README.md` (champ `mode` du message `heard`, « tais-toi » = muet).

- [ ] **Étape 1 :** écrire les trois sections (fr et en pour PRIVACY).
- [ ] **Étape 2 (coordinateur) :** `git commit -m "docs: describe activity context privacy and the dropped microphone trigger"`

### T20 : e2e masqués · [Test]

**Exécutant :** Codex (medium) — fichier e2e écrit par Codex, **lancé par le coordinateur** (Codex ne peut pas lancer Electron). Revue : sonnet.

**Files**
- Create : `app/e2e/contexte.test.ts`

**Interfaces**
- Consumes : `it`, `fakeEnv` (`e2e/resources.ts`) ; `globalThis.__sageMoments`, `globalThis.__sageFakeFront` (T18) ; `window.sage.typed` ; `fakeBrain` (« corrige… » demande une confirmation).

- [ ] **Étape 1 : tests** (chaque test : `resources.launch({ args: [...], env: fakeEnv(dir) })`, fenêtre masquée) :
  - `it("emits one opening at launch and merges a resume and an unlock that follow within 60 s")` : `__sageMoments` = `["ouverture"]` ; `app.evaluate(({ powerMonitor }) => { powerMonitor.emit("resume"); powerMonitor.emit("unlock-screen"); })` → toujours `["ouverture"]` (l'horloge réelle ne se contrôle pas en e2e : le « retour » après 60 s est prouvé par T6).
  - `it("mute by typing writes the answer as a note and shows the mute mark")` : `typed("mode muet")` → `#mute-mark` visible ; `typed("quelle heure est-il")` → `#notes .note` contient l'heure, `#sub-fr` vide ; `settings.json` du test contient `"muet": true`.
  - `it("video holds a confirmation, then shows it at the exit")` : `__sageFakeFront("video")` ; `typed("corrige le test")` → après 1 s, pas de `#root[data-confirm="on"]` ; `__sageFakeFront("code")` → `data-confirm="on"` dans les 5 s.
  - `it("the ring menu toggles mute and coding help")` : nœuds `muet` et `aide` présents, clic → `settings.json` mis à jour.
  - `it("screenshot of the note stack for the user's review")` : `page.screenshot({ path: "e2e/out/notes.png" })` (fenêtre cachée, jamais affichée).
- [ ] **Étape 2 (coordinateur) :** `cd app && npm run build && RUN_E2E=1 npx vitest run e2e/contexte.test.ts` → PASS ; montrer `e2e/out/notes.png` à l'utilisateur (T17 étape 5).
- [ ] **Étape 3 (coordinateur) :** `git commit -m "test(orchestrator): cover moments, mute and video hold end to end"`

### T21 : revue finale · [Audit][Sec]

**Exécutant :** opus — revue de toute la branche (plus une revue Codex en lecture seule en parallèle).

- [ ] **Étape 1 :** vérifier les anti-objectifs de la spec §4 un par un : aucun chemin où nom d'app / titre / notion atteint `log`, `console`, disque, IPC, prompt ou service Python (`grep -n "title\|name" app/electron/frontApp.ts`, lecture de chaque `onCategory`) ; aucune confirmation perdue (notes, file `held`, délai) ; écoute du mot d'éveil jamais coupée en mode écrit ; aucune parole en `video` hors réponse demandée (écrite).
- [ ] **Étape 2 :** `cd app && npm run typecheck && npm test`, `cd voice && pytest -q`, `RUN_E2E=1 npx vitest run e2e` (coordinateur) → tout vert.
- [ ] **Étape 3 (après fusion, coordinateur) :** `cd app && npm run package`, puis `graphify update .` ; essai réel : ouvrir une vidéo YouTube dans Safari (autorisation demandée une fois), dire « Grand Sage, quelle heure est-il » → réponse écrite sans son.

---

## Auto-relecture

- **Couverture de la spec** : §5.1 → T6, T18, T20 ; §5.2 → T3, T4, T10, T13, T15, T18 ; §5.3 → T1, T2, T5, T7, T14, T15, T17, T18 (micro : D6, T19) ; §5.4 → T8, T12, T14, T16 ; §5.5 → D4, D5, D8, D9, D10, D11, T11, T15 ; §6 → Global Constraints, T4, T13 ; §4 → T21.
- **Types** : `Category` (T3), `CleanFront`/`Notion` (T4), `Output`/`Channel`/`AideCode` (T5), `Moment` (T6), `Note`/`NoteStack` (T7), `ModeWord` (T2), `PauseGate` (T11) — mêmes noms dans T10 à T20.
- **Exécutants** : Codex T1, T2, T3, T5, T6, T7, T8, T9, T10, T20 ; opus T4, T11, T12, T13, T14, T15, T16, T18, T21 ; sonnet T17 ; haiku T19.

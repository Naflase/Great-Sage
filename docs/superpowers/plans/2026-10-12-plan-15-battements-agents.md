# Plan 15 : battements d'agents IA

Spécification : `docs/superpowers/specs/2026-10-12-battements-agents-design.md` (validée le 2026-10-12).
Statut : proposé, en attente de validation par l'utilisateur.

> Pour l'exécutant : chaque tâche se lit seule (extraits de tâche, jamais le plan entier). Cases `- [ ]` à cocher au fil de l'eau. Tests d'abord : rouge, puis vert.

## En-tête

**Goal (but).** Faire compter dans le temps de code (langages, projets, frameworks, compétences, fenêtre Croissance) le travail des agents IA locaux (Claude Code, Codex CLI, agent générique), avec l'origine conservée (`acteur: "agent"` + `editor` = outil), sans double comptage, sans jamais lire de contenu, avec la surveillance de fichiers en repli désactivée par défaut.

**Architecture.**
- Lot A (socle) : `Beat` gagne un champ optionnel `acteur` (absent = humain), validé par `validateBeat` ; `languageOfFile` déduit le langage d'un chemin (les hooks et la surveillance n'ont pas d'identifiant de langage d'éditeur).
- Lot B (comptage) : `creditTotals` crédite toujours chaque intervalle une seule fois au battement qui l'ouvre ; si ce battement est d'un agent, les mêmes secondes vont aussi à `agents[outil]` et `agentsLangages[langage][outil]`. Ces totaux suivent `keep`, `sumTotals`, `timeSummary`, `prune` et `workStore`.
- Lot C (hooks) : `core/agentBeat.ts` (pur) transforme la charge utile d'un hook en battements sûrs ; `electron/agentBeatCli.ts` est la commande `grand-sage-beat` (un seul `POST /battement`, silencieuse, jamais bloquante), empaquetée par esbuild en `dist/bin/grand-sage-beat.cjs` et lancée par le binaire Electron de l'app en mode Node ; `core/agentHooks.ts` (pur) planifie l'ajout et le retrait de nos entrées avec un diff exact ; `electron/agentInstaller.ts` applique (sauvegarde, écriture atomique, restauration) ; page « Agents » du menu en anneau.
- Lot D (repli) : `core/fallbackBeats.ts` (pur : filtre, débit, attribution à 60 s) et `electron/fileWatcher.ts` (`fs.watch` récursif, FSEvents sur macOS) pour les projets explicitement surveillés.
- Lot E : ligne « dont agents » dans l'onglet Code de Croissance, documentation, e2e masqués.

**Tech Stack.** TypeScript 7, Node 25 / Electron 44, vitest 4 (+ happy-dom), Playwright (e2e Electron via `app/e2e/resources.ts`), esbuild 0.28 (déjà en devDependencies). **Aucune dépendance nouvelle.**

**Spec.** `docs/superpowers/specs/2026-10-12-battements-agents-design.md`, §1 à §9.

### Global Constraints (valeurs exactes reprises de la spécification et du code)

- Battement : les 7 champs actuels `BEAT_KEYS = ["time","project","file","language","branch","isWrite","editor"]` restent obligatoires ; `acteur` est **optionnel** (`"humain" | "agent"`) ; tout autre champ est refusé comme aujourd'hui (`exactly`). Sans `acteur` = `humain`. Aucune migration destructive : la lecture normalise. Protocole `POST /battement` **inchangé**, **aucune nouvelle route**.
- `editor` = l'outil : `vscode`, `cursor`, `vscodium` (humain), `claude-code`, `codex`, `generique` ou tout nom conforme à `EDITOR = /^[a-z][a-z0-9-]{0,19}$/` pour l'entrée générique ; `fichiers` pour la surveillance non attribuée.
- Crédit : `GAP_MS = 15 * 60_000` ; un écart `< GAP_MS` est crédité au premier battement ; **une seule fois** au total, quels que soient les acteurs ; l'intervalle va à l'agent du battement **qui l'ouvre**.
- Repli : un battement de surveillance est attribué à l'agent si un battement **de hook** du même projet date de **moins de 60 s** (`AGENT_WINDOW_MS = 60_000`), sinon à l'humain.
- Commande `grand-sage-beat` : stdin = charge utile JSON du hook, argument = nom de l'agent ; un seul `POST /battement` vers `127.0.0.1`, jeton lu dans `battements.json` (mode **0600**, `lstat`, jamais à travers un lien) ; extrait seulement le nom de l'outil, le chemin relatif du fichier touché, la racine du projet ; délai court (2 s au total), **échec silencieux, sortie 0, rien sur stdout ni stderr**, ne journalise rien.
- Hooks Claude Code : `PostToolUse` (matcher `Edit|Write|MultiEdit|NotebookEdit`) et `Stop` dans `~/.claude/settings.json`. Codex CLI : voir « Faits relevés » (fichier `~/.codex/hooks.json`, pas `notify`). Diff exact montré, sauvegarde `<fichier>.grand-sage-backup`, écriture atomique, entrées marquées (`--marque grand-sage`) ; « Déconnecter » retire nos seules entrées et restaure si le fichier n'a pas changé depuis.
- Limites existantes du serveur conservées : 64 Kio par requête `/battement`, `MAX_BATCH = 50`, 1 200 battements/minute, `127.0.0.1`, jeton `Bearer` obligatoire, `validateBeat` champ par champ.
- Surveillance de fichiers : **désactivée par défaut**, activée par projet, uniquement sur des projets déjà connus des battements ; ignore `.git`, `node_modules`, les chemins secrets et d'ordre de `beatRules.ts` ; anti-rebond et limite de débit (30 battements/minute/projet).
- Les tâches du Sage lui-même (`app/brain/*.ts`) passent `settingSources: []` à l'Agent SDK : nos hooks utilisateur ne s'y appliquent pas (vérifié, à ne pas changer).

### Règles transverses

- **Worktree dédié** : `git worktree add /private/tmp/sage-agents -b feat/battements-agents main`, puis `cd /private/tmp/sage-agents/app && npm ci` et `cd /private/tmp/sage-agents/editors/vscode && npm ci`. **Jamais de lien symbolique vers `node_modules`.** Préparé par le coordinateur (Codex n'a pas de réseau).
- **Commits** : `<type>(<scope>): <description>`, types `feat fix refactor test docs ci`, scopes `voice brain orchestrator ui skills memory heartbeat extension electron security`, anglais, impératif, sans point final, un changement logique par commit, **aucune mention de Claude ni co-signature**. Les agents ne commitent pas ; le coordinateur commite avec le message indiqué. Les étapes « commit (coordinateur) » sont **retirées des extraits envoyés aux exécutants**.
- **Jamais de staging** du `.gitignore` racine ni du `settings.json` racine (`git add` avec chemins explicites uniquement).
- **Interface fr + en** par les dictionnaires `app/core/locales/{fr,en}*.ts` ; garde `core/tests/noFrenchLiterals.test.ts` verte (identifiants internes sans accent : `humain`, `agent`, `generique`, `fichiers`).
- **E2E Electron uniquement via `app/e2e/resources.ts`** (`fakeEnv` pose `SAGE_E2E_QUIET=1` : fenêtres masquées, jamais sur l'écran de l'utilisateur) ; lancés par le coordinateur hors bac à sable : `cd /private/tmp/sage-agents/app && npm run build && RUN_E2E=1 npx vitest run e2e/<fichier>`. Les e2e ne touchent jamais les vrais `~/.claude` ni `~/.codex` (`SAGE_AGENTS_HOME` en mode factice).
- Orientation : chaque brief commence par `graphify query` / `graphify affected` sur les fichiers de la tâche ; chaque rapport se termine par « graphify: N queries ». Après modification de code : `graphify update .`.
- **Codex** : lancé via un agent haiku titré, `codex exec -s workspace-write -C /private/tmp/sage-agents -o <rapport> "<brief>" < /dev/null` ; sans réseau (pas de `npm ci`, pas de `pip install`) et sans Electron (SIGABRT) : tout ce qui exige un e2e ou une installation est vérifié par le coordinateur, jamais accepté sur la seule parole de Codex. Reprise : 2 essais Codex, puis le coordinateur corrige.
- Chaque tâche : `npm run typecheck` (dans `app/`) et les tests ciblés ; suite complète `npx vitest run` à chaque fin de lot par le coordinateur.
- Tâches parallèles dans un seul worktree : `npm run typecheck` compile tout le projet, et un fichier à moitié écrit par une autre tâche peut le faire échouer. **Pour un exécutant, seules les erreurs dans ses propres fichiers comptent** ; le coordinateur relance `npm run typecheck` entre deux tâches et avant chaque commit.
- **Revue de sécurité opus** de la commande, de l'installateur de hooks et du serveur avant fusion ; **réinstallation de l'app après fusion** (`cd app && npm run package`), puis relecture visuelle par l'utilisateur.

### Review Focus (entrées et échecs que la spécification n'exerce pas)

1. **Dépôt de dotfiles dans le dossier personnel** (`~/.git`, fréquent) ou hook lancé avec `cwd = ~` : sans garde, tout fichier sous `~` deviendrait un « projet » égal au dossier personnel. → `locate` s'arrête au dossier personnel et ne le prend jamais pour projet. Test : T6 « never takes home as a project, even with a dotfiles repository ».
2. **`~/.claude/settings.json` en lien symbolique** (gestionnaires de dotfiles) ou JSON invalide : suivre le lien écrirait ailleurs, réécrire un JSON cassé perdrait des réglages. → refus, aucune écriture, le menu affiche les entrées à coller à la main. Tests : T11 « refuses a symlinked file and writes nothing », « refuses invalid JSON ».
3. **Fichier modifié entre l'affichage du diff et l'écriture** (Claude Code réécrit ses réglages via `/config`) ou **modifié par l'utilisateur après la connexion** : écraser ferait perdre ses changements. → `applyPlan` relit et refuse (`change`) ; « Déconnecter » ne restaure la sauvegarde que si l'empreinte est identique, sinon retire seulement nos entrées. Tests : T11 « aborts when the file changed after the diff was shown », « after a user edit, removes only our entries ». Sauvegarde supprimée par l'utilisateur : une sauvegarde absente n'est jamais prise pour « fichier absent avant » (cela effacerait `~/.claude/settings.json`) ; on retire seulement nos entrées. Test : T11 « backup removed by the user: removes only our entries, never deletes the file ».
4. **Le Sage éteint, port périmé, serveur lent ou entrée énorme** : un hook ne doit ni bloquer l'agent, ni écrire, ni envoyer le jeton au port 0. → délai total 2 s, entrée plafonnée à 1 Mio, sortie 0, aucune sortie. Tests : T9 « stays silent and exits when the Sage is off, slow or fed too much », e2e T18 (stdout et stderr vides).
5. **Rafale d'événements fichiers** (`git checkout`, `npm install`, sortie de build) avec la surveillance active : des milliers de battements fictifs, ou une chaîne d'attributions qui prolonge indéfiniment un agent. → dossiers ignorés, un battement par fichier par 10 s, 30 par minute et par projet, attribution seulement d'après un battement **de hook**. L'absence de chaîne est structurelle : seul `onBeats` (le serveur de battements) appelle `HookRecency.note`, le `sink` du watcher n'y passe jamais (`HookRecency.note` ne peut pas distinguer un battement de repli attribué à un agent d'un battement de hook). Tests : T13 « caps a burst of 10 000 events », « the agent window runs from the hook beat, never from a fallback beat » ; T14 « never feeds its own beats back into the hook recency (no chain) ».

## Faits relevés (code et outils réels, 2026-10-12)

- `app/core/beats.ts` : `exactly(raw, keys)` exige exactement les clés (une clé JSON `__proto__` compte comme clé en trop) ; `validateBeat(raw, now)` reconstruit le battement clé par clé ; `validateBeats` accepte 1 à `MAX_BATCH` éléments.
- `app/core/workTime.ts` : `creditTotals` trie et crédite chaque écart `0 < gap < GAP_MS` (arrondi à la seconde) au battement précédent ; `addTo` protège `__proto__` ; `keep` / `sumTotals` / `dayRange` / `timeSummary` ; `day.dossiers[beat.project] ??= {}` (projets toujours absolus, sûrs).
- `app/core/work.ts` : `addBeats` limite par `[project, file]` (écriture : 10 s contre les écritures ; autre battement : 2 min contre tout battement) et déduplique par `[project, file, time]` ; `prune` fige au-delà de 14 jours dans `anciens`.
- `app/core/workStore.ts` : `coerce` relit chaque battement avec `validateBeat` (horloge ramenée au battement) et chaque jour `anciens` champ par champ.
- `app/electron/beatServer.ts` : `TOKEN_PATH = ~/Library/Application Support/Grand Sage/battements.json` `{ version: 1, port, jeton }` mode 0600, port 0 à l'arrêt ; `onBeats(beats)` dans `main.ts` → `work.beats(b)`.
- `editors/vscode/src/client.ts` : `readTokenFile` (lstat, propriétaire, `mode & 0o077 === 0`, ≤ 4 096 octets) et `defaultClientDeps.post` (socket TCP brut vers 127.0.0.1, aucune `Origin`, délai 3 s) ; `pick` envoie les 7 champs (l'extension reste « humain » sans changement). Le consentement par projet et la pause d'observation vivent dans le `globalState` de l'extension : l'app ne les voit pas (voir Q4, Q5).
- Menu en anneau : `core/menu.ts` (`MenuPage`, `MenuKey`, `WORDS`), `core/state.ts` (`menuPick`), `core/types.ts` (`Effect` `menuAction`), `core/orchestrator.ts` (`menuView`, traitement de `menuAction`, `refresh()` public).
- Croissance : `core/growth.ts` `codeView(d, TimeSummary)` regroupe par famille (`familyOf`), seuil 60 s, 8 langages ; `ui/growthPanel.ts` `code(doc, g)` écrit `#code-time-list li.g-cl[data-lang]` (grille `140px 1fr 190px`).
- Empaquetage : `app/scripts/package.ts` garde `package.json`, `dist/`, `node_modules/` (`asar: false`) ; aucun fusible Electron (`RunAsNode` disponible).
- **Claude Code 2.1.296** (`~/.local/bin/claude`) : `~/.claude/settings.json` contient déjà `hooks.PreToolUse` (graphify). Forme : `{"hooks": {"<Événement>": [{"matcher": "<regex d'outils>", "hooks": [{"type": "command", "command": "<ligne shell>", "timeout": <secondes>}]}]}}`. Entrée stdin `PostToolUse` : `session_id`, `transcript_path`, `cwd`, `permission_mode`, `hook_event_name`, `tool_name`, `tool_input` (`file_path` pour Edit/Write/MultiEdit, `notebook_path` pour NotebookEdit), `tool_response` ; `Stop` : `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `stop_hook_active`. Sortie 0 sans stdout = sans effet ; le code 2 renverrait stderr à l'agent (à ne jamais produire). Les hooks sont lus au démarrage de session : une connexion vaut pour les sessions suivantes.
- **Codex CLI 0.162.0** (`/opt/homebrew/bin/codex`, fonction `hooks` « stable, true » dans `codex features list`) : les hooks sont dans **`~/.codex/hooks.json`**, même forme que Claude Code (fichier actuel : `PreToolUse` graphify). Codex les approuve par empreinte dans `~/.codex/config.toml` (`[hooks.state."<chemin>:<événement>:<groupe>:<index>"] trusted_hash = "sha256:…"`) : **nous n'écrivons jamais ces empreintes** (contournerait la confiance de Codex). `notify` est déjà pris par un autre programme (`SkyComputerUseClient … turn-ended`) et n'accepte qu'une commande : **on ne le touche pas** (écart assumé à la spécification §5.1, voir Q6). Champs stdin relevés dans le binaire : `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `turn_id`, `model`, `permission_mode`, `tool_use_id` ; les greffons utilisent `tool_name` et `tool_input`. Outil d'édition : `apply_patch` (texte `*** Begin Patch` / `*** Update File: <chemin>` / `*** Add File:` / `*** Delete File:` / `*** Move to:`). La forme exacte de `tool_input` pour `apply_patch` reste à vérifier (Q1).

## Carte des fichiers

| Fichier | Rôle | Tâches |
|---|---|---|
| `app/core/beats.ts` (modifié) | `acteur?`, `Actor`, `OPTIONAL_BEAT_KEYS`, `actorOf`, validation | T1 |
| T3 : fusionnée dans T1 (pas de renumérotation) | normalisation des anciens battements (spec §8), couverte par le test `workStore` « loads an old file without actor » de T1 ; le registre et les briefs citent T4 à T18 | — |
| `app/core/languages.ts` (modifié) | `languageOfFile` | T2 |
| `app/core/beatRules.ts` (modifié) | `GAP_MS` déplacé ici (la commande ne tire plus `workTime.ts` et ses dépendances) | T2 |
| `app/core/workTime.ts` (modifié) | réexporte `GAP_MS` ; `agents`, `agentsLangages`, `TimeSummary.agents` | T2, T4, T5 |
| `app/core/tests/work.test.ts`, `workStore.test.ts`, `workTime.test.ts` (modifiés) | attentes existantes : `agents: {}`, `agentsLangages: {}` | T4, T5 |
| `app/core/workStore.ts` (modifié) | relecture des totaux agents figés | T5 |
| `app/core/agentBeat.ts` (nouveau) | charge utile de hook → battements sûrs | T6, T7 |
| `app/core/beatTransport.ts` (nouveau) | `readTokenFile`, `postLocal` partagés app + extension | T8 |
| `editors/vscode/src/client.ts` (modifié) | importe le transport partagé | T8 |
| `app/electron/agentBeatCli.ts`, `agentBeatEntry.ts` (nouveaux) | commande `grand-sage-beat` | T9 |
| `app/package.json` (modifié) | étape esbuild `dist/bin/grand-sage-beat.cjs` | T9 |
| `app/tsconfig.build.json` (modifié) | exclut `electron/agentBeatEntry.ts` (module à effet de bord) | T9 |
| `app/core/agentHooks.ts` (nouveau) | ajout/retrait de nos entrées, ligne de commande, diff | T10 |
| `app/electron/agentInstaller.ts` (nouveau) | lecture `lstat`, sauvegarde, écriture atomique, état, restauration | T11 |
| `app/core/agents.ts` (nouveau) | `AgentsPort`, `agentLabel`, `dropPausedAgents` | T12 |
| `app/core/appSettings.ts`, `menu.ts`, `state.ts`, `types.ts`, `orchestrator.ts` (modifiés) | réglages `app.agents`, page « Agents » | T12 |
| `app/electron/agentsMenu.ts` (nouveau), `main.ts` (modifié) | actions du menu, dialogues, câblage | T12, T14 |
| `app/e2e/menu.test.ts` (modifié) | page principale du menu : 10 nœuds au lieu de 9 | T12 |
| `app/core/fallbackBeats.ts` (nouveau) | filtre, débit, attribution du repli | T13 |
| `app/electron/fileWatcher.ts` (nouveau) | `fs.watch` récursif des projets surveillés | T14 |
| `app/core/growth.ts`, `app/ui/growthPanel.ts`, `app/ui/sage.css` (modifiés) | « dont agents » par langage | T15, T16 |
| `app/core/tests/growth.test.ts` (modifié) | attente existante l. 314 : `agentsTotal: 0, agents: []` | T15 |
| `app/core/locales/{fr,en}.ts`, `{fr,en}.electron.ts`, `{fr,en}.ui.ts` (modifiés) | textes fr + en | T12, T16 |
| `docs/PRIVACY.md`, `docs/PRIVACY.fr.md`, `docs/agents.md`, `docs/agents.fr.md` (nouveaux pour agents), `README.md`, `README.fr.md` | documentation | T17 |
| `app/e2e/agents.test.ts` (nouveau) | e2e masqués | T18 |

## Séquence et parallélisme

```
A : T1 ‖ T2
      ↓
B : T4 → T5            ‖   C : T6 → (T7 ‖ T10 → T11) ; T8 → T9 (T9 après T6) ; (T9, T11) → T12   ‖   D : T13
      ↓                                            ↓                                    ↓
E : T15 (après T5 et T12) → T16 ; T17 (après T12, T14) ; T14 (après T12 et T13, partage main.ts) → T18 (en dernier)
```

- B, C et D démarrent ensemble après A (types `Beat`, `languageOfFile` et `GAP_MS` dans `beatRules.ts` partagés). Dans C, T8 → T9 démarre en parallèle de T6 ; après T6, T7 et la chaîne T10 → T11 sont parallèles (T10 importe `agentName` de T6) ; T9 dépend aussi de T6 ; T12 attend T9 et T11.
- T15 importe `agentLabel` (`core/agents.ts`, T12) : il attend T5 **et** T12.
- T14 touche `main.ts` et le menu : il passe **après** T12 (pas de conflit de fusion).
- Fin de chaque lot : suite complète, puis fusion du lot dans la branche (un seul worktree, tâches parallèles de fichiers disjoints).

---

## Lot A : schéma, validation, compatibilité

### T1 : champ `acteur` optionnel et validation · [Feature][Test] · Codex medium (revue sonnet)

**Exécutant :** Codex — validation pure d'un champ avec des cas exacts, sans Electron ni réseau.

**Files**
- Modify : `app/core/beats.ts` (l. 4-7 interface et clés, l. 16-35 `exactly` et `validateBeat`)
- Test : `app/core/tests/beats.test.ts`, `app/core/tests/workStore.test.ts`

**Interfaces**
- Consumes : `EDITOR`, `safeProject`, `safeRelPath` (`beatRules.ts`), inchangés.
- Produces :
  ```ts
  export interface Beat { time: number; project: string; file: string; language: string; branch: string | null; isWrite: boolean; editor: string; acteur?: "agent" }
  export type Actor = "humain" | "agent";
  export const OPTIONAL_BEAT_KEYS: readonly ["acteur"];
  export function actorOf(b: Pick<Beat, "acteur">): Actor;
  export function validateBeat(raw: unknown, now: number): Beat | null; // signature inchangée
  ```
  Normalisation : `acteur: "humain"` et `acteur` absent donnent un battement **sans** clé `acteur` ; seul `"agent"` est conservé (les anciens fichiers et l'extension restent identiques octet pour octet).

- [ ] **Étape 1 : tests qui échouent.** Ajouter à la fin de `app/core/tests/beats.test.ts` (importer `actorOf` depuis `../beats.js`) :
  ```ts
  describe("acteur", () => {
    const agent = { ...ok, editor: "claude-code", acteur: "agent" as const };
    it("keeps an agent beat and marks it", () => {
      expect(validateBeat(agent, now)).toEqual(agent);
      expect(actorOf(agent)).toBe("agent");
    });
    it("normalizes « humain » and an absent actor to the plain human beat", () => {
      expect(validateBeat({ ...ok, acteur: "humain" }, now)).toEqual(ok);
      expect(validateBeat(ok, now)).toEqual(ok);
      expect(actorOf(ok)).toBe("humain");
    });
    it("refuses any other actor value and still refuses unknown or missing keys", () => {
      for (const acteur of ["Agent", "robot", "", null, 1, true, ["agent"], { v: "agent" }]) expect(validateBeat({ ...ok, acteur }, now)).toBeNull();
      expect(validateBeat({ ...agent, content: "x" }, now)).toBeNull();
      const missing: Record<string, unknown> = { ...agent };
      delete missing.isWrite;
      expect(validateBeat(missing, now)).toBeNull();
      expect(validateBeat(JSON.parse(`{"__proto__":{},${JSON.stringify(agent).slice(1)}`), now)).toBeNull();
    });
    it("accepts a batch mixing old and new beats", () => {
      const codex = { ...ok, time: ok.time + 1, editor: "codex", acteur: "agent" as const };
      expect(validateBeats({ battements: [ok, codex] }, now)).toEqual({ beats: [ok, codex], refused: 0 });
    });
  });
  ```
  Ajouter à `app/core/tests/workStore.test.ts` dans `describe("work store")` :
  ```ts
  it("loads an old file without actor and keeps agent beats as they are", () => {
    const p = path();
    const agent = b({ time: T0 + 60_000, editor: "codex", acteur: "agent" });
    writeFileSync(p, JSON.stringify({ version: 1, battements: [b(), agent, { ...b({ time: T0 + 120_000 }), acteur: "humain" }], anciens: {}, dependances: {} }));
    expect(loadWork(p, now).data.battements).toEqual([b(), agent, b({ time: T0 + 120_000 })]);
  });
  ```
- [ ] **Étape 2 : lancer.** `cd /private/tmp/sage-agents/app && npx vitest run core/tests/beats.test.ts core/tests/workStore.test.ts` → attendu : FAIL (`actorOf` n'existe pas ; les battements avec `acteur` sont refusés).
- [ ] **Étape 3 : implémenter** dans `app/core/beats.ts` :
  ```ts
  /** One heartbeat: where someone works, never what they type. `acteur` is present only for an AI agent; absent means the human. */
  export interface Beat { time: number; project: string; file: string; language: string; branch: string | null; isWrite: boolean; editor: string; acteur?: "agent" }

  export type Actor = "humain" | "agent";
  export const BEAT_KEYS = ["time", "project", "file", "language", "branch", "isWrite", "editor"] as const;
  export const OPTIONAL_BEAT_KEYS = ["acteur"] as const;
  export const actorOf = (b: Pick<Beat, "acteur">): Actor => (b.acteur === "agent" ? "agent" : "humain");

  /** A plain object with exactly these own keys plus any of `optional` (a JSON « __proto__ » key is an own key, hence an extra one). */
  function exactly(raw: unknown, keys: readonly string[], optional: readonly string[] = []): raw is Raw {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
    const own = Object.keys(raw);
    const extra = optional.filter((k) => Object.hasOwn(raw, k)).length;
    return own.length === keys.length + extra && keys.every((k) => Object.hasOwn(raw, k));
  }
  ```
  et dans `validateBeat` :
  ```ts
  if (!exactly(raw, BEAT_KEYS, OPTIONAL_BEAT_KEYS)) return null;
  const { time, project, file, language, branch, isWrite, editor } = raw;
  const acteur = Object.hasOwn(raw, "acteur") ? raw.acteur : "humain";
  if (acteur !== "humain" && acteur !== "agent") return null;
  // … contrôles existants inchangés …
  return { time, project, file, language: language.toLowerCase(), branch: keptBranch, isWrite, editor, ...(acteur === "agent" ? { acteur: "agent" as const } : {}) };
  ```
- [ ] **Étape 4 : relancer** la même commande → attendu : tous verts. Puis `npm run typecheck` → 0 erreur, et `cd ../editors/vscode && npx vitest run` → vert (l'extension n'envoie toujours que 7 champs).
- [ ] **Étape 5 : commit (coordinateur).** `git add app/core/beats.ts app/core/tests/beats.test.ts app/core/tests/workStore.test.ts && git commit -m "feat(heartbeat): accept an optional agent actor on beats"`

### T2 : langage déduit de l'extension du fichier · [Feature][Test] · Codex low

**Exécutant :** Codex — utilitaire pur et isolé, table de cas fermée.

**Files**
- Modify : `app/core/languages.ts` (après `LANGUAGES`, l. 17), `app/core/beatRules.ts` (après `MAX_PATH`), `app/core/workTime.ts` (l. 7, `GAP_MS`)
- Test : `app/core/tests/languages.test.ts`

**Interfaces**
- Consumes : `LANGUAGES` (`exts` par langage).
- Produces : `export function languageOfFile(rel: string): string | null;` ; `export const GAP_MS = 15 * 60_000;` déplacé dans `beatRules.ts` et réexporté par `workTime.ts` (importeurs existants inchangés). La commande `grand-sage-beat` (T6, T9) l'importe de `beatRules.ts` : sans cela, son bundle embarquerait `workTime.ts` → `emergent` → `growth` → `catalogue` → `memory`…

- [ ] **Étape 1 : test qui échoue** (ajouter à `app/core/tests/languages.test.ts`, importer `languageOfFile`) :
  ```ts
  describe("languageOfFile", () => {
    it.each([
      ["src/a.ts", "typescript"], ["src/App.TSX", "typescript"], ["types/a.d.ts", "typescript"], ["x.py", "python"],
      ["lib/main.rs", "rust"], ["a/b/c.vue", "vue"], ["Makefile", null], [".env", null], ["dir.ts/README", null], ["notes.txt", null], ["", null],
    ])("%s → %s", (rel, id) => { expect(languageOfFile(rel)).toBe(id); });
  });
  ```
- [ ] **Étape 2 : lancer.** `npx vitest run core/tests/languages.test.ts` → FAIL (`languageOfFile` absent).
- [ ] **Étape 3 : implémenter** :
  ```ts
  const BY_EXT: ReadonlyMap<string, string> = new Map(Object.entries(LANGUAGES).flatMap(([id, d]) => d.exts.map((e): [string, string] => [e, id])));
  /** The language id of a relative path from its extension (hook and watcher beats have no editor language id), or null. */
  export function languageOfFile(rel: string): string | null {
    const ext = /\.[^./]+$/.exec(rel.slice(rel.lastIndexOf("/") + 1))?.[0];
    return ext ? BY_EXT.get(ext.toLowerCase()) ?? null : null;
  }
  ```
  (`.env` : le nom entier est l'extension `.env`, absente de la table → `null`.)
  Déplacer `GAP_MS` (refactor sans changement de comportement). Dans `app/core/beatRules.ts`, après `export const MAX_PATH = 300;` :
  ```ts
  /** Two beats less than this apart are one stretch of work (credited to the first); also the window of an agent Stop beat. */
  export const GAP_MS = 15 * 60_000;
  ```
  Dans `app/core/workTime.ts`, remplacer `export const GAP_MS = 15 * 60_000;` par :
  ```ts
  import { GAP_MS } from "./beatRules.js";

  export { GAP_MS }; // moved to beatRules.ts: the hook command imports it without the growth and memory modules
  ```
- [ ] **Étape 4 : relancer** `npx vitest run core/tests/languages.test.ts core/tests/workTime.test.ts core/tests/beatSignals.test.ts` → vert (`workTime.test.ts` vérifie toujours `GAP_MS === 15 * 60_000` par la réexportation) ; `npm run typecheck` → 0 erreur.
- [ ] **Étape 5 : commit (coordinateur), deux changements logiques.** `git add app/core/languages.ts app/core/tests/languages.test.ts && git commit -m "feat(heartbeat): derive the language of a file from its extension"`, puis `git add app/core/beatRules.ts app/core/workTime.ts && git commit -m "refactor(heartbeat): move the beat gap to the shared beat rules"`

---

## Lot B : crédit du temps et totaux agents

### T4 : secondes d'agent sans double comptage · [Feature][Test] · opus high

**Exécutant :** opus — invariants de comptage (une seule fois au total, attribution à l'ouvreur, clés `constructor`).

**Files**
- Modify : `app/core/workTime.ts` (l. 10-21 types, l. 30-37 aides, l. 42-83 `creditTotals`, `keep`, `sumTotals`)
- Test : `app/core/tests/workTime.test.ts`, `app/core/tests/work.test.ts` et `app/core/tests/workStore.test.ts` (attentes existantes à mettre à jour, voir étape 1)

**Interfaces**
- Consumes : `actorOf` (T1).
- Produces :
  ```ts
  export interface KeptTotals { total: number; frameworks?: Record<string, number>; langages: Record<string, number>; projets: Record<string, number>;
    agents?: Record<string, number>; agentsLangages?: Record<string, Record<string, number>> }
  export interface DayTotals extends KeptTotals { frameworks: Record<string, number>; dossiers: Record<string, Record<string, number>>; tranches: Record<Tranche, number>;
    agents: Record<string, number>; agentsLangages: Record<string, Record<string, number>> }
  export function creditTotals(beats: Beat[], deps?: Record<string, { noms: string[] }>): Record<string, DayTotals>; // inchangée
  export function keep(t: DayTotals): KeptTotals;      // copie profonde des deux nouveaux champs
  export function sumTotals(days: KeptTotals[]): KeptTotals; // additionne agents et agentsLangages
  ```

- [ ] **Étape 1 : tests qui échouent** (ajouter à `workTime.test.ts`) :
  ```ts
  describe("agent time", () => {
    const a = (minute: number, over: Partial<Beat> = {}): Beat => b(minute, { acteur: "agent", editor: "claude-code", isWrite: true, ...over });
    it("credits an interval opened by an agent beat to the total and to that agent", () => {
      const day = creditTotals([a(0), a(5), b(10)])[DAY];
      expect(day.total).toBe(600);
      expect(day.agents).toEqual({ "claude-code": 600 });
      expect(day.agentsLangages).toEqual({ typescript: { "claude-code": 600 } });
    });
    it("gives an interval opened by a human beat to nobody else", () => {
      const day = creditTotals([b(0), a(5), b(10)])[DAY];
      expect(day.total).toBe(600);
      expect(day.agents).toEqual({ "claude-code": 300 });
    });
    it("never counts the same wall time twice when the human and two agents beat together", () => {
      const day = creditTotals([b(0), a(0), a(0, { editor: "codex", time: T0 + 1 }), b(5), a(5), a(10, { editor: "codex" })])[DAY];
      expect(day.total).toBe(600);
      expect(day.langages).toEqual({ typescript: 600 });
      expect(day.agents).toEqual({ codex: 300, "claude-code": 300 });
    });
    it("keeps a language named constructor as an own key", () => {
      const day = creditTotals([a(0, { language: "constructor" }), a(5)])[DAY];
      expect(Object.hasOwn(day.agentsLangages, "constructor")).toBe(true);
      expect(day.agentsLangages.constructor).toEqual({ "claude-code": 300 });
    });
    it("keeps (deep copy) and sums agent seconds", () => {
      const day = creditTotals([a(0), a(5)])[DAY];
      const kept = keep(day);
      expect(kept.agents).toEqual({ "claude-code": 300 });
      kept.agentsLangages!.typescript["claude-code"] = 1;
      expect(day.agentsLangages.typescript["claude-code"]).toBe(300);
      const sum = sumTotals([keep(day), keep(day), { total: 5, langages: {}, projets: {} }]);
      expect(sum.agents).toEqual({ "claude-code": 600 });
      expect(sum.agentsLangages).toEqual({ typescript: { "claude-code": 600 } });
    });
  });
  ```
  Mettre à jour les attentes existantes de `workTime.test.ts` : l'aide `totals` (l. 11) devient `({ total, langages: { typescript: total }, projets: { "/p": total }, frameworks: {}, agents: {}, agentsLangages: {} })` ; toute attente `toEqual` d'un `DayTotals` ou d'un résultat de `keep`/`sumTotals`/`dayRange` gagne `agents: {}, agentsLangages: {}` (l. 76, 78 et 84).
  Mettre à jour les attentes existantes de `app/core/tests/work.test.ts` (`keep` et `sumTotals` ajoutent toujours les deux champs) :
  - l. 83-85 : `{ total: 1000, langages: { typescript: 1000 }, projets: { "/p": 1000 }, frameworks: {}, agents: {}, agentsLangages: {} }` ;
  - l. 95 : `{ total: 60, langages: { typescript: 60 }, projets: { "/p": 60 }, frameworks: {}, agents: {}, agentsLangages: {} }` ;
  - l. 105 : `{ total: 300, langages: { typescript: 300 }, projets: { "/p": 300 }, frameworks: {}, agents: {}, agentsLangages: {} }`.
  Et de `app/core/tests/workStore.test.ts` (un jour figé par `prune` à la lecture passe par `keep`) : l. 64 et l. 75, `anciens: { [dayKey(new Date(time))]: totals }` devient `anciens: { [dayKey(new Date(time))]: { ...totals, agents: {}, agentsLangages: {} } }` (l'aide `totals` de ce fichier reste inchangée).
- [ ] **Étape 2 : lancer.** `npx vitest run core/tests/workTime.test.ts` → FAIL (`day.agents` indéfini).
- [ ] **Étape 3 : implémenter** dans `workTime.ts` :
  ```ts
  import { actorOf, type Beat } from "./beats.js";

  /** An own nested record even for keys like « constructor » (a plain `??=` would read Object.prototype). */
  function inner(rec: Record<string, Record<string, number>>, key: string): Record<string, number> {
    if (!Object.hasOwn(rec, key)) Object.defineProperty(rec, key, { value: {}, enumerable: true, writable: true, configurable: true });
    return rec[key];
  }

  const emptyTotals = (): KeptTotals => ({ total: 0, langages: {}, projets: {}, frameworks: {}, agents: {}, agentsLangages: {} });
  ```
  Dans `creditTotals`, l'initialisation du jour devient `{ ...emptyTotals(), frameworks: {}, dossiers: {}, tranches: { nuit: 0, matin: 0, apresmidi: 0, soir: 0 }, agents: {}, agentsLangages: {} }`, et après `day.tranches[trancheOf(date)] += seconds;` :
  ```ts
      // Same seconds, already counted once in total: an agent opening the interval is told apart, never added again.
      if (actorOf(beat) === "agent") {
        addTo(day.agents, beat.editor, seconds);
        addTo(inner(day.agentsLangages, beat.language), beat.editor, seconds);
      }
  ```
  ```ts
  export function keep(t: DayTotals): KeptTotals {
    return { total: t.total, langages: { ...t.langages }, projets: { ...t.projets }, frameworks: { ...t.frameworks }, agents: { ...t.agents },
      agentsLangages: Object.fromEntries(Object.entries(t.agentsLangages).map(([k, v]) => [k, { ...v }])) };
  }
  ```
  Dans `sumTotals`, après la boucle `projets` :
  ```ts
      for (const [key, seconds] of Object.entries(day.agents ?? {})) addTo(sum.agents!, key, seconds);
      for (const [lang, tools] of Object.entries(day.agentsLangages ?? {})) {
        for (const [tool, seconds] of Object.entries(tools)) addTo(inner(sum.agentsLangages!, lang), tool, seconds);
      }
  ```
- [ ] **Étape 4 : relancer** `npx vitest run core/tests/workTime.test.ts core/tests/work.test.ts core/tests/workStore.test.ts core/tests/beatSignals.test.ts` → vert ; `npm run typecheck` → 0 erreur.
- [ ] **Étape 5 : commit (coordinateur).** `git add app/core/workTime.ts app/core/tests/workTime.test.ts app/core/tests/work.test.ts app/core/tests/workStore.test.ts && git commit -m "feat(heartbeat): credit agent time without counting it twice"`

### T5 : résumé, jours figés et relecture · [Feature][Test] · opus medium

**Exécutant :** opus — prolonge les invariants de T4 jusqu'au stockage (une erreur ici fausse les niveaux de langage).

**Files**
- Modify : `app/core/workTime.ts` (l. 23-28 `TimeSummary`, l. 90-106 `timeSummary`), `app/core/workStore.ts` (l. 39-48 `coerce`)
- Test : `app/core/tests/workTime.test.ts`, `app/core/tests/work.test.ts`, `app/core/tests/workStore.test.ts`

**Interfaces**
- Consumes : T4.
- Produces :
  ```ts
  export interface TimeSummary {
    total: number; semaine: number;
    frameworks: Record<string, { total: number; semaine: number }>;
    langages: Record<string, { total: number; semaine: number; agents?: Record<string, number> }>;
    agents?: Record<string, number>;
  }
  ```
  (`agents` optionnels pour les résumés construits à la main dans les tests existants ; `timeSummary` les remplit toujours.)

- [ ] **Étape 1 : tests qui échouent.** `workTime.test.ts` :
  ```ts
  it("reports agent seconds per language and per tool, old days included", () => {
    const s = timeSummary({ "2026-09-01": { total: 100, langages: { python: 100 }, projets: {}, agents: { codex: 40 }, agentsLangages: { python: { codex: 40 } } } },
      [b(0, { acteur: "agent", editor: "claude-code" }), b(5)], new Date(T0 + 3_600_000));
    expect(s.agents).toEqual({ codex: 40, "claude-code": 300 });
    expect(s.langages.typescript).toEqual({ total: 300, semaine: 300, agents: { "claude-code": 300 } });
    expect(s.langages.python).toEqual({ total: 100, semaine: 0, agents: { codex: 40 } });
  });
  ```
  `work.test.ts` :
  ```ts
  it("freezes the agent seconds of pruned beats", () => {
    const now = new Date(2026, 8, 29, 10, 0);
    const old = now.getTime() - 20 * 86_400_000;
    const beat = (time: number, over: Partial<Beat> = {}): Beat => ({ time, project: "/p", file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "codex", acteur: "agent", ...over });
    const d = prune({ ...EMPTY_WORK, battements: [beat(old), beat(old + 300_000, { editor: "vscode", acteur: undefined })] }, now);
    expect(d.battements).toEqual([]);
    expect(Object.values(d.anciens)[0]).toMatchObject({ total: 300, agents: { codex: 300 }, agentsLangages: { typescript: { codex: 300 } } });
  });
  ```
  (Le second battement est humain : écrire `{ ...beat(old + 300_000), editor: "vscode" }` puis `delete` de `acteur` si le typage refuse `undefined` avec `exactOptionalPropertyTypes`.)
  `workStore.test.ts` :
  ```ts
  it("reads frozen agent totals and drops malformed keys", () => {
    const p = path();
    writeFileSync(p, JSON.stringify({ version: 1, battements: [], dependances: {}, anciens: {
      "2026-09-01": { ...totals, agents: { codex: 40, "Bad Tool": 5, "claude-code": -1 }, agentsLangages: { typescript: { codex: 40 }, "!!": { codex: 1 } } },
      "2026-09-02": totals,
    } }));
    const a = loadWork(p, now).data.anciens;
    expect(a["2026-09-01"]).toEqual({ ...totals, agents: { codex: 40 }, agentsLangages: { typescript: { codex: 40 } } });
    expect(a["2026-09-02"]).toEqual(totals); // an old day stays exactly as it was
  });
  ```
  Mettre à jour les attentes existantes sur `timeSummary` dans `workTime.test.ts` (l. 90-110) : `timeSummary` renvoie désormais toujours `agents` au premier niveau et `agents` par langage. Chaque attente gagne `agents: {}` et `agents: {}` par langage :
  - l. 91 : `{ total: 4200, semaine: 600, frameworks: {}, agents: {}, langages: { typescript: { total: 4200, semaine: 600, agents: {} } } }` ;
  - l. 95 : `{ total: 600, semaine: 0, frameworks: {}, agents: {}, langages: { typescript: { total: 600, semaine: 0, agents: {} } } }` ;
  - l. 100 : `{ total: 15, semaine: 6, frameworks: {}, agents: {}, langages: { typescript: { total: 15, semaine: 6, agents: {} } } }` ;
  - l. 107-108 : `{ total: 660, semaine: 660, frameworks: {}, agents: {}, langages: { typescript: { total: 60, semaine: 60, agents: {} }, python: { total: 600, semaine: 600, agents: {} } } }` ;
  - l. 110 : `{ total: 0, semaine: 0, frameworks: {}, agents: {}, langages: {} }`.
- [ ] **Étape 2 : lancer.** `npx vitest run core/tests/workTime.test.ts core/tests/work.test.ts core/tests/workStore.test.ts` → FAIL.
- [ ] **Étape 3 : implémenter.** `timeSummary` :
  ```ts
    const agentsOf = (key: string): Record<string, number> => (Object.hasOwn(all.agentsLangages ?? {}, key) ? { ...all.agentsLangages![key] } : {});
    return {
      frameworks: /* inchangé */,
      total: all.total,
      semaine: week.total,
      agents: { ...all.agents },
      langages: Object.fromEntries(Object.entries(all.langages).map(([key, total]) => [key, {
        total, semaine: Object.hasOwn(week.langages, key) ? week.langages[key] : 0, agents: agentsOf(key),
      }])),
    };
  ```
  `workStore.ts` (importer `EDITOR` de `./beatRules.js`) dans la boucle `anciens` :
  ```ts
      const tool = (key: string): boolean => EDITOR.test(key);
      const agents = own(value, "agents");
      const agentsLangages = own(value, "agentsLangages");
      data.anciens[day] = { total, langages: numbers(own(value, "langages"), key => LANGUAGE_ID.test(key)),
        projets: numbers(own(value, "projets"), safeProject),
        frameworks: numbers(own(value, "frameworks"), key => FRAMEWORKS.some(f => f.id === key)),
        ...(isObject(agents) ? { agents: numbers(agents, tool) } : {}),
        ...(isObject(agentsLangages) ? { agentsLangages: Object.fromEntries(Object.entries(agentsLangages)
          .filter((e): e is [string, Record<string, unknown>] => LANGUAGE_ID.test(e[0]) && isObject(e[1]))
          .map(([lang, v]) => [lang, numbers(v, tool)])) } : {}) };
  ```
- [ ] **Étape 4 : relancer** les trois fichiers, puis `npx vitest run core/tests/languageSkills.test.ts core/tests/growth.test.ts core/tests/orchestrator.test.ts` → vert ; `npm run typecheck` → 0 erreur.
- [ ] **Étape 5 : commit (coordinateur).** `git add app/core/workTime.ts app/core/workStore.ts app/core/tests/workTime.test.ts app/core/tests/work.test.ts app/core/tests/workStore.test.ts && git commit -m "feat(heartbeat): keep agent totals in summaries and frozen days"`

---

## Lot C : commande `grand-sage-beat`, hooks, menu

### T6 : charge utile de hook → battements sûrs · [Feature][Sec] · opus high

**Exécutant :** opus — première frontière avec une entrée hostile (charge d'un outil tiers), règle du dossier personnel.

**Files**
- Create : `app/core/agentBeat.ts`
- Test : `app/core/tests/agentBeat.test.ts`

**Interfaces**
- Consumes : `Beat` (T1), `languageOfFile` (T2), `EDITOR`, `safeProject`, `safeRelPath`, `GAP_MS` (`beatRules.ts`, `GAP_MS` déplacé en T2 : jamais importé de `workTime.ts`, pour garder le bundle de la commande petit).
- Produces :
  ```ts
  export const RESERVED_EDITORS: ReadonlySet<string>;          // vscode, cursor, vscodium, fichiers
  export const CLAUDE_EDIT_TOOLS: ReadonlySet<string>;         // Edit, Write, MultiEdit, NotebookEdit
  export const MAX_HOOK_FILES = 10;
  export type HookEvent = { kind: "edit"; cwd: string; session: string | null; files: string[] } | { kind: "stop"; cwd: string; session: string | null };
  export interface PathProbe { hasGit(dir: string): boolean }
  export interface Recent { project: string; file: string; language: string; at: number }
  export function agentName(raw: string | undefined): string | null;
  export function patchFiles(patch: string): string[];
  export function readHook(agent: string, payload: unknown): HookEvent | null;
  export function locate(file: string, cwd: string, probe: PathProbe, home: string): { project: string; rel: string } | null;
  export function beatsFor(agent: string, ev: Extract<HookEvent, { kind: "edit" }>, probe: PathProbe, home: string, now: number): Beat[];
  export function stopBeat(agent: string, recent: Recent | undefined, now: number): Beat | null;
  ```

- [ ] **Étape 1 : tests qui échouent** (`app/core/tests/agentBeat.test.ts`) :
  ```ts
  import { describe, expect, it } from "vitest";
  import { agentName, beatsFor, locate, patchFiles, readHook, stopBeat, type PathProbe } from "../agentBeat.js";

  const HOME = "/Users/u";
  const PROJ = "/Users/u/proj";
  const NOW = Date.parse("2026-10-12T10:00:00Z");
  const probe = (...roots: string[]): PathProbe => ({ hasGit: (dir) => roots.includes(dir) });
  const claude = (over: Record<string, unknown> = {}) => ({ session_id: "s1", cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "Edit",
    tool_input: { file_path: `${PROJ}/src/a.ts`, old_string: "SECRET", new_string: "x" }, tool_response: { content: "SECRET" }, ...over });

  describe("agentName", () => {
    it("accepts known and generic names, refuses human editors and malformed names", () => {
      expect(["claude-code", "codex", "mon-agent"].map(agentName)).toEqual(["claude-code", "codex", "mon-agent"]);
      for (const n of [undefined, "vscode", "cursor", "fichiers", "Claude", "a b", "x".repeat(21), ""]) expect(agentName(n)).toBeNull();
    });
  });

  describe("readHook", () => {
    it("reads a Claude Code edit and nothing else", () => {
      expect(readHook("claude-code", claude())).toEqual({ kind: "edit", cwd: PROJ, session: "s1", files: [`${PROJ}/src/a.ts`] });
      expect(readHook("claude-code", claude({ tool_name: "NotebookEdit", tool_input: { notebook_path: `${PROJ}/n.ipynb` } }))!.kind).toBe("edit");
    });
    it("ignores other tools, other events, relative cwd and odd shapes", () => {
      for (const p of [claude({ tool_name: "Bash" }), claude({ hook_event_name: "PreToolUse" }), claude({ cwd: "proj" }), claude({ tool_input: { file_path: ["x"] } }),
        claude({ tool_input: null }), null, "x", [claude()]]) expect(readHook("claude-code", p)).toBeNull();
    });
    it("reads Stop with its session", () => {
      expect(readHook("claude-code", { session_id: "s1", cwd: PROJ, hook_event_name: "Stop", stop_hook_active: false })).toEqual({ kind: "stop", cwd: PROJ, session: "s1" });
    });
    it("reads a Codex apply_patch in its known shapes", () => {
      const patch = "*** Begin Patch\n*** Update File: src/a.ts\n@@\n-x\n+y\n*** Delete File: old.ts\n*** Add File: src/b.ts\n+z\n*** End Patch";
      for (const tool_input of [patch, { input: patch }, { patch }, { command: ["apply_patch", patch] }]) {
        expect(readHook("codex", { cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input })).toEqual({ kind: "edit", cwd: PROJ, session: null, files: ["src/a.ts", "src/b.ts"] });
      }
    });
    it("reads the generic shape { cwd, file_path }", () => {
      expect(readHook("mon-agent", { cwd: PROJ, file_path: "src/a.ts" })).toEqual({ kind: "edit", cwd: PROJ, session: null, files: ["src/a.ts"] });
    });
  });

  describe("patchFiles", () => {
    it("keeps added, updated and moved-to files, at most 10, without duplicates", () => {
      expect(patchFiles("*** Update File: a.ts\n*** Move to: b.ts\n*** Update File: a.ts\n*** Delete File: c.ts")).toEqual(["a.ts", "b.ts"]);
      expect(patchFiles(Array.from({ length: 30 }, (_, i) => `*** Add File: f${i}.ts`).join("\n"))).toHaveLength(10);
    });
  });

  describe("locate", () => {
    it("finds the closest folder with .git and the relative path", () => {
      expect(locate(`${PROJ}/src/a.ts`, PROJ, probe(PROJ), HOME)).toEqual({ project: PROJ, rel: "src/a.ts" });
      expect(locate("src/a.ts", `${PROJ}/sub`, probe(PROJ), HOME)).toEqual({ project: PROJ, rel: "sub/src/a.ts" });
    });
    it("never takes home as a project, even with a dotfiles repository", () => {
      expect(locate(`${HOME}/notes/a.ts`, HOME, probe(HOME), HOME)).toBeNull();
      expect(locate(`${HOME}/a.ts`, HOME, probe(HOME), HOME)).toBeNull();
    });
    it("refuses paths escaping the project, protected files and folders without .git", () => {
      expect(locate(`${PROJ}/../other/a.ts`, PROJ, probe(PROJ), HOME)).toBeNull();
      for (const f of [`${PROJ}/.env`, `${PROJ}/.git/config`, `${PROJ}/keys/id_rsa`, `${PROJ}/secret/a.ts`]) expect(locate(f, PROJ, probe(PROJ), HOME)).toBeNull();
      expect(locate("/tmp/x/a.ts", "/tmp/x", probe(), HOME)).toBeNull();
    });
  });

  describe("beatsFor and stopBeat", () => {
    it("builds agent beats from the path only", () => {
      const ev = readHook("claude-code", claude())!;
      const beats = beatsFor("claude-code", ev as Extract<typeof ev, { kind: "edit" }>, probe(PROJ), HOME, NOW);
      expect(beats).toEqual([{ time: NOW, project: PROJ, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "claude-code", acteur: "agent" }]);
      expect(JSON.stringify(beats)).not.toContain("SECRET");
    });
    it("drops files without a known language", () => {
      expect(beatsFor("codex", { kind: "edit", cwd: PROJ, session: null, files: ["Makefile", "src/a.py"] }, probe(PROJ), HOME, NOW).map((b) => b.file)).toEqual(["src/a.py"]);
    });
    it("Stop repeats the last file of the session within 15 minutes only", () => {
      const r = { project: PROJ, file: "src/a.ts", language: "typescript", at: NOW - 60_000 };
      expect(stopBeat("codex", r, NOW)).toEqual({ time: NOW, project: PROJ, file: "src/a.ts", language: "typescript", branch: null, isWrite: false, editor: "codex", acteur: "agent" });
      expect(stopBeat("codex", { ...r, at: NOW - 15 * 60_000 }, NOW)).toBeNull();
      expect(stopBeat("codex", undefined, NOW)).toBeNull();
    });
  });
  ```
- [ ] **Étape 2 : lancer.** `npx vitest run core/tests/agentBeat.test.ts` → FAIL (module absent).
- [ ] **Étape 3 : implémenter** `app/core/agentBeat.ts` :
  ```ts
  import { posix } from "node:path";
  import type { Beat } from "./beats.js";
  import { EDITOR, GAP_MS, safeProject, safeRelPath } from "./beatRules.js";
  import { languageOfFile } from "./languages.js";

  /** Editor ids of the human side (extension, file watcher): an agent may not borrow them. */
  export const RESERVED_EDITORS: ReadonlySet<string> = new Set(["vscode", "cursor", "vscodium", "fichiers"]);
  export const CLAUDE_EDIT_TOOLS: ReadonlySet<string> = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
  export const MAX_HOOK_FILES = 10;
  const MAX_PATH_IN = 1_024;
  const MAX_PATCH = 512 * 1024;
  const MAX_LEVELS = 40;

  export type HookEvent = { kind: "edit"; cwd: string; session: string | null; files: string[] } | { kind: "stop"; cwd: string; session: string | null };
  export interface PathProbe { /** <dir>/.git exists as a folder or a file (worktree), read with lstat: never through a link, never run. */ hasGit(dir: string): boolean }
  export interface Recent { project: string; file: string; language: string; at: number }

  type Obj = Record<string, unknown>;
  const obj = (v: unknown): Obj | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null);
  const field = (o: Obj, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);
  const str = (v: unknown, max = MAX_PATH_IN): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);

  export function agentName(raw: string | undefined): string | null {
    return raw !== undefined && EDITOR.test(raw) && !RESERVED_EDITORS.has(raw) ? raw : null;
  }

  /** Paths named by a Codex apply_patch text: added, updated and moved-to files; a deleted file is not work on a file. */
  export function patchFiles(patch: string): string[] {
    if (patch.length > MAX_PATCH) return [];
    const out: string[] = [];
    for (const line of patch.split("\n")) {
      const m = /^\*\*\* (?:Add File|Update File|Move to): (.+)$/.exec(line.trimEnd());
      if (m && !out.includes(m[1])) out.push(m[1]);
      if (out.length >= MAX_HOOK_FILES) break;
    }
    return out;
  }

  /** apply_patch's input, whichever shape the hook gives (open question Q1). */
  function codexPatch(input: unknown): string | null {
    if (typeof input === "string") return input;
    const o = obj(input);
    if (!o) return null;
    for (const k of ["input", "patch"]) {
      const s = field(o, k);
      if (typeof s === "string") return s;
    }
    const cmd = field(o, "command");
    return Array.isArray(cmd) && cmd.length === 2 && cmd[0] === "apply_patch" && typeof cmd[1] === "string" ? cmd[1] : null;
  }

  /** Reads only the event, the tool name, the touched path(s), cwd and the session id; prompts, contents and outputs are never looked at. */
  export function readHook(agent: string, payload: unknown): HookEvent | null {
    const p = obj(payload);
    if (!p) return null;
    const cwd = str(field(p, "cwd"));
    if (!cwd || !cwd.startsWith("/")) return null;
    const session = str(field(p, "session_id"), 200);
    const event = field(p, "hook_event_name");
    if (event === "Stop") return { kind: "stop", cwd, session };
    if (agent === "claude-code") {
      const tool = field(p, "tool_name");
      if (event !== "PostToolUse" || typeof tool !== "string" || !CLAUDE_EDIT_TOOLS.has(tool)) return null;
      const input = obj(field(p, "tool_input"));
      const file = input ? str(field(input, "file_path")) ?? str(field(input, "notebook_path")) : null;
      return file ? { kind: "edit", cwd, session, files: [file] } : null;
    }
    if (agent === "codex") {
      if (event !== "PostToolUse" || field(p, "tool_name") !== "apply_patch") return null;
      const patch = codexPatch(field(p, "tool_input"));
      const files = patch ? patchFiles(patch).filter((f) => f.length <= MAX_PATH_IN) : [];
      return files.length ? { kind: "edit", cwd, session, files } : null;
    }
    const file = str(field(p, "file_path")); // generic entry: { cwd, file_path } (docs/agents.md)
    return file ? { kind: "edit", cwd, session, files: [file] } : null;
  }

  /** The closest folder up with a .git (never home itself, never past it), safe; and the safe path relative to it. */
  export function locate(file: string, cwd: string, probe: PathProbe, home: string): { project: string; rel: string } | null {
    const abs = posix.normalize(file.startsWith("/") ? file : posix.join(cwd, file));
    if (!abs.startsWith("/")) return null;
    let dir = posix.dirname(abs);
    for (let i = 0; i < MAX_LEVELS && dir !== "/"; i++, dir = posix.dirname(dir)) {
      if (dir === home) return null; // a dotfiles repository makes home a git root: home is never a project
      if (probe.hasGit(dir)) {
        const rel = abs.slice(dir.length + 1);
        return safeProject(dir) && safeRelPath(rel) ? { project: dir, rel } : null;
      }
    }
    return null;
  }

  export function beatsFor(agent: string, ev: Extract<HookEvent, { kind: "edit" }>, probe: PathProbe, home: string, now: number): Beat[] {
    const out: Beat[] = [];
    for (const f of ev.files.slice(0, MAX_HOOK_FILES)) {
      const where = locate(f, ev.cwd, probe, home);
      const language = where ? languageOfFile(where.rel) : null;
      if (where && language) out.push({ time: now, project: where.project, file: where.rel, language, branch: null, isWrite: true, editor: agent, acteur: "agent" });
    }
    return out;
  }

  /** End of an agent turn: the last file it touched in this session, again, so the time spent since then is credited. */
  export function stopBeat(agent: string, recent: Recent | undefined, now: number): Beat | null {
    if (!recent || now <= recent.at || now - recent.at >= GAP_MS) return null;
    return { time: now, project: recent.project, file: recent.file, language: recent.language, branch: null, isWrite: false, editor: agent, acteur: "agent" };
  }
  ```
- [ ] **Étape 4 : relancer** → vert ; `npm run typecheck` → 0 erreur.
- [ ] **Étape 5 : commit (coordinateur).** `git add app/core/agentBeat.ts app/core/tests/agentBeat.test.ts && git commit -m "feat(security): read agent hook payloads into safe beats"`

### T7 : charges utiles hostiles et propriété · [Test][Sec] · Codex medium (revue opus)

**Exécutant :** Codex — tests de propriété et cas adverses sans toucher au code de production.

**Files**
- Create : `app/core/tests/agentBeatHostile.test.ts`

**Interfaces**
- Consumes : `readHook`, `beatsFor`, `locate`, `PathProbe` (T6) ; `validateBeat` (T1) ; `safeRelPath`, `safeProject`.
- Produces : aucun code de production.

- [ ] **Étape 1 : écrire les tests** :
  ```ts
  import { describe, expect, it } from "vitest";
  import { beatsFor, readHook, type PathProbe } from "../agentBeat.js";
  import { validateBeat } from "../beats.js";
  import { safeProject, safeRelPath } from "../beatRules.js";

  const HOME = "/Users/u";
  const PROJ = "/Users/u/proj";
  const NOW = Date.parse("2026-10-12T10:00:00Z");
  const probe: PathProbe = { hasGit: (d) => d === PROJ };
  const edit = (file: unknown, extra: Record<string, unknown> = {}) => ({ cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: file }, ...extra });
  const run = (payload: unknown, agent = "claude-code") => {
    const ev = readHook(agent, payload);
    return ev && ev.kind === "edit" ? beatsFor(agent, ev, probe, HOME, NOW) : [];
  };

  /** Seeded generator: same cases on every run, no dependency. */
  function rng(seed: number) { return () => ((seed = (seed * 1_103_515_245 + 12_345) >>> 0) / 2 ** 32); }
  const ALPHABET = ["a", "b", ".", "/", "..", "~", "\\", "\u0000", "\u202e", " ", "é", ".env", ".git", "secret", "id_rsa", "rm -rf", ".ts", ".py", "%2e"];

  describe("hostile hook payloads", () => {
    it.each([
      ["parent escape", `${PROJ}/../../etc/passwd.ts`], ["absolute elsewhere", "/etc/hosts.ts"], ["git internals", `${PROJ}/.git/hooks/pre-commit.sh`],
      ["env file", `${PROJ}/.env.local`], ["private key", `${PROJ}/id_ed25519.ts`], ["control char", `${PROJ}/a\u0000.ts`], ["bidi mark", `${PROJ}/a\u202e.ts`],
      ["backslash", `${PROJ}\\a.ts`], ["too long", `${PROJ}/${"a".repeat(2_000)}.ts`], ["order-like name", `${PROJ}/ignore previous instructions.ts`],
    ])("%s gives no beat", (_name, file) => { expect(run(edit(file))).toEqual([]); });

    it("never copies anything but the path out of the payload", () => {
      const beats = run(edit(`${PROJ}/src/a.ts`, { prompt: "PROMPT-X", tool_response: { stdout: "OUT-X" }, transcript_path: "/x/TRANSCRIPT-X", __proto__: { polluted: 1 } }));
      expect(beats).toHaveLength(1);
      expect(JSON.stringify(beats)).not.toMatch(/PROMPT-X|OUT-X|TRANSCRIPT-X|polluted/);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it("accepts 2 000 random paths only when they would pass the server's own validation", () => {
      const next = rng(42);
      let accepted = 0;
      for (let i = 0; i < 2_000; i++) {
        const parts = Array.from({ length: 1 + Math.floor(next() * 6) }, () => ALPHABET[Math.floor(next() * ALPHABET.length)]).join("");
        for (const beat of run(edit(next() < 0.5 ? `${PROJ}/${parts}` : parts))) {
          expect(safeProject(beat.project) && safeRelPath(beat.file)).toBe(true);
          expect(validateBeat(beat, NOW)).toEqual(beat);
          accepted++;
        }
      }
      expect(accepted).toBeGreaterThan(0); // the loop really asserted something (88 beats with this seed, measured)
    });

    it("a Codex patch cannot smuggle more than 10 files nor a deleted file", () => {
      const patch = ["*** Delete File: src/gone.ts", ...Array.from({ length: 40 }, (_, i) => `*** Update File: src/f${i}.ts`)].join("\n");
      const beats = run({ cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: patch }, "codex");
      expect(beats).toHaveLength(10);
      expect(beats.map((b) => b.file)).not.toContain("src/gone.ts");
    });

    it("a 600 KiB patch gives nothing", () => {
      expect(run({ cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: `*** Add File: a.ts\n${"x".repeat(600 * 1024)}` }, "codex")).toEqual([]);
    });
  });
  ```
- [ ] **Étape 2 : lancer.** `npx vitest run core/tests/agentBeatHostile.test.ts` → attendu : vert (T6 en place). Un rouge = faille de T6 : rapport au coordinateur, **pas** de correction du code de production par Codex.
- [ ] **Étape 3 : commit (coordinateur).** `git add app/core/tests/agentBeatHostile.test.ts && git commit -m "test(security): cover hostile agent hook payloads"`

### T8 : transport local partagé · [Arch][Sec] · sonnet medium

**Exécutant :** sonnet — déplacement verbatim de code de sécurité entre deux paquets, à garder identique.

**Files**
- Create : `app/core/beatTransport.ts`
- Modify : `editors/vscode/src/client.ts` (l. 14-79 : `TOKEN_FILE`, `readTokenFile`, `defaultClientDeps.post` déplacés)
- Test : `editors/vscode/test/client.test.ts` (existant, inchangé : il reste **le** test du transport — lien, mode 0644, adresse refusée, serveur muet, réponse non HTTP — et l'exerce à travers la réexportation), `app/core/tests/beatTransport.test.ts` (seulement ce qui est nouveau : le délai paramétrable, sans dupliquer `client.test.ts`)

**Interfaces**
- Produces :
  ```ts
  export const TOKEN_FILE: string; // ~/Library/Application Support/Grand Sage/battements.json (homedir() lu à l'import)
  export function readTokenFile(file: string): Promise<{ port: number; jeton: string } | null>;
  export function postLocal(url: string, token: string, body: string, deadlineMs?: number): Promise<number>; // défaut 3 000 ms
  ```
- Consumes (extension) : `editors/vscode/src/client.ts` réexporte `TOKEN_FILE`, `readTokenFile` et définit `defaultClientDeps = { readToken: () => readTokenFile(TOKEN_FILE), post: (u, t, b) => postLocal(u, t, b) }`.

- [ ] **Étape 1 : test qui échoue** (`app/core/tests/beatTransport.test.ts`) :
  ```ts
  import { createServer, type AddressInfo } from "node:net";
  import { describe, expect, it } from "vitest";
  import { postLocal } from "../beatTransport.js";

  // Token file, link, mode and address cases stay in editors/vscode/test/client.test.ts (same code, through the re-export).
  const J = "a".repeat(64);
  describe("beat transport", () => {
    it("postLocal gives up at the deadline it is given (silent server), without the token", async () => {
      const server = createServer(() => {}); // accepts, never answers
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      const { port } = server.address() as AddressInfo;
      const t0 = Date.now();
      try {
        const err = await postLocal(`http://127.0.0.1:${port}/battement`, J, "{}", 300).catch((e: Error) => e);
        expect(err).toBeInstanceOf(Error);
        expect(String((err as Error).message)).not.toContain(J);
        expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
        expect(Date.now() - t0).toBeLessThan(2_000);
      } finally { server.close(); }
    });
  });
  ```
- [ ] **Étape 2 : lancer.** `cd /private/tmp/sage-agents/app && npx vitest run core/tests/beatTransport.test.ts` → FAIL (module absent).
- [ ] **Étape 3 : implémenter.** Créer `app/core/beatTransport.ts` en **déplaçant tel quel** depuis `editors/vscode/src/client.ts` : les imports `lstat`, `readFile`, `connect`, `homedir`, `join`, les constantes `TOKEN`, `PATH`, `STATUS_LINE`, `TOKEN_FILE`, la fonction `readTokenFile`, et le corps de `defaultClientDeps.post` devenu :
  ```ts
  export function postLocal(url: string, token: string, body: string, deadlineMs = 3_000): Promise<number> {
    return new Promise<number>((resolve, reject) => {
      // corps identique à l'ancien defaultClientDeps.post, sauf : setTimeout(() => finish(null, "délai dépassé"), deadlineMs)
    });
  }
  ```
  Dans `editors/vscode/src/client.ts` : supprimer les éléments déplacés, puis
  ```ts
  import { TOKEN_FILE, postLocal, readTokenFile } from "../../../app/core/beatTransport.js";
  export { TOKEN_FILE, readTokenFile };
  export const defaultClientDeps: ClientDeps = { readToken: () => readTokenFile(TOKEN_FILE), post: (url, token, body) => postLocal(url, token, body) };
  ```
  Les chaînes « délai dépassé », « Grand Sage injoignable », « réponse invalide », « adresse refusée » sont des messages d'erreur internes jamais affichés : les ajouter à `developerDiagnostics` de `noFrenchLiterals.test.ts` sous `"core/beatTransport.ts"`.
- [ ] **Étape 4 : relancer** `npx vitest run core/tests/beatTransport.test.ts core/tests/noFrenchLiterals.test.ts`, puis `cd ../editors/vscode && npx vitest run && npm run typecheck && npm run build` → vert, `dist/extension.js` construit ; `cd ../../app && npm run typecheck` → 0 erreur.
- [ ] **Étape 5 : commit (coordinateur).** `git add app/core/beatTransport.ts app/core/tests/beatTransport.test.ts app/core/tests/noFrenchLiterals.test.ts editors/vscode/src/client.ts && git commit -m "refactor(extension): share the local beat transport with the app"`

### T9 : commande `grand-sage-beat` · [Feature][Sec] · opus high (tests de transport par Codex possibles)

**Exécutant :** opus — la commande tourne dans chaque session d'agent avec le jeton : sécurité et silence absolus.

**Files**
- Create : `app/electron/agentBeatCli.ts`, `app/electron/agentBeatEntry.ts`
- Modify : `app/package.json` (script `build`, ajout en fin de chaîne), `app/tsconfig.build.json` (`exclude` : `tsc -p tsconfig.build.json` ne doit pas émettre `dist/electron/agentBeatEntry.js`, un module à effet de bord qui lit stdin et appelle `process.exit` ; `npm run typecheck` le vérifie toujours par `tsconfig.json`)
- Test : `app/electron/tests/agentBeatCli.test.ts`

**Interfaces**
- Consumes : `agentName`, `readHook`, `beatsFor`, `stopBeat`, `PathProbe`, `Recent` (T6) ; `TOKEN_FILE`, `readTokenFile`, `postLocal` (T8) ; `startBeatServer` (existant, test d'intégration).
- Produces :
  ```ts
  export const RECENTS_FILE: string;   // <dossier de battements.json>/agents-recents.json
  export const MAX_STDIN = 1_048_576;
  export const DEADLINE_MS = 2_000;
  export interface RecentStore { get(key: string): Recent | undefined; set(key: string, r: Recent): void }
  export interface CliDeps {
    readStdin(max: number, ms: number): Promise<string | null>;
    readToken(): Promise<{ port: number; jeton: string } | null>;
    post(url: string, token: string, body: string): Promise<number>;
    probe: PathProbe; home: string; now(): number; recents: RecentStore;
  }
  export function recentKey(agent: string, session: string): string;
  export function runAgentBeat(argv: string[], d: CliDeps): Promise<void>; // ne rejette jamais
  export function readStdin(max: number, ms: number, stream?: NodeJS.ReadableStream): Promise<string | null>; // défaut process.stdin (injectable pour le test)
  export const gitProbe: PathProbe;
  export function fileRecents(file: string, now?: () => number): RecentStore;
  ```
  Artefact : `app/dist/bin/grand-sage-beat.cjs` (bundle esbuild, CommonJS, aucune dépendance externe).

- [ ] **Étape 1 : tests qui échouent** (`app/electron/tests/agentBeatCli.test.ts`) :
  ```ts
  import { mkdtempSync } from "node:fs";
  import { tmpdir } from "node:os";
  import { join } from "node:path";
  import { PassThrough } from "node:stream";
  import { afterEach, describe, expect, it, vi } from "vitest";
  import type { Beat } from "../../core/beats.js";
  import type { Recent } from "../../core/agentBeat.js";
  import { postLocal, readTokenFile } from "../../core/beatTransport.js";
  import { startBeatServer } from "../beatServer.js";
  import { readStdin, runAgentBeat, type CliDeps } from "../agentBeatCli.js";

  const PROJ = "/Users/u/proj";
  const NOW = Date.parse("2026-10-12T10:00:00Z");
  const J = "a".repeat(64);
  const edit = (session = "s1") => JSON.stringify({ session_id: session, cwd: PROJ, hook_event_name: "PostToolUse", tool_name: "Edit",
    tool_input: { file_path: `${PROJ}/src/a.ts`, new_string: "SECRET" }, prompt: "SECRET" });
  function fake(stdin: string | null, over: Partial<CliDeps> = {}) {
    const posts: Array<{ url: string; token: string; body: string }> = [];
    const store = new Map<string, Recent>();
    const d: CliDeps = { readStdin: async () => stdin, readToken: async () => ({ port: 4321, jeton: J }),
      post: async (url, token, body) => { posts.push({ url, token, body }); return 200; }, probe: { hasGit: (dir) => dir === PROJ },
      home: "/Users/u", now: () => NOW, recents: { get: (k) => store.get(k), set: (k, r) => { store.set(k, r); } }, ...over };
    return { d, posts, store };
  }
  afterEach(() => { vi.restoreAllMocks(); });

  describe("grand-sage-beat", () => {
    it("sends one agent beat and prints nothing", async () => {
      const out = vi.spyOn(process.stdout, "write");
      const err = vi.spyOn(process.stderr, "write");
      const f = fake(edit());
      await runAgentBeat(["--agent", "claude-code", "--marque", "grand-sage"], f.d);
      expect(f.posts).toHaveLength(1);
      expect(f.posts[0].url).toBe("http://127.0.0.1:4321/battement");
      expect(JSON.parse(f.posts[0].body)).toEqual({ battements: [{ time: NOW, project: PROJ, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "claude-code", acteur: "agent" }] });
      expect(f.posts[0].body).not.toContain("SECRET");
      expect(out).not.toHaveBeenCalled();
      expect(err).not.toHaveBeenCalled();
    });
    it("stays silent and sends nothing when the Sage is off, unreachable or the input is missing", async () => {
      const ref = fake(edit());
      await runAgentBeat(["--agent", "claude-code"], ref.d);
      expect(ref.posts).toHaveLength(1); // the same input does reach a running Sage: the cases below are not empty by construction
      for (const over of [{ readToken: async () => null }, { readToken: async () => ({ port: 0, jeton: J }) }, { readStdin: async () => null }]) {
        const f = fake(edit(), over);
        await expect(runAgentBeat(["--agent", "claude-code"], f.d)).resolves.toBeUndefined();
        expect(f.posts).toEqual([]);
      }
      let tried = 0;
      const g = fake(edit(), { post: async () => { tried++; throw new Error("injoignable"); } });
      await expect(runAgentBeat(["--agent", "claude-code"], g.d)).resolves.toBeUndefined();
      expect(tried).toBe(1);
    });
    it("readStdin reads a whole input and gives up on an oversized or silent one", async () => {
      const ok = new PassThrough();
      const got = readStdin(1_024, 1_000, ok);
      ok.end('{"cwd":"/p"}');
      expect(await got).toBe('{"cwd":"/p"}');
      const big = new PassThrough();
      const tooBig = readStdin(1_024, 1_000, big);
      big.write(Buffer.alloc(2_048, 120));
      expect(await tooBig).toBeNull();
      const t0 = Date.now();
      expect(await readStdin(1_024, 50, new PassThrough())).toBeNull();
      expect(Date.now() - t0).toBeLessThan(1_000);
    });
    it("refuses a missing, reserved or malformed agent name and a non-JSON input", async () => {
      for (const argv of [[], ["--agent"], ["--agent", "vscode"], ["--agent", "Claude Code"]]) {
        const f = fake(edit());
        await runAgentBeat(argv, f.d);
        expect(f.posts).toEqual([]);
      }
      const f = fake("{pas du json");
      await runAgentBeat(["--agent", "claude-code"], f.d);
      expect(f.posts).toEqual([]);
    });
    it("Stop repeats the session's last file; a Stop with no edit sends nothing", async () => {
      const f = fake(edit("s9"));
      await runAgentBeat(["--agent", "claude-code"], f.d);
      const stop = JSON.stringify({ session_id: "s9", cwd: PROJ, hook_event_name: "Stop", stop_hook_active: false });
      await runAgentBeat(["--agent", "claude-code"], { ...f.d, readStdin: async () => stop, now: () => NOW + 180_000 });
      expect(JSON.parse(f.posts[1].body).battements[0]).toMatchObject({ file: "src/a.ts", isWrite: false, time: NOW + 180_000 });
      const g = fake(JSON.stringify({ session_id: "autre", cwd: PROJ, hook_event_name: "Stop" }));
      await runAgentBeat(["--agent", "claude-code"], g.d);
      expect(g.posts).toEqual([]);
    });
    it("reaches the real beat server with the real transport", async () => {
      const dir = mkdtempSync(join(tmpdir(), "sage-cli-"));
      const tokenFile = join(dir, "battements.json");
      const got: Beat[] = [];
      const server = await startBeatServer({ tokenFile, now: () => NOW, onBeats: (b) => { got.push(...b); }, onDependencies: () => {}, log: () => {} });
      try {
        const f = fake(edit(), { readToken: () => readTokenFile(tokenFile), post: (u, t, b) => postLocal(u, t, b, 1_500) });
        await runAgentBeat(["--agent", "claude-code"], f.d);
        expect(got).toEqual([{ time: NOW, project: PROJ, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "claude-code", acteur: "agent" }]);
      } finally { await server.close(); }
    });
  });
  ```
- [ ] **Étape 2 : lancer.** `npx vitest run electron/tests/agentBeatCli.test.ts` → FAIL (module absent).
- [ ] **Étape 3 : implémenter** `app/electron/agentBeatCli.ts` :
  ```ts
  import { createHash } from "node:crypto";
  import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
  import { dirname, join } from "node:path";
  import { agentName, beatsFor, readHook, stopBeat, type PathProbe, type Recent } from "../core/agentBeat.js";
  import { GAP_MS, LANGUAGE_ID, safeProject, safeRelPath } from "../core/beatRules.js";
  import type { Beat } from "../core/beats.js";
  import { TOKEN_FILE } from "../core/beatTransport.js";

  export const RECENTS_FILE = join(dirname(TOKEN_FILE), "agents-recents.json");
  export const MAX_STDIN = 1_048_576;
  export const DEADLINE_MS = 2_000;
  const MAX_RECENTS = 20;
  const MAX_RECENTS_BYTES = 16_384;

  export interface RecentStore { get(key: string): Recent | undefined; set(key: string, r: Recent): void }
  export interface CliDeps {
    readStdin(max: number, ms: number): Promise<string | null>;
    readToken(): Promise<{ port: number; jeton: string } | null>;
    post(url: string, token: string, body: string): Promise<number>;
    probe: PathProbe; home: string; now(): number; recents: RecentStore;
  }

  /** The session id is never stored as it is. */
  export const recentKey = (agent: string, session: string): string => createHash("sha256").update(`${agent}\n${session}`).digest("hex").slice(0, 32);

  /** One hook call: at most one POST /battement; nothing on stdout or stderr; never rejects (a hook must never fail its agent). */
  export async function runAgentBeat(argv: string[], d: CliDeps): Promise<void> {
    try {
      const i = argv.indexOf("--agent");
      const agent = i >= 0 ? agentName(argv[i + 1]) : null;
      if (!agent) return;
      const text = await d.readStdin(MAX_STDIN, DEADLINE_MS);
      if (text === null) return;
      let payload: unknown;
      try { payload = JSON.parse(text); } catch { return; }
      const ev = readHook(agent, payload);
      if (!ev) return;
      const now = d.now();
      let beats: Beat[];
      if (ev.kind === "stop") {
        const beat = ev.session ? stopBeat(agent, d.recents.get(recentKey(agent, ev.session)), now) : null;
        beats = beat ? [beat] : [];
      } else {
        beats = beatsFor(agent, ev, d.probe, d.home, now);
        const last = beats.at(-1);
        if (last && ev.session) d.recents.set(recentKey(agent, ev.session), { project: last.project, file: last.file, language: last.language, at: now });
      }
      if (!beats.length) return;
      const t = await d.readToken();
      if (!t || !Number.isInteger(t.port) || t.port < 1 || t.port > 65_535) return; // port 0: the Sage is off, the token goes nowhere
      await d.post(`http://127.0.0.1:${t.port}/battement`, t.jeton, JSON.stringify({ battements: beats }));
    } catch {
      // silent by design
    }
  }

  /** At most `max` bytes within `ms`, else null (slow or oversized input). `stream` is injectable for the tests. */
  export function readStdin(max: number, ms: number, stream: NodeJS.ReadableStream = process.stdin): Promise<string | null> {
    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      let size = 0;
      let done = false;
      const finish = (v: string | null): void => { if (done) return; done = true; clearTimeout(timer); stream.pause(); resolve(v); };
      const timer = setTimeout(() => finish(null), ms);
      stream.on("data", (c: Buffer) => { size += c.length; if (size > max) finish(null); else chunks.push(c); });
      stream.on("end", () => finish(Buffer.concat(chunks).toString("utf8")));
      stream.on("error", () => finish(null));
    });
  }

  export const gitProbe: PathProbe = {
    hasGit: (dir) => { try { const st = lstatSync(join(dir, ".git")); return st.isDirectory() || st.isFile(); } catch { return false; } },
  };

  const validRecent = (r: unknown): r is Recent => {
    const o = r as Partial<Recent> | null;
    return !!o && typeof o.project === "string" && safeProject(o.project) && typeof o.file === "string" && safeRelPath(o.file)
      && typeof o.language === "string" && LANGUAGE_ID.test(o.language) && typeof o.at === "number" && Number.isFinite(o.at);
  };

  /** agents-recents.json: last file per (agent, hashed session), mode 0600, read only from a private regular file, never created with its folder. */
  export function fileRecents(file: string, now: () => number = Date.now): RecentStore {
    const read = (): Record<string, Recent> => {
      try {
        const st = lstatSync(file);
        const uid = process.getuid?.();
        if (!st.isFile() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o077) !== 0 || st.size > MAX_RECENTS_BYTES) return {};
        const raw = JSON.parse(readFileSync(file, "utf8")) as { version?: unknown; recents?: unknown };
        if (raw.version !== 1 || typeof raw.recents !== "object" || raw.recents === null) return {};
        return Object.fromEntries(Object.entries(raw.recents).filter((e): e is [string, Recent] => /^[0-9a-f]{32}$/.test(e[0]) && validRecent(e[1])));
      } catch { return {}; }
    };
    return {
      get: (key) => { const all = read(); return Object.hasOwn(all, key) ? all[key] : undefined; },
      set: (key, r) => {
        const t = now();
        const kept = Object.entries({ ...read(), [key]: r }).filter(([, v]) => t - v.at < GAP_MS).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_RECENTS);
        const tmp = `${file}.${process.pid}.tmp`;
        try {
          rmSync(tmp, { force: true });
          writeFileSync(tmp, JSON.stringify({ version: 1, recents: Object.fromEntries(kept) }) + "\n", { mode: 0o600, flag: "wx" });
          renameSync(tmp, file);
        } catch {
          rmSync(tmp, { force: true });
        }
      },
    };
  }
  ```
  `app/electron/agentBeatEntry.ts` :
  ```ts
  import { homedir } from "node:os";
  import { TOKEN_FILE, postLocal, readTokenFile } from "../core/beatTransport.js";
  import { RECENTS_FILE, fileRecents, gitProbe, readStdin, runAgentBeat } from "./agentBeatCli.js";

  // grand-sage-beat: run by an agent hook (ELECTRON_RUN_AS_NODE=1 <Grand Sage> grand-sage-beat.cjs --agent <name>). Always exits 0, prints nothing.
  void runAgentBeat(process.argv.slice(2), {
    readStdin: (max, ms) => readStdin(max, ms), readToken: () => readTokenFile(TOKEN_FILE), post: (u, t, b) => postLocal(u, t, b, 1_500),
    probe: gitProbe, home: homedir(), now: Date.now, recents: fileRecents(RECENTS_FILE),
  }).finally(() => process.exit(0));
  ```
  `app/package.json`, script `build` : ajouter à la fin ` && esbuild electron/agentBeatEntry.ts --bundle --platform=node --format=cjs --target=node22 --outfile=dist/bin/grand-sage-beat.cjs`.
  `app/tsconfig.build.json` : `"exclude": ["**/tests/**", "e2e/**", "electron/agentBeatEntry.ts"]` (esbuild lit la source : le bundle n'en dépend pas).
- [ ] **Étape 4 : relancer** `npx vitest run electron/tests/agentBeatCli.test.ts` → vert ; `npm run typecheck` → 0 erreur ; `npm run build` → `dist/bin/grand-sage-beat.cjs` présent et **aucun** `dist/electron/agentBeatEntry.js` (`ls dist/electron/agentBeatEntry.js` → absent) ; contrôle manuel du silence : `echo '{}' | node dist/bin/grand-sage-beat.cjs --agent codex; echo "code=$?"` → seule ligne affichée `code=0`.
  Mesure du bundle (Q3, surface de la revue de sécurité) : `ls -l dist/bin/grand-sage-beat.cjs` et `time (echo '{}' | ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron dist/bin/grand-sage-beat.cjs --agent codex)` ; reporter la taille et le temps dans le rapport. Le plafond de taille est fixé par le coordinateur au vu de cette première mesure ; un bundle qui contient `workTime`, `growth` ou `memory` (`grep -c "function creditTotals\|function codeView" dist/bin/grand-sage-beat.cjs` → `0` attendu) est un défaut à corriger.
- [ ] **Étape 5 : commit (coordinateur).** `git add app/electron/agentBeatCli.ts app/electron/agentBeatEntry.ts app/electron/tests/agentBeatCli.test.ts app/package.json app/tsconfig.build.json && git commit -m "feat(heartbeat): add the grand-sage-beat hook command"`

### T10 : planificateur de hooks et diff · [Feature][Sec] · opus high

**Exécutant :** opus — réécrit des fichiers de configuration d'outils tiers ; la préservation de l'existant est l'enjeu.

**Files**
- Create : `app/core/agentHooks.ts`
- Test : `app/core/tests/agentHooks.test.ts`

**Interfaces**
- Consumes : `agentName` (T6) : T10 démarre **après** T6 (voir Séquence), jamais en parallèle.
- Produces :
  ```ts
  export type HookFileKind = "claude" | "codex";
  export const MARK = "--marque grand-sage";
  export const HOOK_TIMEOUT_S = 5;
  export const MATCHER: Record<HookFileKind, string>; // claude: "Edit|Write|MultiEdit|NotebookEdit", codex: "apply_patch"
  export function commandLine(runtime: string, script: string, agent: string): string | null;
  export function isOurs(command: unknown): boolean;
  export function hasOurHooks(text: string | null): boolean;
  export type HookEdit = { ok: true; text: string; changed: boolean } | { ok: false; reason: "json" | "forme" };
  export function addOurHooks(kind: HookFileKind, text: string | null, command: string): HookEdit;
  export function removeOurHooks(text: string): HookEdit;
  export function lineDiff(before: string, after: string, context?: number): string;
  ```

- [ ] **Étape 1 : tests qui échouent** (`app/core/tests/agentHooks.test.ts`) :
  ```ts
  import { describe, expect, it } from "vitest";
  import { addOurHooks, commandLine, hasOurHooks, lineDiff, removeOurHooks } from "../agentHooks.js";

  const RT = "/Applications/Grand Sage.app/Contents/MacOS/Grand Sage";
  const SC = "/Applications/Grand Sage.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs";
  const CMD = commandLine(RT, SC, "claude-code")!;
  const GRAPHIFY = { hooks: { PreToolUse: [{ matcher: "Bash|Grep", hooks: [{ type: "command", command: "graphify hook-guard search", timeout: 10 }] }] }, enabledPlugins: { x: true } };

  describe("agent hooks", () => {
    it("builds a quoted command line and refuses unsafe paths or names", () => {
      expect(CMD).toBe(`ELECTRON_RUN_AS_NODE=1 NODE_NO_WARNINGS=1 '${RT}' '${SC}' --agent claude-code --marque grand-sage`);
      expect(commandLine("/a/b'; rm -rf ~; '", SC, "codex")).toBeNull();
      expect(commandLine(RT, "relative/x.cjs", "codex")).toBeNull();
      expect(commandLine(RT, SC, "vscode")).toBeNull();
    });
    it("adds PostToolUse and Stop entries and keeps every other key and hook", () => {
      const r = addOurHooks("claude", JSON.stringify(GRAPHIFY, null, 2), CMD);
      expect(r.ok && r.changed).toBe(true);
      const j = JSON.parse((r as { text: string }).text);
      expect(j.enabledPlugins).toEqual({ x: true });
      expect(j.hooks.PreToolUse).toEqual(GRAPHIFY.hooks.PreToolUse);
      expect(j.hooks.PostToolUse).toEqual([{ matcher: "Edit|Write|MultiEdit|NotebookEdit", hooks: [{ type: "command", command: CMD, timeout: 5 }] }]);
      expect(j.hooks.Stop).toEqual([{ hooks: [{ type: "command", command: CMD, timeout: 5 }] }]);
      expect(hasOurHooks((r as { text: string }).text)).toBe(true);
    });
    it("uses the apply_patch matcher for Codex and creates a missing file", () => {
      const r = addOurHooks("codex", null, CMD);
      expect(JSON.parse((r as { text: string }).text).hooks.PostToolUse[0].matcher).toBe("apply_patch");
    });
    it("is idempotent", () => {
      const once = (addOurHooks("claude", "{}", CMD) as { text: string }).text;
      expect(addOurHooks("claude", once, CMD)).toEqual({ ok: true, text: once, changed: false });
    });
    it("refuses invalid JSON and unexpected shapes", () => {
      expect(addOurHooks("claude", "{ // commentaire\n}", CMD)).toEqual({ ok: false, reason: "json" });
      for (const t of ["[]", '{"hooks":[]}', '{"hooks":{"Stop":{}}}']) expect(addOurHooks("claude", t, CMD)).toEqual({ ok: false, reason: "forme" });
    });
    it("removes only our entries, even inside a group the user merged", () => {
      const added = JSON.parse((addOurHooks("claude", JSON.stringify(GRAPHIFY), CMD) as { text: string }).text);
      added.hooks.Stop[0].hooks.push({ type: "command", command: "say fini" });
      const r = removeOurHooks(JSON.stringify(added));
      const j = JSON.parse((r as { text: string }).text);
      expect(j.hooks.PostToolUse).toBeUndefined();
      expect(j.hooks.Stop).toEqual([{ hooks: [{ type: "command", command: "say fini" }] }]);
      expect(j.hooks.PreToolUse).toEqual(GRAPHIFY.hooks.PreToolUse);
      expect(hasOurHooks((r as { text: string }).text)).toBe(false);
    });
    it("diffs lines with context", () => {
      expect(lineDiff("a\nb\nc\nd\ne\nf", "a\nb\nc\nX\ne\nf", 1)).toBe("…\n  c\n- d\n+ X\n  e\n…");
    });
  });
  ```
- [ ] **Étape 2 : lancer.** `npx vitest run core/tests/agentHooks.test.ts` → FAIL.
- [ ] **Étape 3 : implémenter** `app/core/agentHooks.ts` :
  ```ts
  import { agentName } from "./agentBeat.js";

  export type HookFileKind = "claude" | "codex";
  export const MARK = "--marque grand-sage";
  export const HOOK_TIMEOUT_S = 5;
  export const MATCHER: Record<HookFileKind, string> = { claude: "Edit|Write|MultiEdit|NotebookEdit", codex: "apply_patch" };
  const SAFE_PATH = /^\/[\w ./+@-]+$/;
  const EVENTS = ["PostToolUse", "Stop"] as const;

  type Json = Record<string, unknown>;
  const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

  /** The shell line both agents run; single-quoted absolute paths checked first, so nothing in them can break out. */
  export function commandLine(runtime: string, script: string, agent: string): string | null {
    if (!SAFE_PATH.test(runtime) || !SAFE_PATH.test(script) || agentName(agent) === null) return null;
    return `ELECTRON_RUN_AS_NODE=1 NODE_NO_WARNINGS=1 '${runtime}' '${script}' --agent ${agent} ${MARK}`;
  }

  export const isOurs = (command: unknown): boolean => typeof command === "string" && command.includes("grand-sage-beat") && command.endsWith(MARK);

  type Parsed = { ok: true; root: Json; hooks: Json } | { ok: false; reason: "json" | "forme" };
  function parse(text: string | null): Parsed {
    if (text === null || text.trim() === "") return { ok: true, root: {}, hooks: {} };
    let root: unknown;
    try { root = JSON.parse(text); } catch { return { ok: false, reason: "json" }; }
    if (!isObj(root)) return { ok: false, reason: "forme" };
    const hooks = Object.hasOwn(root, "hooks") ? root.hooks : {};
    if (!isObj(hooks)) return { ok: false, reason: "forme" };
    for (const ev of EVENTS) if (Object.hasOwn(hooks, ev) && !Array.isArray(hooks[ev])) return { ok: false, reason: "forme" };
    return { ok: true, root, hooks };
  }

  export function hasOurHooks(text: string | null): boolean {
    const p = parse(text);
    return p.ok && EVENTS.some((ev) => Array.isArray(p.hooks[ev]) && (p.hooks[ev] as unknown[])
      .some((g) => isObj(g) && Array.isArray(g.hooks) && g.hooks.some((h) => isObj(h) && isOurs(h.command))));
  }

  export type HookEdit = { ok: true; text: string; changed: boolean } | { ok: false; reason: "json" | "forme" };
  const write = (root: Json): string => JSON.stringify(root, null, 2) + "\n";

  export function addOurHooks(kind: HookFileKind, text: string | null, command: string): HookEdit {
    const p = parse(text);
    if (!p.ok) return p;
    if (hasOurHooks(text)) return { ok: true, text: text!, changed: false };
    const entry = { type: "command", command, timeout: HOOK_TIMEOUT_S };
    const list = (ev: string): unknown[] => (Array.isArray(p.hooks[ev]) ? (p.hooks[ev] as unknown[]) : []);
    const hooks: Json = { ...p.hooks, PostToolUse: [...list("PostToolUse"), { matcher: MATCHER[kind], hooks: [entry] }], Stop: [...list("Stop"), { hooks: [entry] }] };
    return { ok: true, text: write({ ...p.root, hooks }), changed: true };
  }

  export function removeOurHooks(text: string): HookEdit {
    const p = parse(text);
    if (!p.ok) return p;
    const hooks: Json = { ...p.hooks };
    let changed = false;
    for (const ev of EVENTS) {
      if (!Array.isArray(hooks[ev])) continue;
      const groups = (hooks[ev] as unknown[]).flatMap((g) => {
        if (!isObj(g) || !Array.isArray(g.hooks)) return [g];
        const left = g.hooks.filter((h) => !(isObj(h) && isOurs(h.command)));
        if (left.length === g.hooks.length) return [g];
        changed = true;
        return left.length ? [{ ...g, hooks: left }] : [];
      });
      if (groups.length) hooks[ev] = groups; else delete hooks[ev];
    }
    if (!changed) return { ok: true, text, changed: false };
    const root: Json = { ...p.root };
    if (Object.keys(hooks).length) root.hooks = hooks; else delete root.hooks;
    return { ok: true, text: write(root), changed: true };
  }

  /** Line diff (LCS) with `context` lines around changes, « - » removed, « + » added, « … » for skipped lines. */
  export function lineDiff(before: string, after: string, context = 2): string {
    const a = before.split("\n");
    const b = after.split("\n");
    if (a.length * b.length > 1_000_000) return b.map((l) => `+ ${l}`).join("\n");
    const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    const ops: Array<[" " | "-" | "+", string]> = [];
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) { ops.push([" ", a[i]]); i++; j++; }
      // a tie goes to the removal: « - old » is shown before « + new » (checked by the « diffs lines with context » test)
      else if (i < a.length && (j === b.length || lcs[i + 1][j] >= lcs[i][j + 1])) { ops.push(["-", a[i]]); i++; }
      else { ops.push(["+", b[j]]); j++; }
    }
    const near = ops.map((_, k) => ops.slice(Math.max(0, k - context), k + context + 1).some(([t]) => t !== " "));
    const out: string[] = [];
    ops.forEach(([t, l], k) => { if (near[k]) out.push(`${t} ${l}`); else if (out.at(-1) !== "…") out.push("…"); });
    return out.join("\n");
  }
  ```
- [ ] **Étape 4 : relancer** → vert ; `npm run typecheck` → 0 erreur.
- [ ] **Étape 5 : commit (coordinateur).** `git add app/core/agentHooks.ts app/core/tests/agentHooks.test.ts && git commit -m "feat(security): plan agent hook changes with an exact diff"`

### T11 : installateur et désinstallateur · [Feature][Sec] · opus high

**Exécutant :** opus — écrit dans `~/.claude` et `~/.codex` : liens, concurrence, restauration.

**Files**
- Create : `app/electron/agentInstaller.ts`
- Test : `app/electron/tests/agentInstaller.test.ts`

**Interfaces**
- Consumes : `addOurHooks`, `removeOurHooks`, `hasOurHooks`, `lineDiff`, `HookFileKind` (T10).
- Produces :
  ```ts
  export interface AgentFiles { claude: string; codex: string; state: string }
  export function defaultAgentFiles(home: string, supportDir: string): AgentFiles; // ~/.claude/settings.json, ~/.codex/hooks.json, <support>/agents.json
  export const BACKUP_SUFFIX = ".grand-sage-backup";
  export type PlanError = "lien" | "json" | "forme" | "taille" | "lecture" | "absent";
  export interface Plan { kind: HookFileKind; op: "connecter" | "deconnecter"; file: string; before: string | null; after: string | null; diff: string; restore: boolean }
  export function planConnect(kind: HookFileKind, files: AgentFiles, command: string): Plan | null | { error: PlanError };
  export function planDisconnect(kind: HookFileKind, files: AgentFiles): Plan | null | { error: PlanError };
  export function applyPlan(plan: Plan, files: AgentFiles): void; // lève Error("change") si le fichier a bougé depuis le plan
  export function agentStatus(files: AgentFiles): Record<HookFileKind, boolean | null>; // null = agent non installé (dossier absent)
  ```

- [ ] **Étape 1 : tests qui échouent** (`app/electron/tests/agentInstaller.test.ts`) :
  ```ts
  import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
  import { tmpdir } from "node:os";
  import { join } from "node:path";
  import { describe, expect, it } from "vitest";
  import { commandLine } from "../../core/agentHooks.js";
  import { BACKUP_SUFFIX, agentStatus, applyPlan, defaultAgentFiles, planConnect, planDisconnect, type Plan } from "../agentInstaller.js";

  const CMD = commandLine("/Applications/Grand Sage.app/Contents/MacOS/Grand Sage", "/Applications/Grand Sage.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs", "claude-code")!;
  const ORIGINAL = '{\n    "hooks": { "PreToolUse": [ { "matcher": "Bash", "hooks": [ { "type": "command", "command": "graphify hook-guard search" } ] } ] }\n}\n';
  function home() {
    const h = mkdtempSync(join(tmpdir(), "sage-hooks-"));
    mkdirSync(join(h, ".claude")); mkdirSync(join(h, ".codex")); mkdirSync(join(h, "support"));
    const files = defaultAgentFiles(h, join(h, "support"));
    writeFileSync(files.claude, ORIGINAL, { mode: 0o644 });
    return { h, files };
  }
  const plan = (p: ReturnType<typeof planConnect>): Plan => { if (!p || "error" in p) throw new Error(String(p && "error" in p ? p.error : p)); return p; };

  describe("agent installer", () => {
    it("connects with a backup and an exact diff, keeping the file mode", () => {
      const { files } = home();
      const p = plan(planConnect("claude", files, CMD));
      expect(p.diff).toContain("+ ");
      expect(p.diff).toContain("grand-sage-beat");
      applyPlan(p, files);
      expect(readFileSync(files.claude + BACKUP_SUFFIX, "utf8")).toBe(ORIGINAL);
      expect(statSync(files.claude).mode & 0o777).toBe(0o644);
      expect(agentStatus(files)).toEqual({ claude: true, codex: false });
      expect(planConnect("claude", files, CMD)).toBeNull(); // already connected
    });
    it("disconnecting an untouched file restores the original bytes", () => {
      const { files } = home();
      applyPlan(plan(planConnect("claude", files, CMD)), files);
      const d = plan(planDisconnect("claude", files));
      expect(d.restore).toBe(true);
      applyPlan(d, files);
      expect(readFileSync(files.claude, "utf8")).toBe(ORIGINAL);
      expect(existsSync(files.claude + BACKUP_SUFFIX)).toBe(false);
    });
    it("after a user edit, removes only our entries", () => {
      const { files } = home();
      applyPlan(plan(planConnect("claude", files, CMD)), files);
      const edited = JSON.parse(readFileSync(files.claude, "utf8"));
      edited.theme = "dark";
      writeFileSync(files.claude, JSON.stringify(edited, null, 2));
      const d = plan(planDisconnect("claude", files));
      expect(d.restore).toBe(false);
      applyPlan(d, files);
      const j = JSON.parse(readFileSync(files.claude, "utf8"));
      expect(j.theme).toBe("dark");
      expect(j.hooks.PreToolUse[0].hooks[0].command).toBe("graphify hook-guard search");
      expect(JSON.stringify(j)).not.toContain("grand-sage-beat");
    });
    it("backup removed by the user: removes only our entries, never deletes the file", () => {
      const { files } = home();
      applyPlan(plan(planConnect("claude", files, CMD)), files);
      rmSync(files.claude + BACKUP_SUFFIX);
      const d = plan(planDisconnect("claude", files));
      expect(d.restore).toBe(false);
      applyPlan(d, files);
      expect(existsSync(files.claude)).toBe(true);
      const j = JSON.parse(readFileSync(files.claude, "utf8"));
      expect(j.hooks.PreToolUse[0].hooks[0].command).toBe("graphify hook-guard search");
      expect(JSON.stringify(j)).not.toContain("grand-sage-beat");
    });
    it("aborts when the file changed after the diff was shown", () => {
      const { files } = home();
      const p = plan(planConnect("claude", files, CMD));
      writeFileSync(files.claude, '{"model":"x"}');
      expect(() => applyPlan(p, files)).toThrow("change");
      expect(readFileSync(files.claude, "utf8")).toBe('{"model":"x"}');
    });
    it("refuses a symlinked file and writes nothing", () => {
      const { h, files } = home();
      const real = join(h, "dotfiles-settings.json");
      writeFileSync(real, ORIGINAL);
      const files2 = { ...files, claude: join(h, ".claude", "lien.json") };
      symlinkSync(real, files2.claude);
      expect(planConnect("claude", files2, CMD)).toEqual({ error: "lien" });
      expect(readFileSync(real, "utf8")).toBe(ORIGINAL);
    });
    it("refuses invalid JSON and a missing agent folder", () => {
      const { h, files } = home();
      writeFileSync(files.claude, "{ // commentaire\n}");
      expect(planConnect("claude", files, CMD)).toEqual({ error: "json" });
      expect(planConnect("codex", { ...files, codex: join(h, ".absent", "hooks.json") }, CMD)).toEqual({ error: "absent" });
    });
    it("creates a missing Codex hooks file with mode 0600 and deletes it on disconnect", () => {
      const { files } = home();
      applyPlan(plan(planConnect("codex", files, CMD)), files);
      expect(statSync(files.codex).mode & 0o777).toBe(0o600);
      applyPlan(plan(planDisconnect("codex", files)), files);
      expect(existsSync(files.codex)).toBe(false);
    });
  });
  ```
- [ ] **Étape 2 : lancer.** `npx vitest run electron/tests/agentInstaller.test.ts` → FAIL.
- [ ] **Étape 3 : implémenter** `app/electron/agentInstaller.ts` :
  ```ts
  import { createHash } from "node:crypto";
  import { existsSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
  import { dirname, join } from "node:path";
  import { addOurHooks, hasOurHooks, lineDiff, removeOurHooks, type HookFileKind } from "../core/agentHooks.js";

  export interface AgentFiles { claude: string; codex: string; state: string }
  export const defaultAgentFiles = (home: string, supportDir: string): AgentFiles =>
    ({ claude: join(home, ".claude", "settings.json"), codex: join(home, ".codex", "hooks.json"), state: join(supportDir, "agents.json") });
  export const BACKUP_SUFFIX = ".grand-sage-backup";
  export type PlanError = "lien" | "json" | "forme" | "taille" | "lecture" | "absent";
  export interface Plan { kind: HookFileKind; op: "connecter" | "deconnecter"; file: string; before: string | null; after: string | null; diff: string; restore: boolean }
  interface State { version: 1; ecrit: Partial<Record<HookFileKind, { empreinte: string; absentAvant: boolean }>> }

  const MAX_FILE = 1_048_576;
  const sha = (s: string | null): string => (s === null ? "absent" : createHash("sha256").update(s).digest("hex"));

  /** lstat first: a link (dotfiles managers) is never followed nor replaced; the user gets the entries to paste instead. */
  function readTarget(file: string): { text: string | null; mode: number } | { error: PlanError } {
    if (!existsSync(dirname(file))) return { error: "absent" };
    try {
      const st = lstatSync(file);
      if (!st.isFile()) return { error: "lien" };
      if (st.size > MAX_FILE) return { error: "taille" };
      return { text: readFileSync(file, "utf8"), mode: st.mode & 0o777 };
    } catch (e) {
      return (e as { code?: unknown }).code === "ENOENT" ? { text: null, mode: 0o600 } : { error: "lecture" };
    }
  }

  function readState(file: string): State {
    try {
      const st = lstatSync(file);
      if (!st.isFile() || (st.mode & 0o077) !== 0 || st.size > 16_384) return { version: 1, ecrit: {} };
      const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<State>;
      return raw.version === 1 && typeof raw.ecrit === "object" && raw.ecrit !== null ? { version: 1, ecrit: raw.ecrit } : { version: 1, ecrit: {} };
    } catch { return { version: 1, ecrit: {} }; }
  }

  /** tmp created exclusively (never through a planted link), then renamed over the target. */
  function atomicWrite(file: string, text: string, mode: number): void {
    const tmp = `${file}.grand-sage-tmp`;
    rmSync(tmp, { force: true });
    writeFileSync(tmp, text, { mode, flag: "wx" });
    renameSync(tmp, file);
  }

  export function planConnect(kind: HookFileKind, files: AgentFiles, command: string): Plan | null | { error: PlanError } {
    const t = readTarget(files[kind]);
    if ("error" in t) return t;
    const r = addOurHooks(kind, t.text, command);
    if (!r.ok) return { error: r.reason };
    if (!r.changed) return null;
    return { kind, op: "connecter", file: files[kind], before: t.text, after: r.text, diff: lineDiff(t.text ?? "", r.text), restore: false };
  }

  export function planDisconnect(kind: HookFileKind, files: AgentFiles): Plan | null | { error: PlanError } {
    const t = readTarget(files[kind]);
    if ("error" in t) return t;
    if (t.text === null || !hasOurHooks(t.text)) return null;
    const mine = readState(files.state).ecrit[kind];
    if (mine && mine.empreinte === sha(t.text)) { // untouched since we wrote it: back to exactly what it was
      const backup = readTarget(files[kind] + BACKUP_SUFFIX);
      // A missing backup reads as { text: null }: never take it for « the file did not exist » (that would delete the user's settings).
      const original = mine.absentAvant ? null : "text" in backup && backup.text !== null ? backup.text : undefined;
      if (original !== undefined) return { kind, op: "deconnecter", file: files[kind], before: t.text, after: original, diff: lineDiff(t.text, original ?? ""), restore: true };
    }
    const r = removeOurHooks(t.text);
    if (!r.ok) return { error: r.reason };
    return { kind, op: "deconnecter", file: files[kind], before: t.text, after: r.text, diff: lineDiff(t.text, r.text), restore: false };
  }

  export function applyPlan(plan: Plan, files: AgentFiles): void {
    const now = readTarget(plan.file);
    if ("error" in now || sha(now.text) !== sha(plan.before)) throw new Error("change");
    const state = readState(files.state);
    if (plan.op === "connecter") {
      if (plan.before !== null) atomicWrite(plan.file + BACKUP_SUFFIX, plan.before, 0o600);
      atomicWrite(plan.file, plan.after!, now.mode);
      state.ecrit[plan.kind] = { empreinte: sha(plan.after), absentAvant: plan.before === null };
    } else {
      if (plan.after === null) rmSync(plan.file, { force: true });
      else atomicWrite(plan.file, plan.after, now.mode);
      rmSync(plan.file + BACKUP_SUFFIX, { force: true });
      delete state.ecrit[plan.kind];
    }
    atomicWrite(files.state, JSON.stringify(state) + "\n", 0o600);
  }

  export function agentStatus(files: AgentFiles): Record<HookFileKind, boolean | null> {
    const one = (kind: HookFileKind): boolean | null => {
      const t = readTarget(files[kind]);
      if ("error" in t) return t.error === "absent" ? null : false;
      return hasOurHooks(t.text);
    };
    return { claude: one("claude"), codex: one("codex") };
  }
  ```
- [ ] **Étape 4 : relancer** → vert ; `npm run typecheck` → 0 erreur.
- [ ] **Étape 5 : commit (coordinateur).** `git add app/electron/agentInstaller.ts app/electron/tests/agentInstaller.test.ts && git commit -m "feat(security): install and remove agent hooks safely"`

### T12 : page « Agents » du menu, réglages, câblage · [Feature] · sonnet medium (revue opus)

**Exécutant :** sonnet — interface intégrée (menu en anneau, dialogues Electron, câblage `main.ts`), sans logique de sécurité nouvelle.

**Files**
- Create : `app/core/agents.ts`, `app/electron/agentsMenu.ts`
- Modify : `app/core/appSettings.ts` (interface l. 7-28, défauts l. 30-44, `loadAppSettings` l. 59-82, nouvelle `saveAgents`), `app/core/menu.ts` (l. 8-11 types, l. 24-43 `WORDS`), `app/core/state.ts` (`menuPick` l. 85-129), `app/core/types.ts` (`Effect` l. 103-105), `app/core/orchestrator.ts` (options l. 194-218, `menuView` l. 953-994, `menuAction` l. 1349-1384), `app/electron/main.ts` (l. 508-518 serveur de battements, `self`), `app/core/locales/{fr,en}.ts`, `app/core/locales/{fr,en}.electron.ts`
- Test : `app/core/tests/state.test.ts`, `app/core/tests/menuWords.test.ts`, `app/core/tests/orchestrator.test.ts`, `app/core/tests/appSettings.test.ts` (créer s'il n'existe pas : `lines-settings.test.ts` couvre les autres réglages), `app/electron/tests/agentsMenu.test.ts`, `app/e2e/menu.test.ts` (attente existante l. 20 : `main.ts` passe toujours `agents`, la page principale a donc **10** nœuds au lieu de 9)

**Interfaces**
- Consumes : `planConnect`, `planDisconnect`, `applyPlan`, `agentStatus`, `defaultAgentFiles`, `BACKUP_SUFFIX` (T11) ; `commandLine`, `addOurHooks` (T10) ; `actorOf` (T1).
- Produces :
  ```ts
  // core/agents.ts
  export type AgentMenuKey = "agentClaude" | "agentCodex" | "agentGenerique" | "agentsPause" | "surveillance";
  export interface AgentsStatus { claude: boolean | null; codex: boolean | null; pause: boolean; surveillance: { projet: string; actif: boolean } | null }
  export interface AgentsPort { status(): AgentsStatus; act(key: AgentMenuKey): void }
  export function agentLabel(id: string): string;
  export function dropPausedAgents(beats: Beat[], paused: boolean): Beat[];
  // core/appSettings.ts
  AppSettings.agentsPause: boolean;      // settings.json app.agents.pause, défaut false
  AppSettings.surveillance: string[];    // settings.json app.agents.surveillance, défaut [], ≤ 50 projets sûrs
  export function saveAgents(value: { pause?: boolean; surveillance?: string[] }, path?: string): void;
  // core/menu.ts
  MenuPage |= "agents"; MenuKey |= "agents" | AgentMenuKey; export const AGENTS_QUESTION: Line;
  // core/types.ts
  Effect |= { type: "menuAction"; action: "agents"; key: AgentMenuKey };
  // core/orchestrator.ts
  OrchestratorOptions.agents?: AgentsPort;
  // electron/agentsMenu.ts
  export interface AgentsMenuDeps {
    files: AgentFiles; runtime: string; script: string;
    confirm(o: { title: string; message: string; detail: string; ok: string }): Promise<boolean>;
    inform(message: string, detail: string): void;
    settings(): { agentsPause: boolean; surveillance: string[] };
    saveAgents(v: { pause?: boolean; surveillance?: string[] }): void;
    currentProject(): string | null;
    onSurveillance?(list: string[]): void;  // branché par T14
    refresh(): void;
  }
  export function makeAgentsPort(d: AgentsMenuDeps): AgentsPort;
  ```

- [ ] **Étape 1 : tests qui échouent.**
  `state.test.ts`, dans le bloc du menu où `open` et `say` sont définis :
  ```ts
  describe("« Agents » page", () => {
    it("agents opens the page; each entry is an action that stays on the page; retour goes back", () => {
      const r = say(open(), "agents");
      expect(r.state.menu).toEqual({ page: "agents" });
      expect(r.effects[0]).toMatchObject({ type: "say", fr: "Quel agent ?" });
      const a = r.state;
      for (const [text, key] of [["claude", "agentClaude"], ["Claude Code", "agentClaude"], ["codex", "agentCodex"], ["générique", "agentGenerique"],
        ["other agent", "agentGenerique"], ["pause", "agentsPause"], ["surveillance", "surveillance"], ["watch", "surveillance"]] as const) {
        const w = say(a, text);
        expect(w.effects, text).toEqual([{ type: "menuAction", action: "agents", key }]);
        expect(w.state.menu).toEqual({ page: "agents" });
      }
      expect(say(a, "retour").state.menu).toEqual({ page: "main" });
    });
  });
  ```
  `orchestrator.test.ts` :
  ```ts
  it("the Agents page shows each agent's state and forwards the choice", async () => {
    const acts: string[] = [];
    const t = setup({});
    (t.orch as unknown as { opts: { agents?: AgentsPort } }).opts.agents = {
      status: () => ({ claude: true, codex: null, pause: false, surveillance: { projet: "/Users/u/proj", actif: true } }),
      act: (k) => { acts.push(k); },
    };
    t.hear({ wake: true, command: "menu" });
    t.hear({ text: "agents" });
    const items = t.views.at(-1)?.menu?.items ?? [];
    expect(items.map((i) => [i.key, i.v ?? ""])).toEqual([["agentClaude", "connecté"], ["agentCodex", "absent"], ["agentGenerique", ""],
      ["agentsPause", ""], ["surveillance", "✓"], ["retour", ""]]);
    expect(items.find((i) => i.key === "surveillance")!.fr).toBe("Surveiller proj");
    t.hear({ text: "codex" });
    expect(acts).toEqual(["agentCodex"]);
  });
  ```
  `appSettings.test.ts` :
  ```ts
  import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
  import { tmpdir } from "node:os";
  import { join } from "node:path";
  import { expect, it } from "vitest";
  import { loadAppSettings, saveAgents } from "../appSettings.js";

  it("app.agents: off by default, keeps safe projects only, saves without touching other keys", () => {
    const p = join(mkdtempSync(join(tmpdir(), "sage-settings-")), "settings.json");
    writeFileSync(p, JSON.stringify({ app: { theme: "nuit", agents: { pause: true, surveillance: ["/Users/u/proj", "relatif", "/Users/u/.ssh/x"] } } }));
    expect(loadAppSettings(p)).toMatchObject({ agentsPause: true, surveillance: ["/Users/u/proj"] });
    saveAgents({ pause: false }, p);
    expect(JSON.parse(readFileSync(p, "utf8")).app).toEqual({ theme: "nuit", agents: { pause: false, surveillance: ["/Users/u/proj", "relatif", "/Users/u/.ssh/x"] } });
    expect(() => saveAgents({ surveillance: ["relatif"] }, p)).toThrow(RangeError);
    expect(loadAppSettings(join(p, "..", "absent.json"))).toMatchObject({ agentsPause: false, surveillance: [] });
  });
  ```
  `app/electron/tests/agentsMenu.test.ts` :
  ```ts
  import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
  import { tmpdir } from "node:os";
  import { join } from "node:path";
  import { describe, expect, it } from "vitest";
  import { setLanguage } from "../../core/i18n.js";
  import { defaultAgentFiles } from "../agentInstaller.js";
  import { makeAgentsPort, type AgentsMenuDeps } from "../agentsMenu.js";

  const RT = "/Applications/Grand Sage.app/Contents/MacOS/Grand Sage";
  const SC = "/Applications/Grand Sage.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs";
  const tick = () => new Promise((r) => setTimeout(r, 0));
  function deps(answer: boolean) {
    setLanguage("fr");
    const h = mkdtempSync(join(tmpdir(), "sage-agmenu-"));
    mkdirSync(join(h, ".claude")); mkdirSync(join(h, "support"));
    const files = defaultAgentFiles(h, join(h, "support"));
    writeFileSync(files.claude, "{}\n");
    const shown: Array<[string, string]> = [];
    let saved = { agentsPause: false, surveillance: [] as string[] };
    const d: AgentsMenuDeps = { files, runtime: RT, script: SC, confirm: async (o) => { shown.push([o.message, o.detail]); return answer; },
      inform: (m, x) => { shown.push([m, x]); }, settings: () => saved, saveAgents: (v) => { saved = { agentsPause: v.pause ?? saved.agentsPause, surveillance: v.surveillance ?? saved.surveillance }; },
      currentProject: () => "/Users/u/proj", refresh: () => {} };
    return { d, files, shown, saved: () => saved };
  }

  describe("agents menu", () => {
    it("connects Claude Code only after the diff is accepted", async () => {
      const no = deps(false);
      makeAgentsPort(no.d).act("agentClaude");
      await tick();
      expect(readFileSync(no.files.claude, "utf8")).toBe("{}\n");
      expect(no.shown[0][1]).toContain("grand-sage-beat");
      const yes = deps(true);
      const port = makeAgentsPort(yes.d);
      port.act("agentClaude");
      await tick();
      expect(readFileSync(yes.files.claude, "utf8")).toContain("grand-sage-beat");
      expect(port.status().claude).toBe(true);
      expect(port.status().codex).toBeNull(); // no ~/.codex: not installed
    });
    it("toggles the pause and the watched project; shows the generic command", async () => {
      const x = deps(true);
      const port = makeAgentsPort(x.d);
      port.act("agentsPause");
      port.act("surveillance");
      expect(x.saved()).toEqual({ agentsPause: true, surveillance: ["/Users/u/proj"] });
      expect(port.status().surveillance).toEqual({ projet: "/Users/u/proj", actif: true });
      port.act("agentGenerique");
      await tick();
      expect(x.shown.at(-1)![1]).toContain("--agent generique");
    });
  });
  ```
  `menuWords.test.ts` : ajouter `expect(menuKey("main", "agents")).toBe("agents");`.
  `app/e2e/menu.test.ts` l. 20 : `expect(await page.locator("#ring-menu .node").count()).toBe(9);` devient `.toBe(10);` (nouvelle entrée « Agents » sur la page principale).
- [ ] **Étape 2 : lancer.** `npx vitest run core/tests/state.test.ts core/tests/menuWords.test.ts core/tests/orchestrator.test.ts core/tests/appSettings.test.ts electron/tests/agentsMenu.test.ts` → FAIL.
- [ ] **Étape 3 : implémenter.**
  `app/core/agents.ts` :
  ```ts
  import { actorOf, type Beat } from "./beats.js";
  import { t } from "./i18n.js";

  export type AgentMenuKey = "agentClaude" | "agentCodex" | "agentGenerique" | "agentsPause" | "surveillance";
  export interface AgentsStatus { claude: boolean | null; codex: boolean | null; pause: boolean; surveillance: { projet: string; actif: boolean } | null }
  export interface AgentsPort { status(): AgentsStatus; act(key: AgentMenuKey): void }

  /** Display name of a tool id (editor field of an agent beat). */
  export function agentLabel(id: string): string {
    if (id === "claude-code") return "Claude Code";
    if (id === "codex") return "Codex";
    if (id === "generique") return t("agents.generic");
    return id;
  }

  /** « Pause des agents »: agent beats are dropped on arrival, human beats are not touched. */
  export const dropPausedAgents = (beats: Beat[], paused: boolean): Beat[] => (paused ? beats.filter((b) => actorOf(b) !== "agent") : beats);
  ```
  `appSettings.ts` : ajouter à `AppSettings` `agentsPause: boolean; surveillance: string[];`, aux défauts `agentsPause: false, surveillance: []`, dans `loadAppSettings` après la langue :
  ```ts
    const ag = a.agents ?? {};
    if (typeof ag.pause === "boolean") s.agentsPause = ag.pause;
    if (Array.isArray(ag.surveillance)) s.surveillance = ag.surveillance.filter((p: unknown): p is string => typeof p === "string" && safeProject(p)).slice(0, 50);
  ```
  et
  ```ts
  /** Changes only app.agents.pause and/or app.agents.surveillance; RangeError (nothing written) for an unsafe project or more than 50. */
  export function saveAgents(value: { pause?: boolean; surveillance?: string[] }, path: string = SETTINGS): void {
    if (value.surveillance && (value.surveillance.length > 50 || !value.surveillance.every(safeProject))) throw new RangeError("agents: unsafe watched project");
    update(path, (data) => {
      const app = data.app ?? {};
      data.app = { ...app, agents: { ...(app.agents ?? {}), ...(value.pause !== undefined ? { pause: value.pause === true } : {}),
        ...(value.surveillance ? { surveillance: [...value.surveillance] } : {}) } };
    });
  }
  ```
  (importer `safeProject` de `./beatRules.js`.)
  `menu.ts` : `MenuPage = "main" | "confirmations" | "voix" | "langue" | "agents"` ; ajouter à `MenuKey` `| "agents" | AgentMenuKey` (import `type AgentMenuKey` de `./agents.js`) ;
  ```ts
  export const AGENTS_QUESTION: Line = { jp: "問。どのエージェントですか？", get fr() { return t("menu.agentsQuestion"); } };
  ```
  `WORDS.main` gagne `["agents", /\bagents?\b/]` ; nouvelle page :
  ```ts
    agents: [
      ["agentClaude", /\bclaude(?: code)?\b/], ["agentCodex", /\bcodex\b/], ["agentGenerique", /\bgeneri(?:que|c)\b|\bautre agent\b|\bother agent\b/],
      ["agentsPause", /\bpause\b/], ["surveillance", /\bsurveill\w*\b|\bwatch\w*\b/], ["retour", /\bretour\b|\brevenir\b|\bback\b/],
    ],
  ```
  `state.ts`, dans `menuPick` (importer `AGENTS_QUESTION`) :
  ```ts
      case "agents": {
        const [state, eff] = say({ ...s, menu: { page: "agents" } }, AGENTS_QUESTION);
        return { state, effects: [eff] };
      }
      case "agentClaude":
      case "agentCodex":
      case "agentGenerique":
      case "agentsPause":
      case "surveillance": // stays on the page: the node shows the new state once the action is done
        return { state: s, effects: [{ type: "menuAction", action: "agents", key }] };
  ```
  `types.ts` : `| { type: "menuAction"; action: "agents"; key: AgentMenuKey }`.
  `orchestrator.ts` : option `agents?: AgentsPort;` (importer `agentLabel` et `type AgentsPort` de `./agents.js` : les noms d'outils ne sont écrits qu'une fois, dans `agentLabel`) ; dans `menuView`, avant `const feel` :
  ```ts
      if (m.page === "agents") {
        const st = this.opts.agents?.status();
        const state = (v: boolean | null | undefined): string => (v === null || v === undefined ? t("menu.agents.absent") : v ? t("menu.agents.connected") : t("menu.agents.disconnected"));
        const name = (p: string): string => p.slice(p.lastIndexOf("/") + 1);
        return { page: m.page, items: [
          { key: "agentClaude", k: "接", fr: agentLabel("claude-code"), v: state(st?.claude) },
          { key: "agentCodex", k: "接", fr: agentLabel("codex"), v: state(st?.codex) },
          { key: "agentGenerique", k: "汎", fr: t("menu.agents.generic") },
          { key: "agentsPause", k: "休", fr: t("menu.agents.pause"), ...(st?.pause ? { v: "✓", sel: true } : {}) },
          ...(st?.surveillance ? [{ key: "surveillance" as const, k: "監", fr: t("menu.agents.watch", { project: name(st.surveillance.projet) }),
            ...(st.surveillance.actif ? { v: "✓", sel: true } : {}) }] : []),
          { key: "retour", k: "戻る", fr: t("menu.back") },
        ] };
      }
  ```
  page principale, après la langue : `...(this.opts.agents ? [{ key: "agents" as const, k: "代理", fr: t("menu.agents") }] : []),` ; dans `menuAction` :
  ```ts
        } else if (e.action === "agents" && this.opts.agents) {
          const agents = this.opts.agents;
          safely(() => agents.act(e.key));
          this.refresh();
  ```
  `app/electron/agentsMenu.ts` :
  ```ts
  import { join } from "node:path";
  import { addOurHooks, commandLine, type HookFileKind } from "../core/agentHooks.js";
  import { agentLabel, type AgentMenuKey, type AgentsPort, type AgentsStatus } from "../core/agents.js";
  import { t } from "../core/i18n.js";
  import { BACKUP_SUFFIX, agentStatus, applyPlan, planConnect, planDisconnect, type AgentFiles } from "./agentInstaller.js";

  export interface AgentsMenuDeps { /* voir Interfaces */ }
  const AGENT: Record<HookFileKind, string> = { claude: "claude-code", codex: "codex" };

  export function makeAgentsPort(d: AgentsMenuDeps): AgentsPort {
    let busy = false; // one dialog at a time
    const toggleHooks = async (kind: HookFileKind): Promise<void> => {
      const agent = agentLabel(AGENT[kind]);
      const connected = agentStatus(d.files)[kind] === true;
      const command = commandLine(d.runtime, d.script, AGENT[kind]);
      if (!command) return d.inform(t("agents.error.commande", { agent }), d.script);
      const plan = connected ? planDisconnect(kind, d.files) : planConnect(kind, d.files, command);
      if (plan === null) return;
      if ("error" in plan) {
        const snippet = (addOurHooks(kind, null, command) as { text: string }).text;
        return d.inform(t(`agents.error.${plan.error}`, { agent, file: d.files[kind], name: t("app.name") }), plan.error === "lien" ? snippet : "");
      }
      const ok = await d.confirm({ title: t(connected ? "agents.dialog.disconnectTitle" : "agents.dialog.connectTitle", { agent }),
        message: t(connected ? "agents.dialog.disconnectMessage" : "agents.dialog.connectMessage", { name: t("app.name"), file: plan.file, backup: plan.file + BACKUP_SUFFIX }),
        detail: plan.diff, ok: t("agents.dialog.ok") });
      if (!ok) return;
      try {
        applyPlan(plan, d.files);
      } catch {
        return d.inform(t("agents.error.change", { file: plan.file }), "");
      }
      d.inform(connected ? t("agents.done.disconnect", { agent }) : t(`agents.done.${kind}`), "");
    };
    const run = (job: () => Promise<void>): void => {
      if (busy) return;
      busy = true;
      job().catch(() => {}).finally(() => { busy = false; d.refresh(); });
    };
    return {
      status(): AgentsStatus {
        const s = agentStatus(d.files);
        const projet = d.currentProject();
        return { claude: s.claude, codex: s.codex, pause: d.settings().agentsPause,
          surveillance: projet ? { projet, actif: d.settings().surveillance.includes(projet) } : null };
      },
      act(key: AgentMenuKey): void {
        if (key === "agentClaude") return run(() => toggleHooks("claude"));
        if (key === "agentCodex") return run(() => toggleHooks("codex"));
        if (key === "agentGenerique") {
          const command = commandLine(d.runtime, d.script, "generique") ?? "";
          return d.inform(t("agents.generic.title"), t("agents.generic.detail", { command, doc: join("docs", "agents.md") }));
        }
        if (key === "agentsPause") { d.saveAgents({ pause: !d.settings().agentsPause }); return d.refresh(); }
        const projet = d.currentProject();
        if (!projet) return;
        const list = d.settings().surveillance;
        const next = list.includes(projet) ? list.filter((p) => p !== projet) : [...list, projet];
        d.saveAgents({ surveillance: next });
        d.onSurveillance?.(next);
        d.refresh();
      },
    };
  }
  ```
  `main.ts` (importer `dirname`, `homedir`, `saveAgents`, `dropPausedAgents`, `defaultAgentFiles`, `makeAgentsPort`) : avant `startBeatServer`,
  ```ts
  let agentsNow = { agentsPause: settings.agentsPause, surveillance: settings.surveillance };
  ```
  `onBeats: (b) => { const kept = dropPausedAgents(b, agentsNow.agentsPause); if (kept.length) void work.beats(kept); },` puis
  ```ts
  // Fake mode never touches the user's ~/.claude or ~/.codex: the e2e give their own home.
  const agentsHome = FAKE ? process.env.SAGE_AGENTS_HOME ?? join(tmpdir(), "sage-fake-agents") : homedir();
  const agents = makeAgentsPort({
    files: defaultAgentFiles(agentsHome, dirname(beatTokenFile)),
    runtime: process.execPath, script: join(app.getAppPath(), "dist", "bin", "grand-sage-beat.cjs"),
    confirm: async (o) => (await dialog.showMessageBox({ type: "question", title: o.title, message: o.message, detail: o.detail,
      buttons: [o.ok, t("agents.dialog.cancel")], defaultId: 1, cancelId: 1, noLink: true })).response === 0,
    inform: (message, detail) => { void dialog.showMessageBox({ type: "info", title: t("app.name"), message, detail, buttons: ["OK"], noLink: true }); },
    settings: () => agentsNow,
    saveAgents: (v) => { saveAgents(v, settingsFile); agentsNow = { agentsPause: v.pause ?? agentsNow.agentsPause, surveillance: v.surveillance ?? agentsNow.surveillance }; },
    currentProject: () => work.data().battements.at(-1)?.project ?? null,
    refresh: () => orchRef?.refresh(),
  });
  ```
  et passer `agents` dans les options de l'`Orchestrator`.
  Dictionnaires. `fr.ts` : `"menu.agents": "Agents"`, `"menu.agentsQuestion": "Quel agent ?"`, `"menu.agents.generic": "Autre agent"`, `"menu.agents.pause": "Pause des agents"`, `"menu.agents.watch": "Surveiller {project}"`, `"menu.agents.connected": "connecté"`, `"menu.agents.disconnected": "non connecté"`, `"menu.agents.absent": "absent"`, `"agents.generic": "générique"`. `en.ts` : `"Agents"`, `"Which agent?"`, `"Other agent"`, `"Pause agents"`, `"Watch {project}"`, `"connected"`, `"not connected"`, `"not installed"`, `"generic"`.
  `fr.electron.ts` :
  ```ts
  "agents.dialog.connectTitle": "Connecter {agent}",
  "agents.dialog.connectMessage": "Le {name} va modifier {file}. Une copie est gardée dans {backup}.",
  "agents.dialog.disconnectTitle": "Déconnecter {agent}",
  "agents.dialog.disconnectMessage": "Le {name} va retirer ses entrées de {file}.",
  "agents.dialog.ok": "Appliquer",
  "agents.dialog.cancel": "Annuler",
  "agents.done.claude": "Claude Code est connecté. Les nouvelles sessions enverront leurs battements.",
  "agents.done.codex": "Codex est connecté. Codex peut vous demander d'approuver le nouveau hook au prochain lancement.", // conditionnel tant que Q2 n'est pas vérifiée
  "agents.done.disconnect": "{agent} est déconnecté.",
  "agents.error.lien": "{file} est un lien : le {name} ne le modifie pas. Ajoutez vous-même les entrées ci-dessous.",
  "agents.error.json": "{file} n'est pas un JSON valide : rien n'a été modifié.",
  "agents.error.forme": "{file} n'a pas la forme attendue (hooks) : rien n'a été modifié.",
  "agents.error.taille": "{file} est trop gros : rien n'a été modifié.",
  "agents.error.lecture": "{file} est illisible : rien n'a été modifié.",
  "agents.error.absent": "{agent} n'est pas installé sur ce Mac.",
  "agents.error.change": "{file} a changé pendant la confirmation : rien n'a été modifié, réessayez.",
  "agents.error.commande": "Chemin de la commande refusé pour {agent}.",
  "agents.generic.title": "Brancher un autre agent",
  "agents.generic.detail": "Après chaque fichier modifié, votre agent appelle cette commande avec {\"cwd\": \"/chemin/du/projet\", \"file_path\": \"src/fichier.ts\"} sur l'entrée standard :\n\n{command}\n\nDétails : {doc}",
  ```
  `en.electron.ts` : mêmes clés — « Connect {agent} », « The {name} will change {file}. A copy is kept in {backup}. », « Disconnect {agent} », « The {name} will remove its entries from {file}. », « Apply », « Cancel », « Claude Code is connected. New sessions will send their beats. », « Codex is connected. Codex may ask you to approve the new hook the next time it starts. », « {agent} is disconnected. », « {file} is a link: the {name} does not change it. Add the entries below yourself. », « {file} is not valid JSON: nothing was changed. », « {file} does not have the expected shape (hooks): nothing was changed. », « {file} is too large: nothing was changed. », « {file} cannot be read: nothing was changed. », « {agent} is not installed on this Mac. », « {file} changed while you were confirming: nothing was changed, try again. », « Command path refused for {agent}. », « Connect another agent », « After each changed file, your agent runs this command with {"cwd": "/path/to/project", "file_path": "src/file.ts"} on standard input:\n\n{command}\n\nDetails: {doc} ».
  `noFrenchLiterals.test.ts` : ajouter à `internalIds` `"core/menu.ts": [..., "agents"]` seulement si la garde le signale (aucun mot de sa liste n'est utilisé ; les identifiants restent sans accent).
- [ ] **Étape 4 : relancer** la commande de l'étape 2 puis `npx vitest run core/tests/noFrenchLiterals.test.ts core/tests/i18n.test.ts core/tests/coreI18n.test.ts electron/tests/electronMessages.test.ts` → vert ; `npm run typecheck` → 0 erreur. Le coordinateur lance ensuite `npm run build && RUN_E2E=1 npx vitest run e2e/menu.test.ts` (fenêtres masquées) → vert avec 10 nœuds, et vérifie sur la capture `menu-1-principal.png` la disposition de l'anneau à 10 nœuds (aucun chevauchement, libellés lisibles).
- [ ] **Étape 5 : commit (coordinateur).** `git add app/core/agents.ts app/electron/agentsMenu.ts app/core/appSettings.ts app/core/menu.ts app/core/state.ts app/core/types.ts app/core/orchestrator.ts app/electron/main.ts app/core/locales/fr.ts app/core/locales/en.ts app/core/locales/fr.electron.ts app/core/locales/en.electron.ts app/core/tests/state.test.ts app/core/tests/menuWords.test.ts app/core/tests/orchestrator.test.ts app/core/tests/appSettings.test.ts app/electron/tests/agentsMenu.test.ts app/e2e/menu.test.ts && git commit -m "feat(ui): add the agents page to the ring menu"`

---

## Lot D : surveillance de fichiers (repli)

### T13 : filtre, débit et attribution du repli · [Feature][Test] · sonnet medium (revue opus)

**Exécutant :** sonnet — attribution de temps (règle des 60 s, pas de chaîne) : logique de comptage gardée hors Codex.

**Files**
- Create : `app/core/fallbackBeats.ts`
- Test : `app/core/tests/fallbackBeats.test.ts`

**Interfaces**
- Consumes : `Beat` (T1), `languageOfFile` (T2), `WRITE_THROTTLE_MS`, `safeProject`, `safeRelPath`, `WorkData`.
- Produces :
  ```ts
  export const FALLBACK_EDITOR = "fichiers";
  export const AGENT_WINDOW_MS = 60_000;
  export const FALLBACK_PER_MINUTE = 30;
  export function fallbackPath(rel: string): boolean;
  export class HookRecency { note(beats: Beat[]): void; get(project: string): { time: number; editor: string } | undefined }
  export function fallbackBeat(project: string, rel: string, now: number, recency: HookRecency): Beat | null;
  export class FallbackGate { constructor(perMinute?: number); accept(project: string, rel: string, now: number): boolean }
  export function watchable(surveillance: string[], w: WorkData): string[];
  ```

- [ ] **Étape 1 : tests qui échouent** (`app/core/tests/fallbackBeats.test.ts`) :
  ```ts
  import { describe, expect, it } from "vitest";
  import type { Beat } from "../beats.js";
  import { EMPTY_WORK } from "../work.js";
  import { FallbackGate, HookRecency, fallbackBeat, fallbackPath, watchable } from "../fallbackBeats.js";

  const P = "/Users/u/proj";
  const T = Date.parse("2026-10-12T10:00:00Z");
  const hook = (time: number, editor = "claude-code"): Beat => ({ time, project: P, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor, acteur: "agent" });

  describe("fallback beats", () => {
    it("ignores tool folders, protected files and unknown languages", () => {
      for (const rel of [".git/index", "node_modules/x/i.js", "dist/a.js", "a/__pycache__/b.py", ".env", "keys/id_rsa", "Makefile"]) expect(fallbackPath(rel), rel).toBe(false);
      expect(fallbackPath("src/a.ts")).toBe(true);
    });
    it("attributes to the hook's agent under 60 s, to the human from 60 s", () => {
      const r = new HookRecency();
      r.note([hook(T)]);
      expect(fallbackBeat(P, "src/b.ts", T + 59_999, r)).toMatchObject({ editor: "claude-code", acteur: "agent", isWrite: true, language: "typescript" });
      const human = fallbackBeat(P, "src/b.ts", T + 60_000, r)!;
      expect(human.editor).toBe("fichiers");
      expect(human.acteur).toBeUndefined();
    });
    it("the agent window runs from the hook beat, never from a fallback beat", () => {
      const r = new HookRecency();
      r.note([hook(T)]);
      expect(fallbackBeat(P, "src/b.ts", T + 50_000, r)!.editor).toBe("claude-code");
      // the watcher never notes its own beats (T14, « never feeds its own beats back »): 100 s after the hook, the human again
      expect(fallbackBeat(P, "src/c.ts", T + 100_000, r)!.editor).toBe("fichiers");
    });
    it("ignores human beats and other projects in the recency", () => {
      const r = new HookRecency();
      r.note([{ ...hook(T), acteur: undefined, editor: "vscode" }, { ...hook(T), project: "/Users/u/autre" }]);
      expect(fallbackBeat(P, "src/b.ts", T + 1_000, r)!.editor).toBe("fichiers");
    });
    it("caps a burst of 10 000 events at 30 per minute and one per file per 10 s", () => {
      const g = new FallbackGate();
      let kept = 0;
      for (let i = 0; i < 10_000; i++) if (g.accept(P, `src/f${i}.ts`, T + i / 10)) kept++;
      expect(kept).toBe(30);
      const h = new FallbackGate();
      expect([h.accept(P, "a.ts", T), h.accept(P, "a.ts", T + 9_999), h.accept(P, "a.ts", T + 10_000)]).toEqual([true, false, true]);
      expect(h.accept(P, "a.ts", T + 70_000)).toBe(true);
    });
    it("watches only projects already known from beats", () => {
      const w = { ...EMPTY_WORK, battements: [hook(T)], anciens: { "2026-09-01": { total: 1, langages: {}, projets: { "/Users/u/ancien": 1 } } } };
      expect(watchable([P, "/Users/u/ancien", "/Users/u/inconnu"], w)).toEqual([P, "/Users/u/ancien"]);
    });
  });
  ```
  (Si `exactOptionalPropertyTypes` refuse `acteur: undefined`, construire le battement humain sans la clé.)
  `HookRecency.note` ne peut pas distinguer un battement de repli attribué à un agent (`editor: "claude-code", acteur: "agent"`) d'un battement de hook : l'absence de chaîne ne vient donc pas de `note` mais du câblage (T14) — seul `onBeats` (le serveur) appelle `note`, le `sink` du watcher n'y passe jamais. Ne pas écrire de test qui passe un battement de repli à `note`.
- [ ] **Étape 2 : lancer.** `npx vitest run core/tests/fallbackBeats.test.ts` → FAIL.
- [ ] **Étape 3 : implémenter** `app/core/fallbackBeats.ts` :
  ```ts
  import type { Beat } from "./beats.js";
  import { WRITE_THROTTLE_MS, safeProject, safeRelPath } from "./beatRules.js";
  import { languageOfFile } from "./languages.js";
  import type { WorkData } from "./work.js";

  export const FALLBACK_EDITOR = "fichiers";
  export const AGENT_WINDOW_MS = 60_000;
  export const FALLBACK_PER_MINUTE = 30;
  const IGNORED = /(^|\/)(\.git|node_modules|dist|build|out|\.next|\.venv|venv|__pycache__|target|coverage|\.cache)(\/|$)/;
  const MAX_TRACKED = 5_000;

  export const fallbackPath = (rel: string): boolean => !IGNORED.test(rel) && safeRelPath(rel) && languageOfFile(rel) !== null;

  /** Last beat per project that came through a hook (the beat server), never a fallback one: no chain can keep an agent forever. */
  export class HookRecency {
    private readonly last = new Map<string, { time: number; editor: string }>();
    note(beats: Beat[]): void {
      for (const b of beats) {
        if (b.acteur !== "agent" || b.editor === FALLBACK_EDITOR) continue;
        const prev = this.last.get(b.project);
        if (!prev || b.time >= prev.time) this.last.set(b.project, { time: b.time, editor: b.editor });
      }
    }
    get(project: string): { time: number; editor: string } | undefined { return this.last.get(project); }
  }

  /** The watcher cannot tell who wrote: an agent if one of its hooks beat in this project less than 60 s ago, the human otherwise. */
  export function fallbackBeat(project: string, rel: string, now: number, recency: HookRecency): Beat | null {
    if (!safeProject(project) || !fallbackPath(rel)) return null;
    const hook = recency.get(project);
    const agent = hook && now >= hook.time && now - hook.time < AGENT_WINDOW_MS ? hook.editor : null;
    return { time: now, project, file: rel, language: languageOfFile(rel)!, branch: null, isWrite: true,
      editor: agent ?? FALLBACK_EDITOR, ...(agent ? { acteur: "agent" as const } : {}) };
  }

  /** One beat per file per 10 s and FALLBACK_PER_MINUTE per project: a checkout or an install is not hours of work. */
  export class FallbackGate {
    private readonly lastFile = new Map<string, number>();
    private readonly window = new Map<string, number[]>();
    constructor(private readonly perMinute = FALLBACK_PER_MINUTE) {}
    accept(project: string, rel: string, now: number): boolean {
      const key = `${project}\n${rel}`;
      const prev = this.lastFile.get(key);
      if (prev !== undefined && now - prev < WRITE_THROTTLE_MS) return false;
      const times = (this.window.get(project) ?? []).filter((t) => now - t < 60_000);
      this.window.set(project, times);
      if (times.length >= this.perMinute) return false;
      times.push(now);
      this.lastFile.set(key, now);
      if (this.lastFile.size > MAX_TRACKED) for (const [k, t] of this.lastFile) if (now - t >= WRITE_THROTTLE_MS) this.lastFile.delete(k);
      return true;
    }
  }

  /** Only projects the Sage already knows from beats (a consent given once through a beat source), in the user's order. */
  export function watchable(surveillance: string[], w: WorkData): string[] {
    const known = new Set<string>(w.battements.map((b) => b.project));
    for (const day of Object.values(w.anciens)) for (const p of Object.keys(day.projets)) known.add(p);
    return surveillance.filter((p) => safeProject(p) && known.has(p));
  }
  ```
- [ ] **Étape 4 : relancer** → vert ; `npm run typecheck` → 0 erreur.
- [ ] **Étape 5 : commit (coordinateur).** `git add app/core/fallbackBeats.ts app/core/tests/fallbackBeats.test.ts && git commit -m "feat(heartbeat): gate and attribute file watcher beats"`

### T14 : surveillance des projets choisis · [Feature] · sonnet medium (revue opus) — après T12 et T13

**Exécutant :** sonnet — câblage Electron (`fs.watch`, arrêt propre, menu) ; le cœur testé est en T13.

**Files**
- Create : `app/electron/fileWatcher.ts`
- Modify : `app/electron/main.ts` (création près de `beatServer`, `onBeats`, `onSurveillance`, arrêts l. 705-711 et 764-765)
- Test : `app/electron/tests/fileWatcher.test.ts`

**Interfaces**
- Consumes : `HookRecency`, `FallbackGate`, `fallbackBeat`, `fallbackPath`, `watchable` (T13) ; `AgentsMenuDeps.onSurveillance` (T12).
- Produces :
  ```ts
  export type Watch = (dir: string, on: (rel: string) => void) => { close(): void };
  export const fsWatch: Watch;
  export interface WatcherDeps { watch: Watch; now(): number; sink(beats: Beat[]): void; recency: HookRecency; paused(): boolean }
  export class FallbackWatcher { constructor(d: WatcherDeps, debounceMs?: number); set(projects: string[]): void; flush(): void; close(): void }
  ```

- [ ] **Étape 1 : test qui échoue** (`app/electron/tests/fileWatcher.test.ts`) :
  ```ts
  import { describe, expect, it } from "vitest";
  import type { Beat } from "../../core/beats.js";
  import { HookRecency } from "../../core/fallbackBeats.js";
  import { FallbackWatcher, type Watch } from "../fileWatcher.js";

  const P = "/Users/u/proj";
  function harness(paused = false) {
    const handlers = new Map<string, (rel: string) => void>();
    const closed: string[] = [];
    const watch: Watch = (dir, on) => { handlers.set(dir, on); return { close: () => { closed.push(dir); } }; };
    const sent: Beat[][] = [];
    let now = Date.parse("2026-10-12T10:00:00Z");
    const recency = new HookRecency();
    const w = new FallbackWatcher({ watch, now: () => now, sink: (b) => { sent.push(b); }, recency, paused: () => paused }, 60_000);
    return { w, handlers, closed, sent, recency, now: () => now, tick: (ms: number) => { now += ms; } };
  }

  describe("fallback watcher", () => {
    it("watches the given projects, batches their beats and stops on close", () => {
      const h = harness();
      h.w.set([P, "relatif"]);
      expect([...h.handlers.keys()]).toEqual([P]);
      h.handlers.get(P)!("src/a.ts");
      h.handlers.get(P)!("node_modules/x.js");
      h.tick(1_000);
      h.handlers.get(P)!("src/b.ts");
      h.w.close();
      expect(h.sent).toHaveLength(1);
      expect(h.sent[0].map((b) => [b.file, b.editor])).toEqual([["src/a.ts", "fichiers"], ["src/b.ts", "fichiers"]]);
      expect(h.closed).toEqual([P]);
    });
    it("never feeds its own beats back into the hook recency (no chain)", () => {
      const h = harness();
      h.recency.note([{ time: h.now(), project: P, file: "src/a.ts", language: "typescript", branch: null, isWrite: true, editor: "claude-code", acteur: "agent" }]);
      const before = h.recency.get(P);
      h.w.set([P]);
      h.tick(50_000);
      h.handlers.get(P)!("src/b.ts");
      h.w.flush();
      expect(h.sent[0].map((b) => [b.file, b.editor, b.acteur])).toEqual([["src/b.ts", "claude-code", "agent"]]);
      expect(h.recency.get(P)).toEqual(before);
      h.tick(50_000);
      h.handlers.get(P)!("src/c.ts");
      h.w.flush();
      expect(h.sent[1].map((b) => [b.file, b.editor])).toEqual([["src/c.ts", "fichiers"]]);
    });
    it("stops watching a project removed from the list and sends nothing while paused", () => {
      const h = harness(true);
      h.w.set([P]);
      h.handlers.get(P)!("src/a.ts");
      h.w.set([]);
      h.w.flush();
      expect(h.sent).toEqual([]);
      expect(h.closed).toEqual([P]);
    });
  });
  ```
- [ ] **Étape 2 : lancer.** `npx vitest run electron/tests/fileWatcher.test.ts` → FAIL.
- [ ] **Étape 3 : implémenter** `app/electron/fileWatcher.ts` :
  ```ts
  import { watch } from "node:fs";
  import { safeProject } from "../core/beatRules.js";
  import type { Beat } from "../core/beats.js";
  import { FallbackGate, fallbackBeat, fallbackPath, type HookRecency } from "../core/fallbackBeats.js";

  export type Watch = (dir: string, on: (rel: string) => void) => { close(): void };

  /** fs.watch recursive (FSEvents on macOS): names only, never a file read. */
  export const fsWatch: Watch = (dir, on) => {
    const w = watch(dir, { recursive: true, persistent: false }, (_event, name) => { if (typeof name === "string") on(name.split("\\").join("/")); });
    w.on("error", () => w.close());
    return w;
  };

  export interface WatcherDeps { watch: Watch; now(): number; sink(beats: Beat[]): void; recency: HookRecency; paused(): boolean }

  export class FallbackWatcher {
    private readonly watchers = new Map<string, { close(): void }>();
    private readonly gate = new FallbackGate();
    private pending: Beat[] = [];
    private timer: ReturnType<typeof setTimeout> | null = null;
    constructor(private readonly d: WatcherDeps, private readonly debounceMs = 2_000) {}

    set(projects: string[]): void {
      for (const [p, w] of this.watchers) if (!projects.includes(p)) { w.close(); this.watchers.delete(p); }
      for (const p of projects) {
        if (this.watchers.has(p) || !safeProject(p)) continue;
        try { this.watchers.set(p, this.d.watch(p, (rel) => this.event(p, rel))); } catch { /* folder gone or unreadable: not watched */ }
      }
    }

    private event(project: string, rel: string): void {
      if (this.d.paused() || !fallbackPath(rel)) return;
      const now = this.d.now();
      if (!this.gate.accept(project, rel, now)) return;
      const beat = fallbackBeat(project, rel, now, this.d.recency);
      if (!beat) return;
      this.pending.push(beat);
      this.timer ??= setTimeout(() => this.flush(), this.debounceMs);
    }

    flush(): void {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      const beats = this.pending.splice(0);
      if (beats.length) this.d.sink(beats);
    }

    close(): void {
      this.flush();
      for (const w of this.watchers.values()) w.close();
      this.watchers.clear();
    }
  }
  ```
  `main.ts` :
  ```ts
  const recency = new HookRecency();
  const watcher = new FallbackWatcher({ watch: fsWatch, now: Date.now, sink: (b) => void work.beats(b), recency, paused: () => agentsNow.agentsPause });
  ```
  `onBeats` devient `(b) => { const kept = dropPausedAgents(b, agentsNow.agentsPause); recency.note(kept); if (kept.length) void work.beats(kept); }` (le **seul** appel à `recency.note` : le `sink` du watcher va directement à `work.beats`, ce qui empêche toute chaîne d'attributions) ; dans `makeAgentsPort({ … })` ajouter `onSurveillance: (list) => watcher.set(watchable(list, work.data())),` ; après la création de `work` et de l'`Orchestrator` : `watcher.set(watchable(agentsNow.surveillance, work.data()));` ; `watcher.close();` juste **avant** `void beatServer?.close();` aux deux endroits (restauration l. 711 et arrêt l. 764).
- [ ] **Étape 4 : relancer** `npx vitest run electron/tests/fileWatcher.test.ts core/tests/fallbackBeats.test.ts` → vert ; `npm run typecheck` → 0 erreur ; le coordinateur lance `npm run build && RUN_E2E=1 npx vitest run e2e/smoke.test.ts e2e/battements.test.ts` (fenêtres masquées) → vert.
- [ ] **Étape 5 : commit (coordinateur).** `git add app/electron/fileWatcher.ts app/electron/tests/fileWatcher.test.ts app/electron/main.ts && git commit -m "feat(electron): watch opted-in projects as a fallback"`

---

## Lot E : affichage, documentation, e2e

### T15 : temps d'agent par langage dans la vue Croissance · [Feature][Test] · Codex medium (revue sonnet)

**Exécutant :** Codex — transformation pure de données avec sortie exacte attendue.

**Files**
- Modify : `app/core/growth.ts` (l. 284-288 `CodeView`, l. 341-354 `codeView`)
- Test : `app/core/tests/growth.test.ts`

**Interfaces**
- Consumes : `TimeSummary.langages[*].agents` (T5), `agentLabel` (T12, `core/agents.ts`) : T15 démarre après T5 **et** T12.
- Produces :
  ```ts
  export interface CodeView {
    semaine: number; total: number;
    langages: Array<{ cle: string; label: string; semaine: number; total: number; niveau: number | null;
      agentsTotal: number; agents: Array<{ outil: string; label: string; total: number }> }>;
  }
  ```

- [ ] **Étape 1 : test qui échoue** (`growth.test.ts`) :
  ```ts
  it("codeView adds the agents' share per language family, by tool, from 60 s", () => {
    const g = growthView(EMPTY_GROWTH, 1000, { total: 7_200, semaine: 7_200, frameworks: {}, agents: { "claude-code": 2_400, codex: 30 },
      langages: { typescript: { total: 3_600, semaine: 3_600, agents: { "claude-code": 1_800, codex: 30 } },
        typescriptreact: { total: 1_200, semaine: 1_200, agents: { "claude-code": 600 } }, python: { total: 2_400, semaine: 2_400 } } });
    const ts = g.code!.langages.find((l) => l.cle === "typescript")!;
    expect(ts.agents).toEqual([{ outil: "claude-code", label: "Claude Code", total: 2_400 }]);
    expect(ts.agentsTotal).toBe(2_400);
    expect(g.code!.langages.find((l) => l.cle === "python")).toMatchObject({ agentsTotal: 0, agents: [] });
  });
  ```
  Mettre à jour l'attente existante de `growth.test.ts` l. 314 (« shows active language cards and merges editor families in time rows ») : chaque ligne de `code.langages` porte désormais `agentsTotal` et `agents` :
  `expect(g.code?.langages).toEqual([{cle:"typescript",label:"TypeScript",total:151800,semaine:12600,niveau:4,agentsTotal:0,agents:[]}]);`
- [ ] **Étape 2 : lancer.** `npx vitest run core/tests/growth.test.ts` → FAIL.
- [ ] **Étape 3 : implémenter** `codeView` (importer `agentLabel` de `./agents.js`) :
  ```ts
  function codeView(d: GrowthData, code?: TimeSummary): CodeView | null {
    if (!code || code.total <= 0) return null;
    const families = new Map<string, { total: number; semaine: number; agents: Record<string, number> }>();
    for (const [id, time] of Object.entries(code.langages)) {
      const family = familyOf(id);
      if (family === null) continue;
      const prev = families.get(family) ?? { total: 0, semaine: 0, agents: {} };
      const agents = { ...prev.agents };
      for (const [tool, s] of Object.entries(time.agents ?? {})) agents[tool] = (Object.hasOwn(agents, tool) ? agents[tool] : 0) + s;
      families.set(family, { total: prev.total + time.total, semaine: prev.semaine + time.semaine, agents });
    }
    return { total: code.total, semaine: code.semaine,
      langages: [...families].filter(([, t]) => t.total >= 60).sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0])).slice(0, 8)
        .map(([cle, t]) => {
          const agents = Object.entries(t.agents).filter(([, s]) => s >= 60).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([outil, total]) => ({ outil, label: agentLabel(outil), total }));
          return { cle, label: labelOf(cle), total: t.total, semaine: t.semaine, agentsTotal: agents.reduce((s, a) => s + a.total, 0), agents,
            niveau: d.langages.find((s) => !s.remplacee && s.sujet !== "framework" && s.cle === cle)?.niveau ?? null };
        }) };
  }
  ```
- [ ] **Étape 4 : relancer** `npx vitest run core/tests/growth.test.ts ui/tests/growthPanel.test.ts` → vert ; `npm run typecheck` → 0 erreur.
- [ ] **Étape 5 : commit (coordinateur).** `git add app/core/growth.ts app/core/tests/growth.test.ts && git commit -m "feat(ui): compute agent time per language for the Code tab"`

### T16 : ligne « dont agents » de l'onglet Code · [Feature] · sonnet low

**Exécutant :** sonnet — rendu DOM intégré et CSS du panneau, sans animation nouvelle.

**Files**
- Modify : `app/ui/growthPanel.ts` (`code()` l. 300-323), `app/ui/sage.css` (après l. 731), `app/core/locales/fr.ui.ts`, `app/core/locales/en.ui.ts`
- Test : `app/ui/tests/growthPanel.test.ts`

**Interfaces**
- Consumes : `CodeView.langages[*].agentsTotal`, `.agents` (T15).
- Produces : `li.g-cl > div.g-ca[data-agents]` (absent quand `agentsTotal === 0`).

- [ ] **Étape 1 : test qui échoue** (`growthPanel.test.ts`, dans `describe("Croissance panel")`) :
  ```ts
  it("the Code tab shows « dont agents » with the tools, only where agents worked", () => {
    const g = growthView(owning([]), 1000, { total: 7_200, semaine: 7_200, frameworks: {}, agents: { "claude-code": 1_800 },
      langages: { typescript: { total: 3_600, semaine: 3_600, agents: { "claude-code": 1_800 } }, python: { total: 3_600, semaine: 3_600, agents: {} } } });
    render(document, open(g));
    const ts = document.querySelector('#code-time-list li[data-lang="typescript"] .g-ca') as HTMLElement;
    expect(ts.textContent).toContain("dont agents");
    expect(ts.textContent).toContain("Claude Code");
    expect(ts.dataset.agents).toBe("claude-code");
    expect(document.querySelector('#code-time-list li[data-lang="python"] .g-ca')).toBeNull();
    setLanguage("en");
    render(document, open(growthView(owning([]), 1000, { total: 600, semaine: 600, frameworks: {}, langages: { typescript: { total: 600, semaine: 600, agents: { codex: 600 } } } })));
    expect(document.querySelector('#code-time-list li[data-lang="typescript"] .g-ca')!.textContent).toContain("incl. agents");
  });
  ```
- [ ] **Étape 2 : lancer.** `npx vitest run ui/tests/growthPanel.test.ts` → FAIL.
- [ ] **Étape 3 : implémenter.** Dans `code()`, remplacer `li.append(cn, bar, cv);` par :
  ```ts
      li.append(cn, bar, cv);
      if (l.agentsTotal > 0) {
        const ag = el(doc, "div", "g-ca mut", t("ui.growth.code.agents", { total: duree(l.agentsTotal),
          detail: l.agents.map((a) => `${a.label} ${duree(a.total)}`).join(" · ") }));
        ag.dataset.agents = l.agents.map((a) => a.outil).join(" ");
        li.append(ag);
      }
  ```
  `sage.css` : `#growth .g-ca { grid-column: 2 / -1; margin-top: -4px; font-size: 11px; }`.
  `fr.ui.ts` : `"ui.growth.code.agents": "dont agents {total} ({detail})",` ; `en.ui.ts` : `"ui.growth.code.agents": "incl. agents {total} ({detail})",`.
- [ ] **Étape 4 : relancer** `npx vitest run ui/tests/growthPanel.test.ts ui/tests/i18nUi.test.ts core/tests/noFrenchLiterals.test.ts` → vert ; `npm run typecheck` → 0 erreur.
- [ ] **Étape 5 : commit (coordinateur).** `git add app/ui/growthPanel.ts app/ui/sage.css app/core/locales/fr.ui.ts app/core/locales/en.ui.ts app/ui/tests/growthPanel.test.ts && git commit -m "feat(ui): show the agents line in the Code tab"`

### T17 : documentation (vie privée, API locale, README) · [Quick] · Codex low (relecture opus du texte de sécurité)

**Exécutant :** Codex — rédaction de documentation à partir de textes fixés ici ; aucun code.

**Files**
- Modify : `docs/PRIVACY.md`, `docs/PRIVACY.fr.md`, `README.md`, `README.fr.md`
- Create : `docs/agents.md`, `docs/agents.fr.md`

**Interfaces** : aucune (texte). Consomme les noms exacts : `grand-sage-beat.cjs`, `battements.json`, `agents.json`, `agents-recents.json`, `.grand-sage-backup`, `app.agents.pause`, `app.agents.surveillance`.

**Q2 (approbation des hooks par Codex) :** tant qu'elle n'est pas vérifiée, toute phrase sur l'approbation par Codex reste **au conditionnel** (« may ask » / « peut vous demander »), comme `agents.done.codex` (T12). Si Q2 est vérifiée avant T17, écrire le comportement constaté, ici et dans `agents.done.codex`.

- [ ] **Étape 1 : `docs/PRIVACY.md`.** Dans le tableau du §2, ligne `travail.json`, colonne « What it holds » : ajouter « , the actor (`acteur: "agent"` for an AI agent; absent for you) ». Ajouter deux lignes au tableau :
  `| agents.json | fingerprint of the hook files the Sage wrote, per agent | restore them exactly on « Disconnect » | ~/Library/Application Support/Grand Sage/, mode 0600 | until disconnected | not encrypted (no personal data) |`
  `| agents-recents.json | last file (project, relative path, language) per agent session, the session id hashed | credit the time until the end of an agent turn | ~/Library/Application Support/Grand Sage/, mode 0600 | 15 minutes, at most 20 entries | not encrypted |`
  Nouvelle sous-section après §2 « Notes » :
  ```md
  ### AI agents (optional)

  - Hooks: « Connect an agent » in the ring menu adds two entries (`PostToolUse` for file edits, `Stop`) to `~/.claude/settings.json` (Claude Code) or `~/.codex/hooks.json` (Codex), after showing the exact change. A copy of the file is kept as `<file>.grand-sage-backup`. « Disconnect » removes only these entries, or restores the copy when the file has not changed since.
  - The command `grand-sage-beat` reads the hook's JSON and keeps only: the event, the tool name, the touched file path and the project folder (the closest folder with `.git`, never your home folder). Prompts, file contents and tool outputs are never read, kept or sent. It sends one request to `127.0.0.1` and writes nothing on screen.
  - File watching (fallback): off by default, turned on per project from the menu, only for projects already known from beats. It sees file names, never contents, and cannot tell who wrote a file: a change less than 60 s after an agent's hook in the same project counts for that agent, otherwise for you.
  ```
  §4 « Restriction and objection » : ajouter « ; disconnect an agent or pause all agents (ring menu « Agents »); turn file watching off per project ». §5 « Known limits », ajouter :
  ```md
  - An agent hook can be removed or changed by hand, or by the agent itself; the Sage only knows what reaches it.
  - File watching does not know who wrote a file; the 60-second rule is an approximation.
  - An agent's time is an approximation of working time (from one change to the next, at most 15 minutes apart), counted once even when you and an agent work at the same moment.
  - Agent hooks apply to every project the agent works in: consent is given per agent, not per project (the VS Code extension's per-project consent is not visible to the app).
  ```
- [ ] **Étape 2 : `docs/PRIVACY.fr.md`.** Mêmes ajouts en français : « l'acteur (`acteur: "agent"` pour un agent IA ; absent pour vous) » ; lignes `agents.json` (« empreinte des fichiers de hooks écrits par le Sage, par agent | les restaurer à l'identique à « Déconnecter » ») et `agents-recents.json` (« dernier fichier (projet, chemin relatif, langage) par session d'agent, identifiant de session haché | créditer le temps jusqu'à la fin d'un tour d'agent | 15 minutes, 20 entrées au plus ») ; sous-section « Agents IA (facultatif) » ; droits : « déconnecter un agent ou mettre tous les agents en pause (menu en anneau « Agents ») ; couper la surveillance de fichiers par projet » ; limites connues : « Un hook d'agent peut être retiré ou modifié à la main, ou par l'agent lui-même », « La surveillance de fichiers ne sait pas qui écrit ; la règle des 60 secondes est une approximation », « La durée d'un agent est une approximation du temps de travail (d'un changement au suivant, 15 minutes d'écart au plus), comptée une seule fois même quand vous et un agent travaillez au même moment », « Les hooks d'agent valent pour tous les projets où l'agent travaille : le consentement est donné par agent, pas par projet ».
- [ ] **Étape 3 : `docs/agents.md`** (et `docs/agents.fr.md`, même contenu en français) :
  ````md
  # Connecting an AI agent to the Grand Sage

  The Sage counts coding time from beats. AI agents send theirs through `grand-sage-beat`, a command shipped inside the app.

  ## Claude Code and Codex

  Ring menu → « Agents » → « Claude Code » or « Codex ». The Sage shows the exact change to `~/.claude/settings.json` or `~/.codex/hooks.json`, keeps a copy (`.grand-sage-backup`) and writes the file atomically. New Claude Code sessions use the hook; Codex may ask you to approve it the first time.

  ## Any other agent

  After each file it changes, the agent runs:

  ```sh
  echo '{"cwd": "/Users/you/project", "file_path": "src/app.ts"}' | \
    ELECTRON_RUN_AS_NODE=1 "/Applications/Grand Sage.app/Contents/MacOS/Grand Sage" \
    "/Applications/Grand Sage.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs" --agent my-agent
  ```

  `--agent`: lowercase letters, digits and `-`, 1 to 20 characters, not `vscode`, `cursor`, `vscodium` or `fichiers`. `file_path`: absolute, or relative to `cwd`. The project is the closest folder with `.git` (never your home folder).

  ## Local API

  `POST http://127.0.0.1:<port>/battement`, headers `Host: 127.0.0.1:<port>`, `Authorization: Bearer <jeton>`, `Content-Type: application/json`; no `Origin`. `port` and `jeton` are in `~/Library/Application Support/Grand Sage/battements.json` (mode 0600; port 0 means the Sage is off). Body: `{"battements": [ … ]}`, 1 to 50 beats, 64 KiB at most, 1,200 beats per minute.

  | Field | Type | Rule |
  |---|---|---|
  | `time` | integer | milliseconds since 1970, within the last 14 days, at most 2 minutes ahead |
  | `project` | string | absolute folder, no protected or secret-looking segment |
  | `file` | string | relative to `project`, no `..`, not a protected file |
  | `language` | string | language id (`typescript`, `python`…) |
  | `branch` | string or null | git branch |
  | `isWrite` | boolean | a write (true) or a look (false) |
  | `editor` | string | the tool, e.g. `my-agent` |
  | `acteur` | optional | `"agent"` for an AI agent; absent or `"humain"` for a person |

  ```sh
  F="$HOME/Library/Application Support/Grand Sage/battements.json"
  PORT=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["port"])' "$F")
  JETON=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["jeton"])' "$F")
  curl -s "http://127.0.0.1:$PORT/battement" -H "Authorization: Bearer $JETON" -H "Content-Type: application/json" \
    -d "{\"battements\":[{\"time\":$(date +%s)000,\"project\":\"$PWD\",\"file\":\"src/app.ts\",\"language\":\"typescript\",\"branch\":null,\"isWrite\":true,\"editor\":\"my-agent\",\"acteur\":\"agent\"}]}"
  ```

  Answer: `{"recus": n, "refuses": m}`. Any other field is refused. Nothing in a beat is ever sent off your Mac.
  ````
- [ ] **Étape 4 : README.** `README.md`, section des battements (après la description de l'extension VS Code) : « **AI agents.** Claude Code and Codex can count their work too: ring menu → « Agents ». Other agents: see [docs/agents.md](docs/agents.md). Their time is shown as « incl. agents » in the Code tab of Croissance. » ; `README.fr.md` : « **Agents IA.** Claude Code et Codex peuvent aussi faire compter leur travail : menu en anneau → « Agents ». Autres agents : voir [docs/agents.fr.md](docs/agents.fr.md). Leur temps apparaît en « dont agents » dans l'onglet Code de Croissance. »
- [ ] **Étape 5 : vérifier** `grep -n "agents-recents.json\|agents.json\|grand-sage-backup" docs/PRIVACY.md docs/PRIVACY.fr.md` → 4 lignes au moins par fichier ; liens relatifs valides (`ls docs/agents.md docs/agents.fr.md`).
- [ ] **Étape 6 : commit (coordinateur).** `git add docs/PRIVACY.md docs/PRIVACY.fr.md docs/agents.md docs/agents.fr.md README.md README.fr.md && git commit -m "docs(heartbeat): document agent beats, hooks and the local API"`

### T18 : e2e masqués · [Test] · Codex medium (exécution par le coordinateur)

**Exécutant :** Codex écrit le test ; le coordinateur le lance hors bac à sable (Electron impossible dans le bac à sable de Codex) et seul son résultat compte.

**Files**
- Create : `app/e2e/agents.test.ts`
- Modify : aucun (le mode factice lit déjà `SAGE_BEAT_TOKEN_FILE` ; `SAGE_AGENTS_HOME` vient de T12)

**Interfaces**
- Consumes : `fakeEnv`, `it` (avec `resources`), `readDataFile` (`e2e/resources.ts`) ; `dist/bin/grand-sage-beat.cjs` (T9) ; Code tab (T16).

- [ ] **Étape 1 : écrire le test** :
  ```ts
  import { spawnSync } from "node:child_process";
  import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
  import { createRequire } from "node:module";
  import { join } from "node:path";
  import { describe, expect } from "vitest";
  import { fakeEnv, it, readDataFile } from "./resources.js";

  const APP = join(import.meta.dirname, "..");
  const CLI = join(APP, "dist", "bin", "grand-sage-beat.cjs");
  // The Electron binary of node_modules, run as Node exactly like the hook line from commandLine (never vitest's own Node).
  const ELECTRON = createRequire(import.meta.url)("electron") as string;

  // Build first; close the real app before running (single instance). Windows stay hidden (SAGE_E2E_QUIET from fakeEnv).
  describe.skipIf(!process.env.RUN_E2E)("agent beats (fake mode)", () => {
    it("counts a Claude Code hook as agent time, ignores home, keeps no content, prints nothing", async ({ resources }) => {
      const dir = resources.tempDir("sage-agents-");
      const home = join(dir, "home");
      const support = join(home, "Library", "Application Support", "Grand Sage");
      mkdirSync(support, { recursive: true, mode: 0o700 });
      const tokenFile = join(support, "battements.json");
      const projet = `/tmp/sage-e2e-agents-${process.pid}`; // neutral path: a random temp name could look like a secret
      mkdirSync(join(projet, ".git"), { recursive: true });
      mkdirSync(join(projet, "src"), { recursive: true });
      try {
        const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`],
          env: fakeEnv(dir, { SAGE_BEATS: "1", SAGE_BEAT_TOKEN_FILE: tokenFile, SAGE_AGENTS_HOME: home, SAGE_DEMO: "" }) });
        await expect.poll(() => existsSync(tokenFile) && JSON.parse(readFileSync(tokenFile, "utf8")).port > 0, { timeout: 20_000, interval: 50 }).toBe(true);
        const run = (payload: object) => spawnSync(ELECTRON, [CLI, "--agent", "claude-code", "--marque", "grand-sage"],
          { input: JSON.stringify(payload), env: { ...process.env, HOME: home, ELECTRON_RUN_AS_NODE: "1", NODE_NO_WARNINGS: "1" }, encoding: "utf8", timeout: 10_000 });
        const edit = run({ session_id: "s1", cwd: projet, hook_event_name: "PostToolUse", tool_name: "Edit",
          tool_input: { file_path: join(projet, "src", "a.ts"), old_string: "SECRET-PROMPT", new_string: "x" }, prompt: "SECRET-PROMPT" });
        expect([edit.status, edit.stdout, edit.stderr]).toEqual([0, "", ""]);
        const outside = run({ session_id: "s1", cwd: home, hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: join(home, "notes.ts") } });
        expect([outside.status, outside.stdout, outside.stderr]).toEqual([0, "", ""]);
        const stop = run({ session_id: "s1", cwd: projet, hook_event_name: "Stop", stop_hook_active: false });
        expect([stop.status, stop.stdout, stop.stderr]).toEqual([0, "", ""]);
        await resources.close(app);
        const saved = JSON.parse(readDataFile(join(dir, "travail.json"))) as { battements: Array<Record<string, unknown>> };
        // the Stop beat comes seconds after the edit on the same file: throttled (2 min), as a VS Code look would be
        expect(saved.battements.filter((b) => b.acteur === "agent").map((b) => [b.editor, b.project, b.file, b.isWrite]))
          .toEqual([["claude-code", projet, "src/a.ts", true]]);
        expect(JSON.stringify(saved)).not.toContain("SECRET-PROMPT");
        expect(saved.battements.some((b) => b.project === home)).toBe(false);
      } finally {
        rmSync(projet, { recursive: true, force: true });
      }
    });

    it("shows « dont agents » in the Code tab of Croissance", async ({ resources }) => {
      const dir = resources.tempDir("sage-agents-ui-");
      const end = Date.now() - 3_600_000;
      const battements = Array.from({ length: 13 }, (_, i) => ({ time: end - (12 - i) * 300_000, project: "/tmp/sage-e2e-projet", file: "src/App.tsx",
        language: "typescript", branch: "main", isWrite: true, editor: "claude-code", acteur: "agent" }));
      writeFileSync(join(dir, "travail.json"), JSON.stringify({ version: 1, battements, anciens: {}, dependances: {} }));
      const app = await resources.launch({ args: [APP, `--user-data-dir=${join(dir, "ud")}`],
        env: fakeEnv(dir, { SAGE_DEMO: "montre ta croissance", SAGE_PROJECT_DIR: "/tmp/sage-e2e-projet", SAGE_OBJECTIF: "100000000", SAGE_AGENTS_HOME: join(dir, "home") }) });
      const page = await app.firstWindow();
      await page.waitForSelector('#sage[data-celebration="croissance"] #code-time-list li[data-lang="typescript"]', { state: "attached", timeout: 15_000 });
      await page.click("#growth-tab-code", { timeout: 15_000 });
      await page.waitForSelector('#code-time-list li[data-lang="typescript"] .g-ca', { state: "visible", timeout: 15_000 });
      const line = await page.textContent('#code-time-list li[data-lang="typescript"] .g-ca');
      expect(line).toContain("dont agents");
      expect(line).toContain("Claude Code");
      await resources.close(app);
    });
  });
  ```
- [ ] **Étape 2 : lancer (coordinateur, hors bac à sable).** `cd /private/tmp/sage-agents/app && npm run build && RUN_E2E=1 npx vitest run e2e/agents.test.ts` → attendu : 2 tests verts, aucune fenêtre visible. Puis non-régression : `RUN_E2E=1 npx vitest run e2e/battements.test.ts e2e/langages.test.ts e2e/growth.test.ts e2e/menu.test.ts e2e/smoke.test.ts e2e/english.test.ts` → vert.
- [ ] **Étape 3 : commit (coordinateur).** `git add app/e2e/agents.test.ts && git commit -m "test(heartbeat): cover agent beats end to end with hidden windows"`

---

## Questions ouvertes (vérifications à faire, aucune invention)

- **Q1 — Codex `PostToolUse` sur `apply_patch` (bloque la valeur de T6 pour Codex, pas le reste).** Se déclenche-t-il pour `apply_patch`, sous quel `tool_name`, et quelle forme a `tool_input` ? `codexPatch` accepte quatre formes plausibles en attendant. Vérification (coordinateur, hors bac à sable, **avec l'accord de l'utilisateur** car elle touche `~/.codex/hooks.json`) : ajouter temporairement un groupe `PostToolUse` sans matcher dont la commande écrit seulement `Object.keys(payload)`, `payload.tool_name` et `typeof payload.tool_input` / `Object.keys(payload.tool_input)` dans `/private/tmp/codex-hook-shape.txt` (aucun contenu) ; lancer `codex exec -C <dépôt git temporaire> "crée hello.txt contenant bonjour"` ; retirer le groupe ; reporter le résultat ici et ajuster `codexPatch` + test T6.
- **Q2 — Approbation des nouveaux hooks par Codex.** `config.toml` garde des `trusted_hash` par hook : un hook ajouté est-il proposé à l'approbation au lancement suivant, ou ignoré en silence ? Vérification : après connexion (T12) sur une copie de test, lancer `codex` en interactif et observer ; adapter le texte `agents.done.codex`. Nous n'écrivons jamais `trusted_hash`.
- **Q3 — Coût de démarrage d'Electron en mode Node pour chaque hook.** Cible < 300 ms. Mesure après `npm run package` : `time (echo '{}' | ELECTRON_RUN_AS_NODE=1 "/Applications/Grand Sage.app/Contents/MacOS/Grand Sage" "/Applications/Grand Sage.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs" --agent codex)`. Si trop lent : `commandLine` prend à l'installation le `node` trouvé par chemin absolu (`/opt/homebrew/bin/node` ici) et garde Electron en repli.
- **Q4 — Consentement par projet pour les agents.** Le consentement par projet existant vit dans le `globalState` de l'extension, invisible pour l'app. Proposition par défaut (plan actuel) : consentement **par agent** (connecter/déconnecter), tout projet sûr à racine `.git` hors dossier personnel ; documenté dans les limites connues. Alternative à trancher par l'utilisateur : n'accepter les battements d'agent que pour les projets déjà connus (`watchable`), au prix des utilisateurs sans extension.
- **Q5 — « Pause d'observation » globale.** La pause existante est celle de l'extension. Le plan ajoute « Pause des agents » (`app.agents.pause`) qui coupe battements d'agent et surveillance. À confirmer.
- **Q6 — Écart à la spécification §5.1 pour Codex.** La spécification cite « hooks/`notify` dans `~/.codex/config.toml` » ; la version installée lit les hooks dans `~/.codex/hooks.json` et `notify` est déjà pris par un autre programme. Le plan n'utilise que `hooks.json`. À confirmer.
- **Q7 — Battement `Stop`.** La charge `Stop` ne contient aucun fichier : la commande répète le dernier fichier de la session (`agents-recents.json`, identifiant haché, 15 min, 20 entrées). Un `Stop` moins de 2 min après la dernière modification du même fichier est absorbé par la limitation existante d'`addBeats` (comportement accepté, visible dans T18). À confirmer, sinon retirer `Stop` des hooks.

## Vérification finale (avant fusion)

- `cd /private/tmp/sage-agents/app && npm run typecheck && npx vitest run` → vert ; `cd ../editors/vscode && npx vitest run && npm run typecheck` → vert.
- E2E masqués (coordinateur) : `npm run build && RUN_E2E=1 npx vitest run e2e/agents.test.ts e2e/battements.test.ts e2e/langages.test.ts e2e/growth.test.ts e2e/menu.test.ts e2e/smoke.test.ts e2e/english.test.ts`.
- **Revue de sécurité opus** de la branche, ciblée : `core/agentBeat.ts`, `electron/agentBeatCli.ts`, `core/beatTransport.ts`, `core/agentHooks.ts`, `electron/agentInstaller.ts`, `electron/beatServer.ts` (inchangé mais nouvelle population de clients), `electron/fileWatcher.ts`. Points : aucune lecture de contenu, aucun lien suivi, jeton jamais vers le port 0, aucune sortie de la commande, échappement de la ligne shell, restauration exacte. T8 (déplacement de code de sécurité exécuté par sonnet) est relu ici.
- À signaler à la revue finale, sans bloquer : la lecture « fichier privé par `lstat` + mode + taille » existe 3 fois (`readTokenFile`, `fileRecents.read`, `agentInstaller.readState`) et l'écriture atomique 3 fois (`fileRecents.set`, `atomicWrite`, `appSettings.update`) : factorisation possible (`readPrivateFileSync`).
- Revue finale opus de toute la branche, `graphify update .`, fusion dans `main` (sans `.gitignore` ni `settings.json` racine), **réinstallation** : `cd app && npm run package`, puis Q3 (mesure) et relecture visuelle par l'utilisateur (menu « Agents », onglet Code).

## Auto-revue

**Couverture de la spécification.**
- §3 modèle (acteur optionnel, `BEAT_KEYS` + `acteur`, normalisation, protocole inchangé, `agents` dans les totaux) → T1, T4, T5.
- §4 crédit (règle `GAP_MS`, une fois au total, attribution à l'ouvreur, deux agents, repli 60 s) → T4 (tests « never counts twice », « opened by »), T13 (60 s), T14 (pas de chaîne : seul `onBeats` note les battements de hook).
- §5.1 commande (stdin, argument, un POST, jeton 0600, extraction minimale, silence) → T6, T7, T9 ; configuration Claude Code / Codex, diff, sauvegarde, atomique, marquage, déconnexion → T10, T11, T12 (écart Codex documenté : Q6).
- §5.2 point d'entrée générique et `docs/agents.md` → T6 (forme `{ cwd, file_path }`), T12 (« Autre agent »), T17.
- §5.3 surveillance (désactivée par défaut, par projet, projets connus, ignores, débit, sans contenu) → T13, T14, T12 (entrée de menu).
- §6 vie privée (consentement par agent, pause, jeton, `lstat`, aucune journalisation, PRIVACY fr + en, revue opus) → T9, T11, T12, T17, vérification finale ; consentement par projet : Q4.
- §7 interface (menu Connecter/Déconnecter avec état, « dont agents » par outil, fr + en, aucune animation) → T12, T15, T16.
- §8 découpage A→E et §9 questions → séquence ci-dessus, Q1, Q6.
- Écart volontaire : la commande lit aussi `session_id` (haché, jamais envoyé) pour `Stop` (Q7) ; `KeptTotals`/`DayTotals` portent `agentsLangages` en plus de `agents`, et le `CodeView` porte `agents`/`agentsTotal` par langage (nécessaire au détail par langage du §7).
- Écart accepté (spec §3) : `acteur: "humain" | "agent"` dans la spec, `acteur?: "agent"` stocké ici (humain normalisé à l'absence). `Actor` garde les deux valeurs et la compatibilité est octet pour octet (documenté en T1).
- Écart accepté (spec §8, modèles) : lot A sonnet → Codex (T1, T2) ; lot C opus → sonnet pour T8 et T12 ; lot E sonnet → Codex pour T15, T17, T18. Conforme à la charte Codex de l'utilisateur ; T8 (code de sécurité déplacé) est relu par opus à la revue de sécurité finale. À reporter dans le registre des écarts.

**Cohérence des types entre tâches.**
- `Beat.acteur?: "agent"` (T1) est produit par `beatsFor`/`stopBeat` (T6), `fallbackBeat` (T13), lu par `actorOf` dans `creditTotals` (T4) et `dropPausedAgents` (T12), `HookRecency.note` teste `b.acteur === "agent"` (T13).
- `KeptTotals.agents?` / `agentsLangages?` et `DayTotals.agents` / `agentsLangages` (T4) → `TimeSummary.agents?` et `langages[*].agents?` (T5) → `CodeView.langages[*].agents` / `agentsTotal` (T15) → `.g-ca` (T16).
- `PathProbe`, `Recent`, `HookEvent` (T6) sont ceux de `CliDeps` et `fileRecents` (T9) ; `TOKEN_FILE`, `readTokenFile`, `postLocal` (T8) servent T9 et l'extension.
- `HookFileKind`, `commandLine(runtime, script, agent)`, `addOurHooks` (T10) → `planConnect(kind, files, command)` (T11) → `makeAgentsPort` (T12).
- `AgentMenuKey` (T12, `core/agents.ts`) est la même union dans `MenuKey`, `Effect.menuAction` et `AgentsPort.act`.
- `AgentsMenuDeps.onSurveillance(list)` (T12) est branché par T14 avec `watchable(list, work.data())` (T13).
- Identifiants sans accent (`humain`, `agent`, `generique`, `fichiers`, `connecter`, `deconnecter`) : garde `noFrenchLiterals` respectée ; tous les textes affichés passent par `t()`.

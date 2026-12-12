# Cerveau du Grand Sage

`runTask({command, settings, confirmer, onEvent})` choisit le mode, pilote Claude Code
(Agent SDK) avec les permissions du Sage et diffuse des événements. Il ne parle ni n'écoute :
l'application (plan 3) affiche les événements, fait parler `summary.jp` via le service voix,
et répond aux confirmations.

## Événements

| Événement | Quand | L'application… |
|---|---|---|
| `{type:"session", apiKeySource}` | début de session Claude Code (`none` = abonnement claude.ai ; `ANTHROPIC_API_KEY` = facturé à l'API) | avertir si ce n'est pas `none` |
| `{type:"mode", mode}` | mode choisi (`analyse` / `execution`) | notification viseur 解析 / 実行 |
| `{type:"tool", tool, detail}` | Claude utilise un outil | ligne dans le panneau |
| `{type:"denied", tool, detail, reason}` | action refusée par la politique | ligne barrée |
| `{type:"confirm", id, kind, tool, detail, reason}` | confirmation requise (`kind: "action" \| "continue"`) | fige le panneau, pose la question |
| `{type:"confirmed", id, ok}` | réponse reçue (ou délai dépassé → `ok:false`) | reprend |
| `{type:"done", mode, summary:{status, jp, fr, chips}, estimatedCostUsd}` | fin | annonce 成功 / 解析完了 ou Failure |
| `{type:"failed", reason}` | erreur | écran Failure + `reason` |
| `{type:"stopped"}` | arrêt demandé (`handle.stop()`) | retour en veille |

`done`, `failed` et `stopped` sont exclusifs et toujours le dernier événement ; `handle.done`
les renvoie aussi.

`estimatedCostUsd` est une estimation du SDK, pas une facture : avec l'abonnement,
les tâches consomment le quota d'utilisation, sans frais supplémentaires.

## Confirmer

`confirmer(req, signal) => Promise<boolean>` : seul `true` vaut oui. Sans réponse après
`confirmTimeoutMs` (30 s), ou si `signal` est interrompu, c'est un refus. Côté application,
ne tenir compte d'un « oui » du service voix (`heard.confirm`) que pendant une confirmation.
Si aucune confirmation n'est possible (micro coupé et panneau fermé), le confirmer
doit renvoyer `false` immédiatement (spec §5).

## Réglages (`settings.json` → `brain`)

`projectDir` (relatif à la racine du dépôt), `confirmation` (`toujours` | `risque` | `auto`),
`model` (optionnel), `maxTurns`, `confirmTimeoutMs`, `longTaskMs`, `localSimple` (l'IA locale
répond aux demandes simples, voir « Routeur »). **`localSimple` est sans effet tant que l'IA locale n'existe pas** : aujourd'hui,
chaque demande part au fournisseur choisi, quelle que soit sa valeur.

`localSimple` est activé quand `settings.json` ou la clé est absent. Toute valeur autre que `true` l'éteint (`"true"`, `1` et
`null` aussi). Un `settings.json` illisible l'éteint également, alors que les autres réglages reprennent leur valeur par
défaut : dans le doute, la demande part au fournisseur principal.

### Où les appels de Claude sont jugés

`task.ts` pose un hook `PreToolUse` : chaque appel de la session, sous-agents compris, passe par `decide` (`policy.ts`)
avant d'être lancé. Sans lui, Claude Code lance seul ce qu'il juge être une lecture dans le projet (`cat .env`, Read d'un
fichier privé), sans appeler `canUseTool`. Le hook répond « oui », « non » ou « demander » et n'attend jamais
l'utilisateur ; `canUseTool` pose alors la question, une seule fois par appel. Une erreur pendant la décision est un refus.
Le hook donne aussi le dossier où la commande tournera (`cwd`), qui suit les `cd` des commandes précédentes. À
`toujours` et `risque`, une commande qui ne fait que regarder (`ls`, `git status`) reste lancée sans question par Claude
Code, sauf si `auto` la demanderait.

`shellEnv.ts` retire les alias et les fonctions du profil de l'utilisateur (`gp` peut être `git push`) ; `PATH` ne change
pas. Les autres sessions (classement, recherche web du matin, récit, noms, apprentissage) n'ont aucun outil, ou la
recherche web seule.

### `confirmation: "risque"`

`isSafeBash` laisse passer quelques commandes de lecture et de test, chacune avec la liste des options qu'elle peut
recevoir. Une option absente de la liste demande : celles qui écrivent un fichier (`git diff --output`, `tree -o`),
lancent un programme (`rg --pre`, `go test -exec`), chargent une autre configuration ou suivent les liens, et toute
abréviation. Ce que `auto` demande, `risque` le demande aussi.

### `confirmation: "auto"` (et « oui pour tout », pour le reste de la tâche)

`decide` confie les commandes à `dangerousBash` (`autoBash.ts`). Passent sans question : les modifications dans le projet,
les commandes ordinaires, le web, `TaskStop` et un appel de sous-agent simple (l'outil `Agent` n'est proposé à Claude que
si l'utilisateur l'a activé). À `longTaskMs`, la tâche continue sans « continuer ? » ; `maxTurns` et « stop » la bornent.

Une ligne est lue de deux façons (`shellWords.ts`) :

- en commandes simples, seulement si bash et zsh la lisent à coup sûr de la même façon : mots ASCII, guillemets simples,
  `;` `&&` `||` `|`, redirections ordinaires, un heredoc littéral, et la forme habituelle d'un message de commit
  (`"$(cat <<'EOF' … )"`). Chaque commande est jugée sur son nom et ses arguments, à travers ses lanceurs (`env`, `xargs`,
  `find -exec`, `npm exec`, `docker run`, `uv run`…) ;
- morceau par morceau pour toute autre ligne (variable, substitution, parenthèses, mot-clé…), en plus d'une recherche de
  mots dans le texte, qui demande plus souvent.

| Fichier | Ce qu'il juge |
|---|---|
| `autoBash.ts` | la ligne, les lanceurs, npm, docker, find, les dossiers après un `cd` |
| `bashText.ts` | les noms dangereux, ce qui ne se défait pas (bases de données, publication), les clés, la recherche dans le texte |
| `bashCode.ts` | le code donné à python, node, sh… en ligne, par heredoc ou dans un fichier écrit ou téléchargé par la même ligne : ce qu'il détruit ou lance, et les chemins de ses textes |
| `bashGit.ts` | git : ce qui perd du travail ou lance une commande ; une sous-commande inconnue demande |
| `bashPaths.ts` | où mène un chemin, liens suivis, depuis le dossier de la commande |
| `core/sensitiveFiles.ts` | la liste unique des fichiers sensibles (`.env.example` n'en est pas un) |

Demandent toujours : la suppression, `git push` et ce que git ne sait pas défaire, les droits, l'arrêt de processus, les
disques, le code indirect ou téléchargé, un chemin hors du projet, un fichier sensible dans une commande ou à l'écriture,
une commande dont le nom est dans une variable, une ligne trop longue, un outil inconnu. Une lecture hors du projet
demande même pour un fichier ordinaire : son nom ne dit pas s'il est privé, et `auto` laisse partir des requêtes web.

Limites acceptées. Ces règles lisent le texte d'une commande, elles ne sont pas un bac à sable :

- un script du projet (`npm run x`, `./a.sh`, `python a.py`) peut tout faire ;
- `grep -r` dans le projet peut lire `.env` et `data/onboarding.json`, et l'outil Read ouvre `.env` sans question ;
- les réglages du système et les installations globales (`defaults write`, `launchctl`, `npm i -g`, `brew uninstall`…) ne
  sont pas reconnus.

Ce qu'un heredoc donne à un shell, même distant (`ssh`, `vagrant ssh`, `sftp`, `at`), est lu comme une commande ; à une commande inconnue, les mots dangereux y sont cherchés.

Les fichiers privés du Sage sont refusés à tous les niveaux quand un outil ou une commande les nomme, nomme un lien vers eux ou
utilise un motif qui les choisit (`cat data/*`), et quand une recherche Grep les ouvrirait (dossier, `glob`, `type`). Glob, qui ne
donne que des noms, n'est refusé que s'il les nomme. Une commande qui n'atteint que leur dossier (`grep -r x data`) demande. Les tâches
d'amélioration du Sage restent en `toujours`.

## Fournisseurs

`brain.provider` vaut `claude` (par défaut) ou `codex` ; `local` est réservé (« bientôt ») et n'est pas sélectionnable. Le choix se fait sur l'écran du premier lancement (affiché une fois sur les installations existantes), dans l'entrée de menu « Fournisseur », ou à la voix (« utilise Claude » / « utilise Codex »).

Claude conserve le flux existant. Codex utilise `codex exec --json` sous un profil de permissions au nom aléatoire par tâche (`sage_<16 hex>`, `codexProfile.ts`) : une couche de config du même nom serait fusionnée dans le profil et l'élargirait. Il n'y a pas de `-s` : avec Codex 0.166, `-s read-only` remplace le profil et rend tout le disque lisible.

Les commandes générées par Codex tournent dans son bac à sable macOS. Elles lisent le dossier du projet (`-C`) et ce que `:minimal` ouvre : programmes et bibliothèques système, `/Applications`, `/Library/Preferences`, `/private/etc`, `/private/var/db`. Elles ne lisent ni le dossier personnel, ni `/Users`, ni `/Volumes`, ni `/private/tmp` et `/private/var/tmp`, que `:minimal` laissait lire et écrire et qui sont maintenant mis à `"none"`. Un projet situé sous `/tmp` reste lisible, car la règle la plus précise l'emporte. Elles n'ont pas de réseau (`network={enabled=false}`).

Sont coupés : plugins, apps, serveurs MCP (un par un : `mcp_servers={}` ne les retire pas), hooks, `view_image`, navigateur, contrôle de l'ordinateur, génération d'images, sous-agents, objectifs, mémoires, recherche web et `notify`. S'y ajoutent `approval_policy="never"` et `--ignore-rules`. Le contrôle préalable lit d'abord `codex features list` et coupe aussi toute fonction hors de `FEATURE_ALLOW` (les nouveautés d'une mise à jour de Codex). Une fonction hors liste restée active, ou une fonction coupée qui n'est plus listée, arrête la tâche. `codex` est résolu par chemin absolu, à partir des seules entrées absolues du `PATH`, que `codexEnv` filtre aussi. Il est lancé dans son propre groupe de processus, dans le chemin réel du projet vérifié par le contrôle préalable (`-C` et `cwd`). Pour l'arrêter (Stop, ligne trop longue), le Sage envoie SIGINT au groupe : Codex met alors fin à ses commandes, que `unified_exec` lance chacune dans sa propre session, hors d'atteinte d'un signal de groupe. Deux secondes plus tard, il envoie SIGKILL au groupe et à chaque descendant, relevé avec `ps` avant le premier signal puis de nouveau. Ces relevés `ps` sont asynchrones : la boucle principale d'Electron n'est jamais bloquée. Après l'événement `exit` de Codex, ni son pid ni son groupe ne reçoivent plus de signal (le pid peut être réutilisé) ; seuls les descendants relevés avant le reçoivent encore. Quitter l'app (`will-quit` → `orch.dispose()` → `TaskHandle.shutdown`) tue tout de suite, de façon synchrone avant `app.exit` : contrôle préalable interrompu (raison `SHUTDOWN` : son étape est tuée et ses canaris supprimés avant le retour de `abort()`), SIGKILL au groupe et aux descendants, relevés cette fois avec un `ps` synchrone (aucun rappel ne tournerait après la sortie). Le lanceur Claude, sans `shutdown`, reçoit `stop()`. Un descendant qui se détache exprès (démon sorti de l'arbre entre deux relevés) n'est pas couvert ; il reste dans le bac à sable.

Les données privées du Sage sont cachées par chemin littéral : le dossier `data/` du Sage s'il est dans le projet, et `data/onboarding.json` avec ses variantes. Codex 0.166 écrit les globs dans le profil Seatbelt sans échapper `"`. Un chemin de projet contenant `"\*?[]{}` ou un caractère de contrôle est donc refusé (`brain.provider.codexProjectPath`).

Avant chaque tâche, `codexPreflight` lance quatre commandes locales depuis le dossier du projet. Chacune est tuée (arbre compris) après 20 s, et le contrôle se termine même si sa sortie ne se ferme jamais : les témoins sont toujours supprimés.

1. `codex mcp list --json`
2. une sonde `codex sandbox` avec des paires `r`/`l`/`w`/`h` :
   - `.` doit être listable ;
   - doivent être illisibles : des témoins vides dans le dossier personnel, `/private/tmp`, `/private/var/tmp`, `$TMPDIR` et `getconf DARWIN_USER_CACHE_DIR`, ainsi que les chemins cachés ;
   - le dossier personnel ne doit pas être listable ;
   - aucune création dans ces dossiers ni dans le projet ;
   - le réseau doit être coupé.
3. `codex features list` (liste blanche)
4. de nouveau `codex mcp list`

Les étapes 3 et 4 tournent juste avant `codex exec` : la fenêtre restante est de quelques millisecondes. Un projet qui contient le dossier personnel, un dossier temporaire ou le cache est refusé (`brain.provider.codexProjectPath`). Tous ces chemins sont les chemins réels canoniques (`realpathSync.native` : liens et casse résolus, `/users/x` → `/Users/x`), un seul témoin par dossier réel (`TMPDIR=/tmp` est `/private/tmp`), et chaque étape tourne dans le chemin réel du projet.

Au moindre doute, Codex n'est pas lancé (`brain.provider.codexUnsafe`, ou `codexMissing` si `codex` est introuvable). Le Sage n'utilise pas de `sandbox-exec` externe : macOS refuse un second bac à sable dans le premier.

Les fichiers du projet que Codex lit et la demande sont envoyés à OpenAI. Seules les données privées du Sage sont cachées : les secrets du projet ne le sont pas, et `protectedRoots` ne s'applique pas à Codex. Codex lit lui-même `~/.codex` (session, réglages, `AGENTS.md` global, compétences) et envoie les consignes `AGENTS.md` à OpenAI. Les couches de config (utilisateur, ou projet de confiance) peuvent encore changer le fournisseur ou l'URL (`model_provider`, `model_providers`), activer la télémétrie (`otel`) ou désigner un `model_instructions_file` lu par Codex hors du bac à sable. Ces réglages ne sont pas figés, pour ne pas casser les installations qui utilisent un autre fournisseur. Codex est lancé avec un environnement en liste blanche (`codexEnv` : PATH, HOME, USER, LOGNAME, SHELL, LANG, LC_*, TERM, TMPDIR, CODEX_HOME) : aucune clé d'API, aucun jeton ni identifiant du Sage ne lui est transmis ; il retrouve la session ChatGPT de `codex login` dans `$CODEX_HOME` (par défaut `~/.codex`). Un proxy défini par variable d'environnement n'est donc pas transmis. Il ne fait que de l'analyse ; les tâches d'amélioration du Sage (workdir) restent confiées à Claude. Le mode apprentissage n'enregistre pas de notions pour ses réponses, ses tâches n'ont pas de délai maximal (seul « Stop » les arrête) et ses sessions ne sont pas reprises. Si Codex est absent ou déconnecté, la tâche échoue avec une proposition de repasser à Claude.

## Routeur

Le routeur dit si une demande est assez simple pour l'IA locale ou si elle part au fournisseur principal (Claude ou
Codex). **L'application installée ne route rien pour l'instant** : elle n'a ni modèle d'embeddings ni IA locale
(étape 3), `main.ts` ne branche pas `BrainPort.route`, et chaque demande part comme avant. Le routeur n'écrit aucun journal.

Cinq intentions sont simples (proposition à confirmer par le propriétaire) : `heure` (heure et date d'ici), `meteo`,
`wifi`, `fichiers` (compter ou lister) et `terminal` (état en lecture seule : branche, derniers commits, taille,
version d'un outil, place sur le disque).

### Les contrôles, dans l'ordre (`router.ts`)

Au premier échec, la demande part au fournisseur principal.

1. **Longueur** : 160 caractères au plus.
2. **Garde** (`routeGuard.ts`) : une liste de mots et de formes qui annoncent un changement, du code, un problème, du
   design ou un raisonnement. Le texte brut ne peut contenir que des lettres, des chiffres, des espaces et `. , ? ! … ' -`.
3. **Phrases connues** (`routeForms.ts`) : la phrase entière doit être une des formes écrites à l'avance, en français ou
   en anglais. Seules des formules de politesse peuvent s'ajouter au début et à la fin.
4. **Modèle** (`Embedder`) : la phrase est comparée aux exemples (`routeExamples.ts`). Il faut un score au-dessus du seuil
   et une marge sur toutes les autres classes.

La garantie « aucune demande de code ou de modification jugée simple » repose sur les contrôles 2 et 3, pas sur le
modèle : il ne peut que refuser une phrase déjà acceptée. Le test bloquant le vérifie avec des embedders qui donnent
toujours raison à une intention simple. La garde arrête seule tout le jeu d'acceptation, les phrases connues aussi.

Une décision prend au plus 200 ms, dont 160 ms pour le modèle ; une réponse en retard est ignorée. L'orchestrateur ajoute
un filet : sans réponse après 1 s (`ROUTE_WAIT_MS`), la demande part au fournisseur principal. Un modèle qui bloque le
fil d'exécution ne peut pas être interrompu : l'étape 3 doit le lancer ailleurs que dans le fil principal.

### Limites

- Les phrases sont une liste fermée. Une tournure absente, même banale, part au fournisseur principal. Sur 60 demandes
  ordinaires écrites à l'aveugle par un relecteur, 38 étaient acceptées (63 %) ; des formes ont été ajoutées depuis.
- Les dossiers qu'on peut nommer sont une liste de noms courants dans un projet (`src`, `docs`, `tests`…). Les outils :
  `node`, `git`, `python`, `cargo`, `uv`, `go`. Le seul mot qu'on peut chercher : « todo ».
- Les villes sont une liste connue. Celles qui portent aussi le nom d'un logiciel (Phoenix, Monaco, Jakarta…) demandent
  une question complète : « quel temps fait-il à Monaco », pas « météo à Monaco ».
- Vont toujours au fournisseur principal : deux demandes enchaînées, un émoji ou un nom de fichier, une demande qui suit
  une conversation (15 minutes, ou 30 avec la compétence « Maître du dialogue »), une suggestion acceptée, une routine.
- Le Sage répond déjà lui-même à « quelle heure est-il » et à quelques phrases voisines : elles n'atteignent pas le
  routeur, pas plus que les raccourcis, les mots de mode, les rituels et les phrases d'apprentissage.
- La phrase courte d'une compétence émergente est remplacée par sa demande habituelle, et c'est cette demande que le routeur lit.
- En mode « IA locale seule », avec `localSimple` éteint ou sans IA locale prête, le routeur n'est pas consulté (`routeGate.ts`).
  Ces conditions sont relues après sa décision : si l'une a changé entre-temps, la demande part au fournisseur principal.

### Modifier et vérifier

Pour apprendre une tournure, ajouter une phrase à `routeForms.ts` et une demande à `tests/routerAccepted.ts`. En cas de
doute, ne pas l'ajouter. Quand un exemple contredit le jeu d'acceptation (`tests/routerAcceptance.ts`) ou une attaque
(`tests/routerAttacks.ts`), l'exemple perd.

    cd app
    npx vitest run brain/tests/routerAcceptance.test.ts    # test bloquant
    npm run build && RUN_E2E=1 npx vitest run e2e/routeur.test.ts   # de bout en bout, fenêtres cachées

`SAGE_ROUTER_FAKE=1` branche le vrai routeur devant le faux cerveau, avec un embedder de test (`hashEmbedder.ts`) qui
compare l'orthographe et non le sens. La variable n'a d'effet qu'avec `SAGE_FAKE=1` et dans une application non empaquetée.

## Lancer

    cd app
    npx vitest run                               # tests rapides (faux SDK)
    RUN_CLAUDE=1 npx vitest run brain/tests/real.test.ts   # vrai Claude Code (quota de l'abonnement)
    npm run brain -- "analyse ce projet"         # essai manuel

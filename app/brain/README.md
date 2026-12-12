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
`model` (optionnel), `maxTurns`, `confirmTimeoutMs`, `longTaskMs`.

### `confirmation: "risque"`

`isSafeBash` (`policy.ts`) laisse passer quelques commandes de lecture et de test, chacune avec la liste des options qu'elle
peut recevoir. Une option absente de la liste demande : celles qui écrivent un fichier (`git diff --output`, `tree -o`),
lancent un programme (`rg --pre`, `go test -exec`), chargent une autre configuration ou suivent les liens, et toute
abréviation.

### `confirmation: "auto"` (et « oui pour tout », pour le reste de la tâche)

`policy.ts` (`decide`) confie les commandes à `autoBash.ts` (`dangerousBash`). Passent sans question : les modifications
dans le projet, les commandes ordinaires, le web, `TaskStop` et un appel de sous-agent simple (l'outil `Agent` n'est
proposé à Claude que si l'utilisateur l'a activé). À `longTaskMs`, la tâche continue sans « continuer ? » ; `maxTurns` et
« stop » la bornent.

Une ligne de commande est lue de deux façons :

- `shellWords.ts` la découpe en commandes simples, seulement si bash et zsh la lisent à coup sûr de la même façon (mots
  ASCII, guillemets simples, `;` `&&` `||` `|`, redirections ordinaires). Chaque commande est alors jugée sur son nom et
  ses arguments, à travers ses lanceurs (`env`, `xargs`, `find -exec`, `npm exec`, `docker run`…). Un mot comme « rm » dans
  un message de commit, un nom de fichier ou un motif de recherche ne demande plus.
- Toute autre ligne (variable, substitution, heredoc, accolades, parenthèses, mot-clé, caractère non ASCII hors
  guillemets…) garde la recherche de mots dans le texte, qui demande plus souvent.

Demandent toujours :

- `rm`, `rmdir`, `unlink`, `find -delete`, `git push` et ce que git ne sait pas défaire, `chmod`, `chown`, `sudo`, `kill`,
  les outils de disque, `eval`, `exec`, `trap`, `osascript`, `sh -c`, un interpréteur qui lit un tube, du code en ligne
  (`node -e`, `python -c`) qui supprime ou lance quelque chose, et tout `perl -e` ou `ruby -e` ;
- un chemin hors du projet, même collé à un autre caractère (`@/etc/passwd`, `-o/x`), le dossier personnel sous toutes ses
  écritures, `cd` seul ou `cd -`, `..`, un lien qui sort du projet. Un chemin absolu ne passe que s'il est écrit
  simplement et reste dans le projet une fois les liens résolus ;
- un fichier sensible (`SENSITIVE` de `projectPaths.ts`) dans une commande, et un glob ou un dossier qui atteint les
  fichiers privés du Sage ;
- les écritures et les lectures hors du projet, et l'écriture d'un fichier sensible par un outil de fichiers ;
- un outil inconnu, ou un sous-agent avec un autre paramètre (isolation, mode…).

Une lecture hors du projet demande même pour un fichier ordinaire : son nom ne dit pas s'il est privé, et `auto` laisse
partir des requêtes web sans question. Les fichiers privés du Sage, quand ils sont nommés, sont refusés à tous les
niveaux. Ces règles lisent le texte de la commande : elles ne sont pas un bac à sable. Les tâches d'amélioration du Sage
restent en `toujours`.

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

## Lancer

    cd app
    npx vitest run                               # tests rapides (faux SDK)
    RUN_CLAUDE=1 npx vitest run brain/tests/real.test.ts   # vrai Claude Code (quota de l'abonnement)
    npm run brain -- "analyse ce projet"         # essai manuel

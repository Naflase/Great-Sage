# Connecter un agent IA au Grand Sage

Le Sage compte le temps de code à partir de battements. Les agents IA envoient les leurs par `grand-sage-beat`, une commande livrée dans l’application.

## Claude Code et Codex

Menu en anneau → « Agents » → « Claude Code » ou « Codex ». Le Sage montre le diff exact de `~/.claude/settings.json` ou `~/.codex/hooks.json`, conserve si possible une copie originale dans `~/Library/Application Support/Grand Sage/agents-backups/{claude,codex}.grand-sage-backup` (dossier 0700, fichiers 0600), puis écrit atomiquement. Les hooks de Codex sont dans `~/.codex/hooks.json`. La confirmation ne dit « Une copie est gardée » que si cette connexion en fait vraiment une. Aucune copie n’est faite quand le fichier contient déjà les hooks du Sage (ce ne serait pas votre original), quand le dossier de support est modifiable par d’autres, ou quand une sauvegarde que le Sage n’a pas enregistrée existe déjà. Une sauvegarde existante n’est remplacée que si c’est une copie enregistrée par le Sage lui-même et qu’elle est intacte ; la nouvelle copie n’est mise en place qu’une fois l’écriture certaine, si bien qu’une connexion interrompue ne supprime jamais une sauvegarde plus ancienne. Les nouvelles sessions Claude Code utilisent le hook ; Codex peut vous demander de l’approuver au premier usage.

Quand les entrées du Sage pointent vers un autre chemin d’application (l’application a été déplacée, ou une autre copie les a écrites), l’agent affiche « à rafraîchir » : le choisir les réécrit pour cette application au lieu de déconnecter.

## Tout autre agent

Après chaque fichier modifié, l’agent exécute :

```sh
echo '{"cwd": "/Users/you/project", "file_path": "src/app.ts"}' | \
  ELECTRON_RUN_AS_NODE=1 "/Applications/Grand Sage.app/Contents/MacOS/Grand Sage" \
  "/Applications/Grand Sage.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs" --agent my-agent
```

`--agent` : commence par une lettre minuscule, puis lettres minuscules, chiffres et `-`, de 1 à 20 caractères ; pas `vscode`, `cursor`, `vscodium` ni `fichiers`. `file_path` : absolu ou relatif à `cwd`. Le projet est le dossier le plus proche contenant `.git` : jamais votre dossier personnel, un dossier au-dessus, `/`, ni un dossier sous `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config`, `~/Library`, `~/.claude` ou `~/.codex` (la même règle pour les hooks et la surveillance). Les liens sont d’abord résolus, y compris celui du fichier lui-même : un lien vers un fichier hors de son projet, ou dans un dossier protégé, n’envoie rien. Un fichier ignoré par les règles git du projet (`git check-ignore`) n’envoie rien ; quand git ne peut pas répondre (pas un dépôt, git absent, plus de 800 ms ou au-delà des 2 secondes de la commande), rien n’est envoyé non plus. git est lancé sans shell, sans les variables `GIT_*` héritées, avec `core.fsmonitor` et les hooks désactivés : la configuration d’un dépôt ne peut pas lui faire lancer un programme. Sur un Mac sans les outils en ligne de commande, macOS peut proposer de les installer : sans git, aucun battement d’agent n’est enregistré (git est sondé une fois par commande, et au plus toutes les 10 minutes par l’application).

## API locale

`POST http://127.0.0.1:<port>/battement`, en-têtes `Host: 127.0.0.1:<port>`, `Authorization: Bearer <jeton>`, `Content-Type: application/json` ; ni `Origin` ni `Sec-Fetch-Site`. `port` et `jeton` sont dans `~/Library/Application Support/Grand Sage/battements.json` (mode 0600 ; port 0 signifie que le Sage est éteint). Corps : `{"battements": [ … ]}`, 1 à 50 battements, 64 Kio au plus, 1 200 battements par minute.

| Champ | Type | Règle |
|---|---|---|
| `time` | entier | millisecondes depuis 1970, strictement dans les 14 derniers jours, au plus 2 minutes dans le futur |
| `project` | chaîne | dossier absolu, sans segment protégé ou ressemblant à un secret |
| `file` | chaîne | relatif à `project`, sans `..`, pas un fichier protégé |
| `language` | chaîne | identifiant de langage (`typescript`, `python`…), normalisé en minuscules ; `[a-z0-9][a-z0-9+#._-]{0,31}` |
| `branch` | chaîne ou null | branche git valide ; les valeurs invalides ou sensibles deviennent null |
| `isWrite` | booléen | écriture (true) ou consultation (false) |
| `editor` | chaîne | outil, par exemple `my-agent` ; `[a-z][a-z0-9-]{0,19}` ; un agent ne peut pas utiliser les noms réservés ci-dessus |
| `acteur` | facultatif | `"agent"` pour un agent IA ; absent ou `"humain"` pour une personne |

```sh
F="$HOME/Library/Application Support/Grand Sage/battements.json"
PORT=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["port"])' "$F")
JETON=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["jeton"])' "$F")
curl -s "http://127.0.0.1:$PORT/battement" -H "Authorization: Bearer $JETON" -H "Content-Type: application/json" \
  -d "{\"battements\":[{\"time\":$(date +%s)000,\"project\":\"$PWD\",\"file\":\"src/app.ts\",\"language\":\"typescript\",\"branch\":null,\"isWrite\":true,\"editor\":\"my-agent\",\"acteur\":\"agent\"}]}"
```

Réponse : `{"recus": n, "refuses": m}` (battements validés, battements rejetés). Un lot entièrement rejeté consomme tout de même une unité de la limite par minute. Tout champ supplémentaire est refusé. Aucun élément d’un battement n’est envoyé hors de votre Mac.

## Consentement, pause et déconnexion

Le consentement est donné par agent, pour tous ses projets ; le consentement par projet de l’extension VS Code n’est pas visible par l’application. Le menu en anneau permet de mettre les agents en pause (`app.agents.pause`) : les battements d’agents entrants et ceux de surveillance sont rejetés, mais les hooks restent installés. Pendant la pause, la commande lit elle-même ce réglage dans le `settings.json` de l’application et s’arrête avant d’envoyer ou d’enregistrer quoi que ce soit (`agents-recents.json` compris). La surveillance de fichiers est désactivée par défaut (`app.agents.surveillance` est vide) ; activez-la séparément pour chaque projet déjà connu des battements.

« Déconnecter » retire uniquement les entrées marquées du Sage (`--marque grand-sage`). L’original n’est restauré que si le fichier actuel correspond à l’empreinte du Sage et si la sauvegarde créée par cette connexion est encore valide ; si le fichier n’existait pas auparavant, il peut être supprimé. Une sauvegarde restaurée est supprimée ; sinon elle reste pour un nettoyage manuel (une connexion ultérieure peut la remplacer, voir plus haut). « Déconnecter » révoque aussi la réception : une session ouverte avant continue d’appeler l’ancien hook, mais la commande vérifie le fichier de configuration de l’agent et n’envoie plus rien (son `Stop` compris) une fois les hooks du Sage retirés, et l’application rejette les battements de Claude Code ou Codex environ 3 secondes après que leurs hooks ont quitté ce fichier. Les autres agents branchés à la main ne sont pas concernés. Les autres hooks et les modifications ultérieures de l’utilisateur sont préservés. Un fichier modifié depuis l’affichage du diff est refusé. Les fichiers liés, JSON invalides et chemins d’application dangereux ou non ASCII sont refusés sans écriture ; le menu propose des entrées à coller manuellement.

## Ce que la commande observe

`grand-sage-beat.cjs` analyse le JSON du hook pour l’événement, l’outil, les chemins, le projet et l’identifiant de session facultatif. Claude Code utilise `PostToolUse` avec `Edit|Write|MultiEdit|NotebookEdit` et `Stop` ; Codex utilise `PostToolUse` avec `apply_patch` et `Stop`, dans `hooks.json`, pas `config.toml`. Pour Codex, le texte du patch reçu est parcouru pour les lignes de chemins ajoutés, modifiés et destinations de déplacement (10 fichiers au plus) ; aucun fichier source n’est ouvert et ni les prompts ni les sorties d’outil ne sont consultés. Le contenu du patch n’est ni conservé ni envoyé. Seuls les battements vont vers l’API locale, une requête au plus par invocation. L’identifiant de session est haché pour `agents-recents.json`, qui conserve le dernier projet, chemin relatif, langage et horodatage afin de fermer un tour sur `Stop` moins de 15 minutes plus tard.

La commande accepte 1 Mio de stdin au plus, dispose d’un minuteur de sortie de 2 secondes, échoue silencieusement avec le code 0, ne produit rien sur stdout ni stderr et ne journalise rien. Les appels synchrones au système de fichiers peuvent dépasser ce minuteur ; les hooks installés ont aussi un délai de 5 secondes. Le jeton est lu uniquement depuis un fichier ordinaire privé vérifié avec `lstat`, jamais volontairement à travers un lien symbolique.

La surveillance voit les noms, jamais le contenu ; elle filtre `.git`, `node_modules`, les dossiers de build, les chemins protégés, secrets ou ressemblant à des ordres, puis demande à git si le fichier est ignoré (4 vérifications à la fois au plus ; un fichier que git ne peut pas valider ne donne aucun battement). Ses battements nomment le projet par son dossier réel, la même chaîne que les hooks. Elle permet un battement par fichier par 10 secondes et 30 par minute et par projet. Un hook dans le même projet datant de moins de 60 secondes attribue le changement à cet agent, sinon à vous (`editor: "fichiers"`) ; les battements de surveillance ne prolongent pas cette fenêtre.

Le temps est compté une seule fois tous acteurs confondus : seuls les écarts strictement inférieurs à 15 minutes sont crédités, au battement qui ouvre l’intervalle. Les tâches SDK du Sage utilisent `settingSources: []` ; ces hooks utilisateur ne s’y appliquent pas.

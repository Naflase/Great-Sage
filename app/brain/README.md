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

`projectDir` (relatif à la racine du dépôt), `confirmation` (`toujours` | `risque`),
`model` (optionnel), `maxTurns`, `confirmTimeoutMs`, `longTaskMs`.

## Fournisseurs

`brain.provider` vaut `claude` (par défaut) ou `codex` ; `local` est réservé (« bientôt ») et n'est pas sélectionnable. Le choix se fait sur l'écran du premier lancement (affiché une fois sur les installations existantes), dans l'entrée de menu « Fournisseur », ou à la voix (« utilise Claude » / « utilise Codex »).

Claude conserve le flux existant. Codex utilise `codex exec --json` en lecture seule et ne modifie aucun fichier. Cette lecture seule bloque les écritures, pas les lectures : Codex peut lire tout fichier accessible au compte utilisateur, même en dehors du dossier du projet. Codex 0.166 a pu lire `/etc/hosts` en étant lancé avec un autre dossier courant. Les fichiers lus et la demande sont envoyés à OpenAI. Les protections `privateFiles` et `protectedRoots` du Sage ne s'appliquent pas à Codex. Codex est lancé avec un environnement en liste blanche (`codexEnv` : PATH, HOME, USER, LOGNAME, SHELL, LANG, LC_*, TERM, TMPDIR, CODEX_HOME) : aucune clé d'API, aucun jeton ni identifiant du Sage ne lui est transmis ; il retrouve la session ChatGPT de `codex login` dans `$CODEX_HOME` (par défaut `~/.codex`). Un proxy défini par variable d'environnement n'est donc pas transmis. Il ne fait que de l'analyse ; les tâches d'amélioration du Sage (workdir) restent confiées à Claude. Le mode apprentissage n'enregistre pas de notions pour ses réponses, ses tâches n'ont pas de délai maximal (seul « Stop » les arrête) et ses sessions ne sont pas reprises. Si Codex est absent ou déconnecté, la tâche échoue avec une proposition de repasser à Claude.

## Lancer

    cd app
    npx vitest run                               # tests rapides (faux SDK)
    RUN_CLAUDE=1 npx vitest run brain/tests/real.test.ts   # vrai Claude Code (quota de l'abonnement)
    npm run brain -- "analyse ce projet"         # essai manuel

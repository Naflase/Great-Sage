# Battements d'agents IA : conception

Statut : validée par l'utilisateur (2026-10-12), en attente de relecture de ce document avant le plan.

## 1. Objet

Aujourd'hui seuls les battements de l'extension VS Code créditent le temps de code (langages, frameworks, projets), qui alimente les compétences de langage et la fenêtre Croissance. Un agent IA qui travaille sur le code (Claude Code, Codex CLI, autres) ne laisse aucune trace : son travail ne compte pas.

But : faire compter ce travail, avec son origine, sans surveiller davantage que nécessaire et sans jamais lire de contenu.

Décisions de l'utilisateur :
- détection : **hooks des agents** (voie principale) **et** surveillance des fichiers (repli) ;
- comptage : **même compteur**, **origine distincte** (humain / agent) conservée ;
- agents pris en charge : **Claude Code, Codex CLI** et un **point d'entrée générique** ;
- la surveillance des fichiers est **désactivée par défaut** et s'active par projet ;
- les agents distants (cloud) sont **hors périmètre**.

## 2. Non-objectifs

- Aucune compétence nouvelle liée aux agents dans ce lot (la donnée est préparée pour plus tard).
- Aucun envoi hors de la machine ; aucun contenu de fichier, de prompt ou de sortie d'outil.
- Pas de support des agents distants ni de télémétrie.

## 3. Modèle de données

Battement (`app/core/beats.ts`, `Beat`) : ajouter `acteur: "humain" | "agent"` ; `editor` reste l'outil (`vscode`, `claude-code`, `codex`, `generique`…), déjà validé par `EDITOR`.

Compatibilité :
- `BEAT_KEYS` est vérifié par `exactly`. Les champs acceptés deviennent les sept actuels, `acteur` optionnel : un corps avec ou sans `acteur` est valide, tout autre champ est refusé comme aujourd'hui.
- Un battement sans `acteur` (extension actuelle, `travail.json` existant) vaut `humain`. Aucune migration destructive : la lecture normalise.
- Version du protocole du corps `POST /battement` inchangée ; pas de nouvelle route.

Totaux journaliers (`workTime.ts`, `DayTotals`) : ajouter `agents: Record<outil, secondes>` (secondes attribuées à chaque agent), le total et les langages/projets/frameworks continuent de compter la **durée murale** une seule fois.

## 4. Crédit du temps

- Règle actuelle conservée : un écart `< GAP_MS` (15 min) entre deux battements est crédité au premier.
- Pas de double comptage : sur un même intervalle, la durée est créditée une fois au total, que les battements soient humains, agents ou mêlés.
- Attribution : si l'intervalle est ouvert par un battement agent, ses secondes vont aussi à `agents[outil]` ; sinon à l'humain (non listé). Deux agents simultanés : l'intervalle va à celui du battement qui l'ouvre.
- Un battement de repli (surveillance de fichiers) est attribué à l'agent si un battement de hook du même projet date de moins de 60 s, sinon à l'humain.

## 5. Détection

### 5.1 Hooks

Commande `grand-sage-beat` (script Node livré avec l'application, sans dépendance) :
- entrée : la charge utile JSON du hook sur stdin et le nom de l'agent en argument ;
- sortie : un seul `POST /battement` vers `127.0.0.1` avec le jeton lu dans `battements.json` (mode 0600) ;
- elle n'extrait que : nom de l'outil, chemin relatif du fichier touché, racine du projet ; **tout le reste de la charge est ignoré** (prompts, contenus, sorties) ;
- délai court, échec silencieux (un hook ne doit jamais bloquer ni faire échouer l'agent), aucune écriture sur stdout.

Configuration des agents, proposée et jamais silencieuse (entrée de menu « Connecter un agent ») :
- Claude Code : hooks `PostToolUse` (Edit, Write, MultiEdit, NotebookEdit) et `Stop` dans `~/.claude/settings.json` ;
- Codex CLI : hooks `PostToolUse` (`apply_patch`) et `Stop` dans `~/.codex/hooks.json` (amendé par le plan, Q6 : Codex installé lit `hooks.json`, et `notify` de `config.toml` est déjà pris).

Procédure : montrer le diff exact, sauvegarder le fichier, écrire de façon atomique, marquer nos entrées pour pouvoir les retirer ; « Déconnecter » retire uniquement nos entrées et restaure si le fichier n'a pas changé depuis.

Amendements (plan 15 et revues finales) :
- Sauvegardes dans `<support>/agents-backups/{claude,codex}.grand-sage-backup` (`<support>` = `~/Library/Application Support/Grand Sage`, dossier 0700, fichiers 0600), jamais à côté du dotfile. Aucune copie quand le fichier contient déjà nos hooks, quand le dossier de support est modifiable par d'autres, ou quand une copie non enregistrée par le Sage existe ; une copie existante n'est remplacée que si le Sage l'a enregistrée et qu'elle est intacte. La nouvelle copie est écrite dans un fichier temporaire et mise en place seulement à l'étape de validation (après la dernière vérification d'empreinte) ; un abandon ne retire que ce que l'opération a créé et remet l'ancienne copie.
- Consentement par agent (« Connecter » / « Déconnecter »), pour tous ses projets (plan Q4). « Déconnecter » révoque aussi la réception : la commande vérifie que nos hooks sont encore dans la configuration réelle de l'agent avant d'envoyer (y compris le `Stop` tiré de `agents-recents.json`), et l'application rejette les battements `claude-code`/`codex` d'un agent dont les hooks ne sont plus là (état lu dans les fichiers, cache de 3 s). Nos entrées vers un autre chemin d'application : état « à rafraîchir », « Connecter » les réécrit.
- Pause des agents (`app.agents.pause`) : l'application rejette leurs battements ; la commande lit aussi ce réglage dans `settings.json` et n'envoie ni n'enregistre rien.
- Fichiers ignorés par git : `git -c core.fsmonitor=false -c core.hooksPath=/dev/null check-ignore -q -- <rel>` dans le projet, sans shell, sans variables `GIT_*` héritées (`GIT_OPTIONAL_LOCKS=0`), min(800 ms, temps restant avant l'échéance de 2 s comptée depuis le démarrage du processus), rien sous 100 ms ; git sondé une fois (`--version`) ; code 0 = ignoré (rien), 1 = gardé, tout autre résultat = rien (fail-closed). Dans la commande (synchrone, après tous les filtres) et dans la surveillance (asynchrone, après les filtres et le quota, 4 vérifications à la fois au plus).
- Racines protégées : une seule règle (`core/protectedRoots.ts`) pour la commande et la surveillance, sur le chemin canonique (realpath natif), insensible à la casse et à la forme Unicode : jamais `/`, le dossier personnel ni un de ses parents, ni un dossier sous `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config`, `~/Library`, `~/.claude`, `~/.codex`, ni une racine que `safeProject` refuse (segments `SENSITIVE_DIR`, comme pour l'extension VS Code ; les fichiers gardent le `SENSITIVE_PATH` complet). Les liens sont résolus, y compris celui du fichier lui-même, et la cible doit rester dans le projet. Le projet est nommé par son chemin canonique partout (hooks et surveillance).

### 5.2 Point d'entrée générique

La même commande avec `--agent <nom>` plus la documentation de l'API locale (`docs/agents.md`) : champs, jeton, exemple `curl`. Aucun connecteur spécifique.

### 5.3 Surveillance des fichiers (repli, désactivée par défaut)

- Activée explicitement par projet (réglage et commande vocale/menu), sur les projets déjà autorisés pour les battements seulement.
- Événements du système de fichiers (FSEvents), debounce, ignore `.git`, `node_modules`, chemins secrets et d'ordre de `beatRules.ts`, limitation de débit.
- Ne lit jamais le contenu, ne sait pas qui écrit : voir §4 pour l'attribution.

## 6. Vie privée et sécurité

- Consentement par projet (existant) et par agent (nouveau), retirable à tout moment (« Déconnecter » révoque aussi la réception, §5.1) ; interrupteur global « pause d'observation » respecté ; « Pause des agents » respectée par l'application et par la commande.
- Fichiers ignorés par git exclus des battements (hooks et surveillance), fail-closed ; racines protégées communes (§5.1).
- Sauvegardes des fichiers de hooks dans `<support>/agents-backups` (§5.1), jamais écrasées par une connexion interrompue.
- Jeton obligatoire, port 127.0.0.1, limites de débit et de taille existantes, validation champ par champ (`validateBeat`).
- La commande ne lit pas le jeton hors de son emplacement, ne suit pas de lien symbolique (même règle `lstat` que le serveur) et ne journalise rien.
- `docs/PRIVACY.md` et `docs/PRIVACY.fr.md` : inventaire (hooks, `acteur`, surveillance de fichiers), droits (désactiver par agent / par projet, déconnecter les hooks), limites connues (un hook peut être retiré à la main ; la surveillance ne distingue pas l'auteur ; la durée d'un agent est une approximation du temps de travail).
- Revue de sécurité opus obligatoire sur la commande, l'installateur de hooks et le serveur.

## 7. Interface

- Menu : « Connecter un agent » (Claude Code, Codex, générique : afficher la commande) et « Déconnecter », avec état courant.
- Croissance, onglet Code : par langage, ligne « dont agents » avec le détail par outil.
- Textes en français et en anglais (dictionnaires), aucune animation nouvelle.

## 8. Découpage

| Lot | Contenu | Modèle |
|---|---|---|
| A | schéma `acteur`, validation, compatibilité, normalisation des anciens battements | sonnet |
| B | crédit du temps, totaux `agents`, pas de double comptage | opus (comptage) |
| C | commande `grand-sage-beat`, installateur/désinstallateur de hooks Claude Code et Codex, menu | opus (sécurité) + Codex pour tests |
| D | surveillance des fichiers, réglage par projet, attribution de repli | sonnet + revue opus |
| E | affichage Croissance, docs (PRIVACY, agents.md, README), e2e masqués | sonnet |

Chaque lot : tests d'abord, suite complète, e2e masqués uniquement, revue finale opus avant fusion.

## 9. Questions ouvertes (non bloquantes)

- Format exact des hooks Codex selon la version installée (`codex --version`) : à lire dans la documentation locale au lot C.
- Autres agents (Cursor, Aider, Gemini CLI) : documentés via le point d'entrée générique, connecteurs dédiés plus tard.

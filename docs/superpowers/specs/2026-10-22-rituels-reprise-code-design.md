# Rituels et reprise du code

Date : 2026-10-22 · Statut : décrit avec l'utilisateur, relu (Codex), en attente de validation.
Projet 2 sur 5 de la série « avant publication » (1 base commune, fait ; **2 rituels et reprise du code** ; 3 mode apprendre complet ; 4 coach LoL ; 5 lots B/C/D puis cadres par compétence).
S'appuie sur le projet 1 : `docs/superpowers/specs/2026-10-20-base-contexte-muet-design.md` (moments `ouverture`/`retour`, catégorie d'activité, mode muet, règles de silence pendant une vidéo).

## 1. Intention

L'utilisateur veut un Grand Sage qui **l'accueille et l'aide à reprendre** :
- le matin, un bonjour **généré selon l'utilisateur et ses habitudes**, pas une phrase toute faite, avec la météo et des informations si ses habitudes le justifient ;
- au retour de veille, un « rebonjour, tu veux faire quoi maintenant ? » ou une proposition tirée de ses habitudes ;
- à l'ouverture de VS Code, soit « Tu veux commencer quel projet ? », soit, si un projet est ouvert, où il en était et la tâche à faire ensuite ;
- une liste de tâches par projet que le Sage **raye tout seul**, et que l'utilisateur peut corriger.

Tout suit les habitudes de l'utilisateur : ce qu'il n'aime pas (chez lui : le soir) n'arrive pas.

## 2. Objectifs

1. Contenu des moments `ouverture` et `retour` posés au projet 1.
2. Reprise du code à l'ouverture de VS Code (choix de projet ou « où tu en étais » + tâche suivante).
3. Liste de tâches par projet : sources, ajout à la voix, rayure automatique, correction par l'utilisateur.
4. Effets réels des compétences Aurore, Maître de la nuit, Aube et crépuscule, Lignes de force.
5. Le Sage apprend les habitudes de rituel en **posant des questions** de temps en temps.

## 3. Non-objectifs

- **Archiviste** et **Roi des archives** restent **sans effet** (décision utilisateur : pas de récit de la semaine ni de bilan du mois). Seule leur description change, pour ne plus promettre un récit *(choix de conception)*.
- Animations et indices du mode apprendre (projet 3), tout ce qui concerne LoL (projet 4).
- Synchronisation avec un gestionnaire de tâches externe (GitHub Issues, Notion…).

## 4. Anti-objectifs (échec même si « ça marche »)

- Le Sage parle pendant une vidéo, ou parle au lieu d'écrire en mode muet (règles du projet 1).
- Le bonjour devient du bruit : répété plusieurs fois par jour, long, ou identique chaque matin.
- Un rituel que l'utilisateur n'aime pas arrive quand même (ex. bilan du soir chez quelqu'un qui ne travaille pas le soir).
- Une tâche est rayée à tort sans moyen simple de la remettre.
- La position du Mac, le contenu du code ou le nom des fichiers part sur le réseau pour la météo ou les informations.
- Le Sage pose des questions d'habitude en rafale.

## 5. Comportement décidé

### 5.1 Ouverture (bonjour) — décision utilisateur, détails = choix de conception
- Un seul bonjour par jour, au premier moment `ouverture` ou `retour` de la journée (journée = à partir de 5 h).
- **Sans compétence** : bonjour très court (une phrase).
- **Aurore** : bonjour personnalisé, 2 à 3 phrases, généré par Claude à partir de : ce qui a été fait la veille, les tâches en attente sur les projets habituels, le rythme habituel, et, **si l'utilisateur l'a demandé**, la météo et des informations (sujets choisis par lui).
- **Aube et crépuscule** : le matin devient un vrai résumé (hier + tâches par projet) ; ajoute le bilan du soir (§5.4).
- Jamais deux fois le même texte d'un jour à l'autre (Claude reçoit les derniers bonjours pour varier).

### 5.2 Retour de veille — décision utilisateur
- Si le bonjour du jour a déjà eu lieu : « rebonjour » court, puis soit « tu veux faire quoi maintenant ? », soit une proposition tirée des habitudes (ex. le projet sur lequel il travaille souvent à cette heure).
- *(Choix de conception)* au plus un « rebonjour » par tranche de 2 h ; une sortie de veille de moins de 15 min ne déclenche rien.

### 5.3 Réseau : météo et informations — décision utilisateur, détails = choix de conception
- Le Sage peut aller en ligne pour la météo et des informations. Claude fait la recherche lui-même (outils de recherche web déjà gérés par `brain/policy.ts`), sans nouveau service.
- Ce qu'il cherche dépend des habitudes : rien par défaut ; il **propose** (« Tu veux la météo le matin ? », « Tu veux les actus tech ? ») et retient la réponse.
- **Météo** : la ville est demandée une fois à l'utilisateur et gardée dans la mémoire chiffrée ; c'est la seule donnée de lieu envoyée. Jamais la géolocalisation du Mac.
- La requête réseau ne contient ni nom de projet, ni code, ni chemin, ni tâche.
- *(Choix de conception, relecture)* La recherche se fait dans un **appel séparé** qui ne reçoit que la ville et les sujets choisis ; le texte du bonjour est ensuite écrit dans un appel **sans outil réseau**. Ainsi aucune tâche ni nom de projet ne peut entrer dans une requête web.
- *(Choix de conception, relecture)* Le « oui » de l'utilisateur à « Tu veux la météo / les actus le matin ? » vaut autorisation permanente **pour cette recherche-là seulement** (outil web, ville/sujets), sans confirmation chaque matin ; toute autre action réseau garde la politique actuelle de `brain/policy.ts`. Retirer la préférence retire l'autorisation.
- Pas de réseau ou échec : le bonjour se fait sans ces éléments, sans message d'erreur.

### 5.4 Soir et nuit — décision utilisateur, détails = choix de conception
- **Bilan du soir** (Aube et crépuscule) : pas d'heure fixe. Il arrive à la fin de la session habituelle du soir, **seulement si les habitudes montrent que l'utilisateur travaille le soir**, et se coupe dans les réglages. Chez l'utilisateur actuel, il ne se déclenche donc pas.
- **Maître de la nuit** : rappel de pause quand l'utilisateur travaille plus tard que son heure habituelle (ou après minuit sans habitude connue) ; puis au plus un rappel toutes les 90 min. Ton : court et bienveillant (l'utilisateur ne fixe pas de ton).

### 5.5 Questions d'habitude — décision utilisateur, détails = choix de conception
- Le Sage peut demander une habitude (« Tu veux que je te donne la météo le matin ? »). Au plus **une question par jour**, jamais pendant une vidéo ni un jeu, jamais deux fois la même question si la réponse est connue.
- Réponse à la voix ou au clic ; elle devient une préférence modifiable (même mécanisme que les préférences existantes de `growthStore`) et effaçable par « tout oublier ».

### 5.6 Reprise du code à l'ouverture de VS Code — décision utilisateur, détails = choix de conception
- Déclencheur : VS Code (ou un éditeur de la catégorie `code`) passe au premier plan pour la première fois de la journée, ou un nouveau projet y est ouvert.
- **Aucun projet ouvert** : « Tu veux commencer quel projet ? », avec les 2 ou 3 projets les plus récents ; réponse à la voix ou au clic.
- **Projet ouvert** : où il en était (résumé de projet déjà gardé dans la mémoire + état git : fichiers modifiés non commités, dernier commit), puis la tâche suivante proposée.
- Une fois par projet et par jour, sauf demande (« où j'en étais ? »).
- **Sans compétence** : version simple à la demande seulement ; **Lignes de force** : automatique au premier lancement du jour, plus détaillée.

### 5.7 Liste de tâches par projet — décision utilisateur, détails = choix de conception
- **Sources** : d'abord un fichier de tâches du projet s'il existe (ex. `TODO.md`, `TASKS.md`), sinon les commentaires `TODO` du code ; plus les tâches dictées (« ajoute une tâche : … »), gardées par projet dans la mémoire chiffrée.
- **Rayure automatique** (décision utilisateur) : le Sage raye une tâche quand un commit montre qu'elle est faite, et le dit en une phrase.
- **Correction** (décision utilisateur) : « non, elle n'est pas finie » la remet ; l'utilisateur peut aussi rayer ou supprimer lui-même.
- **Projets concernés** (décision utilisateur, 2026-10-22) : **tout projet ouvert dans VS Code** est lu automatiquement (fichier de tâches, `TODO`, commits), sans demande d'inscription. C'est un élargissement de la règle actuelle des « projets suivis » (`fileWatcher.ts`, consentement un par un), qui reste inchangée pour la surveillance de fichiers existante. Lecture seule, locale, bornée ; un projet peut être exclu dans les réglages *(choix de conception)*.
- Le Sage n'écrit jamais dans le fichier de tâches du projet *(choix de conception : il ne touche pas au dépôt de l'utilisateur)* ; ses rayures vivent dans sa mémoire.

### 5.8 Règles communes (projet 1)
- `video` au premier plan : silence ; le rituel attend la sortie, ou est abandonné s'il n'a plus de sens (le bonjour reste valable jusqu'à midi, la reprise du code tant que VS Code est ouvert).
- Muet (manuel ou `jeu`) : tout devient message écrit près de l'orbe.
- Textes d'interface via `t()` (fr/en) ; les phrases générées par Claude suivent la langue de l'app.

## 6. Contraintes

- Règles du projet : tests d'abord, suite complète verte, commits `type(scope): …`, jamais de staging de `.gitignore` ni de `settings.json` racine, e2e en mode silencieux (`SAGE_E2E_QUIET`) sans réseau ni écran, réinstallation de l'app après fusion.
- Confidentialité : comme au projet 1, le titre de fenêtre et le nom d'app ne quittent pas le module de détection ; le chemin du projet ouvert peut être lu localement mais n'est jamais envoyé sur le réseau ni journalisé. Ville, préférences et tâches dans la mémoire chiffrée existante (export, effacement, sauvegarde inclus).
- Données non fiables : contenu des fichiers de tâches, commentaires `TODO`, messages de commit, résultats de recherche web → validés et bornés (longueur, nombre) avant d'atteindre un prompt, `innerHTML` ou un réducteur ; traités comme des données, jamais comme des instructions.
- Coût : au plus deux appels Claude par rituel (recherche facultative, puis texte), avec un nombre de tours borné ; rien n'est généré si le rituel ne sera pas montré.

## 7. Laissé au constructeur

- Comment savoir quel dossier est ouvert dans VS Code (titre de fenêtre via Accessibilité, fichiers d'état de VS Code, ou autre), à condition de respecter la confidentialité ci-dessus et de dégrader proprement (« Tu veux commencer quel projet ? ») si l'information manque.
- Format exact de stockage des tâches et des préférences de rituel.
- Comment détecter qu'un commit termine une tâche (correspondance de texte, ou court appel Claude), tant que la rayure est annoncée et réversible.
- Fin de « session du soir » à partir des habitudes existantes (`habits.ts`).
- Découpage en tâches et exécutant (Codex / sonnet / opus) selon les règles habituelles.

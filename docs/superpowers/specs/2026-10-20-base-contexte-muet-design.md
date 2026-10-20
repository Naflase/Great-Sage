# Base commune : contexte, retour de veille, mode muet, mode apprendre

Date : 2026-10-20 · Statut : décrit avec l'utilisateur, en attente de validation.
Projet 1 sur 5 de la série « avant publication » (ordre retenu : 1 base commune, 2 rituels et reprise du code, 3 mode apprendre complet, 4 coach LoL, 5 lots B/C/D puis cadres par compétence).

## 1. Intention

L'utilisateur veut un Grand Sage qui **parle au bon moment et se tait au bon moment** :
- il prend la parole quand on ouvre l'application ou quand on revient de veille sur le bureau ;
- il comprend ce que fait l'utilisateur : regarder une vidéo (« ça ne sert à rien qu'il me parle »), jouer (des infos utiles, par écrit), coder (de l'aide) ;
- il peut **écrire au lieu de parler** (mode muet), à la demande ou tout seul selon la situation ;
- en code, il bascule entre **réponses directes** et **apprendre petit à petit** pour progresser à long terme.

Ce projet pose la base dont dépendent les projets 2 à 4 (rituels, mode apprendre complet, coach LoL). Il ne livre ni rituels, ni animations pédagogiques, ni coach : seulement les signaux, le mode muet et le réglage.

## 2. Objectifs

1. **Moments de parole** : événement « ouverture » (démarrage de l'app) et « retour » (sortie de veille ou déverrouillage de session), exposés à l'orchestrateur pour les projets suivants.
2. **Contexte d'activité** : catégorie courante parmi `video`, `jeu`, `code`, `autre`, mise à jour quand l'application au premier plan change.
3. **Mode muet** : la voix est coupée, les réponses et annonces deviennent des messages écrits près de l'orbe.
4. **Réglage direct / apprendre** et une **mémoire de progression** (notions vues, points faibles), chiffrée.

## 3. Non-objectifs

- Rituels (bonjour du matin, pause, bilans), reprise « où tu en étais » : projet 2.
- Animations, indices progressifs, récapitulatif de progression : projet 3.
- Tout ce qui est propre à League of Legends : projet 4.
- Reconnaissance de jeux ou de vidéos par analyse d'image.

## 4. Anti-objectifs (échec même si « ça marche »)

- Le Sage parle pendant un film ou une vidéo.
- Une capture d'écran, un nom d'application ou un titre de fenêtre est enregistré sur disque, journalisé ou envoyé à Claude.
- Le mode muet fait perdre un message (une confirmation de sécurité ne doit jamais disparaître sans réponse).
- Le mode muet coupe l'écoute du mot d'éveil.

## 5. Comportement décidé

### 5.1 Moments de parole (décision utilisateur)
- **Ouverture** : au lancement de l'app, après l'onboarding s'il a lieu.
- **Retour** : à la sortie de veille ou au déverrouillage de la session, quand l'utilisateur arrive sur le bureau. *(Choix de conception : `powerMonitor` d'Electron, événements `resume` et `unlock-screen`, regroupés ; deux événements à moins de 60 s n'en font qu'un.)*
- Le projet 1 émet ces événements et les rend observables (journal d'événements, tests) ; aucune phrase n'est encore dite à ces moments (le contenu arrive au projet 2).

### 5.2 Contexte d'activité (décision utilisateur ; détails = choix de conception)
- Source : **seulement l'application au premier plan** ; pour les navigateurs, le **titre de l'onglet actif**, pour reconnaître YouTube, Netflix, etc. **Jamais de capture d'écran.**
- Catégories et effet :
  | Catégorie | Exemples par défaut | Effet |
  |---|---|---|
  | `video` | IINA, VLC, QuickTime Player, TV, Netflix, onglet dont le titre contient YouTube / Netflix / Prime Video / Disney+ / Twitch / Crunchyroll | **silence total** : aucune parole ni message non sollicité ; les annonces attendent la sortie de la vidéo |
  | `jeu` | League of Legends (client et partie), Steam et ses jeux | **muet automatique** (messages écrits) |
  | `code` | Visual Studio Code, Cursor, Terminal, iTerm, Xcode | comportement normal ; aide disponible |
  | `autre` | tout le reste | comportement normal |
- La liste est modifiable dans `settings.json` (nouvelle section, par ex. `contexte.applications` : nom d'app → catégorie, et `contexte.titres` : motifs de titre → catégorie). Les valeurs par défaut ci-dessus vivent dans le code.
- Une réponse **que l'utilisateur a demandée** (mot d'éveil) est toujours donnée, même en `video` : par écrit si le contexte est `video` ou `jeu`.
- Les annonces mises en attente pendant `video` sont délivrées à la sortie, regroupées, au plus 3 ; les plus anciennes sont abandonnées *(choix de conception)*.
- **Confidentialité** : seule la catégorie quitte le module de détection. Le nom d'app et le titre restent en mémoire vive dans ce module, ne sont ni écrits, ni journalisés, ni envoyés à Claude ni au service Python.
- Lire le titre d'onglet demande une permission macOS (Automation pour Safari/Chrome/Brave/Arc, ou Accessibilité). Si elle est refusée, le navigateur compte comme `autre` et rien ne casse ; la permission est demandée une seule fois, avec une phrase d'explication.

### 5.3 Mode muet (décision utilisateur ; détails = choix de conception)
- **Activation manuelle** : entrée du menu en anneau et du menu du tray (« Mode muet » / « Mute mode »), et à la voix (« mode muet », « tais-toi » / « mute » ; reprise : « tu peux parler », « mode voix » / « unmute », « speak »). Les mots vocaux s'ajoutent à `voice/keywords.py` dans les deux langues.
- **Activation automatique** :
  - contexte `jeu` ;
  - micro utilisé par une **autre** application (appel Discord, visio). La détection doit ignorer l'écoute du Sage lui-même ; si ce n'est pas fiable sur macOS, ce déclencheur est abandonné et noté dans `docs/ameliorations.md` plutôt que livré avec de faux positifs.
- Le muet manuel l'emporte : si l'utilisateur a demandé le muet, il reste actif quand la situation automatique disparaît, jusqu'à ce qu'il le retire. Le muet automatique s'arrête tout seul en fin de situation.
- **Pendant le muet** :
  - l'écoute du mot d'éveil continue ; la voix japonaise et les sons sont coupés ;
  - toutes les sorties parlées (réponses, annonces, compétences, confirmations) deviennent des **messages écrits près de l'orbe**, dans le style des sous-titres actuels (thème et règles de confort visuel existants) ;
  - un message **important** (confirmation, question « continuer ? », erreur) reste jusqu'à ce qu'il soit fermé ou traité ; un message **ordinaire** disparaît après 30 s ; au plus 3 messages visibles, empilés, les plus anciens ordinaires disparaissent d'abord ;
  - les confirmations gardent leurs délais et règles de sécurité actuels ; seule la forme change ;
  - l'orbe montre un petit indicateur discret de muet (forme exacte laissée au constructeur, à faire valider).
- Le réglage manuel est mémorisé entre deux lancements *(choix de conception)*.

### 5.4 Réglage direct / apprendre (décision utilisateur)
- Deux modes pour l'aide au code : **direct** (comportement actuel, par défaut) et **apprendre**.
- Bascule à la voix (« apprends-moi » / « teach me » → apprendre ; « mode direct » / « direct mode » → direct) et dans le menu. Mémorisé entre deux lancements.
- Dans ce projet, le mode **apprendre** change seulement la consigne envoyée à Claude : expliquer le pourquoi, guider par indices, ne pas écrire la solution complète sauf demande explicite. Animations et indices gradués arrivent au projet 3.
- **Mémoire de progression** : un nouveau magasin chiffré (même mécanisme que `protectedStore` / `secureFile`), qui garde par notion (« récursion », « tri », « tests »…) : nombre de fois vue, dernier vu, indice de difficulté. Alimenté seulement en mode apprendre, à partir d'une courte étiquette renvoyée par Claude (validée : liste de mots courts, sans code ni chemin). Durée de conservation et effacement : mêmes règles que la mémoire existante (export, effacement, sauvegarde). Il n'est pas encore lu par d'autres fonctions (projet 3).

### 5.5 Précisions (relecture, choix de conception)
- **Priorité des situations** : seule l'application au premier plan compte (un jeu en arrière-plan derrière un onglet YouTube = `video`). Ordre d'effet : `video` (silence) > muet manuel ou automatique (écrit) > normal.
- **Confirmation pendant `video`** (décision utilisateur, 2026-10-20) : la tâche reste en pause et le délai de refus automatique est suspendu tant que la vidéo est au premier plan ; la question s'affiche dès la sortie de la vidéo, puis le délai normal repart de zéro. Même règle pour « continuer ? » et les erreurs.
- **Réponse demandée pendant `video`** : donnée par écrit, sans son, par-dessus la vidéo (l'utilisateur l'a demandée).
- **Messages écrits interactifs** : une confirmation écrite se traite au clic **et** à la voix ; il faut donc une pile de messages dans l'écran de l'orbe (canal IPC dédié), pas seulement l'affichage des sous-titres actuels.
- **Annonces en attente** (sortie de vidéo) : en mémoire vive seulement, perdues à la fermeture ; la sortie de vidéo n'est pas un événement « retour ».
- **Permission du titre d'onglet** : demandée la première fois qu'un navigateur passe au premier plan après l'onboarding, jamais pendant les e2e (mode silencieux).
- **Ouverture** : émise à chaque lancement (y compris relance depuis le tray ou après plantage). Si l'app démarre à l'ouverture de session et que l'écran est verrouillé, l'ouverture est fusionnée avec le premier déverrouillage (un seul événement).
- **Étiquette de notion** (mode apprendre) : le constructeur choisit le canal après lecture de `brain/` (bloc structuré dans la réponse s'il existe, sinon court appel séparé), sans jamais l'afficher à l'utilisateur ; le mode apprendre s'applique aux tâches envoyées à Claude (le chemin d'aide au code actuel), pas aux commandes rapides.

## 6. Contraintes

- Règles du projet : textes d'interface via `t()` (français et anglais), tests d'abord, suite complète verte, commits `type(scope): …`, jamais de staging de `.gitignore` ni de `settings.json` à la racine, e2e en mode silencieux (`SAGE_E2E_QUIET`), réinstallation de l'app après fusion.
- Sécurité : le nom d'app, le titre et l'étiquette de notion sont des données non fiables ; ils sont validés avant d'atteindre un réducteur, un chemin, `innerHTML` ou un prompt.
- Performance : la détection du premier plan ne doit pas sonder en boucle rapide (notification `NSWorkspace` ou sondage ≥ 2 s).
- Aucune nouvelle dépendance npm si une API Electron/macOS existante suffit.

## 7. Laissé au constructeur

- Mécanisme exact de détection du premier plan et du titre (aide native, AppleScript, `osascript`, module existant `electron/apps.ts` ou `macos.ts`).
- Détection du micro occupé par une autre application (et la décision de l'abandonner si elle n'est pas fiable, cf. §5.3).
- Forme de l'indicateur de muet et disposition fine de la pile de messages, à faire valider par l'utilisateur sur une capture.
- Découpage en tâches, choix d'exécutant (Codex / sonnet / opus) selon les règles habituelles.

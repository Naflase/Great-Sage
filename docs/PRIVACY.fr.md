# Confidentialité et protection des données

Ce document décrit ce que le Grand Sage garde, où, combien de temps, et ce qui sort de ton Mac. Il décrit le comportement du code de ce dépôt. Version anglaise : [PRIVACY.md](PRIVACY.md).

## 1. Portée et résumé

Le Grand Sage est une application locale pour macOS, avec une extension VS Code facultative. Il n'y a pas de serveur du projet : l'auteur ne reçoit rien.

- Les données d'apprentissage que le Sage conserve restent sur ton Mac. Si tu choisis Codex, ta demande, les consignes du Sage qui l'accompagnent (tes préférences retenues, le ton, des extraits de mémoire (projet en cours, leçons, habitudes, compétences, langages)) et les fichiers qu'il lit dans le dossier de ton projet (il ne peut lire ni ton dossier personnel ni tes autres fichiers personnels) sont envoyés à OpenAI ; voir la section 3.
- Rien n'est envoyé à l'auteur du projet.
- Il n'y a ni analyse d'usage ni télémétrie.
- Les seules sorties sont listées en section 3.

## 2. Inventaire des données

| Fichier | Contenu | Finalité | Emplacement | Conservation | Chiffré au repos ? |
|---|---|---|---|---|---|
| `memoire.json` | résumé par projet, leçons, habitudes | que le Sage se souvienne de ton travail | `data/` | leçons : les 50 dernières par défaut (limite liée aux bonus acquis) ; jusqu'à « Tout oublier » | chiffré (AES-256-GCM) |
| `journal.json` | tâches demandées, issues, remarques | historique et remarques du Sage | `data/` | 2 000 entrées les plus récentes | chiffré (AES-256-GCM) |
| `travail.json` | battements (heure, projet, chemin relatif, langage, branche, écriture ou non, éditeur), l’acteur (`acteur: "agent"` pour un agent IA ; absent pour vous), noms de dépendances si l'option est active | temps de travail, langages, frameworks | `data/` | battements détaillés : 14 jours (au plus 30 000), puis réduits à des totaux par jour (langages, projets, frameworks, et secondes d’agents : `agents` par outil, `agentsLangages` par langage et par outil) conservés sans limite de durée | chiffré (AES-256-GCM) |
| `suggestions.json` | suggestions du Sage, et noms d'hôte des sites https que tu ouvres (compétence « Guide suprême ») | les proposer et les suivre, proposer des raccourcis | `data/` | 100 suggestions les plus récentes ; hôtes observés : 200 au plus, 14 jours | chiffré (AES-256-GCM) |
| `identite.json` | ton prénom, et si le Sage peut le dire, et sa prononciation en katakana si tu l'as donnée | l'appeler par son nom quand il se met à t'écouter (compétence « Nom reçu », au plus une fois toutes les 5 minutes) | dossier utilisateur de l'application (`userData`), hors du projet ; fichier en mode 0600 | jusqu'à suppression ou modification | chiffré (AES-256-GCM) |
| `apprentissage.json` | feuille de route par projet, identifiants/états/dates des notions et consentement `lireTout` | garder ta progression et ton choix de lecture | `data/` ; droits 0600 | jusqu’à l’effacement ; exporté et sauvegardé | chiffré (AES-256-GCM) |
| `explications.json` | explications en cache | éviter de redemander la même explication | `data/` ; droits 0600 | limites du cache ; effacé avec les données d’apprentissage ; exporté et sauvegardé | chiffré (AES-256-GCM) |
| `progression.json` | notions vues : dernière fois vue et difficulté (écrit seulement en mode apprendre, pour tes seules tâches) | l'apprentissage du Sage | `data/` ; fichier en mode 0600 | comme la mémoire : jusqu'à « Tout oublier » ; exporté et inclus dans les sauvegardes | chiffré (AES-256-GCM) |
| `rituels.json` | rituels du matin et du soir : préférences (météo, actus, soir), ville, sujets d'actus, tâches dictées, tâches rayées, horodatages des rituels, tes 5 derniers bonjours | te saluer, reprendre un projet, garder ta liste de tâches | `data/` ; fichier en mode 0600 | jusqu'à modification ou « Tout oublier » ; exporté et inclus dans les sauvegardes | chiffré (AES-256-GCM) |
| `croissance.json` | points, rang, compétences, préférences, journal de croissance | progression du Sage | `data/` | journal de croissance : 500 entrées | non chiffré |
| `onboarding.json` | première utilisation terminée ou non, compétences remises | ne pas rejouer l'intro | `data/` | jusqu'à suppression | non chiffré |
| `settings.json` | réglages (voix, confirmation, animations, langue de l'interface…) | configurer l'application | racine du projet | jusqu'à modification | non chiffré |
| `battements.json` | port local et jeton d'accès des battements | l'extension VS Code trouve le Sage | `~/Library/Application Support/Grand Sage/`, mode 0600 | régénéré si nécessaire | non chiffré (contient un jeton, pas tes données) |
| `agents.json` | empreinte des fichiers de hooks écrits par le Sage, par agent, état initial et empreinte de la sauvegarde | restaurer l’original vérifié à « Déconnecter », sinon retirer nos seules entrées | `~/Library/Application Support/Grand Sage/`, mode 0600 | entrée retirée à la déconnexion ; fichier conservé | non chiffré (métadonnées) |
| `agents-recents.json` | dernier fichier (projet, chemin relatif, langage, horodatage) par session d’agent, identifiant de session haché | créditer le temps jusqu’à la fin d’un tour d’agent | `~/Library/Application Support/Grand Sage/`, mode 0600 | 15 minutes pour l’usage ; purge à l’écriture suivante, 20 entrées au plus ; peut rester sur disque sans nouvelle écriture | non chiffré |
| `agents-backups/{claude,codex}.grand-sage-backup` | copie originale des réglages de hooks ; peut contenir des secrets et des données personnelles | restauration vérifiée | `~/Library/Application Support/Grand Sage/agents-backups/`, dossier 0700, fichiers 0600 ; hors des dotfiles | écrite dans un fichier temporaire et mise en place seulement une fois l’écriture des hooks certaine (une connexion interrompue ne supprime jamais une copie plus ancienne) ; une copie existante n’est remplacée que si le Sage l’a enregistrée lui-même et qu’elle est intacte, jamais à partir d’un fichier qui contient déjà nos hooks ; supprimée après restauration, sinon nettoyage manuel | non chiffré |
| `memoire.gsm` (dépôt de sauvegarde) | copie chiffrée des fichiers `data/*.json` | sauvegarde facultative | dépôt GitHub privé que tu fournis | un seul commit, réécrit à chaque sauvegarde (24 h) ; l'historique n'est pas conservé | chiffré (AES-256-GCM) |

Notes :

- Le dossier `data/` est ignoré par git. Le prénom n'est ni dans `data/` ni dans la sauvegarde (`identite.json` et `onboarding.json` sont exclus de la sauvegarde).
- Un fichier illisible est mis de côté (suffixe `.corrompu-<date>`), pas supprimé.
- Le chiffrement au repos couvre exactement `memoire.json`, `journal.json`, `travail.json`, `suggestions.json`, `identite.json`, `progression.json` et `rituels.json` (AES-256-GCM, fichiers en mode 0600). Les fichiers écrits en clair par une version précédente sont chiffrés au démarrage suivant : chacun est chiffré dans un fichier temporaire, relu et comparé à l'original avant de le remplacer ; si la vérification échoue, l'original reste intact. La migration ne laisse aucune copie en clair derrière elle ; les copies en clair créées AVANT elle restent en clair (voir « Limites connues », section 5). Un fichier en clair qui n'est pas du JSON valide est laissé tel quel puis mis de côté comme avant.
- Un fichier qui ne peut pas être déchiffré (mauvaise clé, fichier modifié) n'est jamais mis de côté, écrasé ni vidé : le Sage démarre avec cette partie vide, le signale, et n'y écrit rien jusqu'au prochain démarrage.
- La sauvegarde contient le JSON déchiffré, chiffré en bloc par la clé de sauvegarde (distincte) ; à la restauration, les fichiers protégés sont de nouveau chiffrés avec la clé des données du Mac sur lequel on restaure.
- Le contenu des fichiers de code n'est jamais enregistré par les battements, seulement des noms et des chemins relatifs.

### Agents IA (facultatif)

- Hooks : « Connecter un agent » dans le menu en anneau ajoute `PostToolUse` (éditions de fichiers) et `Stop` à `~/.claude/settings.json` (Claude Code) ou `~/.codex/hooks.json` (Codex, pas `config.toml`), après affichage du diff exact. Les sauvegardes `.grand-sage-backup` sont dans le dossier privé `agents-backups` ci-dessus. « Déconnecter » retire nos seules entrées, ou restaure l’original vérifié si le fichier n’a pas changé. La déconnexion révoque aussi la réception : la commande n’envoie plus rien une fois nos hooks retirés du fichier de l’agent (même depuis une session ouverte avant), et l’application rejette les battements de cet agent en 3 secondes environ. Des entrées à nous qui pointent vers un autre chemin d’application affichent « à rafraîchir » ; le choisir les réécrit. Les fichiers liés, JSON invalides et chemins d’application non ASCII sont refusés sans écriture ; le menu fournit des entrées manuelles.
- `grand-sage-beat` analyse le JSON du hook : événement, outil, chemins touchés, dossier de projet (le plus proche contenant `.git`, jamais le dossier personnel), session facultative. Aucun fichier source n’est ouvert ; ni les prompts ni les sorties d’outil ne sont consultés. Pour Codex, le texte du patch reçu est parcouru pour ses lignes de chemins ; son contenu n’est ni conservé ni envoyé. Une seule requête au plus part vers `127.0.0.1`, sans sortie à l’écran ni journal. L’identifiant de session est haché pour `agents-recents.json`.
- Surveillance de fichiers (repli) : désactivée par défaut, activée par projet depuis le menu, uniquement sur des projets déjà connus des battements. Elle voit les noms, jamais le contenu ; un changement moins de 60 s après un hook d’agent du même projet compte pour cet agent, sinon pour vous. Les battements de surveillance ne prolongent pas cette fenêtre. Les dossiers `.git`, `node_modules`, de build et les chemins protégés, secrets ou ressemblant à des ordres sont filtrés ; un battement par fichier par 10 s, 30 par minute et par projet.
- Consentement par agent pour tous ses projets ; la pause (`app.agents.pause`) rejette les battements d’agents entrants et ceux de surveillance sans retirer les hooks, et la commande la lit aussi : pendant la pause, elle n’envoie et n’enregistre rien (aucune écriture de `agents-recents.json`). Un projet n’est jamais ton dossier personnel, un dossier au-dessus, ni un dossier sous `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config`, `~/Library`, `~/.claude`, `~/.codex` (une seule règle pour les hooks et la surveillance) ; les liens sont résolus, y compris celui du fichier lui-même. La surveillance est une liste de projets opt-in (`app.agents.surveillance`, vide par défaut). Voir [agents.fr.md](agents.fr.md).

### Mode apprentissage (facultatif)

Quand tu demandes au Sage d’expliquer du code, Claude reçoit seulement le nom du projet et l’extrait expliqué, limité à 10–25 lignes. Il ne reçoit jamais un fichier ni un projet entier. Les fichiers sensibles ou ignorés par git sont refusés, et les lignes qui ressemblent à des secrets sont masquées. Pour la feuille de route, il n’y a aucune liste fixe de fichiers : un fichier n’est lu que si tu l’indiques dans `apprentissage.fichiersFeuille`, ou si le Sage te le demande et que tu réponds Oui, Oui pour tout ou Non. « Oui pour tout » ne vaut que pour ce projet ; `apprentissage.json`, chiffré, mémorise `lireTout`. Tu le révoques depuis le menu d’apprentissage ou en disant « demande avant de lire mes fichiers ». Les fichiers sensibles restent refusés même avec cet accord.

`apprentissage.json` et `explications.json` sont chiffrés, inclus dans l’export et les sauvegardes, et effaçables avec les données d’apprentissage. Les tests du projet ne se lancent qu’après ta confirmation, ou automatiquement pour les projets listés dans `apprentissage.testsAuto` ; ils sont visibles dans le terminal de l’éditeur. Les journaux ne contiennent ni code ni chemins.

### Contexte d’activité (facultatif)

- Toutes les 2 secondes, le Sage relève quelle application est au premier plan, en mémoire vive seulement. Seule la catégorie courante est gardée, en mémoire vive, sans aucun historique enregistré : `video`, `jeu`, `code` ou `autre`.
- Le nom de l’application et le titre de la fenêtre ne sont pas fiables. Ils sont validés, utilisés seulement en mémoire vive, et jamais écrits sur le disque, journalisés, envoyés ni transmis par IPC. La fenêtre du Sage elle-même ne change pas la catégorie.
- Les titres d’onglets de navigateur ne sont lus que pour Safari, Google Chrome, Brave Browser, Arc et Microsoft Edge, avec un script fixe par navigateur. macOS demande une fois la permission Automation, facultative : un refus, ou une erreur, compte le navigateur comme `autre`, et la question n’est jamais reposée. Firefox et les autres navigateurs comptent comme `autre`. Les jeux Steam sont reconnus par le chemin de leur paquet sous `/steamapps/common/`.
- Les sujets appris et leur difficulté (mode apprendre, pour tes seules tâches) sont gardés dans `progression.json` : chiffré (AES-256-GCM), inclus dans « Exporter mes données » et dans les sauvegardes, et effacé par « Tout oublier ».
- Les rituels (`rituels.json`) sont eux aussi chiffrés, exportés, inclus dans les sauvegardes et effacés par « Tout oublier ».

### Rituels et projet ouvert (facultatif)

- Les habitudes sont observées (heures d'activité) ; seuls les rituels et leurs questions d'habitude s'en servent. Les rituels vivent dans `rituels.json` (voir section 2) : ville, sujets, préférences, tâches dictées, rayures, horodatages et tes 5 derniers bonjours.
- Recherche web du matin : seulement après un « oui » à la météo ou aux actus. L'appel de recherche est un appel Claude à part, qui n'a le droit d'utiliser que l'outil WebSearch, et qui ne reçoit que la ville et les sujets (plus la date). Jamais un chemin, un nom de projet, une tâche, du code ni un commit. Le bonjour lui-même est écrit par un autre appel, sans aucun outil.
- Signal du projet ouvert : l'extension VS Code envoie `POST /projet` avec le chemin du dossier et le nom de l'éditeur, rien d'autre, à l'activation, au retour du focus de la fenêtre et au changement de dossier, au plus une fois par 10 s par dossier. Elle le fait pour tout projet ouvert, même sans consentement par projet (choix assumé), mais jamais pendant la pause globale.
- Lecture locale du projet ouvert : quel que soit le projet, le Sage lit `TODO.md` / `TASKS.md` / `todo.md` / `tasks.md` (64 Kio au plus, sans lien symbolique sortant du projet), les commentaires `TODO` via `git grep`, le nombre de fichiers modifiés (`git status`) et les sujets des commits récents. Tout reste sur ton Mac et rien n'est écrit dans le projet. Git est durci : pas de fsmonitor, pas de hooks, pas de récupération paresseuse, pas de programmes de signature, pas de sous-modules ; l'état est ignoré quand la configuration propre du dépôt définit un filtre. Pour exclure un projet, ajoute-le à `rituels.projetsExclus` dans `settings.json`.
- Le journal vocal de débogage (facultatif) n'enregistre les phrases de tâche, de ville et de sujets des rituels que sous la forme `[ritual:<kind>]`.
- Routines programmées (compétence « Maître du temps ») : chacune (jours, heure, ta commande reformulée, autorisation de modifier ou non) est confirmée avant d'être enregistrée et gardée dans `rituels.json`, chiffré comme le reste. Les routines tournent en Analyse par défaut ; même quand la modification est autorisée, tu es interrogé à chaque exécution. Un créneau manqué n'est pas rattrapé.
- Sites observés (compétence « Guide suprême ») : pour proposer des raccourcis, le Sage garde dans `suggestions.json` le nom d'hôte des sites https que tu ouvres, avec les heures d'ouverture, pendant 14 jours, sur ton Mac seulement, 200 hôtes au plus. Ni chemin, ni requête, ni titre de page, ni contenu n'est gardé. Rien n'est collecté si la compétence n'est pas possédée.
- Interrupteurs de confiance (recherche web libre, lecture de pages sans confirmation, sous-agents) : désactivés par défaut, ils suppriment seulement la confirmation pour Claude. Les commandes dangereuses, les fichiers sensibles, les chemins hors du projet et les fichiers privés de l'application restent demandés ou refusés. La lecture de pages ne saute la question que pour une page https d'un hôte public (jamais http, localhost, une adresse IP, un nom d'un seul mot, un nom de réseau local comme .local, .lan ou .internal, ou un fichier local). Un appel d'agent avec un paramètre autre que sa description, son prompt, son type, son modèle et son indicateur d'arrière-plan (isolation comprise) reste demandé, et chaque sous-agent tourne au premier plan, dans sa tâche. Ils ne valent pas pour Codex.
- Lignes d'amélioration (compétence « Auto-évolution ») : une ligne que tu acceptes est écrite en clair dans `docs/ameliorations.md` du dépôt du Sage et y est aussitôt commitée (sur `main`, ce fichier seul). Seules les erreurs journalisées du Sage lui-même sont proposées, jamais tes commandes de tâche. Elle n'est pas poussée d'elle-même : elle ne quitte ton Mac que si tu publies (« Publier » après une amélioration) ou pousses ce dépôt toi-même.

### Coach League of Legends (facultatif)

- Désactivé par défaut. Rien n'est lu tant que tu ne l'actives pas.
- Il lit seulement l'API locale de données de partie en direct de Riot, sur `127.0.0.1:2999`, et la vérifie avec le certificat racine de Riot. Il ne lit jamais la mémoire du jeu et ne regarde jamais l'écran.
- À chaque début de partie, il lit aussi le fichier de réglages de League, `game.cfg` (dans l'application League, 64 Kio au plus), seulement pour connaître son mode d'affichage et expliquer un coach vide en plein écran exclusif. Rien d'autre de ce fichier n'est gardé, et il n'est jamais modifié.
- Les données de partie restent en mémoire sur ton Mac. Elles ne sont pas enregistrées.
- Le pourcentage de victoire en direct et sa courbe après la partie sont calculés sur ton Mac par un petit modèle livré avec le Sage, à partir de la même API locale. L'application ne télécharge aucune partie et n'entraîne rien. La courbe reste en mémoire.
- Le modèle est entraîné par le mainteneur, hors de l'application, sur des parties classées publiques de l'API de match de Riot. Son fichier ne contient que des chiffres, aucun joueur. Tant que cet entraînement n'est pas fait, le Sage livre des chiffres provisoires que l'application refuse : aucun pourcentage n'est donc affiché.
- Dans cette version, le coach n'envoie rien : ni à Riot, ni au fournisseur (Claude ou Codex), ni ailleurs.
- Les noms des joueurs ne sont jamais affichés, dits ni journalisés.
- Les enregistrements n'existent que si tu lances l'enregistreur toi-même (`npm run coach:record`). Ils restent dans `data/coach/enregistrements/`, que git ignore et que toi seul peux lire. Ils contiennent les noms des joueurs jusqu'à ce que tu les rendes anonymes.
- Le niveau « usage personnel » est éteint. L'activer affiche d'abord un avertissement.
- Les versions suivantes ajouteront leurs propres lignes ici, pour l'API web de Riot avec ta propre clé, et pour le cerveau du plan et du bilan (une version ultérieure, pas celle-ci).

## 3. Ce qui sort de ta machine, et vers qui

| Destination | Quoi | Quand |
|---|---|---|
| Anthropic, via Claude Code | tes demandes et le contexte nécessaire à la tâche (extraits de ta mémoire, noms de projets, fichiers que la tâche lit) | à chaque demande ; régi par ta connexion et les conditions d'Anthropic |
| OpenAI, via Codex | ta demande ; les consignes du Sage qui y sont ajoutées : tes préférences retenues, le ton, des extraits de mémoire (projet en cours, leçons, habitudes, compétences, langages), la date et l'heure ; le contenu des fichiers que Codex lit dans le dossier du projet ; et, envoyées par Codex lui-même, tes consignes Codex (`~/.codex/AGENTS.md`, un `AGENTS.md` du projet) | à chaque demande d'analyse avec Codex ; régi par ta connexion OpenAI et ses conditions |
| Anthropic, outil de recherche web | la ville et les sujets d'actus (et la date), rien d'autre | une fois, le matin, seulement après un « oui » à la météo ou aux actus |
| Dépôt GitHub privé que tu configures | une sauvegarde chiffrée (`memoire.gsm`) | seulement si tu l'actives ; au plus une fois par 24 h |
| Riot, Claude ou Codex, ou toute autre destination | rien du coach League dans cette version | jamais |
| Hugging Face | téléchargement de modèles (Whisper, RVC de base) | au premier usage |
| VOICEVOX | téléchargement du moteur de voix | à l'installation du moteur |

Ce qui ne sort pas : la voix et la reconnaissance vocale tournent en local ; le service voix n'écoute que `127.0.0.1:8765` ; les battements n'arrivent que sur `127.0.0.1`. Ton prénom n'est pas envoyé à Claude.

### Fournisseur (Claude ou Codex)

Tu choisis le fournisseur sur l'écran du premier lancement, dans l'entrée de menu « Fournisseur », ou à la voix (« utilise Claude » / « utilise Codex »). Sur les installations existantes, cet écran s'affiche une fois. Ton choix est enregistré sans chiffrement dans `settings.json` → `brain.provider` ; c'est une préférence, pas une donnée personnelle. Les valeurs sont `claude` (par défaut) ou `codex`. `local` est réservé pour une prochaine version et ne peut pas être sélectionné.

Avec Codex, ta demande et le contenu de chaque fichier qu'il lit sont envoyés à OpenAI, avec les consignes du Sage placées avant la demande : tes préférences retenues, le ton que le Sage prend avec toi, des extraits de mémoire (projet en cours, leçons, habitudes, compétences, langages) (le même contexte que celui que reçoit Claude), ainsi que la date et l'heure. Codex est lancé avec un environnement en liste blanche : aucune clé d'API, aucun jeton ni identifiant du Sage ne lui est transmis.

Codex exécute chaque commande qu'il génère dans son propre bac à sable macOS, sous un profil de permissions que le Sage fixe pour chaque tâche (`codexProfile.ts`). Le profil reçoit un nouveau nom aléatoire à chaque fois, si bien qu'aucun fichier de réglages de Codex ne peut l'élargir. Ces commandes peuvent lire le dossier du projet et les parties de macOS lisibles par tous les comptes : programmes et bibliothèques système, `/Applications`, `/Library/Preferences`, `/private/etc`, `/private/var/db`. Elles ne peuvent lire ni ton dossier personnel, ni les autres comptes de `/Users`, ni `/Volumes`, ni les dossiers temporaires partagés `/private/tmp` et `/private/var/tmp`, ni le dossier temporaire du Sage. Elles n'ont pas accès au réseau. Lors des tests, elles n'ont pu créer aucun fichier dans les emplacements essayés : le projet, le dossier personnel, les dossiers temporaires et des dossiers système. Le Sage ne passe jamais l'option `-s read-only` de Codex : avec Codex 0.166, elle remplace ce profil et rend tout le disque de nouveau lisible. Pour les tâches du Sage, une longue liste de fonctions de Codex est désactivée : plugins, apps, serveurs MCP, hooks, affichage d'images, navigateur, contrôle de l'ordinateur, recherche web, sous-agents, objectifs, mémoires et `notify`. Les demandes d'approbation sont coupées (`approval_policy="never"`) et les fichiers `.rules` sont ignorés. Codex est lancé par son chemin absolu ; un `codex` ou un `node` placé dans le projet n'est jamais utilisé.

Avant chaque tâche Codex, le Sage fait une vérification locale, sans réseau ni modèle :

- Il trouve `codex` uniquement dans les entrées absolues du `PATH`.
- Juste avant le lancement de Codex, il vérifie que chaque fonction de Codex encore active figure sur une liste qu'il connaît, et que les serveurs MCP sont coupés. Un changement de réglages dans la fraction de seconde entre cette vérification et le lancement n'est pas vu.
- Il lance une sonde sous ce profil exact, depuis le dossier du projet. La sonde utilise des fichiers témoins vides que le Sage crée puis supprime. Elle vérifie que le dossier du projet peut être listé. Elle vérifie que rien de ceci n'est lisible : un témoin dans ton dossier personnel, dans `/private/tmp`, dans `/private/var/tmp`, dans le dossier temporaire du Sage et dans ton dossier de cache ; la liste de ton dossier personnel ; les données privées du Sage. Elle vérifie qu'aucun fichier ne peut être créé dans ces mêmes dossiers ni dans le projet, et que le réseau est coupé.
- Pendant cette vérification, des fichiers vides nommés `.sage-codex-canary-…` / `sage-codex-canary-…` sont créés un instant dans ton dossier personnel, `/private/tmp`, `/private/var/tmp`, le dossier temporaire du Sage et ton dossier de cache, puis supprimés. Des fichiers `sage-codex-probe-…` n'existent que si le bac à sable n'a pas su les bloquer, projet compris. Si le Sage est arrêté de force pendant la vérification (pas quand tu le quittes), l'un d'eux peut rester.

Si quelque chose échoue, Codex n'est pas lancé et la tâche échoue avec un message qui propose de mettre Codex à jour ou de repasser à Claude. Un dossier de projet qui exposerait des endroits protégés est refusé avec un message à part : un dossier qui contient ton dossier personnel, un dossier temporaire ou le dossier de cache (`/`, `/private`, `/private/var`, le dossier personnel lui-même…). Il en va de même si son chemin contient `"`, `\`, `*`, `?`, `[`, `]`, `{` ou `}`, car Codex 0.166 écrirait ce chemin dans ses règles de bac à sable sans l'échapper. Codex est lancé dans le chemin réel qui a été vérifié : un lien symbolique modifié ensuite est sans effet.

Ce que le bac à sable ne couvre pas :

- Les parties de macOS citées plus haut restent lisibles. La sonde ne vérifie que les emplacements cités plus haut, pas chaque dossier du disque.
- Tout le contenu du dossier du projet peut être lu et envoyé à OpenAI, y compris les secrets qui s'y trouvent (fichiers `.env`, clés, jetons). Seules les données privées du Sage sont cachées à Codex : tout son dossier `data/` quand le projet est le Sage lui-même, et `data/onboarding.json` avec ses copies dans n'importe quel projet. Le reste de la politique Claude du Sage ne s'applique pas à Codex : les contrôles `privateFiles` sur les commandes, `protectedRoots` et les confirmations.
- Codex lui-même, et non les commandes qu'il lance, lit son propre dossier `~/.codex` (ou `$CODEX_HOME`) : ta session ChatGPT, ses réglages, tes consignes globales `~/.codex/AGENTS.md` et les compétences qui y sont installées. Codex envoie ces consignes à OpenAI à chaque tâche, comme un `AGENTS.md` trouvé dans le projet. Ses fichiers de réglages peuvent encore changer des choses que le bac à sable ne couvre pas. C'est vrai aussi du `.codex/config.toml` d'un projet que tu as déclaré de confiance dans Codex. Ils peuvent choisir le fournisseur ou l'adresse du serveur (`model_provider`, `model_providers`, URL de base), si bien que ta demande et les fichiers lus pourraient partir vers un autre serveur. Ils peuvent activer la télémétrie (`otel`). Ils peuvent désigner un `model_instructions_file`, que Codex lit lui-même, hors du bac à sable, et envoie comme consignes. Le Sage ne les fige pas, pour ne pas casser les installations qui utilisent un autre fournisseur.
- Ces garanties ont été vérifiées avec Codex 0.166.0. Le Sage les revérifie avant chaque tâche. Une version ultérieure de Codex pourrait quand même changer ce que son profil autorise d'une façon que cette vérification ne détecte pas.

Dans cette version, Codex ne fait que de l'analyse en lecture seule et n'apporte aucune modification. Les tâches d'amélioration du Sage lui-même (workdir) utilisent toujours Claude. Le mode apprentissage n'enregistre pas de « notions » quand Codex répond. Les tâches Codex n'ont pas de durée maximale ; seul « Stop » les arrête. « Stop » interrompt Codex, qui met fin aux commandes qu'il a lancées ; deux secondes plus tard, Codex et les commandes que le Sage a trouvées sous lui sont tués. Quitter le Sage les tue aussitôt et arrête la vérification du bac à sable si elle est en cours (ses fichiers sont supprimés). Une commande qui se détache exprès (un démon qui quitte l'arbre de processus de Codex) peut échapper à ces arrêts ; elle reste dans le même bac à sable (aucune écriture, aucun réseau). Les sessions Codex ne peuvent pas être reprises. Si Codex n'est pas installé ou connecté quand tu fais une demande, la tâche échoue et te propose de repasser à Claude. Si le Sage ne peut pas vérifier le bac à sable de Codex, Codex n'est pas lancé.

## 4. Tes droits (RGPD) et où les exercer

| Droit | Comment |
|---|---|
| Accès et portabilité (art. 15, 20) | « Exporter mes données » (menu en anneau ou barre de menus) : un seul fichier JSON écrit dans un dossier que tu choisis, seulement après ta confirmation. Le fichier contient tes données EN CLAIR (mémoire, journal, temps de travail, suggestions, prénom, progression, réglages sans clé ni jeton) : protège-le ou supprime-le quand tu n'en as plus besoin. Un fichier qui ne peut pas être déchiffré est listé comme illisible au lieu d'être exporté. |
| Effacement (art. 17) | « Tout oublier » dans la fenêtre Mémoire oublie la mémoire et les préférences apprises (les points et les compétences déjà gagnés restent). Si `memoire.json` ou `journal.json` est verrouillé (il ne peut pas être déchiffré avec la clé présente), le Sage le dit : rien n'est effacé de ce fichier sur le disque tant qu'il n'est pas rouvert avec la bonne clé. L'effacement complet est manuel : supprimer les dossiers de données (`data/`, `~/Library/Application Support/Grand Sage/`) et le dépôt de sauvegarde sur GitHub. |
| Rectification (art. 16) | le prénom est modifiable ; les éléments de mémoire peuvent être oubliés un par un. |
| Limitation et opposition (art. 18, 21) | désactiver les battements par projet ; mettre l'observation en pause ; désinstaller l'extension ; déconnecter un agent ou mettre tous les agents en pause (menu en anneau « Agents ») ; couper la surveillance de fichiers par projet. |
| Retrait du consentement (art. 7) | consentement par projet pour les battements, retirable à tout moment (commande « autoriser ou refuser l'observation de ce projet »). |

Ces droits visent surtout des situations où quelqu'un d'autre est responsable du traitement. Sur ton propre Mac, tu es déjà maître de tes fichiers.

## 5. Mesures de sécurité

- Chiffrement au repos des sept fichiers listés en section 2. La clé des données (32 octets) est conservée dans le Trousseau macOS (élément « Grand Sage — données »). Une copie protégée par une phrase de secours (scrypt, AES-256-GCM) se trouve dans `cle-secours.json`, dans le dossier utilisateur de l'application ; la phrase est affichée une seule fois, au premier démarrage, et le Sage ne l'enregistre ni ne la journalise jamais lui-même (voir « Limites connues » pour le presse-papiers). Si `cle-secours.json` disparaît, ou si une phrase n'a pas été confirmée (« J'ai noté la phrase »), une NOUVELLE phrase est créée et affichée ; l'ancienne ne fonctionne plus, et le dialogue le dit.
- Élément du Trousseau perdu (nouveau Mac, réinstallation), ou Trousseau qui contient une clé n'ouvrant aucune des données présentes (données copiées depuis un autre Mac) : le Sage demande la phrase de secours dans une fenêtre dédiée (5 essais, puis 30 s d'attente), remet la bonne clé dans le Trousseau et redémarre. Fermer cette fenêtre quitte sans toucher aux données. Une clé du Trousseau qui n'ouvre pas les données n'est jamais recopiée dans `cle-secours.json`. Le Sage ne crée jamais de nouvelle clé tant que des fichiers chiffrés existent, y compris les copies mises de côté (`*.corrompu-*`, `avant-restauration-*/`).
- Sauvegardes chiffrées (AES-256-GCM, clé dans le Trousseau) ; GitHub ne voit qu'un fichier illisible ; une mauvaise clé ou un fichier modifié est refusé à la lecture.
- Contrôles stricts des messages IPC : charges utiles validées (type, longueur, caractères de contrôle retirés).
- Filtres de fichiers sensibles : les fichiers ignorés par git (`git check-ignore`, sans shell, 800 ms au plus ; quand git ne peut pas répondre, le fichier est écarté aussi), les secrets et les fichiers protégés sont écartés des battements, ceux des hooks d’agents comme ceux de la surveillance.
- Les battements ne portent que des noms (projet, chemin relatif, langage, dépendances), jamais le contenu des fichiers.
- Le fichier de jeton est en mode 0600 et le port n'écoute que sur `127.0.0.1`.

### Limites connues

- Un hook d’agent peut être retiré ou modifié à la main, ou par l’agent lui-même ; le Sage ne connaît que ce qui lui arrive.
- La surveillance de fichiers ne sait pas qui écrit ; la règle des 60 secondes est une approximation.
- La durée d’un agent est une approximation du temps de travail : seuls les écarts strictement inférieurs à 15 minutes sont crédités au battement qui ouvre l’intervalle, une seule fois même quand vous et un agent travaillez au même moment.
- Les hooks d’agent valent pour tous les projets où l’agent travaille : le consentement est donné par agent, pas par projet ; le consentement par projet de l’extension VS Code n’est pas visible par l’application.

- Copies en clair antérieures au chiffrement : les fichiers mis de côté (`*.corrompu-*`) et les dossiers `data/avant-restauration-*/` créés par une version précédente restent en clair ; supprime-les à la main si tu n'en as plus besoin. Il en va de même des instantanés Time Machine (ou de toute autre sauvegarde de `data/`) pris avant la migration.
- Presse-papiers : le bouton « Copier » du dialogue de la phrase de secours met la phrase dans le presse-papiers ; le Sage l'efface au bout de 2 minutes, mais un gestionnaire d'historique du presse-papiers peut en garder une copie.
- Clé en ligne de commande : pour enregistrer la clé dans le Trousseau, le Sage appelle l'outil macOS `security` en lui passant la clé en argument. Pendant les quelques millisecondes de cet appel (création de la clé ou récupération), un programme lancé par le même utilisateur peut la voir dans la liste des processus (`ps`). C'est hors du modèle de menace (un tel programme a de toute façon accès au Trousseau), mais c'est noté ici.

## 6. Notes juridiques

Ceci n'est pas un avis juridique. Ce sont des repères en langage simple.

- Usage personnel : l'exemption domestique du RGPD (art. 2(2)(c)) s'applique en général à un usage purement personnel ou domestique.
- Si tu le déploies pour d'autres personnes ou pour une organisation, tu peux devenir responsable du traitement (art. 4, 24), avec un registre des traitements (art. 30), des mesures de sécurité (art. 32) et, en cas de suivi systématique de salariés, une analyse d'impact (art. 35).
- Les extensions VS Code qui observent l'activité : ne les utilise pas pour surveiller des salariés sans base légale, information préalable et, selon le pays, consultation des représentants du personnel.
- Autres régimes (UK GDPR, CCPA/CPRA, LGPD, PIPEDA, APPI) : globalement alignés sur l'information, l'accès et la suppression ; les détails varient.
- Clonage de voix : n'utilise que des voix que tu as le droit d'utiliser (droits de la personnalité et à l'image, consentement de la personne). Si l'audio synthétique est publié, l'article 50 du règlement européen sur l'IA impose de l'indiquer.
- Enfants : le Sage n'est pas conçu pour des enfants, et il n'y a ni compte ni vérification d'âge.

## 7. Signaler un problème

Utilise le suivi des tickets (issues) du dépôt du projet. N'y publie pas de données personnelles, de jetons ni de contenu de sauvegarde. Il n'y a pas d'adresse e-mail de contact personnelle.

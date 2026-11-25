[English](README.md) · **Français**

# Grand Sage

Grand Sage est un assistant vocal pour macOS qui pilote Claude Code. Il écoute le mot d'éveil « Grand Sage » (« Great Sage » en anglais ; les deux sont toujours acceptés), exécute la demande, répond par une voix et un écran animé, gagne en compétences au fil du travail et garde une mémoire apprise de tes habitudes. Une extension VS Code lui envoie des battements de temps de travail, et un clic sur l'orbe permet de taper une demande au lieu de la dire.

C'est un projet de fan non officiel, sans lien avec l'œuvre qui inspire le personnage.

Ce dépôt ne contient aucune voix. Chacun doit fournir la sienne : suis la section 4.

> **État du projet.** Projet personnel, à un stade précoce, conçu d'abord en français. L'interface existe en français et en anglais américain (le personnage s'appelle « Grand Sage » en français, « Great Sage » en anglais) ; la voix parlée reste japonaise. Voir « Langue de l'interface » dans la section 5.
>
> **Contenu tiers.** Le dépôt ne fournit aucune voix, aucun modèle et aucun audio tiers : chacun apporte les siens et respecte les conditions de chaque outil. Projet de fan non officiel, sans lien avec l'œuvre qui inspire le personnage.

## 1. Prérequis

- macOS sur Apple Silicon (le runtime utilise `mlx-whisper` et le GPU `mps`).
- Node.js récent (le projet a été développé avec Node 25) et npm.
- Python 3.10 : c'est la version de `runtime/rvc-venv` (Python 3.10.19, créé avec `uv`).
- `ffmpeg` dans le PATH (effet de voix, repli Kyoko).
- Claude Code installé et connecté à ton compte (le cerveau utilise le Claude Agent SDK avec ta connexion).
- Autorisation du micro pour l'application (macOS la demande au premier lancement).
- Optionnel : Visual Studio Code (ou Cursor, VSCodium) pour les battements.

## 2. Installation de l'application

Toutes les commandes partent de la racine du dépôt.

```sh
cd app
npm ci
npm test            # vérification rapide, optionnelle
```

Lancer l'application depuis les sources (compile puis ouvre Electron) :

```sh
npm run app
```

Variante de démonstration sans voix ni cerveau réels :

```sh
npm run app:fake
```

Installer « Grand Sage.app » dans `/Applications` :

```sh
npm run package
```

Le paquet ne contient que l'interface et le cerveau. Le runtime de voix, `settings.json` et `data/` restent dans le dossier du projet.

## 3. Autres scripts

`npm run build`, `npm run typecheck`, `npm run brain` (cerveau en ligne de commande).

## 4. La voix, point par point

### 4.a Les trois couches de voix

Le Sage parle en japonais. Trois couches existent, essayées dans cet ordre :

1. VOICEVOX + RVC : la voix de base VOICEVOX est convertie avec ton modèle RVC. Réponse `voicevox+rvc`.
2. VOICEVOX seul : si aucun modèle RVC n'est présent, si `use_rvc` vaut `false` ou si la conversion échoue. Réponse `voicevox`.
3. Kyoko : voix japonaise intégrée de macOS (`say -v Kyoko`), utilisée seulement si VOICEVOX est indisponible. Réponse `kyoko`.

Le service tente aussi de redémarrer le moteur VOICEVOX une fois avant de se rabattre sur Kyoko.

### 4.b Installer le moteur VOICEVOX et choisir la voix

Le code cherche le moteur ici : `runtime/voicevox_engine/run` (`voicevox_engine` dans `voice/config.py`). Il le démarre lui-même sur `http://127.0.0.1:50021`. Le développement utilisait le moteur VOICEVOX 0.25.2.

1. Télécharge le moteur VOICEVOX pour macOS (page des versions du dépôt officiel `VOICEVOX/voicevox_engine`). Nom exact de l'archive : à vérifier.
2. Décompresse-le pour que le fichier exécutable soit `runtime/voicevox_engine/run`, à côté de `engine_internal/`, `model/` et `resources/`.
3. Si macOS bloque le binaire (développeur non vérifié), autorise-le dans Réglages Système > Confidentialité et sécurité. Commande de déblocage : à vérifier.
4. Choisis ton interlocuteur dans `settings.json`, clé `voice_service.voice.speaker`. C'est l'identifiant d'un locuteur VOICEVOX (entier). La valeur d'origine est `30`. Chacun choisit le sien ; la liste des identifiants est fournie par le moteur (`GET http://127.0.0.1:50021/speakers` quand il tourne).
5. Réglages voisins du même bloc : `speed`, `intonation`, `pitch`, `effect` (effet « voix intérieure », `1` par défaut), `use_rvc`.
6. La « voix du monde » (annonces) utilise un autre locuteur, `voice_service.world_speaker` (14 par défaut), sans conversion RVC.

Crédit : les voix VOICEVOX exigent d'afficher « VOICEVOX:<nom du locuteur> ». Le menu de la barre le fait. Lis les conditions d'utilisation de la voix que tu choisis.

### 4.c Fournir un modèle RVC (optionnel)

1. Procure-toi un modèle RVC v2 que tu as le droit d'utiliser.
2. Dépose dans `voices/rvc/` un fichier `.pth` et, de préférence, un fichier `.index`.
3. Un seul modèle à la fois : le premier fichier `.pth` par ordre alphabétique est chargé, avec le premier `.index`.
4. Garde `use_rvc` à `true` dans `settings.json`. Le modèle est rechargé automatiquement quand les fichiers changent.
5. Au premier usage, `rvc-python` télécharge ses modèles de base (`hubert_base.pt`, `rmvpe.pt`, `rmvpe.onnx`) depuis Hugging Face. Il faut donc une connexion une fois.

Rappel légal : n'utilise qu'un modèle que tu as le droit d'utiliser. Ne reproduis jamais la voix d'une personne réelle sans son consentement. Les fichiers `.pth` et `.index` sont ignorés par git et ne doivent pas être publiés.

### 4.d Vérifier quelle voix est active

La réponse du service contient le champ `voice` :

- `voicevox+rvc` : voix complète.
- `voicevox` : voix de base, sans conversion.
- `kyoko` : repli macOS, VOICEVOX est indisponible.

Le tableau `warnings` explique chaque repli (par exemple « rvc: aucun modèle dans voices/rvc »). Le menu de la barre (icône du Sage) contient Debug > Log voix pour suivre ce qui est entendu et dit.

### 4.e Écoute : Whisper et langue

Dans `settings.json`, bloc `voice_service.listen` :

- `model` : modèle Whisper MLX, `mlx-community/whisper-large-v3-turbo` par défaut. Il est téléchargé depuis Hugging Face au premier usage (à vérifier : dossier de cache exact).
- `language` : langue dans laquelle Whisper écoute, `fr` par défaut. L'application la change à chaud pour suivre la langue de l'interface ; tu n'as normalement pas à la régler à la main.
- `silence_ms` : silence qui termine une phrase (700).
- `threshold` : seuil de détection de voix (0.5).
- `wake_variants` : liste de mauvaises écoutes de « Grand Sage » / « Great Sage » à accepter (optionnel).

### 4.f Tester la voix et dépanner

Créer l'environnement Python (à vérifier : la commande de création n'est pas dans le dépôt, seulement l'installation des dépendances) :

```sh
uv venv --python 3.10 runtime/rvc-venv
VIRTUAL_ENV=$PWD/runtime/rvc-venv uv pip install -r voice/requirements.txt
```

Tester une phrase (affiche le JSON puis la joue avec `afplay`) :

```sh
runtime/rvc-venv/bin/python -m voice --say "告。成功しました。"
```

Lancer le service seul :

```sh
runtime/rvc-venv/bin/python -m voice             # micro + voix
runtime/rvc-venv/bin/python -m voice --no-listen # voix seulement
```

Dépannage :

1. Rien n'est entendu : lance `--say` ; lis `voice` et `warnings` dans la sortie ; vérifie le volume de sortie.
2. `voice` vaut `kyoko` : le moteur est absent ou ne démarre pas. Vérifie que `runtime/voicevox_engine/run` existe et est exécutable.
3. `voice` vaut `voicevox` alors que tu attends RVC : vérifie qu'un `.pth` est dans `voices/rvc/`, que `use_rvc` est `true`, et lis `warnings`.
4. Le Sage ne t'entend pas : autorise le micro pour l'application (Réglages Système > Confidentialité > Micro). Le service écrit « micro indisponible » sur stderr ; le raccourci clavier reste utilisable.
5. Plantage au chargement de RVC : le projet fixe `KMP_DUPLICATE_LIB_OK=TRUE` et `OMP_NUM_THREADS=1` ; ne les retire pas.
6. Autre interpréteur : la clé `app.python` de `settings.json` indique le Python utilisé par l'application (`runtime/rvc-venv/bin/python`).

## 5. Premier lancement et commandes de base

1. Lance l'application (`npm run app` ou « Grand Sage.app »). Une icône apparaît dans la barre de menus.
2. Autorise le micro quand macOS le demande.
3. Dis « Grand Sage » puis ta demande, ou « Grand Sage » seul puis la demande. Le raccourci `Ctrl/Cmd+Maj+Espace` (`app.hotkey`) réveille aussi le Sage sans parler.
4. Pour taper : clique sur l'orbe, écris la demande, valide.
5. Confirmations : réponds « oui », « non », ou « oui pour tout » (accepte tout le reste de la tâche).
6. Arrêt : dis « Grand Sage, stop » (ou « arrête », « halte »), ou appuie sur Échap pendant une tâche.
7. Menu : « Grand Sage, menu », puis « croissance », « confirmations », « mémoire », « amélioration », « recharge » ou « mets à jour ».
8. Raccourcis nommés : `app.raccourcis` dans `settings.json` (nom vers `https://…` ou `app:<Nom>`).
9. Mode de confirmation : Toujours demander, Seulement les actions risquées, Automatique ; choisi dans le menu de la barre.
10. Page Confiance : « Grand Sage, menu », puis « confiance » (voir « Confiance et routines » ci-dessous).

### Confiance et routines

- **Page Confiance.** Trois interrupteurs : recherche web libre, lecture de pages sans confirmation et sous-agents. Chacun est désactivé par défaut, n'apparaît que si tu possèdes sa compétence, et se règle par le menu ou à la voix, par exemple « active la recherche libre » ou « coupe la recherche libre ». Les commandes dangereuses, les fichiers sensibles, les chemins hors du projet et les fichiers privés de l'application restent toujours demandés ou refusés, quels que soient les interrupteurs. La lecture de pages ne saute la question que pour une page https d'un hôte public (jamais http, localhost, une adresse IP, un nom d'un seul mot ou un nom de réseau local comme .local ou .lan). Un appel d'agent avec un paramètre inhabituel (isolation comprise) est toujours demandé, et les sous-agents tournent au premier plan, dans leur tâche. Les interrupteurs ne valent que pour Claude : Codex et les tâches d'auto-amélioration les ignorent.
- **Routines programmées** (compétence « Maître du temps »). Dicte par exemple « planifie chaque lundi à 9 h, ouvre mon mail », dis « liste mes routines » pour les entendre, ou dis « supprime la routine 2 » (son numéro ou sa commande). Chaque routine est reformulée et confirmée avant d'être enregistrée. Les routines sont stockées chiffrées dans `rituels.json` et tournent en Analyse par défaut ; tu peux en autoriser une à modifier (« la routine X peut modifier »), mais le Sage te le demande quand même à chaque exécution. Un créneau manqué n'est pas rattrapé, et les routines suivent les règles de la vidéo et du muet.
- **Sites observés** (compétence « Guide suprême »). Pour proposer des raccourcis, le Sage compte les sites que tu ouvres : le nom d'hôte seulement, en https seulement, gardé 14 jours, sur ton Mac, 200 hôtes au plus. Rien n'est collecté si la compétence n'est pas possédée.
- **Après une tâche**, selon les compétences possédées : une offre pour la suite, une ligne « Étape k/n », une relecture (« À vérifier : … »), des réponses plus courtes quand tu es pressé, et une autre approche proposée après un refus.
- **Propositions d'amélioration.** Le Sage peut proposer une ligne pour la liste d'améliorations (`docs/ameliorations.md`) et enchaîner jusqu'à 5 améliorations, chacune validée dans la fenêtre Amélioration avant d'être lancée.

### Langue de l'interface

- Deux langues : français et anglais américain. Le réglage est `app.language` dans `settings.json` : `auto` (par défaut : suit la langue du système, anglais si le système est en anglais, français sinon), `fr` ou `en`.
- Tu peux choisir au premier lancement, puis changer plus tard dans le menu (dis « Grand Sage, menu », puis « langue » ; la page propose automatique, français et anglais). Le choix s'applique à chaud, y compris la langue d'écoute de Whisper.
- Le personnage s'appelle « Grand Sage » en français et « Great Sage » en anglais. Le mot d'éveil accepte les deux, dans l'une ou l'autre langue.
- Les commandes vocales (oui / non, stop, entrées du menu, etc.) sont comprises en français et en anglais, quelle que soit la langue affichée : un mauvais choix peut toujours être corrigé à la voix.
- Les consignes envoyées à Claude suivent la langue de l'interface.
- La voix parlée du Sage reste japonaise dans les deux langues ; les sous-titres et l'interface sont traduits.

### Coach League of Legends (facultatif)

La mention légale que Riot Games demande aux produits qui utilisent ses jeux et son API (en anglais, telle quelle) :

> Grand Sage isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

- **L'activer :** depuis le menu du Sage (« Grand Sage, menu » ▸ Coach League ▸ Activé), depuis le menu de la barre de menus (◇ ▸ Coach League ▸ Activé), ou en disant « Grand Sage, active le coach » (« désactive le coach » pour l'arrêter). Les deux menus montrent les mêmes interrupteurs : activé, chaque fonction, et l'usage personnel, qui demande toujours l'avertissement d'abord. League doit tourner en mode sans bordure ou en fenêtré.
- **Ce qu'il dit :** les objectifs qui pèsent le plus, des faits sur l'adversaire de voie, les choix d'objets, et des contrôles à 10 et 20 minutes.
- **Avant la partie :** pendant la sélection des champions et à l'écran de chargement, le coach lit le client League sur ton Mac. Il ne lit jamais la mémoire du jeu ni l'écran. Il affiche une petite carte et dit une phrase courte à chaque moment, seulement quand la carte est visible : cachée par « cache » ou derrière une autre app, il ne dit rien. Dans la sélection, la carte porte le plan d'avant-partie : ses lignes (la confrontation, les objets de départ, quand le champion est fort ou faible, un objectif de sbires, les choix de runes) viennent de la table de parties décrite plus bas ; un échange de champions à la fin de la sélection est suivi. À l'écran de chargement, elle ajoute le premier pourcentage (voir plus bas) et, avec une clé Riot, les profils des joueurs. La carte s'en va quand l'horloge de la partie tourne, ou après quatre minutes d'écran de chargement si le coach de partie n'a pas démarré d'ici là.
- **Import des runes :** pendant que la carte propose une page de runes, dis « Grand Sage, oui » (ou « oui » pendant que le Sage écoute déjà), ou tape « oui » dans le champ de saisie du Sage. « ouais » et « importe les runes » comptent aussi, comme « yes » et « import the runes » en anglais. Le Sage écrit la page proposée dans l'unique page qu'il possède, nommée « Grand Sage ». Il n'écrit jamais dans une autre page et n'en supprime aucune. Avec un livre de runes plein, il n'écrit rien et le dit. L'interrupteur est « Import des runes » dans le menu de la barre de menus (◇ ▸ Coach League) et dans le menu du Sage.
- **Profils des joueurs (écran de chargement) :** ils demandent ta propre clé de développement Riot. Copie la clé (elle commence par `RGAPI-`), puis choisis ◇ ▸ Coach League ▸ Clé Riot ▸ Coller depuis le presse-papiers (proposé tant que « Profils des joueurs » est dans le menu). Une fois enregistrée, la clé est effacée du presse-papiers s'il la contient encore. La clé est gardée dans le trousseau macOS et envoyée seulement aux serveurs de Riot. **Une clé de développement expire toutes les 24 heures :** les profils s'arrêtent le lendemain, jusqu'à ce que tu colles une nouvelle clé. « Supprimer la clé » l'efface. Éteindre le coach ou « Profils des joueurs » à l'écran de chargement arrête aussitôt les appels à Riot, et les profils s'en tiennent à dix appels toutes les dix secondes, la limite que les conditions de l'API de Riot fixent pour une clé de développement. Un profil montre le palier et la division du joueur en classée solo, son taux de victoire en classée solo avec son nombre de parties, et ses trois champions de plus haute maîtrise. Les joueurs ne sont désignés que par leur champion.
- **Premier pourcentage :** le premier pourcentage de l'écran de chargement appartient à l'interrupteur « Pourcentage de victoire en direct » du niveau « usage personnel ». Il demande un modèle entraîné : les poids provisoires livrés aujourd'hui sont refusés par l'application installée, qui n'en affiche donc aucun.
- **Plan de partie :** les lignes du plan viennent d'une table que le mainteneur construit à partir de parties classées publiques, avec `npm run coach:matches` puis `npm run coach:builds`. La table livrée aujourd'hui est vide : la sélection des champions n'affiche encore aucun plan, ne propose aucune page de runes et ne dit rien ; sa carte ne peut montrer que les points à travailler du champion choisi (voir « Après la partie »), sans phrase. Un plan demande au moins une ligne venue de la table ; le nom de l'adversaire seul n'affiche aucune carte. Rien n'est inventé.
- **Après la partie :** avec « Bilan d'après-partie » activé (il l'est avec le coach), une partie d'au moins cinq minutes se termine par un court bilan dans une petite fenêtre au-dessus du client, qui ne prend jamais un clic ni le focus. Il contient les points à travailler (morts, farm, vision, participation aux combats : un à trois, selon des règles fixes, sans IA), ton farm face à l'objectif du plan, les objets du plan face à la minute où tu les as eus, et ton score de vision, ta participation aux combats et, depuis l'écran de fin de partie du client, ta part des dégâts de l'équipe. Avec le modèle de pourcentage entraîné (pas encore livré), il dessine aussi la courbe du pourcentage de victoire avec ses bascules, jusqu'à trois ; une courbe sans bascule n'est pas dessinée. Le Sage ne dit que son signal en japonais ; le contenu est à l'écran. Dis « Grand Sage, cache » pour le masquer (« montre » pour le rappeler) : dit quand seul le bilan est là, « cache » ne masque que ce bilan, et la sélection des champions et la partie suivantes s'affichent comme d'habitude. Il se ferme à la sélection des champions suivante, au début d'une partie, au retour du client au salon ou à sa fermeture, ou après cinq minutes. Les points à travailler sont gardés par champion (voir [docs/PRIVACY.fr.md](docs/PRIVACY.fr.md)) et reviennent sur la carte de sélection quand tu choisis le même champion ; une carte qui les porte sans plan s'affiche sans phrase. Une sorte de point qu'une partie n'a pas pu juger (le farm sans objectif ou en support, les morts tôt non vues, la vision dans une partie de moins de 15 minutes, la participation avec moins de dix éliminations de l'équipe) garde le point de cette sorte d'avant pour ce champion. Pas de bilan pour une partie quittée, perdue de vue ou de moins de cinq minutes. L'interrupteur est « Bilan d'après-partie » dans les deux menus.
- **Pas encore vérifié :** rien n'a été vérifié sur un vrai client League ni sur les réponses en direct de Riot. Les faits sur le client et sur l'API web viennent de la documentation publique et sont marqués « à confirmer » dans le code.
- **Pourcentage de victoire (usage personnel) :** le niveau « usage personnel » (éteint par défaut, avertissement d'abord) ajoute une pastille sous l'horloge de la partie, avec le pourcentage de victoire en direct, et ces messages : « 62 % ▲ 6 · Baron pris », « Mort n° 3 · 62 → 55 % », « 5 contre 3 pendant 28 s ». Il y a deux interrupteurs, affichés seulement tant que l'usage personnel est activé : « Pourcentage de victoire en direct » (la pastille et les deux messages de pourcentage) et « Surnombre » (le message d'avantage en nombre). Un changement de pourcentage causé par ta propre mort est dit une seule fois, par la ligne de la mort. La cause donnée après un changement de pourcentage va toujours dans le même sens que ce changement, et un changement qui n'a pas pu être dit à temps n'est pas dit plus tard. Le pourcentage n'est pas encore dans l'application : les poids du modèle sont provisoires tant que le mainteneur ne l'a pas entraîné, donc la pastille et les deux messages de pourcentage n'apparaissent pas. Le message d'avantage en nombre (« 5 contre 3 pendant 28 s ») fonctionne dès maintenant. Le modèle est calculé sur ton Mac et entraîné hors de l'application, sur des parties classées publiques ; voir [docs/PRIVACY.fr.md](docs/PRIVACY.fr.md), section 2. Les mainteneurs le réentraînent avec `npm run coach:matches`, puis `npm run coach:train`, avec une clé développeur dans la variable d'environnement `RIOT_API_KEY`, jamais dans un fichier.
- **Cacher et montrer :** pendant une partie, pendant la sélection des champions ou à l'écran de chargement quand la carte est là, et tant qu'un bilan d'après-partie est ouvert (affiché ou masqué), dis « Grand Sage, cache » ou « Grand Sage, montre ». Caché, le coach n'affiche et ne dit plus rien, d'une partie à l'autre, jusqu'à « montre ». Dit quand seul le bilan d'après-partie est là, « cache » ne masque que ce bilan (voir « Après la partie »). Le reste du temps, ces mots ne sont pas captés et partent au Sage comme une demande ordinaire.
- **Position :** la position du coach peut être déplacée.
- **Commandes de terminal :** `npm run coach:record` enregistre une partie, `npm run coach:record-lcu` enregistre les réponses du client League, et `npm run coach:anonymise` et `npm run coach:anonymise-lcu` rendent anonymes les enregistrements. Détail : [docs/PRIVACY.fr.md](docs/PRIVACY.fr.md), section 2.
- **Règle de conduite :** le coach fait ce que font les autres aides League. Dès que Riot interdit une fonction, le Sage la retire.

## 6. Extension VS Code (battements)

L'extension envoie au Sage des battements de temps de travail, pour la croissance et les compétences de langage.

1. Application lancée, construis le paquet :

```sh
cd editors/vscode
npm install && npm run package
```

2. Installe-le :

```sh
code --install-extension grand-sage-battements-0.1.0.vsix
```

(`cursor` et `codium` fonctionnent de la même façon.)

3. Au premier fichier d'un projet, l'extension demande « Autoriser Grand Sage à observer ce projet ? ». Sans « Oui », rien n'est envoyé. Le choix se change avec la commande « Grand Sage : autoriser ou refuser l'observation de ce projet ».
4. « Grand Sage : pause / reprise de l'observation » coupe tout.
5. « Grand Sage : lecture des dépendances de ce projet » est une option distincte, par projet.

Ce qui part (vers `127.0.0.1` uniquement, avec un jeton local) : par battement, l'heure, le projet, le chemin relatif du fichier, le langage, la branche git, écriture ou non, l'éditeur. Et, si tu actives l'option, les noms des dépendances (`package.json`, `pyproject.toml`, `requirements.txt`, `Cargo.toml`, `go.mod`). Jamais le contenu des fichiers. Les fichiers ignorés par git, secrets ou protégés sont écartés.

**Agents IA.** Claude Code et Codex peuvent aussi faire compter leur travail : menu en anneau → « Agents ». Autres agents : voir [docs/agents.fr.md](docs/agents.fr.md). Leur temps apparaît en « dont agents » dans l’onglet Code de Croissance.

## 7. Confidentialité et sécurité

1. Mémoire, croissance, journal et temps de travail restent en local, dans `data/` (ignoré par git).
2. Le seul trafic sortant du Sage est celui de tes demandes vers Claude, via ta connexion Claude Code.
3. Le service voix n'écoute que `127.0.0.1:8765`, et les battements arrivent sur un port local protégé par un jeton (fichier en mode 0600).
4. Téléchargements ponctuels : modèles Whisper et RVC de base depuis Hugging Face, au premier usage.
5. Sauvegarde : désactivée tant que tu ne la configures pas. Si tu l'actives, `data/*.json` part chiffré (AES-256-GCM, clé dans le Trousseau macOS) vers un dépôt GitHub privé que tu fournis.
6. Mode de confirmation : voir 5.9 ; le Sage demande avant d'agir selon ce réglage.
7. Ne publie jamais ton `data/`, tes modèles `.pth`/`.index` ni ta sauvegarde.

Détail complet (inventaire des données, conservation, droits RGPD) : [docs/PRIVACY.fr.md](docs/PRIVACY.fr.md).

## 8. Développement

```sh
cd app && npm test && npm run typecheck           # TypeScript (vitest)
runtime/rvc-venv/bin/python -m pytest             # service voix, composants simulés
KMP_DUPLICATE_LIB_OK=TRUE OMP_NUM_THREADS=1 \
  runtime/rvc-venv/bin/python -m pytest -m integration   # vrais VOICEVOX / RVC / Whisper
cd editors/vscode && npm test
```

Les plans et spécifications sont dans `docs/` (`docs/superpowers/plans/`, `docs/ameliorations.md`). Le détail du protocole du service est dans `voice/README.md`.

graphify est un outil facultatif de navigation du code (`graphify-out/`) : il n'est pas nécessaire pour utiliser ou construire le projet.

Les prototypes de `prototypes/sage-screens/` ne livrent aucun audio : `npm run dev`, `check` et `render` le génèrent d'abord à partir de ta propre configuration de voix (`gen_voice.py` ; les couches indisponibles sont ignorées avec un message).

## 9. Licence et avertissement

**MIT** — voir [LICENSE](LICENSE). La licence MIT ne couvre que le code source original de ce projet ; elle n'accorde aucun droit sur une marque, une illustration, une voix, un modèle ou des données tierces.

Grand Sage est un **projet de fan non officiel et non commercial**. Il **n'est ni affilié, ni soutenu, ni approuvé** par les ayants droit de l'œuvre qui inspire le personnage.

- **Le dépôt ne contient aucune voix, aucun modèle de voix et aucun audio tiers.** Chaque utilisateur fournit les siens (voir la section 4) et respecte les conditions des outils et des voix qu'il choisit.
- Toute référence à une œuvre tierce sert uniquement à décrire le personnage et l'idée du projet.
- Si vous êtes ayant droit et que ce projet pose problème, ouvrez une issue : elle sera traitée rapidement.

*Fourni « tel quel », sans garantie d'aucune sorte. Cet avertissement ne constitue pas un avis juridique.*

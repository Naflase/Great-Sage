# IA locale, routeur sémantique et choix du fournisseur : conception

Date : 2026-11-01. Projet « IA locale » du Grand Sage. Rédigé après un échange avec l'utilisateur (décisions de l'utilisateur marquées **[U]**, décisions du rédacteur marquées **[R]**).

## 1. Intention

Aujourd'hui, toute demande adressée au Sage passe par Claude (Agent SDK) : le classement en mode analyse / exécution, puis le travail. Seules deux phrases échappent à Claude (`core/quick.ts` : « ouvre / lance X » pour les raccourcis, « ferme » pour le panneau). « Quelle heure est-il ? » appelle Claude. Si Claude est indisponible, le Sage ne fait rien.

L'utilisateur veut :
1. **[U]** choisir qui fait le gros du travail : Claude, Codex, ou une IA locale seule qui fait tout, comme le ferait Claude ou Codex ;
2. **[U]** qu'une IA locale soit installée à côté, et prenne les demandes très simples (heure, météo, Wi-Fi disponibles, nombre de fichiers, commandes simples de terminal), choisies grâce à un modèle sémantique qui comprend l'intention ;
3. **[U]** que Claude ou Codex soient réservés aux tâches complexes qui demandent de la puissance : coder, faire du design, analyser un projet ;
4. **[U]** que si ni Claude ni Codex ne sont disponibles, l'IA locale gère le texte et les demandes ;
5. **[U]** que le modèle local s'adapte aux performances du PC ;
6. **[U]** que ce choix se fasse au tout début de l'initialisation du projet (premier lancement).

Pourquoi : un Sage qui répond à l'heure sans réveiller un modèle distant est plus rapide, ne consomme pas le quota Claude, marche hors connexion, et reste utile quand l'abonnement est épuisé.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Un écran de choix du fournisseur au premier lancement (maquette A retenue, §4).
- Une couche « fournisseur » commune : le cerveau parle à Claude, à Codex ou à l'IA locale par la même interface.
- Un routeur sémantique devant tout le reste : demande simple → IA locale, demande complexe → fournisseur principal.
- Une IA locale qui comprend, répond, et exécute des actions simples, sous un système de permissions à trois niveaux (§6).
- Détection de la puissance du PC et choix de la taille du modèle.

**Non-objectifs**
- Faire coder ou faire du design à l'IA locale tant qu'elle n'est pas en mode « IA locale seule » (elle le fait alors, à ses risques, avec un avertissement : un petit modèle code moins bien).
- Entraîner ou affiner un modèle.
- Réécrire la politique de sécurité : celle du Sage est réutilisée.

**Anti-objectifs (échec même si ça marche techniquement)**
- Une demande qui devrait aller à Claude est envoyée à l'IA locale et reçoit une mauvaise réponse sans que l'utilisateur le sache.
- L'IA locale exécute une action dangereuse sans confirmation hors du niveau « contrôle total ».
- Le Sage envoie du contenu d'un projet à un service sans que l'utilisateur l'ait autorisé (le modèle local reste sur le PC ; la météo n'envoie que la ville).
- Le premier lancement bloqué parce qu'un téléchargement échoue.
- **[U]** Rien d'autre n'a été cité comme « grimaçant » : à revoir plus tard.

## 3. Contraintes

- Le Sage est une application Electron + TypeScript (`app/`), plus un service voix Python. Il tourne aujourd'hui sur macOS (Apple Silicon). Tout nouveau code suit les règles du projet : textes en français et en anglais (parité testée), TDD, aucun chemin ni contenu dans les journaux, données chiffrées au repos quand elles sont personnelles.
- Tout téléchargement est visible, annulable, sans bloquer le premier lancement.
- Les règles existantes de confirmation et de zones protégées (`protectedRoots`, `privateFiles`, politique du cerveau) restent la source unique de vérité.

## 4. Premier lancement : le choix du fournisseur **[U]**

Écran « Qui doit réfléchir pour toi ? », au début de l'initialisation, sous la forme de **trois cartes (maquette A)** :
- **Claude** : état « trouvé et connecté » ou non ; recommandé si disponible.
- **Codex** : état « non installé » ou connecté, avec un lien d'aide.
- **IA locale** : « ce PC peut la faire tourner », avec la taille de modèle proposée selon la mémoire et la puce.
- Le Sage recommande une carte. Une case « IA locale pour les demandes simples » est cochée par défaut sur Claude et sur Codex **[R]**.
- Le choix se change dans les réglages. Si le fournisseur choisi tombe en panne, le Sage le dit et passe à l'IA locale.

Le téléchargement du modèle local démarre à la fin de cet écran, avec une barre de progression, et peut être reporté **[R]**. Tant qu'il n'est pas terminé, le Sage fonctionne avec le fournisseur choisi, sans routage local. Si l'IA locale est le seul choix et que le téléchargement n'est pas fini, le Sage le dit et attend.

## 5. Routage **[U]** (partage du travail) et **[R]** (mécanisme)

Chaque demande passe d'abord par le routeur sémantique, qui sort deux choses : une **intention** et une **difficulté**.
- Simple (heure, météo, Wi-Fi, comptage de fichiers, commande simple de terminal) → IA locale.
- Complexe (coder, corriger un bug, design, analyse de projet, tout ce qui modifie du code) → Claude ou Codex, **même si la phrase est courte**.
- Dans le doute, ou sous un seuil de confiance, la demande part au fournisseur principal, jamais à l'IA locale **[R]**.
- Fournisseur principal indisponible (quota épuisé, hors ligne, déconnecté) : les demandes simples vont à l'IA locale, et le Sage le dit **[U]**. Une demande de code ou de modification n'est jamais exécutée seule : le Sage la **propose** à l'IA locale avec un avertissement (un petit modèle code moins bien), et l'utilisateur accepte ou refuse **[U]**.
- Mode « IA locale seule » : tout va à l'IA locale.
- Le routeur n'envoie jamais à l'IA locale une demande qui peut modifier du code d'un projet, sauf en mode « IA locale seule » **[R]**.
- Les raccourcis existants (`quick.ts`) et les mots de commande (mode direct, pause, apprentissage…) restent traités avant le routeur : ils sont déterministes.

## 6. Permissions de l'IA locale **[U]**

Trois niveaux, réglables à tout moment dans les réglages :
- **Manuel** : chaque action demande une confirmation, même une lecture.
- **Automatique** : les actions sans risque (lecture, heure, météo, compter, lister) s'exécutent seules ; les actions à risque (supprimer, écraser, installer, envoyer sur Internet) demandent confirmation. Niveau par défaut **[R]**.
- **Contrôle total** : tout s'exécute sans demander. Activation explicite avec avertissement clair, et rappel périodique **[R]**.

**Refus qui ne se désactivent jamais, même en contrôle total [U]** : les commandes très dangereuses (par exemple `rm -rf *`, ou toute destruction visant un dossier système ou le dossier personnel entier) et les zones protégées (clés, mémoire du Sage, dossiers déjà protégés par `protectedRoots`). Le Sage refuse, et dit pourquoi.

Le niveau ne s'applique qu'à l'IA locale ; Claude et Codex gardent leur politique actuelle **[R]**. En cas de doute sur le risque d'une commande, le Sage demande **[R]**. L'IA locale ne produit jamais de commande exécutée directement depuis du texte brut : sa sortie est validée contre une liste de formes autorisées avant toute exécution, et la commande est montrée à l'utilisateur quand la confirmation est requise **[R]**.

## 7. Ce qui est laissé au réalisateur, et mes choix **[R]**

L'utilisateur a laissé le choix technique. À valider ou changer avant le plan (versions et modèles à vérifier au moment du plan, pas figés ici) :
- **Exécution du modèle** : un moteur embarqué dans l'application (type `node-llama-cpp`, modèles au format GGUF), plutôt qu'un service externe à installer. Un seul programme à installer, détection du GPU (Metal sur Mac) et repli processeur inclus.
- **Taille du modèle selon le PC** : trois paliers (petit, moyen, grand), choisis à partir de la mémoire et de la puce ; le Sage propose un palier et l'utilisateur peut en choisir un autre. Une machine trop faible reçoit « l'IA locale ne peut faire que le routage et les réponses courtes » au lieu d'un échec.
- **Modèle sémantique du routeur** : un petit modèle d'embeddings multilingue (français, anglais), exécuté localement, comparant la phrase à des exemples d'intentions, plus un seuil de confiance. Les intentions simples sont des exemples versionnés dans le dépôt.
- **Fournisseur Codex** : via le CLI Codex déjà utilisé par l'utilisateur, détecté et lancé comme sous-processus.
- **Météo** : un service public sans clé, qui reçoit seulement la ville ; sans connexion, le Sage le dit.

## 8. Ordre de réalisation **[U]**

1. **Fournisseur au choix** : couche commune, Claude et Codex branchés, écran du premier lancement, réglages.
2. **Routeur sémantique** pour les demandes simples, indépendant du fournisseur.
3. **IA locale texte et réponses** : détection du PC, téléchargement, modèle.
4. **IA locale qui agit** : outils, commandes, permissions à trois niveaux, refus permanents.

Chaque étape fera l'objet de son propre plan ; la sécurité (étape 4) est revue au niveau « Sec » avant toute fusion.

## 9. Points restants

- La liste précise des demandes simples et leurs exemples en français et en anglais (seuls l'heure, la météo, les Wi-Fi, le nombre de fichiers et « commandes simples de terminal » sont cités par l'utilisateur).
- Ce qui compte comme « commande à risque » pour la confirmation du niveau automatique : à dériver de la politique existante du cerveau.
- Windows et Linux : hors périmètre tant que le Sage ne tourne que sur macOS.

## 10. Réponses à la relecture du réalisateur

Ces réponses viennent de la conversation avec l'utilisateur ou du code existant ; les choix du rédacteur sont marqués **[R]**.

1. **Limite entre « commande simple » et « modifie du code » [R].** Une commande est « simple » si elle passe `isSafeBash()` (`app/brain/policy.ts` : formes connues sans danger, sans métacaractères shell, sans chemin hors du projet). Tout le reste (`git commit`, `mv`, `npm install`, `sed -i`, `curl`…) est « à risque » selon `riskyBash()` et demande une confirmation, quel que soit le niveau sauf contrôle total. Le routeur n'envoie à l'IA locale que des demandes dont la commande attendue est de cette catégorie « simple » ; v1 : lecture seule (`ls`, `wc`, `df`, `networksetup`…).
2. **Politique de sécurité.** Le cerveau classe déjà des commandes shell brutes : `riskyBash`, `dangerousBash`, `isSafeBash` dans `app/brain/policy.ts`. L'IA locale les réutilise, sans second moteur de validation. Correspondance des niveaux **[R]** : *Manuel* = confirmation `toujours` ; *Automatique* = confirmation `risque` ; *Contrôle total* = aucune question, mais `dangerousBash` et les zones protégées sont refusées sans appel (alors qu'aujourd'hui `dangerousBash` demande encore après « oui pour tout » : le refus permanent est un nouveau comportement propre à ce niveau).
3. **Capacité en « IA locale seule » [U + R].** L'utilisateur a demandé une IA locale qui fait tout comme Claude ou Codex : c'est donc une **boucle d'agent avec outils** (lire, écrire, exécuter) dont les outils sont portés par le Sage, sous la même politique. Elle arrive à l'étape 4. L'étape 3 se limite au texte et aux réponses.
4. **Contrat de fournisseur [R].** Un fournisseur reçoit une demande et émet le flux d'événements existant (`app/brain/events.ts` : session, mode, tool, denied, confirm, done, failed, stopped). Claude (Agent SDK) l'émet déjà. Codex et l'IA locale sont adaptés pour l'émettre. Le cerveau et l'interface ne changent pas. Le classement analyse / exécution reste fait par le fournisseur principal ; en « IA locale seule » il est fait par l'IA locale.
5. **Codex.** Le Sage ne pilote pas Codex aujourd'hui : `app/core/agents.ts` ne fait que recevoir ses battements. Le pilotage par CLI (mode non interactif, sortie en flux, confirmations) est à vérifier au début de l'étape 1. Si Codex n'est pas contrôlable de façon fiable, l'étape 1 le limite à l'analyse en lecture seule.
7. **Routeur [R].** Cibles de v1 : aucun faux « simple » toléré sur un jeu de demandes de code ou de modification (test d'acceptation bloquant), latence de décision sous 200 ms sur Apple Silicon, jeu d'exemples versionné d'au moins 20 par intention en français et en anglais. Le modèle d'embeddings est téléchargé avec le modèle local (pas embarqué dans l'installeur) ; tant qu'il manque, tout va au fournisseur principal.
8. **Utilisateurs existants [R].** Aucune migration silencieuse : l'installation existante garde Claude, et l'écran de choix s'affiche une fois à la prochaine ouverture, ignorable. Le réglage va dans les réglages applicatifs (non chiffré : ce n'est pas une donnée personnelle).
9. **Plateforme et poids [R].** v1 : macOS Apple Silicon seulement. Sur Mac Intel, l'IA locale n'est pas proposée et le Sage le dit. Les paliers de modèle affichent leur taille avant le téléchargement ; l'utilisateur confirme.

## 11. Question tranchée par l'utilisateur

6. **Fournisseur principal indisponible, demande de code reçue : proposer [U].** Le Sage propose à l'IA locale, avec un avertissement, et l'utilisateur accepte ou refuse. Appliqué au §5. Le §4 (« le Sage passe à l'IA locale ») s'entend de la même façon : pour une demande simple, il bascule ; pour du code, il propose.

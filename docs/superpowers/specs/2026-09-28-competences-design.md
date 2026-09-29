# Compétences, rareté et compétences émergentes (projet 5) — conception

**Date :** 2026-09-28
**Statut :** conception validée ; décisions de relecture intégrées le 2026-09-28 (voir §11)
**Catalogue :** `2026-09-28-competences-catalogue.md` (100 compétences, conditions, fusions, effets)
**S'appuie sur :** croissance (compétences actuelles, évolution en Raphael), mémoire apprise, réessai, menu en anneau, annonces combo 2

## 1. Intention

Donner au Sage de vraies compétences, rangées par rareté comme dans l'anime, obtenues par l'usage, qui **évoluent** et **fusionnent**, et qui changent vraiment ce qu'il sait faire. Au-delà d'un catalogue de 100 compétences, le Sage **invente** des compétences à partir de ce que tu fais concrètement : leur nombre n'a pas de fin.

### Ce que l'utilisateur a choisi
- Rareté : **les deux** — plaisir (titre, couleur, annonce) **et** capacités réelles.
- Obtention : **usage → évolution → fusion** ; **Résistances** par échecs répétés d'un même type ; **Intrinsèques** dès le départ.
- Capacités : **endurance et nouvelles aptitudes**, avec la règle : **aucune compétence ne réduit la sécurité d'elle-même** ; celles qui touchent aux permissions sont débloquées mais **activées par l'utilisateur** ; les actions dangereuses restent toujours demandées.
- Catalogue de **100** compétences (voir le catalogue), puis **compétences émergentes illimitées**.
- Compétences émergentes : **titre + un petit effet sûr** pris dans une liste fixe (raccourci vocal, mémoire ciblée, conseil, et pour une Résistance un rappel à Claude) ; Claude n'invente que le **nom** et la description.
- Le Sage dit comment obtenir une compétence **seulement si on le demande**, selon son niveau (§3 bis).
- La fenêtre **Croissance affiche** les compétences ; **ni renommer ni supprimer**.

## 2. Rangs

| Rang | Couleur | Kanji de l'annonce |
|---|---|---|
| Intrinsèque | turquoise | 固有 |
| Courante | vert | 獲得 |
| Extraordinaire | bleu | 進化 |
| Unique | violet | 統合 (fusion) / 固有 (Grand Sage) |
| Ultime | or | 究極 |
| Origine | blanc nacré | 起源 |
| Résistance / Annulation | argent | 耐性 / 無効 |

Annonce : le combo 2 validé (kanji des côtés → éclat en losange) avec la couleur du rang ; une Ultime ou une Origine a une annonce plus longue (l'éclat doré de l'évolution, sans flash). Voix : 「獲得。<nom>。」, 「進化。<nom>。」, 「統合。<nom>。」, 「耐性獲得。<nom>。」.

- **Durée** : l'annonce reste à l'écran au moins le temps de son héraut — **4,2 s**, **6,4 s** pour une Ultime ou une Origine — même quand la phrase dite est plus courte (1 à 2 s). « Stop » / Échap l'arrêtent toujours tout de suite.
- **Confort des yeux** : pour les rangs pâles (argent des Résistances, nacre de l'Origine) et l'annonce longue, les rayons montent lentement (≥ 1 s) jusqu'à une opacité de 0,7 au plus ; jamais d'éclat rapide et lumineux, jamais de flash.

## 3. Obtention

- **Condition d'usage** : un compteur atteint un seuil (catalogue).
- **Évolution** : la compétence de rang inférieur est possédée **et** son compteur atteint le seuil suivant ; la compétence évoluée **remplace** l'ancienne dans l'affichage (l'ancienne reste dans l'historique).
- **Fusion** : les deux (ou trois) compétences sources sont possédées (+ Raphael pour les Ultimes) ; la fusion les **absorbe** (elles restent dans l'historique, leurs effets sont inclus dans la nouvelle).
- **Résistance** : un type d'échec traversé N fois ; **Annulation** : évolution d'une Résistance.
- Vérification à chaque fin de tâche, au démarrage et au « oui » de l'évolution ; plusieurs obtentions à la fois sont annoncées l'une après l'autre au repos.

### Obtention selon le niveau
- Les **Ultimes** et l'**Origine** ne s'obtiennent qu'une fois le Sage devenu **Raphael**. Avant, leurs conditions peuvent être remplies, rien n'est accordé ; elles le sont à la première vérification après l'évolution.
- Les conditions peuvent dépendre de la puissance : une compétence du catalogue peut avoir une **condition sous Raphael**, plus facile, valable seulement après l'évolution, en plus de sa condition habituelle. Elle ne concerne que **8 Uniques** (une de leurs sources + un seuil plus bas de la mesure de l'autre), listées dans le catalogue. Donnée du catalogue, jamais un calcul caché.
- Le rang d'une compétence émergente suit toujours ses propres règles (§5).

### Compteurs ajoutés (en plus des compteurs actuels)
Par outil (lectures, recherches dans le code, fichiers modifiés, commandes, pages web, recherches web), tâches par tranche horaire, jours d'affilée, projets, raccourcis ajoutés / ouverts, conversations continuées, oublis, récits, améliorations acceptées, suggestions acceptées, réussites après reprise, « tout accepter », demandes au clavier / à la voix, cartes Notice, heure demandée, menu ouvert, échecs par type (réseau, délai « continuer ? », refus, tests rouges puis verts, « répète »), sessions de plus de 2 h, sauvegardes réussies.

- Les compteurs par outil comptent **toutes les tentatives** d'une tâche qui finit par réussir (ces actions ont bien eu lieu) ; une tâche échouée ne compte aucun outil ; les améliorations du code du Sage ne comptent rien.
- « Cartes Notice » : les rapports de tâches **réussies** qui commencent par 告 ; un rapport d'échec n'en est pas une.
- « Suggestions acceptées » : les suggestions **proposées** que tu acceptes ; « améliore-toi » n'en est pas une.

## 3 bis. Connaissance selon le niveau

Le Sage dit comment obtenir une compétence **seulement si on le lui demande**, et ce qu'il en sait dépend de son niveau. La fenêtre Croissance ne montre jamais ce qui vient.

### Questions à la voix
- « comment obtenir <compétence> ? » / « conditions pour <compétence> » — seulement si <compétence> est un nom du catalogue (ou dit « la compétence … ») ; sinon c'est une demande ordinaire pour Claude (« comment obtenir un token GitHub »). La réponse ne répète jamais les mots entendus : un nom inconnu donne « Je ne connais aucune compétence de ce nom. »
- « quelles compétences puis-je obtenir ? » — au plus **3** compétences à portée, les plus proches d'abord, avec où il en est.
- Réponses dans le style du Sage : ligne japonaise fixe (「解。…」) et sous-titre français.

### Ce que sait chaque niveau
| Rang demandé | Grand Sage | Raphael |
|---|---|---|
| Courante, Extraordinaire, Résistance / Annulation | condition complète + progression | tout |
| Unique | un indice vague : les compétences qui s'y rencontrent, sans seuil ni condition sous Raphael | tout, condition sous Raphael comprise |
| Ultime, Origine | 「解析不能。」 — « Analyse impossible — mon niveau est insuffisant. » | tout |

Les compétences émergentes ne se prédisent pas. Rien de cela ne touche la politique des actions dangereuses (`brain/policy.ts`).

## 4. Effets

| Type | Règle |
|---|---|
| **[Titre]** | nom, annonce, place dans Croissance |
| **[Bonus]** | un paramètre augmente : faits retenus, leçons, tentatives, étapes par tâche, délai avant « continuer ? », durée de la conversation, points de croissance, seuil d'apprentissage des variantes du nom, reprises réseau. Le plus fort bonus d'un même paramètre s'applique (pas de cumul) |
| **[Aptitude]** | un nouveau comportement de l'application |
| **[Activation]** | débloque une option à **activer dans le menu ◇ / l'anneau** ; désactivée par défaut |

Aucun effet ne change la politique des actions dangereuses (suppression, git irréversible, hors projet, fichiers sensibles…).

## 5. Compétences émergentes

### Détection (à chaque fin de tâche)
Une **signature** est calculée pour chaque tâche réussie à partir de données locales : dossiers et types de fichiers touchés, outils utilisés, mots-clés de la commande (sans secrets), tranche horaire et jour de semaine / week-end. *(Les « sites ouverts » sont reportés : pas encore de raccourci qui relance un site depuis une tâche.)* Une signature qui revient **5 fois en 14 jours** (même projet) et qui n'a pas encore de compétence devient **candidate**. Types :
- **action répétée** (même demande reformulée) → effet **raccourci vocal** ;
- **zone de travail** (mêmes dossiers / fichiers / technologie : `migrations/`, `*.tsx` + `react-bootstrap`…) → **mémoire ciblée** ;
- **moment récurrent** (même action au même moment de la semaine) → **conseil** ;
- **échec puis réussite du même type** (ex. erreurs `tsc`) → **Résistance** avec deux effets : le **conseil** dit au repos (« je vérifie avec `tsc` avant de dire terminé ») **et** un **rappel** à Claude. Le vérificateur n'est jamais recopié d'un texte d'échec : il est choisi dans une **liste fermée** (`tsc`, `eslint`, `vitest`, `jest`, `pytest`, `mypy`, `ruff`, `npm test`, `npm run build`, `npm run lint`, `cargo test`, `go vet`).

### Création
- Au plus **une nouvelle compétence émergente par jour** (le reste attend son tour) ; **aucune limite totale**.
- Nom : **appel isolé à Claude, sans aucun outil** (comme le récit), avec la signature présentée comme **données** ; il renvoie `{ kanji, nom, description }` (courts). Filtre de secrets et de permissions sur le résultat ; repli local si Claude échoue (« 熟練 Spécialiste de <dossier> »). Le nommage a lieu **seulement à la fin d'une tâche réussie**, jamais au démarrage.
- Identifiant : `em:<n>` avec *n* = le plus grand numéro déjà utilisé (compétences, sources, absorptions, historique) + 1.
- **Claude ne choisit jamais l'effet** : il découle du type de signature (liste ci-dessus).

### Effets sûrs
- **Raccourci vocal** : une phrase courte (« Grand Sage, nouvelle route ») relance **ta demande habituelle** comme une tâche normale (mêmes confirmations, même politique, même réessai). La phrase est proposée par Claude, vérifiée (2 à 4 mots, pas déjà utilisée par une commande ou un raccourci existant).
- **Mémoire ciblée** : une note de projet rattachée à la compétence (fichiers, commandes, pièges vus), ajoutée au contexte de Claude **uniquement** quand une tâche touche la même zone, dans le bloc de données « Mémoire du Sage » ; chaque fichier, chaque commande et la note entière passent par le filtre de secrets **et** le filtre de permissions (un nom de fichier qui ressemble à un ordre est écarté).
- **Conseil** : une proposition au bon moment (au repos, après une annonce, comme les suggestions : au plus une par jour), jamais une action. Un conseil lié à un moment (y compris hérité par une fusion) n'est dit qu'à ce moment.
- **Rappel** (Résistances) : une phrase écrite par l'application, **hors** du bloc « Mémoire du Sage » (ce bloc dit à Claude d'ignorer toute note qui demande d'agir) : « Rappel du Grand Sage : des erreurs <outil> sont déjà revenues dans ce projet ; avant de dire terminé, vérifie avec <outil>. » Modèle fixe, <outil> pris dans la liste fermée (vérifié deux fois), seulement en mode Exécution.

### Évolution et fusion des émergentes
- **Évolution** : la même signature revient **30 fois** de plus → rang Extraordinaire, nouveau nom par Claude ; la mémoire ciblée s'enrichit, le raccourci peut enchaîner une étape de plus.
- **Fusion** : deux émergentes Extraordinaires du **même projet**, souvent utilisées la **même semaine** → une Unique émergente (nom par Claude) ; effet : un raccourci qui enchaîne les deux demandes, et les deux mémoires ciblées réunies.
- Une émergente peut aussi fusionner avec une compétence du catalogue quand leurs zones se recouvrent (même règle).
- Les émergentes ne deviennent jamais Ultimes ni Origine d'elles-mêmes (ces rangs restent ceux du catalogue).

## 5 bis. Observation du code par battements (sans parler au Sage)

Inspiré de WakaTime, mais **entièrement local** : le Sage apprend de ton travail dans l'éditeur, même quand tu ne lui parles pas.

### Battements
- Une **extension d'éditeur** envoie un battement au Sage à chaque événement utile : fichier ouvert, modifié, enregistré ; au plus **un toutes les 2 minutes par fichier** tant que rien ne change.
- Contenu d'un battement : `{ time, project, file (chemin relatif au projet), language, branch, isWrite, editor }`. **Jamais** le contenu des fichiers, les frappes, la position du curseur ni l'écran.
- Transport : HTTP `POST http://127.0.0.1:<port>/battement`, avec un **jeton local** (fichier `~/Library/Application Support/Grand Sage/battements.json`, lisible par l'utilisateur seulement) : un autre programme ne peut pas injecter de faux battements.
- **Protocole commun à tous les éditeurs** ; première extension : **VS Code** (et ses dérivés : Cursor, VSCodium) ; JetBrains, Xcode… plus tard avec le même protocole.

### Consentement et garde-fous
- **Projet par projet** : la première fois, l'extension demande « Autoriser Grand Sage à observer ce projet ? » (Oui / Non, retenu). Rien n'est envoyé pour un projet non autorisé.
- **Barre d'état VS Code** : « ◇ Grand Sage · observe » / « en pause » ; un clic met en pause.
- Jamais de battement pour les fichiers ignorés par git, `.env*`, clés et fichiers sensibles (même règle que la politique de sécurité) ; chemins passés par le filtre de secrets.
- Tout reste **local** (`data/`), inclus dans la sauvegarde chiffrée ; les battements bruts sont gardés **14 jours**, seuls les totaux (temps par jour, langage, projet) restent.
- **Lecture des fichiers de dépendances** (`package.json`, `pyproject.toml`, `requirements.txt`, `Cargo.toml`…) pour reconnaître les frameworks : **option séparée**, par projet, désactivée par défaut ; seuls les **noms** des dépendances sont retenus.

### Temps de travail
Comme WakaTime : des battements séparés de **moins de 15 minutes** forment du temps continu. Totaux par jour, langage, projet, dossier, tranche horaire.

### Compétences de langage (apprentissage continu)
- Chaque langage a sa compétence, créée au **niveau 1 après 5 h** ; nom et kanji par Claude (appel isolé, sans outil ; repli local : « 熟練 Pratique de <langage> »).
- **Niveaux sans plafond** : le niveau *n* est atteint à **5·n² heures** (1 : 5 h, 2 : 20 h, 3 : 45 h, 4 : 80 h, 10 : 500 h…).
- Rang : niveaux 1–2 **Courante**, 3–5 **Extraordinaire** (nouveau nom), 6 et plus **Extraordinaire** qui peut **fusionner** (avec un framework, une compétence de tests, une émergente du même projet) en Unique.
- Effet : **mémoire ciblée** du langage (tes conventions vues dans les battements : dossiers, frameworks, outils de test) ajoutée au contexte de Claude quand une tâche touche ce langage.
- Frameworks (si l'option est activée) : même mécanisme que les langages, à partir du temps passé dans les fichiers qui les utilisent.

### Signaux pour les émergentes
Les battements alimentent aussi la détection du §5 (zones de travail, moments récurrents, alternance code / tests), avec les mêmes seuils et le même rythme d'une nouvelle émergente par jour.

### Croissance
Le temps de code donne des points (1 point par 10 minutes de travail), et Croissance affiche le temps par langage (semaine, total) à côté des compétences.

## 6. Croissance (affichage)

La fenêtre / l'annonce Croissance affiche **seulement les compétences possédées**, **par rang** (Origine, Ultimes, Uniques, Extraordinaires, Courantes, Résistances, Intrinsèques), chacune avec kanji, nom, effet, date ; les émergentes ont une petite marque « émergente ». **Rien de ce qui vient** (pas de liste « Prochaines ») : pour le savoir, on le demande au Sage (§3 bis). Défilement si la liste est longue. Aucune action (ni renommer, ni supprimer). Les compétences à activer ont un interrupteur **dans le menu ◇ / l'anneau**, pas dans Croissance.

## 7. Phases

1. **Socle** : rangs, compteurs, catalogue (titres et bonus chiffrés, conditions sous Raphael), évolutions / fusions / résistances, émergentes (détection, nom, effets sûrs, évolution, fusion), annonces par rang, affichage Croissance, connaissance selon le niveau (§3 bis).
1 bis. **Battements** : serveur local, extension VS Code (consentement par projet, pause, filtres), temps de travail, compétences de langage et leurs niveaux, frameworks (option), signaux pour les émergentes.
2. **Aptitudes** du catalogue (bonjour du matin, récits hebdomadaire / mensuel, rappel de pause, propositions de raccourcis, lignes d'amélioration proposées, relecture de ses modifications, découpage en étapes, proposition de la suite…).
3. **Activations et grandes compétences** : sous-agents, web sans confirmation, « tout accepter » proposé, routines planifiées validées, Prédiction.

Chaque phase a son plan ; les compétences d'une phase non encore faite sont obtenues et affichées avec la mention « effet à venir ».

## 8. Données

`data/croissance.json` (existant) gagne : compteurs détaillés, compétences `{ id, rang, nom, kanji, description, effet, origine: "catalogue" | "emergente", date, sources?, signature? }`, historique des évolutions / fusions, signatures candidates (compteur + dates, 14 jours glissants), raccourcis vocaux et mémoires ciblées des émergentes. Les anciennes compétences (6) sont reprises comme Courantes. Sauvegarde chiffrée existante incluse.

## 9. Erreurs

| Problème | Réaction |
|---|---|
| Claude ne répond pas pour un nom | repli local, la compétence est créée quand même |
| Nom proposé contenant un secret / trop long | refusé, repli local |
| Phrase de raccourci déjà prise | le raccourci n'est pas créé, la compétence garde les autres effets |
| `croissance.json` abîmé | mis de côté comme aujourd'hui |

## 10. Tests

- Catalogue : chaque condition, évolution, fusion ; ordre des annonces ; bonus appliqués (plus fort, pas de cumul) ; activations désactivées par défaut.
- Compteurs : chaque événement incrémente le bon compteur une seule fois ; les compteurs par outil comptent toutes les tentatives d'une tâche réussie ; améliorations exclues ; ni rapport d'échec compté comme carte Notice, ni « améliore-toi » comme suggestion acceptée.
- Émergentes : signature, seuil 5 / 14 jours, 1 par jour, nom isolé sans outil + repli, filtres, trois effets (le raccourci passe par la politique normale), évolution à 30, fusion, pas d'Ultime émergente.
- Sécurité : posséder toutes les compétences laisse chaque décision de `brain/policy.ts` inchangée ; mémoire ciblée filtrée (secrets et permissions, nom de fichier malveillant) ; le rappel n'est jamais dans le bloc de données et ne nomme qu'un outil de la liste fermée.
- Niveau : Ultimes / Origine jamais accordées avant Raphael puis accordées au « oui » ; condition sous Raphael seulement après l'évolution ; réponses du Grand Sage (complète, indice, 「解析不能。」) et de Raphael ; au plus 3 compétences à portée ; une question hors catalogue reste une demande pour Claude.
- Annonce : la phase reste « annonce » pendant tout le héraut (4,2 s / 6,4 s) et « stop » l'arrête aussitôt (test de comportement) ; montée lente des rayons pâles (test calculé sur les images-clés).
- Écran : annonces par rang (couleur, kanji), Croissance par rang sans rien de ce qui vient, marque « émergente », défilement.
- Battements : jeton obligatoire, projet non autorisé ignoré, fichiers sensibles jamais envoyés, 1 battement / 2 min / fichier, regroupement 15 min, niveaux 5·n², rétention 14 jours, dépendances seulement si l'option est activée (noms seulement).
- Extension VS Code : consentement, pause, aucun contenu envoyé (tests de l'extension).
- Bout en bout : une compétence du catalogue et une émergente obtenues en mode factice, avec captures.

## 11. Décisions (arrêtées avec l'utilisateur, 2026-09-28)

- **Catalogue** : validé tel quel.
- **Seuils** : ce sont des totaux (« Analyste + 100 analyses » = 100 analyses en tout).
- **« Possédée »** = obtenue un jour : une compétence absorbée est cachée dans Croissance mais compte encore pour les fusions et les bonus.
- **Stockage** : compétences du catalogue et émergentes sont rangées séparément dans `croissance.json`.
- **Intrinsèques** (et le Grand Sage) : virtuelles, toujours possédées, jamais stockées ni annoncées ; Raphael est possédé dès que l'évolution est faite.
- **Compteurs par outil** : toutes les tentatives d'une tâche qui réussit (§3).
- **Résistances émergentes** : conseil dit au repos **et** rappel à Claude, hors du bloc de données, modèle fixe, outil pris dans une liste fermée (§5).
- **Croissance** : seulement les compétences possédées, pas de « Prochaines » ; aucun nommage au démarrage.
- **Connaissance selon le niveau** et **obtention selon le niveau** (§3, §3 bis), 8 Uniques avec une condition sous Raphael (catalogue).
- **Fusion émergente + catalogue** : reportée à la phase 1 bis (il faut les zones des battements).
- **Signatures de moment** : tranche horaire (nuit < 5 h ≤ matin < 12 h ≤ après-midi < 18 h ≤ soir) + semaine / week-end ; « sites ouverts » reportés.
- **Couleurs des rangs** : intrinsèque `#5ff5e6`, courante `#6dffa0`, extraordinaire `#6aa8ff`, unique `#b98cff`, ultime `#ffd36b`, origine `#e9e1f2`, résistance `#c8d2dc`.
- **Erreurs réseau surmontées** (2026-09-29) : le compteur `echecsReseau` compte aussi les coupures réseau reprises dans une tâche (Résistance réseau) quand cette tâche réussit, une par coupure ; une tâche qui échoue finalement ne les compte pas, et les améliorations du Sage ne comptent rien.
- **Évolution d'une compétence émergente** (2026-09-29) : elle garde son historique d'usages (`usages` n'est pas remis à zéro), même si elle peut alors fusionner tout de suite.

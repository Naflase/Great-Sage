# Coach League of Legends — conception

Date : 2026-11-11. Projet 4 de la série « avant publication ». Décisions prises avec l'utilisateur en conversation ; ce qui est marqué *(mon choix)* a été tranché par le rédacteur et peut être revu.

## Pourquoi

L'utilisateur joue à League of Legends et dit avoir besoin d'aide « à toutes les parties », « dans les moments importants ». Il veut que le Grand Sage l'accompagne avant, pendant et après une partie, et surtout qu'il lui donne **un pourcentage de victoire en temps réel**. Le Sage doit prendre **le moins de place possible à l'écran** et ne jamais répéter ce que le jeu affiche déjà.

## Règle de conduite (décidée par l'utilisateur)

> On fait ce que font les autres logiciels d'aide à League (OP.GG, Porofessor, Mobalytics, Blitz). Dès que Riot interdit une fonction ou que ces logiciels la retirent, on la retire aussi.

Conséquences :
- Chaque fonction du coach a **son propre interrupteur** dans les réglages, pour pouvoir en couper une du jour au lendemain.
- Les données de partie viennent **uniquement** de l'API locale officielle « Live Client Data » de Riot (`https://127.0.0.1:2999/liveclientdata/…`), du client League (LCU) pour la sélection des champions, et de l'API web de Riot avec la clé personnelle de l'utilisateur. **Jamais** de lecture de la mémoire du jeu, d'injection, ni de capture d'écran analysée.
- **Exclus définitivement**, même si un autre logiciel le fait :
  - le suivi des ultimes ennemis (interdit par Riot depuis le 13 mars 2025, « automatically or manually ») ;
  - le suivi des sorts d'invocateur ennemis (retiré par OP.GG et Porofessor, interdit par le guide Overwolf) — pourra être rajouté derrière un interrupteur si les autres le remettent ;
  - toute estimation de la position ou des déplacements des ennemis (triche, refusée le 2026-10-20) ;
  - les ordres : le Sage énonce un fait ou propose deux ou trois choix, il ne dit jamais « rentre », « attaque », « va au dragon » ;
  - les calculs de MMR / Elo.

### Deux niveaux de fonctions

| Niveau | Fonctions | Par défaut | Version publique du Sage |
|---|---|---|---|
| **Courant** (fait par les autres logiciels) | rappels d'objectifs, faits d'or / sbires face à l'adversaire direct, choix d'objets, plan d'avant-partie, import des runes, profils des joueurs, bilan et courbe d'après-partie | activé quand le coach est activé | présent |
| **Usage personnel** (aucun autre logiciel ne le fait en partie) | pourcentage de victoire **en direct** (pastille + messages n° 2 et 3), message de surnombre (n° 4) | **éteint** | présent mais éteint, avec un avertissement clair à l'activation : zone grise, non validé par Riot, risque pour le compte *(mon choix : un interrupteur plutôt qu'une compilation séparée)* |

Le coach entier est lui-même éteint par défaut ; il s'active dans les réglages.

## Ce que le Sage fait

### 1. Avant la partie (sélection des champions)

- Détecter la sélection des champions par le client League (LCU). Cet accès est toléré par Riot mais non garanti : s'il échoue, le coach le dit une fois et continue sans plan d'avant-partie.
- Quand l'adversaire direct est connu (ou à défaut à la fin de la sélection), dire et afficher un **plan de match** court :
  - rapport de force du matchup ;
  - deux ou trois choix de runes et de premiers objets (toujours plusieurs choix) ;
  - quand le joueur est fort, quand il est faible ;
  - un objectif de sbires par minute.
- Proposer d'**importer les runes** d'un mot (« oui »), jamais sans accord.
- **Profils des joueurs** : rang, taux de victoire, champions favoris, par l'API web de Riot. En classé, la sélection des champions est anonyme et Riot interdit de lever cet anonymat : les profils n'arrivent donc qu'**à l'écran de chargement**, quand les noms sont publics, et seulement si une clé Riot valide est présente *(mon choix)*.
- **Premier pourcentage** : estimation de départ d'après les deux équipes, donnée à l'écran de chargement. C'est une prédiction de victoire : elle appartient au niveau **usage personnel**, éteint par défaut *(mon choix)*.
- Le plan fixe aussi la **liste d'objets prévue**, qui sert au message n° 5 pendant la partie.

D'où vient le contenu du plan (matchups, runes, objets) : laissé au constructeur, entre statistiques publiques agrégées et le cerveau du Sage (Claude) nourri de ces statistiques. Contrainte : hors ligne ou sans réponse, le coach ne bloque jamais l'entrée en partie.

### 2. Pendant la partie

**Affichage (maquette validée : option A).** Analyse faite sur des images d'une vraie partie en 1080p. Le jeu occupe en permanence le haut droit (score, K/D/A, sbires, chrono), le bas centre (sorts, objets, or), le bas droit (alliés, carte) ; par moments le haut gauche (cible), le bas gauche (discussion), le haut centre et le milieu droit (annonces).

- **Une pastille permanente** « 62 % ▲ » juste sous le chrono du jeu, à gauche du compteur d'images par seconde : environ 90 × 22 px en 1080p (0,1 % de l'écran). La flèche donne la tendance récente. Elle n'existe que si le pourcentage en direct est activé.
- **Une ligne brève** sous le compteur d'images, alignée à droite, visible 4 secondes puis effacée. Jamais plus d'une ligne à la fois.
- Rien d'autre. Pas de panneau, pas de barre.
- L'utilisateur peut tout masquer et réafficher à la voix (« cache » / « montre »).
- La pastille et la ligne laissent passer les clics vers le jeu.
- League doit être en mode « sans bordure » ou fenêtré ; en plein écran exclusif rien ne peut s'afficher. Le Sage le détecte si possible et l'explique une fois ; la voix continue de marcher.
- Positions exprimées relativement à l'écran pour tenir en 1080p, 1440p et sur écran Retina ; emplacement ajustable dans les réglages *(mon choix)*, car l'échelle de l'interface du jeu est réglable.

**Messages.** Chaque message est **affiché sur la ligne et dit à la voix** (décision de l'utilisateur : pas de règle de silence, y compris pendant un combat).

**Voix et langue (décision de l'utilisateur).** La voix reste celle du Sage, donc **japonaise** : elle sert de signal qui attire l'œil vers la ligne. Le sens est porté par **la ligne, écrite dans la langue choisie pour le Sage** (français, anglais, et toute langue ajoutée plus tard), comme les sous-titres actuels. Aucun second moteur de voix. Conséquence : en plein écran exclusif, où la ligne ne peut pas s'afficher, le coach ne transmet presque rien ; le Sage le dit une fois.

**Mode muet en jeu *(mon choix)*.** Depuis le projet 1, le Sage est muet et écrit quand un jeu est au premier plan (`app/core/outputMode.ts`). **Seuls les messages du coach passent outre** ; le reste du Sage (annonces, notes, confirmations) garde la règle actuelle. « cache » / « montre » et le « oui » des runes passent par l'écoute habituelle du Sage (mot d'éveil compris), sans micro supplémentaire. Un seul message à la fois ; si deux arrivent ensemble, le plus important passe d'abord, l'autre suit s'il est encore vrai *(mon choix)*.

| # | Déclencheur | Exemple de ligne | Niveau |
|---|---|---|---|
| 1 | Une minute avant un objectif qui pèse lourd : dragon quand une âme est en jeu, Baron, dragon ancestral, réapparition d'un inhibiteur | « Dragon 1:00 · âme en jeu » | courant |
| 2 | Le pourcentage bouge de 5 points ou plus | « 62 % ▲ 6 · Baron pris » | personnel |
| 3 | Mort du joueur | « Mort n° 3 · 62 → 55 % » | personnel (sans %, la ligne se réduit au compte des morts : *mon choix* de ne pas l'afficher du tout dans ce cas) |
| 4 | Surnombre : ennemis morts, as | « 5 contre 3 pendant 28 s » | personnel |
| 5 | Le prochain objet prévu au plan est payable | « Trinité payable » | courant |
| 6 | Cap franchi face à l'adversaire direct : or (estimé), sbires | « +400 d'or en objets sur Darius » | courant |
| 7 | Le profil de l'équipe adverse change | « 3 mages en face → Force de la nature ou Mercure » | courant |
| 8 | Bilan rapide à 10 et 20 minutes | « Sbires 6,2/min · plan : 7 » | courant |

Règles :
- Un objectif ordinaire sans enjeu (premier dragon…) ne déclenche rien : le jeu l'annonce déjà.
- Ne jamais répéter une donnée que le jeu affiche telle quelle (score, K/D/A, nombre de sbires, chrono, or, minuteurs de la carte).
- L'or adverse n'est pas donné par l'API : l'écart du message n° 6 est **estimé d'après la valeur des objets** et le texte le dit (« en objets »).
- Le message n° 6 ne dit plus « niveau 6 » : le guide de conformité League d'Overwolf interdit mot pour mot les notifications qui préviennent qu'un pic de puissance est atteint (« X champion has hit level 6 »).
- Le message n° 7 propose toujours au moins deux choix.
- Phrases dites : courtes, en japonais avec la voix du Sage ; la ligne affichée est dans la langue du Sage.
- Les seuils (5 points, 400 d'or, écart de sbires) sont des valeurs de départ, à régler par le constructeur après essais.

**Le pourcentage de victoire.** Calculé sur le Mac, à partir de ce que le tableau des scores montre : temps de jeu, kills par équipe, tourelles, inhibiteurs, dragons (et âme), Baron, Héraut / larves, niveaux, valeur des objets, et la composition des équipes.
- Modèle **entraîné une fois, hors de l'app, par le mainteneur** *(mon choix)* : un script du dépôt récupère des parties classées publiques (API match + timeline) avec une clé Riot de développement, entraîne le modèle, et le fichier de poids (petit) est commité et livré avec le Sage. L'app elle-même ne télécharge aucune partie et n'entraîne rien. Réentraînement manuel aux gros patchs ; région et tranche de rang au choix du constructeur, notées dans le fichier du modèle.
- Type de modèle laissé au constructeur ; il doit être petit et s'exécuter localement sans réseau.
- Honnêteté : proche de 50 % en début de partie, fiable surtout après 20 minutes. Le constructeur mesure la qualité (calibration) sur des parties mises de côté et l'écrit dans le bilan du projet ; un modèle mal calibré n'est pas livré.
- La même fonction sert au pourcentage en direct et à la courbe d'après-partie.

### 3. Après la partie

Ouvert à tous (niveau courant) :
- **Courbe** du pourcentage minute par minute, avec les trois moments où la partie a basculé (et ce qui s'est passé à chacun).
- **Plan contre réel** : sbires par minute et achats d'objets comparés au plan.
- **À retenir** : deux ou trois points à travailler, que le Sage rappelle avant la prochaine partie sur le même champion.
- Ce qui n'a pas sa place en partie va ici : balises, dégâts, participation aux kills.
- Le bilan s'affiche dans une fenêtre du Sage (style existant) et peut être résumé à la voix.

## Ce que l'utilisateur doit faire une fois

1. Activer le coach dans les réglages (et, s'il le veut, le niveau « usage personnel »).
2. *(Facultatif)* Donner une clé Riot au Sage pour les profils des joueurs (stockée comme les autres secrets du Sage, jamais dans le dépôt ni dans les journaux). La clé gratuite de développement **expire toutes les 24 heures** ; une clé permanente exigerait d'enregistrer un produit chez Riot, ce qui est hors périmètre. *(Mon choix, proposé à l'utilisateur)* : aucun enregistrement ; sans clé ou avec une clé périmée, seuls les profils s'éteignent, sans message d'erreur répété. Le pourcentage, les messages et la courbe n'ont besoin d'aucune clé (API locale + modèle livré).
3. La première fois : laisser tourner l'**enregistreur** pendant quelques vraies parties (voir premier lot).
4. Mettre League en mode « sans bordure ».

## Buts, non-buts, anti-buts

**Buts**
- Un pourcentage de victoire en direct, lisible d'un coup d'œil, qui prend 0,1 % de l'écran.
- Des messages rares, courts, utiles dans la minute, dits et affichés.
- Un bilan d'après-partie qui montre où la partie a basculé.
- Pouvoir couper n'importe quelle fonction immédiatement si les règles changent.

**Non-buts**
- TFT, ARAM, Arena et autres modes : seulement la Faille de l'invocateur (classé, normal). Dans un autre mode, le coach se tait.
- Windows : le Sage est une app macOS.
- Enregistrement vidéo, revue de rediffusion, coaching d'équipe.
- Faire valider le produit par Riot : à traiter séparément si le Sage devient public avec le coach (Riot demande alors d'enregistrer le produit).

**Anti-buts** (ce serait un échec même si ça marche)
- Faire courir à l'utilisateur un risque qu'il n'a pas choisi : toute fonction « usage personnel » activée sans avertissement, ou activée par défaut.
- Lire la mémoire du jeu ou donner une information que le joueur ne peut pas voir lui-même.
- Gêner le jeu : voler le focus, bloquer un clic, faire chuter les images par seconde, couvrir la carte ou les sorts.
- Dicter les décisions.
- Parler pour ne rien dire, ou répéter le jeu.

## Contraintes

- Projet existant : Electron + TypeScript, vitest, voix Python ; suivre l'architecture et les conventions en place (réglages, `t()` français + anglais, fenêtre superposée transparente qui laisse passer les clics, catégorie d'activité « jeu » déjà détectée pour League dans `app/core/activity.ts`, mode de sortie par contexte).
- Aucune nouvelle dépendance lourde sans nécessité ; le certificat auto-signé de l'API locale de Riot doit être vérifié avec le certificat racine publié par Riot, pas en désactivant la vérification.
- Confidentialité : les données de partie restent sur le Mac ; seuls partent vers Riot les appels à son API avec la clé de l'utilisateur, et vers le cerveau (Claude) ce qui sert au plan et au bilan. Le dire dans PRIVACY (fr + en).
- Tout texte venant de l'API (noms de joueurs, de champions) est une donnée non fiable : validée avant d'atteindre l'écran, la voix ou le cerveau.
- Tests sans jeu lancé : un faux serveur Live Client Data rejoue des parties enregistrées ; les tests e2e restent cachés (jamais de fenêtre sur l'écran de l'utilisateur).
- Sources des règles, à relire avant toute sortie : `developer.riotgames.com/policies/general`, `developer.riotgames.com/docs/lol` (Game Integrity), l'article Riot Support sur l'accès mémoire (6 octobre 2026), le guide de conformité League d'Overwolf.

## Laissé au constructeur

- Découpage en lots et ordre de livraison. Aucune partie enregistrée n'existe aujourd'hui : **le premier lot livre un enregistreur** de l'API locale (activé à la main, écrit des fichiers rejouables, noms de joueurs remplacés avant tout commit) que l'utilisateur lance pendant de vraies parties ; les tests s'appuient ensuite sur ces enregistrements. Suggestion pour la suite : (1) lecture de l'API locale + faux serveur + messages courants, (2) affichage en partie, (3) modèle de pourcentage + courbe d'après-partie, (4) avant-partie (LCU, plan, runes), (5) bilan complet.
- Type de modèle, variables exactes, fréquence de rafraîchissement.
- Source des statistiques de matchup et d'objets.
- Détails de l'interface des réglages et de la fenêtre de bilan (style du Sage).
- Compétences du catalogue à relier au coach, s'il y en a.

# Premier lancement du Grand Sage : intro, voix, nom, compétences

Date : 2026-10-11 · Statut : conception validée avec l'utilisateur, en attente de relecture écrite.

Les maquettes animées validées sont dans `onboarding-mockups/` (fragments HTML pour le compagnon visuel de brainstorming, plus les quatre schémas générés).

## 1. Objectif

Au premier lancement, l'utilisateur vit une courte cérémonie de création du Grand Sage :

1. une intro animée, racontée par la **Voix du Monde** (texte seul) ;
2. une vérification de la voix : où poser son modèle, avec un bouton **Rafraîchir**, et « Passer » toujours possible ;
3. la saisie de son **nom** (écrit), et le choix de laisser le Sage le dire ou non à voix haute ;
4. la remise des **compétences** : des compétences acquises (3 au minimum) qui dépendent de ses paramètres, puis la compétence unique **Grand Sage** (évolutive en Raphael), puis l'initialisation du Grand Sage.

Réussite = l'utilisateur arrive sur le bureau avec un Sage configuré (voix connue, nom choisi, compétences affichées), sans avoir ouvert un fichier de réglages, et sans jamais être bloqué (tout est passable).

Hors périmètre : traduction de l'interface (voir §9).

## 2. Parcours

| # | Écran | Contenu | Passer ? |
|---|---|---|---|
| 1 | Intro « Naissance » | étoiles, colonne de lumière, 告 dans un losange (« Notice. »), flash court, naissance de l'orbe du bureau avec un rebond, étiquette 大賢者 · GREAT SAGE | clic ou Échap |
| 2 | Vérification de la voix | deux lignes (moteur VOICEVOX, modèle RVC), encadré d'aide, boutons Ouvrir le dossier / Rafraîchir / Passer ; trois temps (absent, Rafraîchir mis en avant, trouvé → Continuer) | oui |
| 3 | Nom | la Voix du Monde demande « 名前を告げよ / Quel est ton nom ? » ; champ ; sceau 名 qui s'inscrit ; interrupteur « Le Sage peut dire mon nom à voix haute » ; bouton **Continuer** | oui |
| 4 | Fin de parcours | « 成功しました / Réussite » ; compétences acquises une à une ; révélation du Grand Sage ; « 大賢者 初期化中 » avec barre ; retour au bureau | clic ou Échap (résumé immédiat) |

La **Voix du Monde est du texte seul** (décision utilisateur). Aucune voix n'est requise pour terminer.

## 3. Direction visuelle

- Palette du Grand Sage, pas celle de Raphael : bleu nuit `#030814` / `#06101f`, turquoise `#7ff0e4`, anneaux blanc glacé, nébuleuse turquoise / indigo / violet / or discret. Le fond reste un seul dégradé constant, très doux.
- **L'orbe est celui du bureau** : on réutilise `miniMarkup("sage")` (`app/ui/mini.ts`), jamais un redessin. Le disque sombre verdâtre derrière l'orbe a été retiré (commit `fix(ui): remove the dark disc behind the Sage orb`).
- Les polices et les lueurs de l'écran « Notice » de l'évolution sont reprises (Georgia pour les titres, Menlo pour les étiquettes espacées, lueur bleue `rgba(120,180,255,.8)`).
- Les cartes de compétences suivent la grammaire de la vidéo de référence « Every Great Sage Game Menu » : bande noire aux bords incurvés, texte en gros caractères lourds avec petite traduction dessous, cadre à repères d'angle, étiquettes verticales, micro-texte de scan, rayons et losange blanc pour la compétence unique.
- **Aucune image générée** : la figure centrale de chaque compétence est un **schéma SVG écrit à la main** (traits fins ice-white et cyan sur noir, un seul aplat turquoise, aucune ombre ni particule), centré dans son anneau et doté d'une animation propre. Les cadres, repères, graduations et textes sont aussi du code.
- Rayons du tunnel : un disque plus grand que l'écran (180 % de sa plus grande dimension), jamais un rectangle qui tourne.

## 4. Séquence de fin (chronologie de la maquette, 26 s)

| Temps | Contenu |
|---|---|
| 0–3 s | tunnel bleu nuit / turquoise, étoile centrale |
| 3–5 s | cadre « 成功しました / RÉUSSITE » (centré, sans point final) |
| 5–13 s | bande noire, « Compétences acquises · 獲得スキル », une compétence à la fois : schéma dans un anneau gradué, code `ID 101 · ACQUISITION`, nom, micro-texte |
| 13–15 s | flash blanc |
| 14–20 s | nébuleuse, rayons blancs, panneaux flottants, losange noir avec schéma du Grand Sage et 大賢者 / Grand Sage |
| 20–24 s | « 大賢者 初期化中 / INITIALISATION DU GRAND SAGE », barre qui se remplit, puis l'orbe du bureau reprend |

**Carte de compétence animée (SVG autonome, 8 s dans la maquette ; 5,6 s dans la séquence)** : la bande s'ouvre depuis le centre, repères d'angle et étiquettes verticales, libellé « COMPÉTENCE ACQUISE · 獲得 », anneau puis schéma qui se trace et son mouvement propre, nom par balayage avec frange prismatique, code et micro-texte, balayage de lumière. Règles : tout élément est invisible avant son tour (opacité 0, bouts droits sur les traits tracés), aucun délai d'animation (les instants sont des pourcentages de la boucle), et un test échantillonne l'image à t = 0, 0,3, 0,6 et 1 s pour vérifier qu'aucun pixel d'accent n'apparaît avant l'ouverture de la bande. Modèle : `onboarding-mockups/skill-intro-horloge.svg` ; simulateur : `onboarding-mockups/05-simulation-parcours.html`.

**Transitions (décision)** : entre deux phases de la séquence (Réussite, carte de compétence, explication de l'effet, Grand Sage, initialisation, Terminé), le contenu sortant se **déchire en tranches avec la frange rouge et cyan** (0,5 s, par sauts), puis le suivant se reconstitue de la même façon (0,5 s). La carte et son explication se succèdent donc par un glitch, cohérent avec la frange prismatique des noms. Alternatives examinées et écartées : barre lumineuse, volets, fusion de l'anneau, zoom à travers (voir `onboarding-mockups/06-transitions-et-formes.html`).

**Cadre de « Réussite » et de « Terminé » (décision)** : un **carré** (jamais un rectangle), double filet turquoise qui se trace, sans graduations ni tirets ; kanji sur deux lignes (成功 / しました ; 了 seul), mot français en capitales espacées, légende en petit. Même cadre au début et à la fin.

**Cadres par famille (à adapter compcompétence par compétence, avec l'utilisateur)** : cadran pour la durée, arche d'horizon pour le moment, capsule pour la voix, carte à coin coupé pour le nom, hexagone pour la persévérance et l'effort, losange pour le Grand Sage. Le cadran à graduations de l'Horloge n'est plus le cadre commun à toutes les cartes.

Retirés à la demande de l'utilisateur : l'analyse des cinq intrinsèques une à une, la mention « Compétence unique », « Peut évoluer », le cadre « Compris ». Les cinq compétences intrinsèques restent possédées dès le départ (catalogue `DEPART`) ; elles ne sont simplement plus mises en scène.

Version « Réduire les animations » : image fixe avec les mêmes textes, sans tunnel, rayons ni flash. L'intro est passable (clic ou Échap) et ne se rejoue pas.

## 5. Règles de génération des compétences acquises

Les compétences acquises sont **déterministes** : mêmes paramètres, mêmes compétences. Elles s'ajoutent aux compétences existantes du catalogue (le Grand Sage et les cinq intrinsèques restent `DEPART`).

Paramètres mesurés localement pendant le parcours (aucun n'est envoyé à Claude) :

| Paramètre | Valeur | Compétence (kanji · nom) | Sens |
|---|---|---|---|
| Durée de configuration | moins de 90 s | 電光覚醒 · Éveil éclair | éveillé d'un trait |
| | 90 s à 4 min | 平静覚醒 · Éveil mesuré | éveil calme |
| | plus de 4 min | 忍耐覚醒 · Éveil patient | éveil lent et soigné |
| Moment (type `Tranche`) | matin | 暁生 · Né de l'aube | né au premier jour |
| | après-midi | 昼生 · Né du plein jour | né en pleine lumière |
| | soir | 夕生 · Né du crépuscule | né entre chien et loup |
| | nuit | 夜生 · Né de la nuit | né dans le silence |
| Voix | modèle posé | 選声 · Voix choisie | une voix à soi |
| | passée | 原声 · Voix brute | la voix telle quelle |
| Nom | donné | 命名 · Nom reçu | un nom lui est donné |
| | passé | 無名 · Sans nom | il reste sans nom |
| Rafraîchissements | 2 ou plus | 再試 · Nouvel essai | n'a pas lâché |
| Intro | passée | 性急 · Hâte | pressé d'agir |
| | vue en entier | 観照 · Contemplation | a pris le temps de regarder |

Règle de sélection (corrigée après simulation) : une compétence n'est remise **que si l'action a été faite**. Durée et moment donnent toujours une compétence chacun ; *Voix choisie*, *Nom reçu*, *Contemplation* et *Nouvel essai* exigent l'action correspondante ; **les valeurs « passées » ne donnent rien** (donc pas de *Voix brute*, *Sans nom* ni *Hâte* dans la version courante). Résultat : de 2 à 6 compétences. Plafond d'affichage de **5**, par priorité : durée, moment, voix, nom, persévérance, intro.

### Effets réels (décision : chaque compétence de naissance fait quelque chose)

Chaque compétence débloque un effet **expliqué et illustré** par une mini-animation pendant la remise (« EFFET DÉBLOQUÉ », titre, description, démonstration animée). Là où c'est possible, l'effet réutilise un bonus qui existe déjà (`continuer`, `tentatives`).

| Compétence | Effet | Mise en œuvre |
|---|---|---|
| 電光覚醒 Éveil éclair | Animations vives : les annonces de fin de tâche se jouent 25 % plus vite | nouveau bonus `annonce` (facteur de durée du héraut) |
| 平静覚醒 Éveil mesuré | Rythme posé : délai avant « continuer ? » +25 % | bonus existant `continuer: 1.25` |
| 忍耐覚醒 Éveil patient | Longue patience : délai +50 % et attente d'écoute un peu plus longue | bonus existant `continuer: 1.5` |
| 暁生 Né de l'aube | **Thème Aube** (rose et or) ; salutation au premier réveil du jour | nouvel effet `thème` |
| 昼生 Né du plein jour | **Thème Plein jour** : contraste plus fort, turquoise vif | nouvel effet `thème` |
| 夕生 Né du crépuscule | **Thème Crépuscule** : violets et orangés, lueurs adoucies | nouvel effet `thème` |
| 夜生 Né de la nuit | **Thème Nuit (noir)** : fond noir profond, lueurs réduites, activé tout seul après 21 h | nouvel effet `thème` |
| 選声 Voix choisie | Réglages de voix : vitesse et intonation depuis le menu | activation d'une entrée de menu — **réelle** : entrée « Voix » du menu en anneau (mots « voix », « réglages de la voix », « vitesse »), absente sans la compétence ; page à deux choix cycliques Vitesse (lente 0,85 / normale 0,95 / rapide 1,1) et Intonation (douce 0,6 / normale 0,8 / expressive 1,0), écrits dans `voice_service.voice` et appliqués à chaud (message `settings` du service voix, plages 0,5–1,5 et 0–2) |
| 命名 Nom reçu | Quand le Sage se met à t'écouter, il te répond « Je t'écoute, <nom>. » en sous-titre, et le dit en japonais si une prononciation en katakana a été donnée (champ facultatif de l'étape du nom) ; seulement si `sayName` est vrai, au plus une fois toutes les 5 minutes ; effet réel | `wakeLine` (`core/nameCall.ts`) appelé par l'orchestrateur à l'entrée en écoute ; le nom est lu dans le fichier d'identité protégé, jamais par la persona ni le cerveau |
| 再試 Nouvel essai | Une tentative de plus : 4 essais au lieu de 3 après un échec | bonus existant `tentatives: 4` |
| 観照 Contemplation | Sous-titres posés : +30 % de durée d'affichage | nouveau bonus `sousTitres` |

Les thèmes sont **cosmétiques et sans danger** ; ils se choisissent dans le menu une fois débloqués, la Nuit pouvant s'activer automatiquement. Les paramètres et les effets restent locaux.

Nommage : « origine » est un rang réservé de l'après-Raphael (`起源`) ; on dit donc « compétences **acquises** » (獲得) pour ces compétences de naissance, et « **intrinsèques** » (固有) reste le rang des cinq compétences de départ.

## 6. Architecture

- **Fonction pure** `core/onboarding.ts` : `awardBirthSkills(params): SkillId[]`, testable sans interface. Les paramètres sont un objet simple (`durationMs`, `tranche`, `voiceFound`, `nameGiven`, `refreshes`, `introSkipped`).
- **État** : `data/onboarding.json` (`done: boolean`, date, compétences remises). **Utilisateurs existants (décision)** : si des sauvegardes sont présentes (`data/*.json`), l'onboarding est marqué `done` à la première lecture et l'intro n'est jamais rejouée d'office. Une entrée « Rejouer l'intro » du menu la relance, sans effacer les données.
- **Fenêtre dédiée** `onboarding.html` / `onboarding.ts` (comme Mémoire et Suggestions) : la fenêtre du Sage laisse passer les clics et ne convient pas à la saisie. L'orbe du bureau apparaît à la fin.
- **Voix** : le message `ready` du service (`voicevox`, `rvc`) fournit l'état. **Rafraîchir** envoie une demande de re-détection ; le service recharge déjà le modèle quand le dossier change. Le dossier est `voices/rvc/` (`rvc_dir` de `voice/config.py`). Le repli système (Kyoko) reste dans le service mais n'est pas affiché.
- **Nom** : stocké localement dans la mémoire du Sage avec le réglage `sayName`. **Reste local (décision)** : jamais envoyé à Claude.
- **Canaux IPC** : `onboarding:state`, `onboarding:refreshVoice`, `onboarding:setName`, `onboarding:finish`. Charges utiles validées (chaîne, longueur 40, caractères de contrôle et bidi retirés, comme pour la saisie au clic sur l'orbe).
- **Annonce** : l'obtention passe par le héraut existant (`heraldOf`) pour le texte de rang ; la séquence de fin est un composant propre à l'onboarding.

## 7. Schémas (SVG)

- Un schéma SVG par compétence acquise (14) plus celui du Grand Sage, **écrits à la main**, sans modèle d'image : de 1,7 à 2,9 Ko chacun, nets à toute taille, recolorables par le rang.
- Centrés sur (200, 200) dans un rayon de 150 ; tout trait animé porte `class="ln"` et `pathLength="1"` ; aucun `stroke-dasharray` ni `transform` sur un trait de tracé ; chaque partie mobile a son groupe `m-<slug>-<partie>` et sa chorégraphie propre (classes et keyframes préfixés par le slug).
- Rangés dans `app/ui/assets/skills/` ; les quinze versions de référence sont dans `onboarding-mockups/schemas/`.
- Pas de licence d'image à mentionner : c'est du code original, sous la licence du projet.

## 8. Accessibilité

- Tout est passable au clavier (Tab, Entrée, Échap) ; le champ du nom a un libellé et un message d'aide lus par les lecteurs d'écran.
- « Réduire les animations » est respecté ; pas de clignotement rapide (le flash est unique et dure moins d'une seconde).
- Le contraste du texte sur la bande noire est élevé ; les étiquettes de micro-texte sont décoratives (`aria-hidden`).

## 9. Langues

L'interface et les phrases du Sage sont en français (voix japonaise). Les chaînes de l'onboarding sont isolées dans un module (`core/onboardingText.ts`) pour permettre une traduction anglaise plus tard (ligne « Plusieurs langues » de `docs/ameliorations.md`).

## 10. Tests

- **Unitaires** : `awardBirthSkills` (tableau de cas : durée, tranche, voix, nom, rafraîchissements, intro ; minimum 3, maximum 5, déterminisme) ; nettoyage du nom ; migration des utilisateurs existants.
- **Interface** : ouverture et fermeture, Échap, passer chaque écran, Rafraîchir relance la détection, mode « Réduire les animations ».
- **E2E mode factice** : un parcours complet jusqu'au bureau, vérifie `data/onboarding.json` et les compétences remises.
- **Revue** : sécurité de la saisie du nom et des canaux IPC (opus), revue finale de la branche.

## 11. Décisions ouvertes (non bloquantes)

1. Noms et kanji des compétences acquises : proposés au §5, à valider.
2. Détection automatique du dossier de modèle (surveillance de fichiers) en plus du bouton Rafraîchir.
3. Emplacement du dossier de voix dans une application empaquetée (aujourd'hui `voices/rvc/` à la racine du projet, comme `data/`).
4. Valeurs exactes des bonus (+25 %, +30 %) et horaire d'activation automatique du thème Nuit : à ajuster à l'usage.

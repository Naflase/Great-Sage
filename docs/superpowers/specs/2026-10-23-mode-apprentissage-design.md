# Mode apprentissage

Date : 2026-10-23 · Statut : décrit avec l'utilisateur (maquettes validées dans le navigateur), en attente de relecture.
Projet 3 sur 5 de la série « avant publication » (1 base commune, fait ; 2 rituels et reprise du code, fait ; **3 mode apprentissage complet** ; 4 coach LoL ; 5 lots B/C/D puis cadres par compétence).
S'appuie sur : le projet 1 (catégorie d'activité, mode muet, mode direct / apprentissage et magasin de progression chiffré : `docs/superpowers/specs/2026-10-20-base-contexte-muet-design.md`) et le projet 2 (signal « projet ouvert » de l'extension VS Code `POST /projet`, liste de tâches par projet et rayure automatique, rituel du matin : `docs/superpowers/specs/2026-10-22-rituels-reprise-code-design.md`).

## 1. Intention

L'utilisateur veut que le Sage **lui apprenne à mener ses vrais projets à bien**, dans l'éditeur, sans qu'il ait à le demander : dès qu'un projet s'ouvre, le Sage donne les étapes pour le réussir et explique en profondeur, avec des **animations** qui suivent le code **ligne par ligne**. Le Sage retient ce que l'utilisateur a vu et ce qui lui a posé problème.

Décision de l'utilisateur : le mode s'**active tout seul à l'ouverture d'un projet** (pas besoin de dire « apprends-moi »). Il apprend sur ses projets réels, pas sur des exercices.

## 2. Objectifs

1. Activation automatique à l'ouverture d'un projet, avec sortie facile.
2. Une **feuille de route** d'étapes par projet, modifiable, mise à jour toute seule.
3. Des **animations explicatives au style Sage** (orbes, hexagones, fond sombre vert / cyan / bleu), qui suivent le code ligne par ligne avec les variables, dans un panneau de l'éditeur.
4. Des explications **à la demande, de plus en plus détaillées** quand l'utilisateur est bloqué.
5. Une mémoire des notions vues et des points faibles, qui revient au rituel du matin.
6. Tout cela reste **tenable sur un gros fichier** (1000+ lignes).

## 3. Non-objectifs

- Pas de quiz, pas de questions pour deviner, pas d'indices en devinette : décision de l'utilisateur (« pas besoin de quizz », « remplace les indices par des explications »).
- Le Sage n'écrit pas le code à la place de l'utilisateur ; il explique. Le code d'une solution ne s'affiche que si l'utilisateur le demande (niveau 3, « Montre le code »).
- Pas d'extension pour JetBrains dans ce projet (plus tard, à part).
- Pas d'exercices inventés hors du projet.

## 4. Anti-objectifs (échec même si « ça marche »)

- Une animation qui tente de suivre un fichier entier, ou qui rame, ou qui noie l'utilisateur.
- Le code ou le projet entier envoyé à Claude ; un secret (`.env`, clé) lu ou envoyé ; un chemin ou un extrait de code dans un journal.
- Le Sage qui interrompt (vidéo, jeu, muet, pause) ou qui insiste après « Plus tard » / « Mode direct » / « Pas pour ce projet ».
- Une étape rayée sans l'annoncer, ou non réversible.
- Une explication fausse présentée avec assurance sur du code qu'il n'a pas vu en entier : en cas de doute, il le dit.

## 5. Comportement décidé

Écrans de référence : maquette « Le mode apprentissage, de A à Z » (10 écrans), conservée dans les maquettes de la session.

### 5.1 Activation — décision utilisateur
À l'ouverture d'un projet (signal `/projet` de l'extension), le Sage dit une fois : « Nouveau projet : <nom>. J'active le mode apprentissage. Je prépare ta feuille de route. » avec « Pas pour ce projet » et « Mode direct ». Le choix est retenu par projet. Projet déjà connu : pas de nouvelle annonce, la feuille de route reprend où elle en était. La page ne s'ouvre jamais en plein milieu d'une vidéo, d'un jeu ou en mode muet (règles du projet 1 : le message attend).

### 5.2 Feuille de route — décision utilisateur pour le principe ; contenu = choix de conception
Le Sage lit le minimum pour comprendre l'objectif (**liste exacte des fichiers lus : à fournir par l'utilisateur, non décidée**, voir §9 ; fichiers sensibles toujours exclus) et propose 4 à 8 étapes avec durée estimée et fichiers concernés. Dossier vide ou objectif flou : il demande « Que veux-tu construire ? ». L'utilisateur peut modifier, ajouter, réordonner, valider (« C'est bon »). Chaque étape est une chose que **l'utilisateur écrit**.

### 5.3 Proposer et lancer une animation — décision utilisateur pour les deux entrées
Deux entrées, ensemble :
- **Le Sage propose** l'étape en cours : il repère le passage de code concerné, l'éclaire (minimap, plage de lignes), annonce la durée (« 14 lignes, ~25 s ») et propose « ▶ Lancer · Plus tard · Je connais ».
- **L'utilisateur lance** lui-même sur n'importe quelle fonction : lien « ▶ Expliquer avec le Sage » au-dessus de la fonction, clic droit, ou voix « explique ça ».

### 5.4 L'animation — décision utilisateur pour le style et le ligne par ligne ; durées et commandes = choix de conception
Panneau dans l'éditeur, à côté du code, au style Sage (variante A des maquettes). Elle suit **un trajet** (ex. « que se passe-t-il quand POST /tasks arrive ? »), ligne par ligne : la ligne en cours est éclairée dans l'éditeur en même temps que l'étape de l'animation, avec les **variables** qui changent. Elle se termine par un récap d'une phrase (« À retenir : … », boutons « Compris · Rejouer · À revoir demain »). Commandes : pause, rejouer, ralentir, passer, question libre, zoom. Au plus 6 étapes, moins de 30 s, toujours sautable. La voix lit l'étape en même temps ; muet : texte seul.

### 5.5 Gros fichiers — décision utilisateur (« penser à tout »), moyens = choix de conception
- Jamais le fichier entier : 10 à 25 lignes autour du trajet, le reste replié (« … 311 lignes repliées »).
- Trois niveaux de zoom : **carte** (fichiers et liens, sans code), **trajet** (fonctions qui s'enchaînent pour une action), **lignes** (l'animation). Fil d'Ariane, « remonter » en un clic ; un appel de fonction dans l'animation est cliquable pour descendre.
- Rattachement à la **fonction**, pas au numéro de ligne ; si la fonction change, l'explication est recalculée (empreinte du texte de la fonction).
- Explications **mises en cache** (par fonction + empreinte) ; pas de recalcul inutile.
- Fichiers générés, minifiés ou trop gros : pas d'animation ; le Sage propose le fichier source.

### 5.6 Explications à la demande — décision utilisateur
Quand l'utilisateur est bloqué, trois niveaux au choix, du plus simple au plus précis : **1. L'idée** (sans code), **2. Sur ton code** (appliquée à ses lignes), **3. Pas à pas** (l'animation rejouée sur son fichier, puis « Montre le code »). Avoir eu besoin du niveau 3 marque la notion « à revoir ». Aucune question en retour.

### 5.7 Vérification et mise à jour de la feuille de route — choix de conception
À l'enregistrement ou au commit, le Sage regarde si l'étape tient. **Par défaut, lecture seule** : il lit l'extrait, il n'exécute rien. **Lancer les tests du projet exige l'autorisation de l'utilisateur** (décision utilisateur) : soit une confirmation à chaque fois, soit automatique si l'utilisateur l'a activé dans les réglages (désactivé par défaut, réglable par projet). Sans autorisation, jamais d'exécution. Résultat : « ✔ Étape 3 validée » ou « Pas encore : … Veux-tu une explication ? ». Il réutilise la **rayure automatique du projet 2** : annoncée en une phrase, toujours réversible (« Ce n'est pas fini »).

### 5.8 Mémoire — décision utilisateur pour le principe ; forme = choix de conception
Le Sage retient par projet les notions vues, celles à revoir, celles pas encore vues, dans le magasin chiffré du projet 1. Le lendemain, au rituel du matin, il **propose** une courte animation sur un point à revoir (« Hier, les codes HTTP t'ont posé problème. On les revoit en 20 secondes ? »). Jamais de quiz, au plus une proposition par jour, « Pas maintenant » est respecté.

### 5.9 Contrôles — choix de conception
« mode direct » (arrête d'enseigner ; « apprends-moi » relance), « pause une heure », activation par projet, niveau (débutant / intermédiaire : vocabulaire, durée, profondeur des explications). Vidéo, jeu, muet : mêmes règles qu'au projet 1.

### 5.10 Confidentialité — choix de conception, à confirmer
Seul l'**extrait expliqué** (+ nom du projet) part à Claude ; jamais le projet entier. Fichiers sensibles (`.env`, clés, filtre du plan 12) ignorés. Rien du code ni des chemins dans les journaux. Les explications en cache et la mémoire sont chiffrées et exportées / effacées avec le reste.

### 5.11 Cas limites
Claude indisponible : plan et explications déjà en cache restent ; message simple (« Je réessaie plus tard »). Éditeurs : VS Code, Cursor, VSCodium ; JetBrains plus tard.

## 6. Contraintes

- Textes d'interface uniquement via `t()`, français et anglais ; identifiants internes sans accent.
- Tests d'abord ; aucune dépendance nouvelle sans raison ; aucun e2e sur l'écran de l'utilisateur.
- Données non fiables (code du projet, commits, README, sorties de Claude) nettoyées, bornées, encadrées comme données dans les prompts, jamais injectées en HTML brut dans le panneau.
- Coût : au plus deux appels Claude par animation (plan du trajet, texte), aucun si le cache suffit.
- Respecte la catégorie d'activité, le muet, le mode direct et la pause du projet 1.
- Textes affichés en tutoiement, courts, naturels.

## 7. Laissé au constructeur

- Comment trouver le trajet d'une action dans un projet (analyse statique légère, symboles de l'éditeur, ou Claude sur l'extrait) ; la forme du panneau (webview) et du message extension ↔ Sage.
- Les formats de la feuille de route, du cache d'explications et de la mémoire des notions.
- Le moteur d'animation (SVG / CSS / canvas), tant qu'il tient la palette Sage et reste fluide.
- Les seuils exacts (longueur d'extrait, nombre d'étapes, durée de l'animation, délai de révision).
- Comment lancer les tests d'une étape sans surprise pour l'utilisateur.

## 8. Appels de conception à relire (non décidés par l'utilisateur)

Issus de la relecture « constructeur » ; l'utilisateur peut les changer.

1. **Frontière extension / Sage.** L'extension extrait un extrait borné et filtré (symboles de l'éditeur, fichiers sensibles ignorés) et l'envoie au Sage ; pour l'apprentissage, le Sage ne lit pas le disque du projet. L'empreinte de fonction est calculée côté extension.
2. **Valeurs affichées dans l'animation** : illustratives (exemple d'entrée plausible choisi par Claude), signalées comme telles à l'écran (« exemple »), jamais présentées comme une exécution réelle.
3. **Mémoire** : identifiants de notions, état (vue / à revoir / pas vue) et dates ; aucun code, aucun extrait.
4. **Langages** : générique via Claude sur l'extrait, JS/TS d'abord pour les symboles et les exemples ; pas de promesse d'un autre langage au premier jet.
5. **Activation** : annonce unique par projet ; sans réponse, compté comme « Plus tard » (pas de relance le même jour) ; après trois « Plus tard » de suite, le Sage propose de désactiver pour ce projet. Un dossier sans README ni manifeste (ouvert par erreur) ne déclenche que la question « Que veux-tu construire ? », une fois.

## 9. Reste à décider par l'utilisateur

- **Fichiers lus pour construire la feuille de route** (§5.2) : l'utilisateur a dit qu'il donnera la liste. Tant qu'elle n'est pas donnée, le plan de construction ne lit rien d'autre que ce qui sera listé ici.

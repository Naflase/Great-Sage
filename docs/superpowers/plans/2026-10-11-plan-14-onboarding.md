# Plan 14 : premier lancement du Grand Sage (onboarding)

Spécification : `docs/superpowers/specs/2026-10-11-onboarding-premier-lancement-design.md` (maquettes et schémas de référence dans `onboarding-mockups/`).
Statut : proposé, en attente de validation par l'utilisateur.

## Contraintes globales

- **Branche** `feat/onboarding` dans un worktree dédié. **Jamais de lien symbolique vers `node_modules`** dans un worktree (il a remplacé le vrai dossier lors d'une fusion) : `npm ci` dans le worktree, ou lancer les tests depuis le dépôt principal.
- **Commits** à la convention (`<type>(<scope>): <description>`, types `feat fix refactor test docs ci`, scopes `voice brain orchestrator ui skills memory heartbeat extension electron security`), un changement logique par commit, **aucune mention de Claude ni de co-signature**. Les agents ne commitent pas ; le coordinateur commite.
- Ne jamais stager le `.gitignore` racine ni `settings.json` locaux. Interface en français. Règles de confort visuel (pas de clignotement, « Réduire les animations » respecté).
- Orientation : `graphify query` / `graphify affected` avant de lire des fichiers ; ne pas faire lire le plan en entier à un agent (extraits de tâche).
- Codex : lancé via un agent Claude titré (haiku) avec `--skip-git-repo-check` hors dépôt git.
- Chaque tâche : tests d'abord (rouge puis vert), `npm run typecheck`, tests ciblés ; la suite complète et les e2e sont lancés par le coordinateur hors sandbox.

## Carte des fichiers

| Fichier | Rôle |
|---|---|
| `app/core/onboarding.ts` (nouveau) | types, réservoir des 14 compétences, `awardBirthSkills`, nettoyage du nom |
| `app/core/onboardingText.ts` (nouveau) | toutes les chaînes de l'onboarding (français ; clés prêtes pour l'anglais) |
| `app/core/onboardingStore.ts` (nouveau) | `data/onboarding.json`, migration des utilisateurs existants |
| `app/core/catalogue.ts` (modifié) | 14 entrées « naissance » (n° 101 à 114, rang `intrinseque`), type d'obtention `naissance` |
| `app/core/growth*.ts` (modifié) | remise des compétences de naissance (idempotente) |
| `voice/server.py` (modifié) | message `rescan` : recharge le modèle et renvoie `ready` |
| `app/core/voiceClient.ts` (modifié) | `rescan()` et événement d'état |
| `app/ui/onboarding.html`, `onboarding.ts`, `onboardingView.ts`, `onboarding.css` (nouveaux) | fenêtre dédiée : intro, voix, nom, fin |
| `app/ui/assets/skills/*.svg` + `skillCard.ts` (nouveaux) | 15 schémas et gabarit de carte animée |
| `app/electron/onboardingWindow.ts`, `preload.cts`, `main.ts` (modifiés) | fenêtre, canaux IPC validés, démarrage conditionnel, entrée « Rejouer l'intro » |
| `app/e2e/onboarding.test.ts` (nouveau) | parcours complet en mode factice |

## Tâches

### T1 : règles d'attribution (pur) · [Feature][Test] · sonnet medium
- `awardBirthSkills(params): SkillId[]` ; `OnboardingParams = { durationMs, tranche, voiceFound, nameGiven, refreshes, introSkipped }` ; `tranche` réutilise le type `Tranche` existant.
- Règle : durée (3 paliers 90 s / 4 min) et moment donnent toujours une compétence ; *Voix choisie* si voix posée, *Nom reçu* si nom donné, *Persévérance* si 2 rafraîchissements ou plus, *Contemplation* si intro vue en entier ; **rien** pour les valeurs « passées ». Priorité d'affichage et plafond de 5 : durée, moment, voix, nom, persévérance, intro. Déterministe.
- Tests : tableau de cas (au moins 12) dont minimum 2, maximum 5, déterminisme, ordre. `cleanName(raw)` : chaîne seulement, rognée, 40 caractères, contrôles C0/C1 et bidi retirés, vide refusé.

### T2 : catalogue, effets et remise · [Arch] · opus high (touche la progression et les réglages)
- Ajouter à `SkillDef` le type d'obtention `{ type: "naissance" }` (jamais atteint par un compteur) et les 11 entrées (kanji, nom, rang `intrinseque`) avec leur **effet réel** : bonus existants `continuer` et `tentatives`, nouveaux bonus `annonce` et `sousTitres`, nouvel effet `thème` (quatre thèmes : Aube, Plein jour, Crépuscule, Nuit) et activation « réglages de voix », usage du nom par la persona (voir le tableau du §5 de la spécification).
- Les thèmes sont des jeux de variables CSS (`data-theme`) ; la fenêtre du Sage et celle d'onboarding les appliquent ; le menu permet de choisir un thème débloqué.
- API `grantBirthSkills(ids, now)` côté croissance : **idempotente**, enregistre la date, n'écrase rien, compatible avec les fichiers existants.
- Tests des effets : chaque bonus modifie bien la valeur lue par l'orchestrateur ; un thème non débloqué est refusé.
- Mettre à jour les tests qui supposent exactement 100 compétences et la fenêtre Croissance (rang « Intrinsèques »).
- Revue : rétrocompatibilité d'un `croissance.json` d'avant, aucun doublon.

### T3 : état et migration · [Feature][Test] · sonnet medium
- `data/onboarding.json` : `{ version, done, finishedAt, params, skills }`. Si absent **et** que des fichiers de `data/` existent (`croissance.json`, `memoire.json`, `journal.json`), écrire `done: true` sans rejouer l'intro. Écriture atomique (fichier temporaire).
- Tests : premier lancement vierge, utilisateur existant, fichier corrompu (mis de côté, comme les autres stores).

### T4 : service voix, message `rescan` · [Feature][Test] · Codex medium
- `voice/server.py` : sur `{"type":"rescan"}`, recharge le modèle RVC du dossier et renvoie `ready` (même charge utile qu'à la connexion, `voicevox` et `rvc` à jour). `voiceClient.ts` : `rescan()`.
- Tests pytest rapides (faux composants) et vitest du client. Pas de changement du repli (Kyoko) ni de l'affichage.

### T5 : schémas et carte animée · [Feature][Test] · Codex medium + revue sonnet
- Copier les 15 schémas de `onboarding-mockups/schemas/` dans `app/ui/assets/skills/` ; `skillCard.ts` produit la carte (gabarit de `skill-intro-horloge.svg`) à partir de `{ kanji, nom, id, couleur, schéma, paramètre }`, avec le schéma dans un `<svg>` imbriqué (le `transform-box: view-box` des mouvements doit se rapporter à son `viewBox`).
- Tests automatiques : (a) XML bien formé et aucune des interdictions (`stroke-dasharray` ou `transform` sur un `.ln`, `<text>` dans un schéma) ; (b) **à t = 0, 0,3, 0,6 s aucun élément d'accent n'est visible** (jsdom/happy-dom : opacité calculée ou règle de base `opacity:0` sur `.draw`) ; (c) pas de `animation-delay`.

### T6 : fenêtre d'onboarding (UI) · [Feature] · sonnet medium, puis revue opus
- Fenêtre dédiée (comme Mémoire) : étapes `intro`, `voix`, `nom`, `fin` ; état piloté par un réducteur pur (testable) ; navigation clavier, Échap pour passer, libellés accessibles.
- Intro : reprendre `01-intro-naissance.html`, orbe via `miniMarkup("sage")`. Voix : trois temps de `02-verification-voix.html`, Rafraîchir appelle `rescan` ; « Continuer » quand le modèle est trouvé. Nom : `03-nom.html` (police à chasse fixe, départ fixe). Fin : `05-simulation-parcours.html` (Réussite encadrée, carte puis **bloc « effet débloqué »** avec démonstration animée, révélation du Grand Sage, initialisation, carte « Terminé » encadrée de la même façon).
- Transition **glitch** entre phases (0,5 s de sortie par sauts, 0,5 s d'entrée) : classes CSS `gl-out` / `gl-in` à partir de `05-simulation-parcours.html` ; cadres par famille de `06-transitions-et-formes.html` (détail par compétence à fournir par l'utilisateur).
- Mode « Réduire les animations » : état final fixe avec les mêmes textes, transitions remplacées par un simple fondu.
- Tests : réducteur, rendu de chaque étape, Échap, mode réduit.

### T7 : sécurité IPC et nom · [Sec] · opus high
- Canaux `onboarding:state`, `:refreshVoice`, `:setName`, `:finish` ; vérification de l'expéditeur et du cadre principal (comme `typed`), charges utiles validées par `cleanName` et un schéma strict ; le rendu ne peut pas marquer l'onboarding « terminé » avec des compétences arbitraires (le main recalcule via `awardBirthSkills` à partir de paramètres mesurés **côté main**).
- Le nom reste local : jamais dans un prompt à Claude, jamais dans les journaux (comparer avec la politique des journaux existants).
- Revue des chemins de fichiers du dossier de voix (aucun chemin fourni par le rendu).

### T8 : intégration au démarrage et au menu · [Feature] · sonnet medium
- Au démarrage : si `done` est faux, ouvrir la fenêtre d'onboarding avant la fenêtre du Sage ; à la fin, remise des compétences (T2), écriture de `onboarding.json` (T3), apparition de l'orbe du bureau.
- Entrée de menu « Rejouer l'intro » (sans effacer de données ni redonner les compétences).
- Réglage `sayName` et usage du nom par la persona (`core/persona.ts`) seulement si activé ; mesure de la durée, de la tranche et des rafraîchissements dans le main.

### T9 : e2e et documentation · [Test][Quick] · Codex low/medium
- E2E mode factice : parcours complet jusqu'au bureau, vérifie `onboarding.json`, les compétences remises, l'absence de rejeu au second lancement, et qu'un utilisateur existant n'est pas interrompu.
- `docs/ameliorations.md` (lignes cochées), README (section Premier lancement, schémas SVG).

## Ordre et parallélisme
T1 → (T2 ‖ T3 ‖ T4 ‖ T5) → T6 → T7 → T8 → T9. T1 à T5 sont indépendantes entre elles après T1 (types partagés). Revue finale opus de toute la branche avant fusion.

## Décisions ouvertes à trancher pendant le plan (non bloquantes)
1. La règle d'attribution sans valeurs « passées » (§5 de la spécification) : à confirmer par l'utilisateur ; sinon retour à 5 compétences constantes.
2. Détection automatique du dossier de modèle (surveillance de fichiers) en plus du bouton Rafraîchir.
3. Emplacement du dossier de voix dans une application empaquetée.
4. Effets de jeu des compétences de naissance, plus tard.

## Vérification finale (avant fusion)
Typecheck, suite complète, e2e `onboarding`, `smoke`, `growth`, `competences`, revue opus de la branche, relecture visuelle par l'utilisateur sur l'application installée.

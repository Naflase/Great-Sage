# Compétences, rareté et compétences émergentes (projet 5) — conception

**Date :** 2026-09-28
**Statut :** conception validée en conversation, en attente de relecture du document
**Catalogue :** `2026-09-28-competences-catalogue.md` (100 compétences, conditions, fusions, effets)
**S'appuie sur :** croissance (compétences actuelles, évolution en Raphael), mémoire apprise, réessai, menu en anneau, annonces combo 2

## 1. Intention

Donner au Sage de vraies compétences, rangées par rareté comme dans l'anime, obtenues par l'usage, qui **évoluent** et **fusionnent**, et qui changent vraiment ce qu'il sait faire. Au-delà d'un catalogue de 100 compétences, le Sage **invente** des compétences à partir de ce que tu fais concrètement : leur nombre n'a pas de fin.

### Ce que l'utilisateur a choisi
- Rareté : **les deux** — plaisir (titre, couleur, annonce) **et** capacités réelles.
- Obtention : **usage → évolution → fusion** ; **Résistances** par échecs répétés d'un même type ; **Intrinsèques** dès le départ.
- Capacités : **endurance et nouvelles aptitudes**, avec la règle : **aucune compétence ne réduit la sécurité d'elle-même** ; celles qui touchent aux permissions sont débloquées mais **activées par l'utilisateur** ; les actions dangereuses restent toujours demandées.
- Catalogue de **100** compétences (voir le catalogue), puis **compétences émergentes illimitées**.
- Compétences émergentes : **titre + un petit effet sûr** pris dans une liste fixe (raccourci vocal, mémoire ciblée, conseil) ; Claude n'invente que le **nom** et la description.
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

## 3. Obtention

- **Condition d'usage** : un compteur atteint un seuil (catalogue).
- **Évolution** : la compétence de rang inférieur est possédée **et** son compteur atteint le seuil suivant ; la compétence évoluée **remplace** l'ancienne dans l'affichage (l'ancienne reste dans l'historique).
- **Fusion** : les deux (ou trois) compétences sources sont possédées (+ Raphael pour les Ultimes) ; la fusion les **absorbe** (elles restent dans l'historique, leurs effets sont inclus dans la nouvelle).
- **Résistance** : un type d'échec traversé N fois ; **Annulation** : évolution d'une Résistance.
- Vérification à chaque fin de tâche (et au démarrage) ; plusieurs obtentions à la fois sont annoncées l'une après l'autre au repos.

### Compteurs ajoutés (en plus des compteurs actuels)
Par outil (lectures, recherches dans le code, fichiers modifiés, commandes, pages web, recherches web), tâches par tranche horaire, jours d'affilée, projets, raccourcis ajoutés / ouverts, conversations continuées, oublis, récits, améliorations acceptées, suggestions acceptées, réussites après reprise, « tout accepter », demandes au clavier / à la voix, cartes Notice, heure demandée, menu ouvert, échecs par type (réseau, délai « continuer ? », refus, tests rouges puis verts, « répète »), sessions de plus de 2 h, sauvegardes réussies.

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
Une **signature** est calculée pour chaque tâche réussie à partir de données locales : dossiers et types de fichiers touchés, outils utilisés, mots-clés de la commande (sans secrets), sites ouverts, tranche horaire. Une signature qui revient **5 fois en 14 jours** (même projet) et qui n'a pas encore de compétence devient **candidate**. Types :
- **action répétée** (même demande reformulée) → effet **raccourci vocal** ;
- **zone de travail** (mêmes dossiers / fichiers / technologie : `migrations/`, `*.tsx` + `react-bootstrap`…) → **mémoire ciblée** ;
- **moment récurrent** (même action au même moment de la semaine) → **conseil** ;
- **échec puis réussite du même type** (ex. erreurs `tsc`) → **Résistance** avec l'effet **conseil** (« je lance `tsc` avant de dire terminé »).

### Création
- Au plus **une nouvelle compétence émergente par jour** (le reste attend son tour) ; **aucune limite totale**.
- Nom : **appel isolé à Claude, sans aucun outil** (comme le récit), avec la signature présentée comme **données** ; il renvoie `{ kanji, nom, description }` (courts). Filtre de secrets sur le résultat ; repli local si Claude échoue (« 熟練 Spécialiste de <dossier> »).
- **Claude ne choisit jamais l'effet** : il découle du type de signature (liste ci-dessus).

### Effets sûrs
- **Raccourci vocal** : une phrase courte (« Grand Sage, nouvelle route ») relance **ta demande habituelle** comme une tâche normale (mêmes confirmations, même politique, même réessai). La phrase est proposée par Claude, vérifiée (2 à 4 mots, pas déjà utilisée par une commande ou un raccourci existant).
- **Mémoire ciblée** : une note de projet rattachée à la compétence (fichiers, commandes, pièges vus), ajoutée au contexte de Claude **uniquement** quand une tâche touche la même zone ; filtre de secrets.
- **Conseil** : une proposition au bon moment (au repos, après une annonce, comme les suggestions : au plus une par jour), jamais une action.

### Évolution et fusion des émergentes
- **Évolution** : la même signature revient **30 fois** de plus → rang Extraordinaire, nouveau nom par Claude ; la mémoire ciblée s'enrichit, le raccourci peut enchaîner une étape de plus.
- **Fusion** : deux émergentes Extraordinaires du **même projet**, souvent utilisées la **même semaine** → une Unique émergente (nom par Claude) ; effet : un raccourci qui enchaîne les deux demandes, et les deux mémoires ciblées réunies.
- Une émergente peut aussi fusionner avec une compétence du catalogue quand leurs zones se recouvrent (même règle).
- Les émergentes ne deviennent jamais Ultimes ni Origine d'elles-mêmes (ces rangs restent ceux du catalogue).

## 6. Croissance (affichage)

La fenêtre / l'annonce Croissance affiche les compétences **par rang** (Origine, Ultimes, Uniques, Extraordinaires, Courantes, Résistances, Intrinsèques), chacune avec kanji, nom, effet, date ; les émergentes ont une petite marque « émergente ». Défilement si la liste est longue. Aucune action (ni renommer, ni supprimer). Les compétences à activer ont un interrupteur **dans le menu ◇ / l'anneau**, pas dans Croissance.

## 7. Phases

1. **Socle** : rangs, compteurs, catalogue (titres et bonus chiffrés), évolutions / fusions / résistances, émergentes (détection, nom, trois effets sûrs, évolution, fusion), annonces par rang, affichage Croissance.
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
- Compteurs : chaque événement incrémente le bon compteur une seule fois (réessais, améliorations exclues).
- Émergentes : signature, seuil 5 / 14 jours, 1 par jour, nom isolé sans outil + repli, filtres, trois effets (le raccourci passe par la politique normale), évolution à 30, fusion, pas d'Ultime émergente.
- Sécurité : aucun effet ne modifie la politique des actions dangereuses ; mémoire ciblée filtrée.
- Écran : annonces par rang (couleur, kanji), Croissance par rang, marque « émergente », défilement.
- Bout en bout : une compétence du catalogue et une émergente obtenues en mode factice, avec captures.

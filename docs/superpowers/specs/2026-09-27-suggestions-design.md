# Suggestions et auto-optimisation (projet 3c) — conception

**Date :** 2026-09-27
**Statut :** conception validée en conversation, en attente de relecture du document
**S'appuie sur :** mémoire apprise (3a), conscience (3b), application macOS (Recharger / Mettre à jour), Log voix

## 1. Intention

Le Sage **propose** des améliorations — de ses propres réglages, de tes projets, de son propre code — et ne les applique **qu'avec ton accord**.

### Ce que l'utilisateur a choisi
- Trois familles : **se régler lui-même**, **conseils sur tes projets**, **améliorer son propre code** (pas de routines : les habitudes restent observées).
- Présentation : **à la voix + liste** — une suggestion à la voix au plus une fois par jour, toutes dans une fenêtre « Suggestions… ».
- Amélioration de son code : **branche à part + ta validation** ; jamais de publication sur GitHub sans ton accord.

### Garde-fous
- Rien n'est appliqué sans « oui » (voix ou clic).
- Aucune suggestion ne change la politique de permissions ; le seul réglage de confirmation proposable va de « toujours » vers « risque », jamais sans accord, jamais l'inverse tout seul.
- L'amélioration du code se fait **hors** du code en service (copie de travail séparée), avec **tous les tests** avant de montrer quoi que ce soit.

## 2. Les suggestions

`data/suggestions.json` (local, ignoré par git) :

```json
{ "version": 1, "items": [
  { "id": "…", "cle": "variante:de vansage", "famille": "reglage" | "projet" | "code",
    "titre": "…", "detail": "…", "etat": "nouvelle" | "acceptee" | "refusee" | "faite" | "echouee",
    "date": "…", "maj": "…", "action": { … } }
] }
```

- **Clé** : une même suggestion (même clé) n'est jamais créée deux fois tant qu'elle est nouvelle ; **refusée**, elle ne revient pas avant **30 jours**.
- **À la voix** : au plus **1 par jour** (et au plus **1 par semaine** pour la famille « code »), seulement quand une annonce se termine (comme les remarques ; une remarque et une suggestion ne tombent jamais sur la même fin d'annonce — la suggestion attend la suivante). Posée comme une confirmation : 「問。提案があります。」 + titre en sous-titre ; « oui » / « non » à la voix ou au clic ; sans réponse, elle reste « nouvelle » dans la liste.
- **Fenêtre ◇ → Suggestions…** : toutes les suggestions (les plus récentes d'abord) avec leur état ; boutons **Accepter** / **Refuser** sur les nouvelles.
- 100 suggestions au plus (les plus anciennes terminées partent).

## 3. Se régler lui-même

| Réglage | Détection (locale) | Action si acceptée |
|---|---|---|
| **Variante du nom** | une phrase entendue **sans** mot d'éveil, suivie dans les 10 s d'une phrase **avec** mot d'éveil dont la commande est la fin de la première (ex. « de Vansage lance YouTube » puis « Grand Sage, lance YouTube ») ; le début (« de Vansage ») revient **≥ 3 fois en 14 jours** | ajouter la variante à `settings.json` → `voice_service.listen.wake_variants`, puis se recharger |
| **Délai de silence** | après le début d'une commande, une autre phrase arrive **moins de 2 s** après (tu continuais ta phrase) ; **≥ 3 fois en 7 jours** | `voice_service.listen.silence_ms` + 150 ms (maximum 1 200), puis se recharger |
| **Mode de confirmation** | en mode « toujours », **≥ 20** confirmations de modification de fichier du projet acceptées et **aucune** refusée en 14 jours | passer `brain.confirmation` à « risque » (même effet que le menu) |

Le service vocal lit `wake_variants` (liste de textes) en plus de son mot d'éveil actuel ; une variante vide ou trop courte (< 3 lettres) est ignorée.

## 4. Conseils sur tes projets

- **Détection** (journal 3b) : la même demande **échoue ≥ 3 fois sur ≥ 2 jours** différents (sur 14 jours).
- **Suggestion** : « Veux-tu que je cherche pourquoi « … » échoue ? »
- **Acceptée** : lance une tâche Claude **normale** (« Cherche pourquoi « … » échoue et explique la cause probable ») — mode choisi comme d'habitude, mêmes confirmations. État « faite » quand la tâche se termine.

## 5. Améliorer son propre code

### Sources des idées
- **`docs/ameliorations.md`** (dans le dépôt) : la liste des petits défauts laissés pour plus tard par les revues (projets 2, 3a, 3b…), un par ligne `- [ ] …` ; une ligne cochée `- [x]` est terminée.
- **Erreurs répétées** dans `~/Library/Logs/Grand Sage/sage.log` : une même erreur (`Error`, `Traceback`, `Uncaught`) vue **≥ 3 fois dans les 2 000 dernières lignes** (le journal technique n'est pas daté) devient une idée (« Corriger l'erreur répétée : … »).

### Déroulement si acceptée
1. **Copie de travail séparée** : `git worktree` du dépôt sur une branche `sage/amelioration-<id>` à partir de `main`, dans `~/Library/Application Support/Grand Sage/ameliorations/<id>` (hors du dossier du projet). Jamais sur `main`, jamais sur le code en service. **Une seule amélioration à la fois.**
2. **Claude Code** travaille dans cette copie (tâche d'exécution, dossier = la copie) avec la consigne : faire ce changement précis, tests d'abord, ne jamais toucher `settings.json` ni `.gitignore` ni `data/`, committer sur la branche. Les confirmations habituelles s'appliquent (la copie est « le projet » de cette tâche).
3. **L'application relance elle-même** `npx vitest run` et `npx tsc --noEmit` dans la copie (dépendances installées par lien vers celles du projet, sans téléchargement).
4. **Tests verts** → fenêtre « Amélioration prête » : titre, résumé de Claude, liste des fichiers et différences (texte), boutons **Accepter** / **Refuser**.
5. **Accepter** → fusion rapide (`--ff-only`) de la branche dans `main` en local, ligne cochée dans `docs/ameliorations.md` si elle en venait, copie supprimée, puis **mise à jour** de l'application (comme « Mettre à jour »). Bouton séparé « Publier sur GitHub » (git push) — jamais automatique.
6. **Refuser**, tests rouges, échec de Claude ou fusion impossible (main a bougé) → copie et branche supprimées, suggestion « échouée » ou « refusée », **rien ne change** dans le code en service.
- Durée maximale de la tâche : celle des tâches normales (`longTaskMs` et la question « continuer ? ») ; Échap / « stop » annulent et nettoient.

## 6. Erreurs

| Problème | Réaction |
|---|---|
| `suggestions.json` abîmé | mis de côté, liste vide, avertissement |
| Écriture de `settings.json` impossible | suggestion « échouée », message ; rien de partiel |
| Git absent, copie impossible, `main` a bougé | suggestion « échouée » avec la raison ; rien ne change |

Les modifications locales de l'utilisateur (`settings.json`, `.gitignore`) ne bloquent rien : la fusion `--ff-only` échoue d'elle-même si elle devait les toucher.

## 7. Tests

- Détection : variante (≥ 3 en 14 j, 10 s, fin de commande), délai (≥ 3 en 7 j, < 2 s), mode de confirmation (≥ 20, 0 refus, 14 j), échecs répétés (≥ 3 sur ≥ 2 jours), erreurs du journal technique, lignes de `ameliorations.md`.
- Limites : 1 par jour à la voix, 1 par semaine pour le code, 30 jours après un refus, jamais sur la même fin d'annonce qu'une remarque, pas de doublon.
- Actions : écriture de `settings.json` (variante, délai, confirmation) sans toucher au reste ; lancement de la tâche de conseil.
- Amélioration (avec un faux Claude et un vrai dépôt git temporaire) : copie séparée, tests relancés, fusion `--ff-only` + case cochée + nettoyage ; refus, tests rouges et main déplacé → rien ne change.
- Service vocal : `wake_variants` reconnus (Python).
- Fenêtres Suggestions et Amélioration prête (bout en bout, mode factice).

## 8. Organisation

```
app/core/suggestions.ts     modèle, clés, limites, états (pur) + magasin data/suggestions.json
app/core/detectors.ts       détections : variantes, délai, confirmation, échecs, log, ameliorations.md (pur)
app/core/orchestrator.ts    création, proposition à la voix, acceptation → actions
app/core/improve.ts         déroulement de l'amélioration (git worktree, tests, fusion) via un port « système »
app/electron/system.ts      git, npx, fichiers — le seul endroit qui exécute des commandes
app/ui/suggestions.*        fenêtre Suggestions ; app/ui/amelioration.* fenêtre Amélioration prête
voice/keywords.py, config.py  + wake_variants
docs/ameliorations.md       liste des améliorations en attente
```

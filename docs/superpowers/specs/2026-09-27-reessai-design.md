# Réessai automatique des tâches (projet 4a) — conception

**Date :** 2026-09-27
**Statut :** conception validée en conversation, en attente de relecture du document
**Inspiration :** « Failed » → « Repeating attempt » (Tensei Shitara Slime Datta Ken) ; visuels originaux

## 1. Intention

Quand une tâche échoue, le Sage ne s'arrête pas au premier échec : il annonce l'échec, puis **réessaie** en reprenant la même conversation avec Claude, qui cherche la cause de l'échec et la corrige pour réussir. Au bout de **3 tentatives** au total (la première + 2 reprises), il annonce l'échec final comme aujourd'hui.

### Ce que l'utilisateur a choisi
- 3 tentatives au total, puis arrêt.
- Le système « Failed » / « Repeating attempt » de l'anime, avec l'échec **E4 → E1** (effondrement puis écrasement, sans fissure) validé en maquette.
- Animations confortables pour les yeux (§4).

## 2. Quand réessayer

| Issue de la tentative | Réessai ? |
|---|---|
| `done` avec `summary.status = "failure"` (Claude dit ne pas avoir réussi) | oui |
| `failed` « Nombre maximal d'étapes atteint » (`error_max_turns`) | oui |
| `failed` « Erreur pendant l'exécution » (`error_during_execution`) | oui |
| `failed` « Le résumé final n'a pas pu être produit » (`error_max_structured_output_retries`) | oui |
| `failed` budget maximal, session sans résultat, exception (connexion, quota, identifiants) | non — réessayer n'aiderait pas |
| `stopped` (Échap, « stop ») | non |
| une confirmation de la tentative a été **refusée** par l'utilisateur (« non », clic Non, ou sans réponse) | non — sinon il redemanderait la même chose |
| tâche d'**amélioration du code du Sage** (projet 3c) | non — elle a ses propres vérifications |
| `done` avec `summary.status = "success"` | fin, rapport normal |

`runTask` marque chaque `failed` d'un champ `retryable: boolean` (vrai pour les trois sous-types ci-dessus) ; l'application ne devine rien à partir du texte.

## 3. Comment réessayer

- La reprise **continue la même session** Claude (`resume` avec l'identifiant de session de la tentative), dans le même mode (Analyse / Exécution) et le même dossier de projet.
- Consigne envoyée : « La tentative précédente a échoué : <raison>. Trouve la cause de cet échec et corrige-la pour réussir la tâche ; si cette approche ne peut pas aboutir, essaie-en une autre. Tentative <n>/3. » — la raison est le `fr` du résumé (échec déclaré) ou la raison du `failed`.
- Pas de nouvelle classification Analyse / Exécution : le mode de la première tentative est gardé.
- Les confirmations fonctionnent comme d'habitude (y compris « tout accepter », qui reste valable pour les reprises de la même tâche).
- Échap / « stop » pendant une reprise arrête tout (pas de reprise suivante).
- Si la session n'a pas d'identifiant (échec avant le début), pas de réessai.

### Ce que l'utilisateur voit et entend
1. **Échec d'une tentative** (s'il reste des tentatives) : panneau d'échec E4 → E1 (§4), voix 「失敗。再度実行します。」 (phrase préparée, instantanée), sous-titre « Échec — nouvelle tentative (2/3) ».
2. **Reprise** : panneau « Repeating attempt » 「再度 · 実行」 avec le compteur « 2/3 », puis la scène de travail reprend (les lignes d'outils de la tentative précédente sont effacées).
3. **Réussite après reprise** : rapport normal, précédé de « Rapport — réussi à la 2ᵉ tentative ».
4. **Échec final** (3ᵉ échec) : annonce d'échec actuelle, avec « après 3 tentatives ».

### Mémoire et croissance
- Le journal (3b) enregistre **une** tâche, avec `tentatives: n` et l'issue finale — pas trois échecs.
- La croissance compte une tâche (réussie ou non) ; les apprentissages (3a) ne sont pris que de la tentative finale réussie.
- La conversation gardée pour « continue… » est celle de la dernière tentative.

## 4. Animations (communes avec l'évolution, projet 4b)

- **Échec E4 → E1** : le noyau et les anneaux de la tentative s'effondrent sur eux-mêmes et s'éteignent (0,36 s), court arrêt sur le vide, onde de choc rouge sombre, 「失」「敗」 géants poussés depuis les bords et écrasés avec lettres dédoublées, « FAILURE » claque en haut et en miroir en bas, double secousse. Pas de fissure.
- **Repeating attempt** : 「再度」「実行」 s'écrasent depuis les côtés, « Repeating attempt » tombe au centre, onde de choc, lignes de vitesse, tour rapide de l'anneau, secousse.
- Entre tentative et échec : volet sombre (0,24 s).
- **Confort des yeux** : aucun flash blanc, aucune alternance rapide de couleurs ; rouge d'échec sombre et désaturé ; au plus une coupe par seconde ; l'impact vient du mouvement (secousse, écrasement, onde).
- **« Réduire les animations »** : panneaux affichés sans mouvement ni secousse, en fondu.

## 5. Erreurs

| Problème | Réaction |
|---|---|
| La reprise échoue à démarrer (session introuvable) | échec final avec la raison, pas de nouvelle reprise |
| L'utilisateur parle pendant une reprise | comme pendant toute tâche : ignoré ; « stop » ou Échap arrêtent tout |

## 6. Tests

- `retryable` pour chaque sous-type de `failed` ; `done` échoué réessayé.
- Enchaînement : échec → reprise avec `resume` et la consigne « Tentative 2/3 » → réussite → « réussi à la 2ᵉ tentative ».
- Trois échecs → échec final « après 3 tentatives », pas de 4ᵉ tentative.
- Pas de reprise : `stopped`, confirmation refusée, `failed` non réessayable, tâche d'amélioration, session sans identifiant.
- Journal : une entrée avec `tentatives`, croissance comptée une fois.
- Écran : états « échec d'une tentative » et « reprise » avec compteur ; « Réduire les animations ».
- Phrase préparée 「失敗。再度実行します。」.

## 7. Organisation

```
app/brain/task.ts          failed.retryable ; option de reprise (resume + consigne)
app/core/retry.ts          règles de réessai et consigne (pur)
app/core/state.ts          phases « échec d'une tentative » et « reprise », compteur
app/core/orchestrator.ts   enchaînement des tentatives, journal, croissance
app/ui/…                   panneaux Failed / Repeating attempt (partagés avec 4b)
app/core/phrases.ts        phrase préparée
```

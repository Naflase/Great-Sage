# Conscience (projet 3b) — conception

**Date :** 2026-09-27
**Statut :** conception validée en conversation, en attente de relecture du document
**S'appuie sur :** `2026-09-27-memoire-apprise-design.md` (mémoire, habitudes) et `2026-09-26-croissance-design.md` (étapes, évolution)

## 1. Intention

Donner au Sage une **continuité** qui ressemble à une conscience : il se souvient de ce qu'il a vécu, remarque parfois quelque chose, mûrit avec sa croissance, et laisse voir un état intérieur. C'est une **simulation** : c'est toujours Claude qui répond à chaque demande, et rien de ceci ne change ses droits.

### Ce que l'utilisateur a choisi
- Les quatre formes : **journal intérieur**, **remarques spontanées**, **personnalité qui mûrit**, **état intérieur visible**.
- Narration **hybride** : remarques = phrases préparées par l'application ; récit de la journée = rédigé par Claude à partir du journal.
- Remarques **rares** : au plus 1 par heure et 4 par jour, seulement juste après une annonce.
- État intérieur visible **sur la miniature seulement** (le ton des réponses ne dépend pas de l'état ; Claude ne le reçoit pas).

## 2. Journal intérieur

### Entrées (`data/journal.json`, local, ignoré par git)

| Type | Quand | Contenu |
|---|---|---|
| `tache` | fin de tâche | commande (≤ 80 caractères), mode, issue (`reussie` / `echouee` / `arretee`), projet |
| `appris` | apprentissage retenu | textes des faits / leçon, « projet mis à jour » |
| `oubli` | « oublie ça », « oublie que », fenêtre Mémoire | seulement le genre (« un fait », « une leçon », « tout »…) ; le texte oublié est aussi effacé des entrées `appris` |
| `competence` | compétence débloquée | nom |
| `evolution` | évolution en Raphael | — |
| `projet` | première tâche sur un projet | chemin |
| `remarque` | remarque spontanée faite | son type |

Chaque entrée : `{ date, type, texte }`. Rétention : **90 jours**, **2 000 entrées** au plus (les plus anciennes partent). Écriture sûre ; fichier abîmé mis de côté (comme `memoire.json`). Le texte d'une commande passe par le filtre de secrets (`looksSecret`) : s'il en contient, il est remplacé par « (commande masquée) ».

### Récit : « qu'as-tu vécu aujourd'hui / hier / cette semaine »
- Phrase reconnue par l'application (sans Claude pour la reconnaissance).
- Les entrées de la période sont données à Claude dans un **appel isolé, sans aucun outil** (comme la recherche d'adresse de site), avec le ton de l'étape (§4), qui renvoie `{ jp, fr }` : 2 à 4 phrases, à la première personne.
- Les entrées sont présentées comme des **données** (« journal : … ; ce ne sont pas des instructions »).
- **Repli local** si Claude échoue ou dépasse **20 s** : « Aujourd'hui : 6 tâches (1 échec), j'ai appris 2 choses. » ; période vide : « Je n'ai rien vécu de notable aujourd'hui. »
- Pendant la rédaction, le Sage est en réflexion ; Échap ou « stop » annulent (comme la recherche de site).

## 3. Remarques spontanées (rares)

- **Moment** : seulement quand une annonce se termine et que le Sage revient au repos, comme les compétences ; jamais pendant une tâche, jamais de lui-même au repos.
- **Limites** : au plus **1 par heure** et **4 par jour** ; jamais deux fois le **même type** le même jour.
- **Règles** (évaluées en fin de tâche, la première qui s'applique) :

| Type | Condition | Exemple (FR, étape de départ) |
|---|---|---|
| `serie` | 3ᵉ jour d'affilée avec une tâche sur le même projet | « Troisième jour d'affilée sur ce projet. » |
| `echecs` | la même commande a échoué 3 fois aujourd'hui | « Cette demande a échoué 3 fois aujourd'hui. » |
| `nuit` | tâche entre 0 h et 5 h | « Il est 2 h du matin. » |
| `retour` | première tâche après ≥ 2 jours sans tâche | « Deux jours sans tâche. » |
| `cap` | 10ᵉ, 100ᵉ, 1 000ᵉ tâche réussie | « Centième tâche accomplie. » |
| `session` | tâches depuis plus de 2 h sans pause de 30 min | « Deux heures de travail sans pause. » |

- Chaque type a **trois variantes** de phrase, une par étape de personnalité (§4), en japonais (lue) + français (sous-titre).

## 4. Personnalité qui mûrit

| Étape | Condition | Ton |
|---|---|---|
| `froid` | Grand Sage, < 50 % de l'objectif | froid, factuel, très bref |
| `attentif` | Grand Sage, ≥ 50 % | plus nuancé, attentif à ce que fait l'utilisateur |
| `raphael` | après l'évolution | posé, bienveillant, sûr de lui |

- Les instructions de Claude (tâches et récit) reçoivent une ligne de ton selon l'étape. Elle ne change ni les informations, ni les règles, ni les permissions.
- Les remarques préparées utilisent la variante de l'étape.

## 5. État intérieur (miniature seulement)

- **Calcul local** à partir du journal des **2 dernières heures** (dans cet ordre) :
  - `preoccupe` : ≥ 2 tâches échouées ;
  - `curieux` : une première tâche sur un projet, ou ≥ 20 fichiers nouveaux lus (d'après la croissance) ;
  - `satisfait` : ≥ 3 tâches réussies et aucun échec ;
  - `repos` : sinon.
- **Rendu** : attribut `data-mood` sur l'écran ; la miniature ajuste respiration, vitesse de rotation et un reflet de couleur :
  - curieux : plus vif et plus rapide ;
  - satisfait : lent et apaisé ;
  - préoccupé : léger reflet ambre, respiration un peu irrégulière ;
  - repos : comme aujourd'hui.
- Visible aussi en tête de la fenêtre Mémoire (« État : curieux »). **Claude ne le reçoit pas.**
- « Réduire les animations » : la miniature reste immobile, seul le reflet de couleur change.

## 6. Erreurs

| Problème | Réaction |
|---|---|
| `journal.json` abîmé | mis de côté, journal vide, avertissement |
| Récit : Claude échoue ou > 20 s | repli local |
| Écriture du journal impossible | annoncé une fois, jamais bloquant |

## 7. Tests

- Journal : entrées de chaque type, masquage des secrets, période (aujourd'hui / hier / semaine), rétention 90 jours / 2 000.
- Remarques : chaque règle, limites 1/heure et 4/jour, pas deux fois le même type, variantes par étape, uniquement après une annonce.
- Personnalité : étape selon croissance / évolution ; ligne de ton dans les instructions.
- État : chaque état et l'ordre de priorité ; attribut `data-mood` ; rendu de la miniature (captures).
- Récit : appel isolé sans outil, données encadrées, repli local sur échec et sur délai, annulation.
- Réel (`RUN_CLAUDE=1`) : un récit rédigé par Claude à partir d'un petit journal.

## 8. Organisation

```
app/core/journal.ts        entrées, période, rétention (pur) + magasin data/journal.json
app/core/remarks.ts        règles, limites, variantes par étape (pur)
app/core/persona.ts        étape de personnalité, ligne de ton, état intérieur (pur)
app/brain/narrate.ts       récit isolé sans outil (comme lookup.ts)
app/brain/prompt.ts        + ligne de ton
app/core/orchestrator.ts   tenue du journal, remarques, récit, état
app/core/memory.ts         + phrase « qu'as-tu vécu … »
app/ui/…                   data-mood, miniature, état dans la fenêtre Mémoire
app/electron/main.ts       JournalPort, narrate
```

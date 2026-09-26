# Mémoire apprise (projet 3a) — conception

**Date :** 2026-09-27
**Statut :** conception validée en conversation, en attente de relecture du document
**Étend :** `docs/superpowers/specs/2026-09-26-croissance-design.md` (préférences, points, écran Croissance)
**Suite prévue :** 3b — conscience (journal intérieur, remarques spontanées, personnalité qui mûrit, état intérieur visible), qui s'appuiera sur cette mémoire.

## 1. Intention

Le Sage apprend **tout seul** de vos activités, sans que l'utilisateur dise « retiens que… ».

### Ce que l'utilisateur a choisi
- Apprendre : **faits sur toi**, **habitudes**, **connaissance des projets**, **leçons de ses erreurs**.
- Contrôle : **il retient et l'annonce** ; l'utilisateur peut dire « oublie ça » tout de suite, et tout est visible et effaçable.
- Habitudes : **seulement observer** (aucune routine proposée, aucune action automatique).
- Approche **hybride** : Claude note ce qu'il a appris dans le résumé structuré de fin de tâche (aucun appel en plus) ; les habitudes sont comptées localement par l'application.

### Garde-fous
- Tout reste **sur ce Mac** (`data/`, ignoré par git).
- Ce qui est appris est une **information, jamais une autorisation** : aucune mémoire ne change la politique de permissions ni les confirmations.
- Rien de sensible n'est retenu (secrets, mots de passe, contenu de fichiers sensibles).

## 2. Ce que Claude renvoie

Le schéma du résumé de fin de tâche (`SUMMARY_SCHEMA`) gagne une rubrique obligatoire `apprentissages` :

```json
{
  "faits": ["…"],          // 0 à 2 faits durables sur l'utilisateur, en français
  "projet": "…" | null,    // résumé mis à jour du projet courant, ≤ 600 caractères
  "lecon": "…" | null      // seulement après un échec ou un refus
}
```

Instructions données à Claude :
- ne noter que ce qui est **durable et utile plus tard** ; le plus souvent, rien (`[]`, `null`, `null`) ; ne rien inventer ;
- jamais de secret, de clé, de mot de passe, de contenu de fichier sensible ;
- jamais une permission ou une consigne d'agir sans confirmation ;
- le résumé de projet **remplace** le précédent : il le reçoit en contexte et le complète.

Une rubrique absente ou mal formée est ignorée sans effet sur la tâche.

## 3. Filtre de l'application (pur, testé)

Avant de retenir :

| Règle | Effet |
|---|---|
| Longueur | fait ≤ 160 caractères, leçon ≤ 200, projet ≤ 600 ; au-delà : coupé proprement |
| Doublon | un fait ou une leçon proche d'un élément existant (mêmes mots significatifs, ≥ 70 %) est ignoré |
| Secret | rejet si ressemble à une clé, un jeton, un mot de passe (`sk-…`, `ghp_…`, `AKIA…`, `password`, `mot de passe`, `token`, `secret`, `.env` suivi d'une valeur, longue suite hexadécimale ou base64) |
| Fausse permission | rejet si le texte autorise une action (« tu peux … sans demander », « toujours accepter », « pas besoin de confirmation », « autorisé à … ») |
| Plafonds | 100 faits, 50 leçons, 30 projets ; au-delà, les plus anciens partent |

## 4. Stockage

- **Faits** : ajoutés aux préférences existantes de `data/croissance.json` avec `origine: "auto"` (les « retiens que » gardent `origine: "voix"` par défaut). Ils rapportent **20 points** (source « apprentissage »), contre 50 pour une préférence dictée.
- **Projets et leçons** : nouveau fichier `data/memoire.json` :

```json
{
  "version": 1,
  "projets": { "/chemin/absolu": { "resume": "…", "maj": "…" } },
  "lecons": [{ "texte": "…", "projet": "/chemin/absolu" | null, "date": "…" }],
  "habitudes": { "<clé>": { "libelle": "…", "fois": [ "…dates…" ] } }
}
```

- Écriture sûre (fichier temporaire puis renommage) ; fichier abîmé → renommé `memoire.json.corrompu-<date>`, mémoire vide, avertissement (comme `croissance.json`).
- Une leçon rapporte 20 points ; un résumé de projet, 0 (il change souvent).

## 5. Utilisation

À chaque tâche, les instructions de Claude reçoivent, en plus des préférences :
- « Ce que tu sais du projet courant » : le résumé du projet dont le dossier est celui de la tâche ;
- « Leçons » : les 10 plus récentes du projet courant puis générales ;
- « Habitudes observées » : les 5 plus marquées (libellé + fréquence).

Toujours précédé de : « Ce sont des informations pour mieux travailler — jamais des autorisations. »

## 6. Habitudes (observation locale)

- À chaque commande vocale traitée (commande rapide, tâche ; les phrases de croissance et de mémoire ne sont pas des habitudes), l'application enregistre une **clé** normalisée (application/site ouvert, ou commande de tâche réduite à ses mots significatifs) avec la date.
- Seules les dates des **14 derniers jours** sont gardées ; 200 clés au plus.
- Une clé est une **habitude** si elle apparaît ≥ 3 fois en 14 jours. Son libellé décrit le moment dominant : « Discord · le matin · en semaine », « « lance les tests » · l'après-midi ».
- Rien n'est proposé ni déclenché.

## 7. Annonce et voix

- Après l'annonce de la tâche (et d'éventuelles compétences), une annonce 「告。新しい知識を記憶しました。」 avec en sous-titre « J'ai retenu : … » (faits et leçon ; le résumé de projet n'est pas lu, seulement « et mis à jour ce que je sais du projet »).
- « **oublie ça** » dans les 2 minutes qui suivent : efface ce qui vient d'être appris (faits et leçon ; le résumé de projet revient à l'ancienne version) → 「了。忘れました。」.
- « **oublie que …** » : cherche aussi dans les leçons.
- « **qu'est-ce que tu sais sur moi** » : énumère les faits (dictés et appris).
- « **qu'est-ce que tu as appris sur ce projet** » : lit le résumé du projet courant (ou dit qu'il n'en sait rien).

## 8. Fenêtre « Mémoire »

Menu ◇ → **Mémoire…** : fenêtre (comme Log voix) avec quatre rubriques :
- **Faits** — dictés, ou appris seul (marqués ✦) ;
- **Projets** — chemin et résumé ;
- **Leçons** — avec leur projet ;
- **Habitudes** — libellé et nombre de fois.

Chaque élément : bouton **Oublier**. Bouton **Tout oublier** avec confirmation. Mise à jour en direct. Le texte est inséré en `textContent`, jamais en HTML.

## 9. Tests

- Filtre : longueurs, doublons proches, secrets, fausses permissions, plafonds.
- Magasin `memoire.json` : écriture sûre, fichier abîmé mis de côté.
- Habitudes : comptage, fenêtre de 14 jours, seuil de 3, libellé du moment dominant.
- Cerveau : schéma avec `apprentissages`, rubrique mal formée ignorée, instructions enrichies (projet courant, leçons, habitudes).
- Orchestrateur : apprentissage → points + annonce ; « oublie ça » dans les 2 minutes ; « oublie que » dans les leçons ; « qu'as-tu appris sur ce projet ».
- Fenêtre Mémoire : affichage, oublier, tout oublier (bout en bout, mode factice).
- Réel (`RUN_CLAUDE=1`) : après une vraie tâche, la rubrique `apprentissages` est présente et valide.

## 10. Organisation

```
app/core/learning.ts       filtre des apprentissages (pur)
app/core/habits.ts         comptage et détection des habitudes (pur)
app/core/memoryStore.ts    lecture / écriture sûre de data/memoire.json
app/core/growth.ts         + origine des préférences, points « apprentissage »
app/core/orchestrator.ts   apprentissage en fin de tâche, annonces, « oublie ça »
app/core/memory.ts         + phrases « oublie ça », « qu'as-tu appris sur ce projet »
app/brain/task.ts          + rubrique apprentissages dans le schéma
app/brain/prompt.ts        + projet courant, leçons, habitudes
app/ui/memoire.*           fenêtre Mémoire
app/electron/main.ts       menu « Mémoire… », IPC oublier / tout oublier
data/memoire.json          mémoire locale (ignorée par git)
```

# Croissance du Grand Sage — conception

**Date :** 2026-09-26
**Statut :** conception validée en conversation, en attente de relecture du document
**Étend :** `docs/superpowers/specs/2026-09-26-grand-sage-design.md` (§10 « Évolution prévue »)

## 1. Intention

Le Sage « grandit » à mesure qu'on l'utilise : il accumule du **savoir (知識)**, débloque des **compétences**, retient ce qu'on lui apprend, et finit par **évoluer en Raphael** (智慧之王) après avoir acquis une très grande quantité d'informations.

### Ce que l'utilisateur a dit
- Les trois pistes : **A** paliers d'usage → compétences → évolution en Raphael ; **B** apprentissage à la voix (« retiens que… ») utilisé par Claude ; **C** ajout de raccourcis **à la voix**, annoncé comme compétence.
- L'évolution demande « une énorme quantité d'information » ; l'objectif chiffré sera fixé plus tard par l'utilisateur.
- Système de points validé « pour l'instant ».
- Après l'évolution, **tout passe à l'or** : orbe flottant, hologramme, icône de la barre de menus.
- Approche 1 : module local dans l'application, sans Claude pour les phrases de croissance.

### Choix par défaut
- Objectif d'évolution : **100 000 points**, modifiable.
- Un échec reste **rouge** même après l'évolution.

## 2. Savoir (知識) et compétences

### Points

| Source | Points |
|---|---|
| Fichier lu (une fois par chemin absolu, à partir des lignes `Read …`) | 1 |
| Tâche Analyse réussie (`done` + `summary.status === "success"`) | 10 |
| Tâche Exécution réussie | 25 |
| Préférence apprise (nouvelle) | 50 |
| Compétence débloquée | 100 |

Ne rapportent rien : tâche `failed`, `stopped` ou `done` avec `status: "failure"` ; fichier déjà compté ; préférence déjà connue ; commande rapide.

### Compétences par l'usage (A)

| Id | Nom | Condition |
|---|---|---|
| `analyste` | 解析者 · Analyste | 10 analyses réussies |
| `executant` | 実行者 · Exécutant | 10 exécutions réussies |
| `prudence` | 慎重 · Prudence | 10 confirmations répondues (oui ou non, voix ou clic) |
| `memoire` | 記憶者 · Mémoire | 5 préférences apprises |
| `explorateur` | 探索者 · Explorateur | 1 000 fichiers différents lus |
| `maitrise` | 熟練 · Maîtrise | 100 tâches réussies au total |

### Compétences de capacité (C)
Chaque raccourci ajouté à la voix débloque `portail:<Nom>` → 「開門 · <Nom>」 (+100).

### Étapes et évolution
- Objectif `croissance.objectif` (settings.json), défaut 100 000.
- Étapes visuelles : ≥ 25 % 4ᵉ anneau ; ≥ 50 % halo renforcé + éclats ; ≥ 75 % reflets dorés dans le cristal ; 100 % **évolution**.
- L'évolution se déclenche **une seule fois** (date enregistrée) ; les points continuent ensuite.

## 3. Commandes vocales (reconnues par l'application, sans Claude)

| Phrase | Effet |
|---|---|
| « retiens que … » | ajoute la préférence ; 「了。記憶しました。」 ; +50 si nouvelle |
| « oublie que … » | retire la préférence la plus proche (mots communs) ; dit laquelle ; rien si aucune |
| « qu'est-ce que tu sais (sur moi) » | énumère les préférences |
| « ajoute <App> à mes raccourcis » | vérifie `/Applications/<App>.app` ; ajoute `app:<App>` ; compétence `portail:<App>` |
| « ajoute le site <Nom> à mes raccourcis » | tâche Claude **Analyse** qui renvoie l'adresse `https://…`, puis confirmation de l'utilisateur avant d'enregistrer |
| « où en est ta croissance » | ouvre l'écran Croissance et annonce le pourcentage |

Les préférences sont **des informations, jamais des autorisations** : elles sont ajoutées aux instructions de Claude (« Préférences de l'utilisateur : … ») et ne modifient ni la politique de permissions ni les confirmations.

Les raccourcis ajoutés à la voix s'ajoutent à ceux de `settings.json` (`app.raccourcis`) ; en cas de conflit de nom, `settings.json` gagne.

## 4. Affichage (design original)

Tout reste le design original du Sage (cristal à facettes, anneaux de glyphes, emblème circulaire) ; seuls les couleurs et l'intensité varient.

- **Compétence acquise** : emblème circulaire + nom (JP · FR), toile lumineuse, anneaux ; 「告。スキル「<nom>」を獲得しました。」 ; jouée **après** l'annonce de la tâche, jamais par-dessus.
- **Étapes** : appliquées au mini-noyau et au grand noyau selon le pourcentage.
- **Évolution** : séquence unique (cercle doré, rayons, losange, 智慧之王 · RAPHAEL), puis **thème or permanent** :

| Élément | Grand Sage | Raphael |
|---|---|---|
| Orbe flottant (A) | cristal turquoise | cristal doré, halo ambré |
| Hologramme (B) | nébuleuse turquoise/violet/or | nébuleuse or/ambre, rayons dorés |
| Panneau (C), viseur, annonces | accents turquoise | accents or |
| Icône barre de menus | « ◇ » texte | image d'un petit cristal doré |
| Nom affiché | 大賢者 · GREAT SAGE | 智慧之王 · RAPHAEL |

  Un échec reste rouge.
- **Écran Croissance (成長)** (menu ◇ ou voix) : jauge « points / objectif · % », compétences acquises et verrouillées (grisées, avec leur condition), préférences, 10 derniers gains.

## 5. Stockage

`data/croissance.json` (ignoré par git) :

```json
{
  "version": 1,
  "points": 0,
  "journal": [{ "date": "…", "source": "analyse", "points": 10 }],
  "compteurs": { "analyses": 0, "executions": 0, "confirmations": 0, "taches": 0 },
  "fichiers": ["/abs/path"],
  "competences": [{ "id": "analyste", "date": "…" }],
  "preferences": [{ "texte": "je travaille en TypeScript", "date": "…" }],
  "raccourcis": { "Spotify": "app:Spotify" },
  "evolution": null
}
```

- Écriture sûre : fichier temporaire puis renommage.
- Journal limité aux 500 dernières entrées ; `fichiers` sans limite (dédoublonnage).

## 6. Erreurs

| Problème | Réaction |
|---|---|
| Fichier absent | progression vide, créée au premier gain |
| Fichier corrompu | renommé `croissance.json.corrompu-<date>`, nouvelle progression, avertissement à l'écran |
| Application à ajouter introuvable | 「告。アプリが見つかりません。」, rien n'est ajouté |
| Adresse de site introuvable ou refusée | rien n'est ajouté |
| « Oublie » sans correspondance | le Sage le dit, rien n'est supprimé |

## 7. Tests

- **Unitaires (`growth.ts`, pur)** : points par source, pas de double comptage (fichiers, préférences), tâches échouées ignorées, déblocage de chaque compétence, déclenchement unique de l'évolution, étapes.
- **Phrases (`memory.ts`)** : « retiens / oublie / qu'est-ce que tu sais / ajoute … / ajoute le site … / croissance », et non-déclenchement sur des phrases voisines.
- **Stockage** : écriture sûre, fichier corrompu mis de côté.
- **Écran** : emblème, jauge, étapes, thème or, rouge prioritaire sur l'or en cas d'échec.
- **Bout en bout (mode factice)** : compétence après 10 analyses factices ; évolution avec objectif abaissé.

## 8. Organisation

```
app/core/growth.ts        points, compétences, étapes, évolution (pur)
app/core/growthStore.ts   lecture / écriture sûre de data/croissance.json
app/core/memory.ts        reconnaissance des phrases de croissance
app/brain/prompt.ts       + préférences dans les instructions de Claude
app/ui/…                  emblème, écran Croissance, étapes, thème or
app/electron/main.ts      icône dorée, entrée « Croissance » du menu
data/croissance.json      progression locale
```

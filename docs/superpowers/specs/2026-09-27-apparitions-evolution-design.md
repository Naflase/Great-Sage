# Apparitions et évolution en Raphael (projet 4b) — conception

**Date :** 2026-09-27
**Statut :** conception validée en conversation (maquettes), en attente de relecture du document
**S'appuie sur :** 4a (panneaux « Failed » / « Repeating attempt »), croissance (évolution), animations (projet 2)
**Maquettes validées :** `.superpowers/brainstorm/89840-1790511396/content/` — `apparitions-v2.html`, `annonces-combo.html` (combo 2), `evolution-finale.html` (variante A), `tuiles-fissures-v2.html` (T1, F2), `echec-final.html` (E4 → E1)
**Références :** deux extraits de l'anime (structure et rythme seulement) ; tous les visuels sont originaux : noyau, anneaux, tuiles, texte — aucun personnage.

## 1. Intention

Des apparitions plus marquantes, et une évolution en Raphael mise en scène comme un vrai moment : la Voix du Monde te demande ton accord, le Grand Sage échoue, réessaie, se démultiplie, échoue encore, puis perce dans l'or.

### Ce que l'utilisateur a choisi
- **Réveil A** (l'œil s'ouvre), **panneau de travail C** (rayon qui se déplie), **Notice** en fin de tâche (carte 「告」 dans un losange, « Notice. » / « Notice » — remplace « Rapport »), **annonces combo 2** (kanji puis éclat en emblème).
- **Évolution** : scénario ci-dessous, variante A avec la fin « tentative puis échec » ; tuiles **T1** deux fois ; fissure **F2** (veines d'or qui s'estompent) ; échec **E4 → E1**.
- **Confort des yeux** : aucune animation qui clignote ; l'impact vient du mouvement.

## 2. Règles communes (confort des yeux)

- Aucun flash blanc plein écran ; aucune alternance rapide de couleurs (rouge ↔ bleu interdit).
- Au plus **une coupe franche par seconde** ; les autres changements de scène sont des fondus (≥ 0,6 s), sauf entre tentative et échec (volet sombre de 0,24 s).
- Le rouge d'échec est sombre et désaturé ; la lumière dorée monte en ≥ 1 s.
- Dans les tuiles, les changements sont locaux (une tuile à la fois, ou une vague de voisines), jamais tout l'écran d'un coup.
- L'impact vient du mouvement : écrasement, secousse (≤ 0,5 s, amortie), onde de choc, lignes de vitesse.
- **« Réduire les animations »** : aucun mouvement ni secousse ; chaque moment s'affiche en fondu (détails par animation ci-dessous).

## 3. Apparitions

| Moment | Animation choisie | Réduire les animations |
|---|---|---|
| **Réveil** (mot d'éveil, raccourci) | **A · L'œil s'ouvre** : une fente de lumière s'ouvre comme une paupière, le noyau s'embrase, anneaux et rayons se déploient (~0,9 s) | fondu de l'orbe |
| **Panneau de travail** (début de tâche) | **C · Rayon qui se déplie** : un trait de lumière part de l'orbe, s'étire, le panneau se déplie verticalement ; 「解析」 (Analyse) ou 「実行」 (Exécution) s'imprime un instant | fondu du panneau |
| **Notice** (fin de tâche, remplace « Rapport ») | Carte **「告」 dans un losange** : le losange se trace, 「告」 s'imprime au centre, « Notice. » en haut et « Notice » en bas ; couleur du thème (turquoise, or après l'évolution, rouge en cas d'échec). Le sous-titre commence par « Notice : » | carte en fondu |
| **Annonces** (compétence, croissance, suggestion) | **Combo 2** : kanji des côtés + rayons, puis les kanji se referment vers le centre et éclatent en losange, nom dessous. Kanji et couleur : compétence 「獲 · 得」 vert, croissance 「成 · 長」 turquoise, suggestion 「提 · 案」 bleu | losange et texte en fondu |

Thème Raphael (après l'évolution) : mêmes animations, palette or.

## 4. Évolution en Raphael

### Déclenchement : le Grand Sage le propose
- Quand la croissance atteint l'objectif, l'évolution **n'est plus automatique** : au prochain retour au repos après une annonce, le Sage affiche la carte **「告」 Notice.** puis **propose lui-même** l'évolution, de sa voix : 「告。進化が可能です。大賢者の進化を申請しますか？」 — « Je peux évoluer. Veux-tu que je demande l'évolution du Grand Sage ? » avec **Oui / Non** (voix ou clic).
- **Oui** → la **Voix du Monde** répond 「了」 et la séquence (§4.2) commence, puis le Sage devient Raphael (thème or, miniature, journal, personnalité). L'évolution est enregistrée dès le « oui ».
- **Non**, Échap, « stop » ou 30 s sans réponse → reporté ; la proposition revient **24 h plus tard** au prochain moment de repos. Rien n'est perdu.
- **Voix du Monde** : une voix distincte de celle du Sage (autre locuteur VOICEVOX, sans conversion RVC), réglable dans `settings.json` (`voice_service.world_speaker`). Elle dit 了, l'annonce du défi, les échecs, « 成功しました » et l'annonce finale. Phrases préparées (instantanées).

### 4.2 Séquence (~45 s)

| # | Étape | Durée | Voix |
|---|---|---|---|
| 1 | **「告」 Notice.** au centre, fond étoilé | 2,2 s | Sage : 「告。」 |
| 2 | **Proposition du Sage** (§4.1) | jusqu'à la réponse | Sage |
| 3 | **「了」 Understood.** | 1,5 s | Monde : 「了。」 |
| 4 | **「ユニークスキル 大賢者、進化中」** « Évolution du Grand Sage en cours. », barre qui se remplit | 3,0 s | Monde : 「ユニークスキル「大賢者」が進化へ挑戦します。」 |
| 5 | **Tentative / échec ×3**, de plus en plus rapides (1,5/1,3 · 1,1/1,0 · 0,8/0,8 s) : panneaux de 4a, échec **E4 → E1** | 6,5 s | Sage 「再度実行します。」 / Monde 「失敗しました。」, puis versions courtes |
| 6 | **Tuiles T1, 1ʳᵉ vague** : la tentative devient une tuile (dézoom ×9 → ×3 → ×1 avec atterrissages secoués), l'échec se propage par vagues qui accélèrent jusqu'à tout rouge, 「失敗」 s'écrase, bandeaux « FAILURE », implosion | ~4,5 s | — |
| 7 | **Repeating attempt** (frappe) | 1,2 s | Sage : 「再度実行。」 |
| 8 | **Tuiles T1, 2ᵉ vague** : 12 × 12, plus rapide, même fin | ~3,8 s | Monde : 「失敗。」 |
| 9 | **Tentative** puis **échec E4 → E1** | ~2,4 s | Sage / Monde |
| 10 | **F2 · Veines d'or** : depuis les bords et les coins, par à-coups (4 pulsations avec secousse), convergent au centre qui s'embrase, onde dorée ; **les veines s'estompent en 2 s** pendant que la lumière dorée monte | ~4,7 s | — |
| 11 | **Anneau de glyphes doré** « Successful. » | 2,2 s | Monde : 「成功しました。」 |
| 12 | **Emblème doré + 「智慧之王」 RAPHAEL** · « La compétence unique « Grand Sage » a évolué en compétence ultime « Raphael ». » | 5,2 s | Monde : 「ユニークスキル「大賢者」が究極能力「智慧之王ラファエル」へと進化しました。」 |

- Échap pendant la séquence (après le « oui ») : saute directement à l'étape 12 (l'évolution est acquise).
- **Réduire les animations** : 告 → question → 了 → emblème et titre, en fondus.

## 5. Organisation

La séquence et les apparitions sont en DOM/CSS (comme les maquettes), pilotées par une **liste d'étapes pure** ; la scène de travail en canvas (projet 2) ne change pas.

```
app/ui/panels.ts           panneaux Failed (E4 → E1) / Repeating attempt — créés en 4a, réutilisés ici
app/core/evolutionSteps.ts liste d'étapes (pure) : durées, voix, variantes réduites
app/ui/evolution.ts        lecteur de la séquence (tuiles T1, veines F2, emblème)
app/ui/appear.ts           réveil A, panneau C, rapport B, annonces combo 2
app/core/state.ts          proposition du Sage (confirmation « evolution »), report 24 h
app/core/orchestrator.ts   déclenchement au repos, oui/non, Échap
app/core/growth.ts         « évolution disponible » vs « évoluée »
voice/…                    locuteur de la Voix du Monde, phrases préparées
```

## 6. Tests

- Étapes : ordre et durées (§4.2), versions réduites, somme ≈ 45 s.
- **Confort** (sur la liste d'étapes et les paramètres des effets) : au plus une coupe franche par seconde ; aucune étape plus courte que 0,24 s ; pas d'alternance de thème de couleur plus rapide que 1 s ; tuiles : au plus une vague par 140 ms et jamais tout l'écran d'un coup.
- Déclenchement : objectif atteint → question au repos (pas pendant une tâche) ; oui → séquence puis Raphael ; non / Échap / 30 s → report 24 h ; question à nouveau après 24 h.
- Échap pendant la séquence → étape finale, évolution acquise.
- Apparitions : classes / états posés au bon moment (réveil, début de tâche, rapport, chaque type d'annonce) ; kanji et couleur par type d'annonce ; « Réduire les animations ».
- Bout en bout (mode factice) : captures des étapes clés de l'évolution et de chaque apparition.
- Voix du Monde : locuteur distinct lu depuis `settings.json`, phrases préparées.

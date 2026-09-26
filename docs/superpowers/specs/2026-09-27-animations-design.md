# Écran de travail animé et nouvelle miniature — conception

**Date :** 2026-09-27
**Statut :** conception validée en conversation (maquettes animées dans le compagnon visuel), en attente de relecture du document
**Étend :** `docs/superpowers/specs/2026-09-26-grand-sage-design.md` (formes A et C) et `2026-09-26-croissance-design.md` (thème Raphael)

## 1. Intention

Pendant qu'il analyse ou exécute, le Sage montre **ce qu'il fait vraiment** sous forme d'une grande scène holographique animée au centre de l'écran, inspirée du langage visuel de l'anime (vidéo fournie par l'utilisateur), mais avec **nos propres formes**. La miniature (orbe flottant) adopte le même style.

### Ce que l'utilisateur a choisi
- Priorité : l'écran **Analyse / Exécution** (panneau C).
- Le schéma **reflète le vrai travail** (pas décoratif).
- Disposition **B** : grand schéma holographique **au centre**, liste des actions dans le panneau à droite.
- **Grand Sage** (avant évolution) : style « lumière blanche » — cœur blanc, anneaux en gyroscope, cadre hexagonal, plaques holographiques en orbite, rayons, longues courbes, franges arc-en-ciel — en **trois couleurs : turquoise, bleu, vert**.
- **Raphael** (après évolution) : style « éveil » — éclat blanc-or, anneau à 12 côtés incandescent, grand losange doré droit avec plaques latérales, bandes d'écriture calligraphique qui tournent, rayons, plumes de lumière lavande — **or et ambre**.
- **Miniature** redessinée dans les deux styles (veille, écoute, hors ligne), lisible sur fond sombre et clair.

### Règle d'originalité
On reprend la grammaire de l'animation (éclat, anneaux, cadres, bandes d'écriture, rayons, glitch), jamais les dessins, personnages ou logos de l'anime. L'écriture des bandes est une **calligraphie latine inventée** (*Sapientia · Memoria · Veritas · Lumen · Ratio · Analysis · Scientia · Omnia · Calculus · Harmonia*) ; les plaques latérales portent 叡智解析演算 / 記憶観測並列.

## 2. La scène de travail (remplace le fond du panneau C)

### Composition

| Élément | Grand Sage | Raphael |
|---|---|---|
| Cœur | blanc éclatant, halo turquoise → vert, pulse | éclat blanc-or + anneau à 12 côtés incandescent |
| Structure | 2 anneaux épais en gyroscope (turquoise, bleu), franges rouge/cyan ; cadre hexagonal vert | grand losange doré droit, double cadre, 2 plaques latérales verticales, respire |
| Orbites / cercles | 3 orbites inclinées portant des plaques holographiques | 3 cercles pointillés + 3 bandes calligraphiques tournant en sens opposés (or, lavande, or fin) |
| Rayons | blancs + turquoise / bleu / vert, 2 groupes contrarotatifs, scintillent | or, 3 groupes contrarotatifs, scintillent |
| Ambiance | longues courbes qui balaient, grande ligne verticale, étincelles, reflet arc-en-ciel, nébuleuse bleu / vert / turquoise | plumes de lumière lavande qui s'envolent, fond brun-or |
| Couleur « modification » | ambre `#ffb45f` | orange vif `#ff8a3d` |

Le panneau de droite (titre, badge, commande, liste des 12 dernières actions) reste tel qu'aujourd'hui, avec les couleurs du thème.

### Ce que les actions deviennent

| Événement | Dans la scène |
|---|---|
| `Read` d'un fichier | un nœud (Raphael) / une plaque (Grand Sage) s'allume sur l'orbite de sa **profondeur**, relié au cœur, avec son nom affiché ~3 s |
| `Grep` / `Glob` | une onde part du cœur |
| `Bash` | une impulsion (couleur « modification ») |
| `Edit` / `Write` / `MultiEdit` / `NotebookEdit` | le nœud du fichier passe à la couleur « modification » (créé directement dans cette couleur s'il n'existait pas) |
| Action refusée (politique ou « non ») | le nœud passe au rouge, barré d'une croix |
| `WebSearch` / `WebFetch` | un nœud creux **au-delà** de la dernière orbite, fil pointillé, étiquette = domaine ou requête |
| Autres outils (`TodoWrite`…) | une étincelle, pas de nœud |

- **Profondeur** (chemin relatif au projet) : 0 dossier → orbite 1, 1 dossier → orbite 2, 2 ou plus → orbite 3 ; fichier hors du projet → orbite 3.
- **Angle** stable : secteur choisi par le hachage du **dossier** (les fichiers d'un même dossier forment une constellation), décalage fin par le hachage du nom. Un fichier relu se rallume à la même place.
- Au-delà de **60 éléments**, les plus anciens s'estompent puis disparaissent.

### États

| Phase | Scène |
|---|---|
| `reflexion` | la scène s'allume (cœur, structure, rayons), sans nœud |
| `travail` | nœuds, ondes, impulsions au fil des événements |
| `confirmation` | la scène s'assombrit (~35 %) et se fige ; la question passe au premier plan |
| `annonce` | la scène rétrécit et s'efface (~0,6 s) pendant que la carte 報告 · RAPPORT et l'annonce apparaissent |
| échec | l'annonce reste rouge (règle existante) |
| `veille` | rien n'est dessiné, aucune animation ne tourne |

Le thème suit l'évolution existante (`growth.evolved`, révélé avec la séquence d'évolution).

## 3. La miniature (forme A)

Taille et place inchangées (120 px, en bas à droite), états inchangés, nouveau dessin :

| État | Grand Sage | Raphael |
|---|---|---|
| veille | cœur blanc, anneaux turquoise et bleu en gyroscope, hexagone vert, 7 petites plaques en orbite, rayons des trois couleurs, rotation lente | anneau à 12 côtés, petit losange doré, rayons courts, couronne de petits traits, rotation lente |
| écoute | ×1,25, rotation rapide, 2 ondes qui s'élargissent | idem en or |
| hors ligne | grisée, **barre rouge** non grisée | idem |

Un disque sombre translucide derrière l'orbe et un léger contour sombre le gardent lisible sur une page blanche.

## 4. Technique

- **Scène : Canvas 2D** dans la fenêtre transparente existante, dessinée avec `requestAnimationFrame` **uniquement** quand la scène est visible. Les éléments coûteux (halos flous, bandes calligraphiques, rayons) sont **pré-rendus une fois** dans des canvas hors écran par thème et par taille d'écran, puis seulement tournés / composés à chaque image. Pas de flou calculé à chaque image.
- **Miniature : SVG + CSS** (petite, peu coûteuse), deux variantes selon le thème.
- **Réduire les animations** : si macOS « Réduire les animations » est actif (`prefers-reduced-motion`) ou `settings.json` → `app.animations: "reduit"`, la scène est dessinée **fixe** (une image par événement, pas de boucle) et la miniature ne tourne pas. Défaut : `"complet"`.
- **Données** : le cœur (`app/core`) ajoute à l'état un modèle de scène pur (liste d'éléments avec type, profondeur, angle, étiquette, statut), plafonné à 60, alimenté par les événements `tool` / `denied` / `confirmed` ; la vue le transmet à l'écran. Les événements `tool` du cerveau portent désormais une **cible** : chemin relatif au projet pour les fichiers (`Read`, `Edit`, `Write`, `MultiEdit`, `NotebookEdit`), hôte ou requête pour le web.
- Le texte (noms de fichiers, requêtes) est dessiné comme texte sur le canvas ou inséré en `textContent`, jamais interprété comme HTML.

## 5. Hors de ce projet

Carte de compétence acquise animée, question Oui/Non en losange, glitch fort d'échec, transitions 「続」 : projets suivants (déjà listés). L'apprentissage automatique et la « conscience » sont le projet 3.

## 6. Tests

- **Modèle de scène (pur)** : profondeur → orbite ; angle stable et regroupé par dossier ; `Read` puis `Edit` du même fichier → un seul élément passé en « modification » ; refus → « refusé » ; web → élément extérieur ; plafond de 60 ; outils sans cible → étincelle ; événements hors phase active ignorés.
- **Cerveau** : la cible des événements `tool` (chemin relatif, hôte).
- **Écran** : attributs de thème et d'état de la scène par phase ; scène non dessinée en veille (aucune boucle active) ; mode réduit sans boucle ; miniature Grand Sage / Raphael et barre rouge hors ligne.
- **Bout en bout (mode factice)** : captures de la scène en Grand Sage et en Raphael pendant une tâche, contrôlées visuellement ; la boucle d'animation s'arrête au retour en veille.
- **Performance** : mesure du temps par image pendant une tâche factice (objectif : < 8 ms par image en moyenne sur ce Mac).

## 7. Organisation

```
app/core/scene.ts          modèle de scène pur (placement, statut, plafond)
app/brain/describe.ts      + cible des outils
app/ui/scene/              moteur Canvas : thèmes Grand Sage / Raphael, sprites pré-rendus, boucle
app/ui/mini.ts             miniature SVG des deux thèmes
app/ui/render.ts, sage.css intégration, états, réduction des animations
app/core/appSettings.ts    app.animations
```

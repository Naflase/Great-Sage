# Effets des lots B, C, D et cadres par compétence (projet 5)

Date : 2026-11-08 · Statut : écrit sans séance de questions (l'utilisateur a dit « vas-y »). Les choix marqués *(choix de conception)* sont les miens et restent à relire.
Projet 5 sur 5 de la série « avant publication » (1 base commune, 2 rituels, 3 mode apprendre : faits ; 4 coach LoL : plus tard ; **5 lots B/C/D puis cadres**).

## 1. Intention

Avant la publication, le système de compétences doit donner de **vrais effets** et pas seulement des titres. Le lot A (rituels) est livré. Il reste les compétences [Aptitude] et [Activation] du catalogue (`docs/superpowers/specs/2026-09-28-competences-catalogue.md`) qui n'ont encore aucun effet branché. C'est aussi une des deux conditions pour passer le dépôt en public (l'autre étant la version anglaise).

Règle du catalogue, inchangée : **[Aptitude]** = un nouveau comportement, actif dès que la compétence est possédée ; **[Activation]** = touche aux permissions, débloquée par la compétence mais **c'est l'utilisateur qui l'active** dans le menu. Les actions dangereuses (`DANGER` de `brain/policy.ts`) et les fichiers privés de l'app restent toujours demandés ou refusés.

## 2. Répartition en lots *(choix de conception)*

### Lot B : après une tâche (aptitudes)
| # | Compétence | Effet branché |
|---|---|---|
| 62 | Pensée parallèle | Une tâche jugée grosse (plusieurs fichiers ou étapes annoncés par le plan de Claude) est découpée en étapes annoncées à l'écran : « Étape 2/4 : … ». |
| 77 | Anticipation | En fin de tâche réussie, si le rapport contient une suite naturelle, le Sage la **propose** une fois (« Je peux enchaîner sur … ? »). Rien n'est lancé sans « oui ». |
| 78 | Œil d'expert | Avant le rapport d'une tâche qui a modifié des fichiers, une relecture en lecture seule du diff ; les problèmes trouvés sont ajoutés au rapport (pas corrigés tout seuls). |
| 86 | Empathie | La longueur des réponses parlées suit le rythme du moment (demandes rapprochées, coupures, heure tardive → plus court). |
| 87 | Origine (Prédiction) | Comme Anticipation, mais Claude doit **toujours** donner une suite après chaque tâche réussie ; la suite acceptée reprend la même session pour démarrer tout de suite *(choix de conception : pas d'analyse préalable, qui coûterait un appel par tâche)*. Remplace Anticipation quand les deux sont possédées. |
| 92 | Résistance au refus | Après un refus de l'utilisateur sur une action, le Sage propose une autre approche au lieu de redemander la même action. |

### Lot C : confiance (activations, travail de sécurité)
| # | Compétence | Effet branché |
|---|---|---|
| 38 | Discernement | [Aptitude] Propose, au plus une fois par semaine, le niveau de confirmation qui correspond aux statistiques réelles (taux de « oui », refus). Ne change rien sans accord. |
| 58 | Confiance totale | Le Sage *propose* le niveau « Automatique » quand les statistiques le justifient (« Automatique » reste disponible pour tous dans le menu, `confirmation: "auto"`) *(choix de conception)*. |
| 74 | Lien de confiance | Pour une tâche **répétée** (même demande normalisée déjà acceptée 3 fois), propose « tout accepter » d'emblée. |
| 69 | Œil céleste | Interrupteur : `WebSearch` sans confirmation. |
| 83 | Filet céleste | Interrupteur : `WebFetch` sans confirmation. |
| 80 | Calcul parallèle | Interrupteur : Claude peut lancer des sous-agents ; chaque appel d'outil d'un sous-agent passe par le même `decide()`. |

Garanties du lot C : chaque interrupteur est **désactivé par défaut**, visible seulement si la compétence est possédée, réversible depuis le menu et la voix ; `DANGER`, `SENSITIVE`, les chemins hors projet et `privateAccessReason` gardent leur comportement à tous les niveaux. Les interrupteurs ne valent que pour Claude ; Codex reste en lecture seule *(choix de conception)*. Revue de sécurité opus obligatoire avant fusion.

### Lot D : autonomie (aptitudes)
| # | Compétence | Effet branché |
|---|---|---|
| 71 | Guide suprême | Un site ouvert souvent (seuil sur les journaux existants) fait proposer un raccourci, une fois par site. |
| 73 | Auto-évolution | Le Sage propose lui-même des lignes pour `docs/ameliorations.md` (dans la fenêtre Amélioration existante, l'utilisateur accepte ou refuse). |
| 84 | Maître du temps | Routines planifiées : l'utilisateur dicte une routine (« chaque lundi à 9 h, … ») ; le Sage la reformule, l'utilisateur la valide ; elle tourne seulement en mode Analyse sauf validation explicite à chaque passage. |
| 85 | Autocréation | Enchaîne plusieurs améliorations à la suite, **chacune validée une par une** dans la fenêtre Amélioration. |

## 3. Cadres par compétence

Aujourd'hui `ui/skillCard.ts` dessine un cadre par famille (cadran, arche, capsule, carte à coin coupé, hexagone, losange). Le projet 5 se termine par **des maquettes d'un cadre par compétence** pour les compétences qui ont un effet (lots A à D et naissance), dans la grammaire validée en onboarding (SVG écrit à la main, traits ice-white et cyan sur noir, un seul aplat turquoise, pas d'image générée). **Rien n'est branché dans l'app avant que l'utilisateur ait validé les maquettes.**

## 4. Objectifs, non-objectifs, anti-objectifs

- Objectifs : chaque compétence ci-dessus a un effet observable, testé, avec textes fr et en ; le « effet à venir » disparaît pour elles.
- Non-objectifs : nouvelles compétences, rééquilibrage des seuils, coach LoL, compétences [Titre] et [Bonus] déjà faites.
- Anti-objectifs : un effet qui lance une action sans accord de l'utilisateur ; une activation qui affaiblit `DANGER` ou les fichiers privés ; un effet qui parle pendant une vidéo ou en mode muet autrement que par écrit (règles du projet 1).

## 5. Contraintes

- Même architecture que le lot A : `Ability` dans `core/catalogue.ts`, `abilities()` dans `core/themes.ts`, entrées de menu via `NEEDS` dans `core/menu.ts`, logique pure dans `core/`, câblage dans `orchestrator.ts`. Ne pas faire grossir `orchestrator.ts` : nouvelles décisions dans des modules purs (`core/afterTask.ts`, `core/trust.ts`, `core/autonomy.ts` *(noms au choix du constructeur)*).
- Tests vitest pour chaque décision ; e2e en mode silencieux (`SAGE_E2E_QUIET`) ; textes dans `core/locales` fr et en.
- Commits `type(scope): description`, branche dédiée, fusion puis réinstallation de l'app et `graphify update .`.

## 6. Laissé au constructeur

Seuils précis (taille d'une « grosse » tâche, fréquence de Guide suprême, détection d'une tâche répétée), forme exacte des phrases, stockage des routines (chiffré comme `rituels.json`), mécanisme de planification de Maître du temps dans le processus principal.

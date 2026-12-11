# Améliorations en attente

Petits défauts laissés pour plus tard par les revues. Le Grand Sage peut proposer de les corriger lui-même (projet 3c) :
chaque ligne cochée `- [x]` est faite.

## Écran de travail animé (projet 2)
- [x] La scène ne suit pas un changement de résolution en cours de route (densité de pixels écoutée une seule fois)
- [x] L'écriture calligraphique est un peu floue sur écran Retina (sprites rendus à la taille CSS)
- [x] Environ 30 Mo restent en mémoire au repos (canvas et sprites non libérés en veille)
- [x] Le nom d'une recherche web est coupé deux fois (« …ore words… »)
- [x] Un fichier relu ne réaffiche pas son nom
- [x] Petit saut de l'animation après une confirmation ; un effet arrivé pendant une confirmation n'est jamais dessiné
- [x] Les chemins Windows (antislash) vont tous dans le même secteur
- [x] Bref à-coup à la première image de Raphael (trois bandes calligraphiques construites d'un coup)
- [x] Un nom en bas de l'écran peut passer sous les sous-titres

## Mémoire apprise (projet 3a)
- [x] Avec plus de 100 préférences dictées, un fait appris est annoncé puis retiré aussitôt, à chaque tâche
- [x] Annuler un apprentissage de projet après l'avoir oublié dans la fenêtre laisse une entrée sans date
- [x] Une valeur inattendue venant de la fenêtre Mémoire peut faire planter le processus principal
- [x] Les habitudes enregistrent les commandes telles quelles, sans filtre des secrets ; « oui » peut devenir une habitude
- [x] « n'utilise plus pnpm » est pris pour un doublon de « utilise pnpm »
- [x] Un memoire.json modifié à la main n'est pas raccourci au chargement
- [x] Une erreur de renommage au démarrage (data/ en lecture seule) n'est pas gérée
- [x] La fenêtre Mémoire ne se met pas à jour après « retiens que »
- [x] « Tout oublier » ne coupe pas la conversation en cours

## Conscience (projet 3b)
- [x] « hier » et « cette semaine » sont décalés d'une heure le jour du changement d'heure
- [x] La remarque « 3 échecs » ignore les commandes de plus de 80 caractères ou masquées
- [x] La remarque « échecs » dit toujours « 3 fois » ; une remarque bloquée par les limites est perdue
- [ ] Un récit arrivé après une annonce de l'application pourrait réinitialiser l'écran d'une nouvelle tâche
- [ ] Échap coupe le récit mais la demande à Claude continue jusqu'à 20 s
- [x] Un projet sorti du journal après 90 jours redevient « nouveau »
- [x] Plusieurs écritures du journal à chaque fin de tâche
- [x] Un journal modifié à la main et non trié garde les mauvaises 2 000 entrées
- [x] La règle « session » utilise les débuts et fins de tâches, en ignorant les pauses de plus de 30 minutes
- [x] suggestions : les variantes du nom avec accents (« dé vansage ») ne sont pas normalisées pareil côté app et côté Python
- [x] suggestions : le service vocal ne vérifie pas que wake_variants est bien une liste de textes
- [x] réglages : saveConfirmation écrit settings.json sans passer par un fichier temporaire (écriture non atomique)
- [x] amélioration : la fenêtre coupe les différences à 60 000 caractères sans le dire
- [x] amélioration : messages d'échec parfois techniques (sortie git brute)
- [x] amélioration : les tâches d'amélioration comptent dans le journal, la croissance et les statistiques de confirmation
- [x] suggestions : une suggestion « échouée » peut être recréée aussitôt par la détection suivante
- [x] amélioration : mettre en évidence les fichiers de test modifiés par Claude dans la fenêtre
- [x] réessai : si l'état « échec d'une tentative » est refusé hors tâche active, la tâche reste orpheline (pas de journal)
- [x] réessai : la reprise attend la fin de la phrase ; une phrase remplacée pourrait bloquer la reprise (ajouter un minuteur de secours)
- [x] réessai : le panneau couvre une confirmation qui arriverait dans les 1,9 premières secondes d'une reprise
- [x] réessai : « retryTask » sans identifiant de session retourne sans fermer la tâche (cas impossible aujourd'hui)
- [x] réessai : la question « continuer ? » repart de zéro à chaque tentative
- [x] évolution : une phrase qui arrive en retard peut empêcher la fin de l'annonce finale (vérifier lastSayId dans say())
- [x] évolution : le réglage macOS « Réduire les animations » ne raccourcit pas la séquence (seul le réglage de l'app le fait)
- [x] croissance : afficher « Évolution disponible » (GrowthView.available) et pouvoir la demander avant 24 h
- [x] évolution : EVOLUTION_LINE n'est plus utilisée mais reste préparée au démarrage
- [x] évolution : la scène canvas joue encore son ancien effet d'évolution sous #evo
- [x] évolution : le jeton evolutionRun repart de 0 (utiliser un compteur + un drapeau)
- [x] apparitions : titre de suggestion long qui déborde de l'annonce ; la question du Sage affiche « Notice : » au lieu de « Question : »
- [x] apparitions : règle #wake en double ; fine ligne du volet sur Failed
- [x] apparences : l'écran ne reçoit que le réglage de l'app (le réglage macOS « Réduire les animations » n'est lu qu'au démarrage et pas envoyé à l'écran ; le CSS le couvre en grande partie)
- [x] annonces : un titre long passe à la ligne vers la moitié de l'écran au lieu de 70 % (ajouter width: max-content)
- [x] évolution : « J'ai déjà évolué » n'est pas une phrase préparée (petit délai)
- [x] évolution : reconnaître aussi « tu peux évoluer », « demande l'évolution », « évolue maintenant »
- [x] tests : vérifier que la conversation n'est pas gardée après une amélioration ; « évolue » avec la proposition déjà à l'écran ; TZ du test de changement d'heure dans la config
- [ ] amélioration : une tâche d'amélioration compte encore dans la statistique « coupures » (délai de silence)

## Publication (dépôt public)
- [x] Plusieurs langues : interface en français et en anglais américain (réglage `app.language`, menu Langue, choix au premier lancement), commandes vocales FR+EN, mot d'éveil « Grand Sage » / « Great Sage », Whisper suit la langue, voix japonaise conservée ; README, PRIVACY, SECURITY et CONTRIBUTING bilingues

## Premier lancement (onboarding)
- [x] « Nom reçu » : effet réel — à l'entrée en écoute, sous-titre « Je t'écoute, <nom>. » et phrase japonaise si une prononciation en katakana est donnée (au plus une fois toutes les 5 minutes, seulement si le Sage peut dire le nom)
- [x] « Voix choisie » : entrée de menu « Voix » (vitesse lente/normale/rapide, intonation douce/normale/expressive), enregistrée dans `settings.json` et appliquée à chaud par le service voix (message `settings`)
- [x] Le thème Nuit n'est pas appliqué à l'orbe du bureau (couleurs en dur dans le SVG de `mini.ts`)
- [x] Le thème automatique change au prochain rafraîchissement de la vue, pas à 21 h pile
- [x] Entrée « Thème » seulement dans le menu en anneau, pas dans le menu du tray
- [x] Détection automatique du dossier de modèle de voix (surveillance de fichiers) en plus du bouton Rafraîchir
- [x] Emplacement du dossier de voix quand l'application est empaquetée (dossier utilisateur de l'application, avec compatibilité `voice_service.rvc_dir`)
- [ ] Cadres par compétence à ajuster avec l'utilisateur (aujourd'hui un cadre par famille)
- [x] animations : mesureur de flashs (`RUN_FLASH=1 npx vitest run e2e/flashMeter.test.ts`, depuis `app/`) et règles statiques de `animationRules.test.ts` (pas de steps(1), pas de période < 333 ms, délais hérités listés)

## Contexte d'activité (plan 16)
- [ ] Muet automatique quand une autre application utilise le micro : abandonné. macOS n'expose qu'un drapeau par périphérique (`kAudioDevicePropertyDeviceIsRunningSomewhere`), toujours vrai pendant l'écoute continue du Sage. Piste : aide native CoreAudio `kAudioProcessPropertyIsRunningInput` (macOS 14.2+), en excluant le PID du service vocal

## Base contexte, muet et apprendre (plan 16, à reprendre)
- [x] moments : horloge non monotone (un retour d'horloge en arrière n'est pas gardé)
- [ ] textes : clés de traduction du plan 16 non regroupées sous des commentaires de section
- [x] sortie : `keepNewest` ne garde pas un plafond NaN ou fractionnaire (inatteignable aujourd'hui)
- [ ] voix : `parse_mode` typé `str | None` au lieu d'un Literal ; pas de test « stop » + mot de mode ensemble
- [ ] contexte : figer `DEFAULT_RULES` et `BROWSERS` ; `Object.hasOwn` redondant ; minuscules sans NFC réappliqué ; commentaire du test Safari + jeu Steam
- [ ] mots : commentaire périmé dans `typed.ts` ; ordre des imports
- [ ] titres : les lettres de remplissage Hangul passent le nettoyage (comparaison seulement, sans danger)
- [x] réglages : un `settings.json` qui vaut `null` fait échouer `loadAppSettings`
- [ ] réglages : commentaire de `update()` placé au-dessus de `plain()`
- [ ] progression : bloc « mise de côté » dupliqué depuis `loadMemory` ; commentaires « five files » périmés
- [x] progression : une date `dernier` future épingle une entrée
- [x] progression : conservation limitée au nombre seulement
- [x] confirmations : un `onChange` qui s'abonne puis lève une erreur laisse un rappel inerte
- [x] contexte : sondage suspendu pendant la question de permission ; un refus n'est pas reposé et une ancienne chaîne ne publie pas après redémarrage
- [ ] e2e moments : pas de délai d'attente avant la seconde vérification
- [x] muet : la marque de muet disparaît pendant une vidéo même si le muet manuel est actif
- [x] menu : ouvrir le menu pendant une vidéo avec une tâche en cours ne fait rien, sans phrase écrite pour le dire
- [x] muet : activer le muet ne coupe pas la phrase déjà en cours (seule la vidéo la coupe)
- [x] évolution : la séquence garde sa voix quand une vidéo passe au premier plan (couper la voix, garder l'image)
- [x] messages écrits : la file d’attente `waiting` n'a pas de plafond (plafonner les ordinaires, jamais les importants)
- [x] suggestions : un mot de mode dit moins de 2 s après le début d'une tâche compte comme une « coupure »

## Rituels et reprise de code (plan 17, à reprendre)
- [x] tâches : « ajoute une tâche:X » sans espace après les deux-points n'est pas reconnu
- [x] météo : le suffixe « le matin / le soir » de « donne-moi la météo » est ignoré
- [x] projet : une recherche `git grep` qui dépasse 1 Mio ou 1,5 s ne donne aucun `TODO` (au lieu d'un résultat partiel)
- [ ] orchestrator : `orchestrator.ts` dépasse 2 700 lignes, à découper (premier extrait : le contrôleur du délai des confirmations)
- [x] rituels : un `rituels.json` verrouillé (déchiffrement impossible) ne prévient pas l'utilisateur, comme `progression.json`

## Effets des lots B, C, D (plan 20, à reprendre)
- [ ] offre de suite : effacée seulement au démarrage d'une tâche (elle pourrait apparaître plus tard, hors contexte) ; les tâches d'amélioration comptent dans le rythme d'Empathie ; l'offre se lit « Suggestion : Je peux enchaîner : … ? »
- [ ] sous-agents : leurs actions ne sont pas montrées dans le panneau ni comptées dans les totaux de la croissance ; à confirmer avec le vrai CLI qu'un sous-agent ne peut pas utiliser d'outils hors de la liste de la session
- [ ] WebFetch : le refus de `file://` et de localhost repose sur le CLI
- [x] confiance : la condition de nouvelle question pour une tâche habituelle vit dans l'orchestrateur (à déplacer dans `trust.ts`) ; la branche « enregistrement échoué » d'un interrupteur dit à la voix n'est pas testée
- [x] sites : le chargeur du magasin de suggestions utilise `Date.now()` pour la fenêtre des sites ; un hôte `xn--` à une seule étiquette est accepté ; le raccourci proposé pour bbc.co.uk s'appelle « Co » ; un WebFetch en http est compté comme un site https
- [x] `appendBacklog` : un fichier temporaire resté en place fait échouer un ajout ; le renommage remplace un `ameliorations.md` qui serait un lien symbolique
- [x] routines : une routine peut continuer la conversation précédente (15 min)
- [x] code : l'aide `within` est dupliquée entre `detectors.ts` et `trust.ts` ; l'union `Ability` tient sur une seule longue ligne dans `catalogue.ts`
- [x] `appendBacklog` : deux ajouts en même temps pouvaient perdre une ligne (ils passent maintenant l'un après l'autre)
- [x] amélioration : les appels git suivaient les hooks et les `GIT_*` hérités, et un nom de branche venu des données n'était pas vérifié
- [x] amélioration : refusée (permission refusée, ou arrêtée) pendant son travail, la suggestion était marquée « echouee » au lieu de « refusee »
- [x] lecture de pages sans demander : un nom `.local`, `.lan`, `.home.arpa`… passait pour un hôte public
- [x] Claude/Codex dit à la voix : si l'enregistrement échoue, la réponse dit « Mode changé pour cette session seulement » alors que rien n'a changé (la réponse dit maintenant « rien n'a changé »)

## Coach League (plan 21, à reprendre)
- [ ] coach : seul l'écran principal est utilisé
- [ ] coach : la position se déplace mais ne suit pas l'échelle de l'interface (HUD) du jeu
- [ ] coach : un rappel dont la dernière minute avait déjà commencé quand le Sage a rejoint la partie n'est pas dit
- [ ] coach : une phrase du coach et une phrase du Sage qui commencent ensemble peuvent se chevaucher pendant environ deux secondes
- [ ] coach : un `settings.json` modifié à la main n'est lu qu'au lancement suivant
- [ ] coach : l'enregistreur est une commande de terminal, pas une entrée du menu
- [ ] coach : chaque « à confirmer » des tâches T1, T3, T9 et T14 reste à traiter jusqu'à la T17
- [ ] e2e/contexte : deux tests échouent la nuit (la remarque sur l'heure change la note attendue) ; à rendre indépendants de l'heure

## Coach League (plan 22, à reprendre)
- [ ] coach : le pourcentage reste caché dans l'app tant que les poids sont provisoires (T14)
- [ ] coach : le premier pourcentage de l'écran de chargement attend le plan 23
- [ ] coach : la courbe n'a pas les minutes d'avant l'arrivée du Sage dans la partie
- [ ] coach : le message n° 4 ne dit que l'avantage, jamais « 3 contre 5 »
- [ ] coach : le modèle est entraîné sur une seule région et une seule tranche de rang (EUW, Émeraude)
- [ ] coach : la valeur des objets des parties d'entraînement est reconstruite depuis les achats : à comparer à un enregistrement réel
- [ ] coach : chaque « à confirmer » de la T9 jusqu'à la T14 reste à traiter
- [ ] test instable sous charge : electron/tests/coachWatcher.test.ts (« a live game logs its start, not each poll »)
- [ ] casse des noms de champions entre match-v5 et l'API locale (FiddleSticks / Fiddlesticks) à vérifier des deux côtés
- [ ] les piles de consommables peuvent faire écarter des parties : option --agree-without-consumables de coach:train

## Coach League (plan 23, à reprendre)
- [ ] coach : T19, porte humaine : essai sur un vrai client League (chemins, champs et formats du client : lockfile, phases, sélection, pages de runes), à faire par le mainteneur
- [ ] coach : T20, porte humaine : table des parties publiques construite avec une clé Riot (`npm run coach:matches`, puis `npm run coach:builds`), à faire par le mainteneur ; tant qu'elle n'a pas tourné, la table est vide (aucune carte en sélection des champions, aucune page de runes proposée)
- [ ] coach : l'adversaire direct est deviné d'après les champions (le client ne donne pas les postes adverses)
- [x] coach : une clé Riot de développement dure 24 heures : profils éteints le lendemain (sans objet : profils retirés)
- [ ] coach : un dossier League ailleurs que dans `/Applications` n'est pas trouvé
- [ ] coach : le Sage lancé pendant l'écran de chargement n'a pas de premier pourcentage
- [ ] coach : « oui » n'importe que la première page proposée
- [ ] coach : un « oui » tapé dans le champ de saisie compte comme un accord, en attendant ta parole (à confirmer par toi)
- [ ] coach : la carte ne suit pas une fenêtre du client déplacée
- [ ] coach : la largeur d'une ligne de profil sur un écran 1920 reste à vérifier (56 caractères) : une ligne peut être coupée (à reprendre si les profils reviennent)
- [ ] coach : la clé Riot passe sur la ligne de commande de `security`, comme la clé des données : à durcir pour les deux clés ensemble
- [ ] coach : la réécriture de la page de runes lit puis écrit : un renommage fait par toi entre les deux est écrasé (page du Sage seulement) ; un changement de compte League dans un même lancement crée une page de plus (à voir en T19)
- [ ] coach : une récupération de profils encore en cours bloque celle de la partie suivante (rare : une partie qui finit moins de 70 s après son écran de chargement) (à reprendre si les profils reviennent)
- [ ] coach : une phrase qui contient « personnel » et un mot nouveau se résout sur le nouvel interrupteur
- [ ] coach : chaque « à confirmer » jusqu'aux T19 et T20, dans tout `app/` (chercher « to confirm » et « To confirm »), dont l'échange de champions en fin de sélection
- [x] coach : l'usage d'une clé de développement par une app distribuée est à revoir avec Riot avant toute publication (fait : profils retirés)
- [ ] coach : un « cache » dit quand aucune carte n'est à l'écran est pris et cache la carte suivante jusqu'à « montre »
- [ ] coach : aucune réponse de l'API web de Riot n'est enregistrée pour régler `riotWebData.ts` en T19 (vérification à la main avec la clé, ou un enregistreur dans un plan suivant)
- [ ] coach : les modules de maintenance (enregistreur du client, anonymiseur, agrégation des parties) sont livrés dans l'app comme code mort
- [ ] coach : trois tests de sockets gardent des bornes en temps réel
- [ ] coach : extraire le bloc du coach de `main.ts` (`wireCoach()`)
- [x] coach : la mention légale de Riot est dans les README et sur la page Coach League du menu en anneau
- [ ] e2e : `e2e/coach.test.ts` écrit encore ses captures des plans 21 et 22 dans `.superpowers/` à chaque passage (celles du plan 23 seulement avec `SAGE_E2E_SHOTS`)

## Coach League (plan 24, à reprendre)
- [ ] coach : la courbe et ses trois bascules n'apparaissent qu'avec un modèle entraîné (plan 22 T14)
- [ ] coach : les dégâts viennent de l'écran de fin du client, le score de vision de l'API locale (`wardScore`) : à confirmer (T14)
- [ ] coach : les minutes d'achat sont celles où le Sage a vu l'objet
- [ ] coach : pas de bilan pour une partie quittée, perdue de vue ou de moins de 5 min
- [ ] coach : le bilan se masque à la voix (« montre » le rappelle) ; se ferme à la sélection suivante, au début d'une partie, au retour au salon, à la fermeture de League ou après 5 min
- [ ] coach : quand le client League n'était pas au premier plan pendant tout l'écran de fin, une sélection ARAM qui suit ne ferme pas le bilan ; il part après 5 min au plus
- [ ] coach : les règles et seuils des points à retenir sont des valeurs de départ
- [ ] coach : « un à trois points » est gardé : la spec dit « deux ou trois » ; un seul point net vaut mieux que rien (à trancher par toi)
- [ ] coach : pas de résumé parlé du contenu (la voix japonaise ne fait que signaler)
- [ ] coach : aucune commande pour oublier les points, sauf supprimer `coach-lessons.json` (pris en compte même Sage lancé)
- [ ] coach : « cache » dit quand seul le bilan est là ne masque que ce bilan ; la sélection et la partie suivantes s'affichent ; pour tout cacher, redire « cache » pendant la sélection ou la partie (choix R22, à trancher par toi)
- [ ] coach : une partie de la Faille contre l'IA ou personnalisée fait aussi un bilan et remplace les points du champion : l'API locale ne donne pas la file (à trancher par toi ; à voir en T14)
- [ ] coach : le signal du bilan n'est pas dit si une autre phrase du coach ou un avis passe à la fin de la partie (comme les phrases des plans 21 à 23) : le bilan s'ouvre alors en silence (à trancher par toi)
- [ ] coach : à 1440 × 900, la boîte du bilan descend d'environ 16 px sur la barre du haut du client (sans prendre de clic) : à mesurer en T14 avec la carte (à trancher par toi)
- [ ] coach : la table des builds vide (plan 23 T20) laisse le bilan sans « plan contre réel »
- [ ] coach : tout ce qui touche l'écran de fin de partie (chemin, champs, 404 tant qu'il n'est pas prêt, durée à 30 s près, phases) est à confirmer sur une vraie partie (plan 24 T14) ; chaque « à confirmer (plan 24 T14) » dans `app/`
- [ ] test instable : le test « R33 » du guetteur du plan 23 dépend de sa graine de latence (existait déjà)

### Règles de Riot, à trancher avant de rendre le dépôt public
- [x] Clé de développement (fait : `profils` est dans `WITHDRAWN`, les profils sont retirés de l'app publique ; ils ne reviendront qu'avec un produit enregistré chez Riot et une clé de production). Riot écrit « You may not maintain a public product with a development API key. » (https://developer.riotgames.com/docs/portal). Les profils reposent sur une clé de développement collée par chaque utilisateur, et la table des builds comme les poids du modèle seraient construits avec une telle clé : pour une version publique il faut soit un produit enregistré avec une clé de production, soit retirer `profils` (`WITHDRAWN`, fait) et garder table et poids vides (reste à trancher pour la table et les poids). Le cas « chaque utilisateur colle sa propre clé » n'est traité nulle part par Riot.
- [ ] Enregistrement du produit : « If your product serves players, you must register it with us regardless of whether or not your product uses official documented APIs. » (https://developer.riotgames.com/docs/lol), en déclarant les points d'accès du client League utilisés.
- [x] Mention légale de Riot : dans les README et sur la page Coach League du menu en anneau (en anglais, mot pour mot ; {name} suit la langue de l'app).
- [ ] Lecture de la sélection par le client League : tolérée, « not officially supported » ; doute né de l'annonce du 29 septembre 2026 sur l'accès à la mémoire (« official API as the only allowed mechanism »).
- [ ] Import des runes : aucune règle écrite trouvée ; pratique courante ; clé de retrait `runes`.
- [x] Profils à l'écran de chargement : retirés (`profils` dans `WITHDRAWN`, voir ci-dessus). Ils fonctionnaient avec le mode streamer respecté selon Riot (octobre 2025) ; une phrase des règles reste douteuse (« game-session-specific information that would be previously unknown to the player ») ; clé de retrait `profils`.
- [ ] Premier pourcentage avant la partie : non traité, douteux ; clé de retrait `pourcentage` (elle emporte aussi la pastille et les messages 2 et 3).
- [ ] Rôle adverse déduit : non traité, doute faible ; pas de clé propre (retirer `plan` ou faire rendre null à `opponentOf`).
- [ ] Limite d'appels : les conditions de Riot disent dix appels par dix secondes pour une clé de développement (« A Development Key shall not be permitted to make more than ten (10) network calls every ten (10) seconds. », https://developer.riotgames.com/terms), le portail vingt par seconde : le code suit la lecture stricte.
- [ ] Non vérifié : plusieurs annonces de Riot n'ont pu être lues qu'à travers des citations (pages inaccessibles).


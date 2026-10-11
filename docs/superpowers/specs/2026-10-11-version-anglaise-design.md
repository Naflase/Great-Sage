# Version anglaise du Grand Sage

Date : 2026-10-11 · Statut : validée par l'utilisateur le 2026-10-11 (décisions du §7 tranchées).
Contexte : condition posée par l'utilisateur avant la publication du dépôt. Périmètre choisi : **tout** (interface, commandes vocales, 111 compétences, documentation).

## 1. Objectif et non-objectifs

- L'application s'utilise entièrement en anglais ou en français, au choix, sans redémarrage du dépôt ni recompilation.
- **La voix reste japonaise** (identité du personnage) ; seuls les sous-titres, menus, annonces, fenêtres et documents changent de langue.
- Les commandes vocales sont reconnues dans les deux langues, quel que soit le réglage (union des listes de mots), y compris le mot d'éveil (« Grand Sage » et « Great Sage »).
- Hors périmètre : d'autres langues que l'anglais et le français (le système doit les rendre faciles à ajouter), traduction des plans et spécifications internes (restent en français).

## 2. État des lieux (mesuré)

Environ **520 lignes** de code contiennent des textes français destinés à l'utilisateur, dans **61 fichiers** de `app/` ; les plus chargés : `core/catalogue.ts` (97), `electron/main.ts` (36), `core/growthLines.ts` (31), `ui/onboardingText.ts` (28), `core/orchestrator.ts` (27), `brain/prompt.ts` (20), `core/emergent.ts` (18), `core/remarks.ts` (18). Côté voix : `voice/keywords.py` (mots de commande) et le réglage `listen.language = "fr"` de Whisper. Les textes d'onboarding sont déjà isolés (`onboardingText.ts`, `onboardingFinText.ts`).

## 3. Réglage

`settings.json` → `app.language` : `"auto"` (défaut : langue du système, sinon français), `"fr"`, `"en"`. Au premier lancement, un écran de choix de langue précède l'onboarding (langue du système présélectionnée). Le réglage est lu au démarrage et modifiable depuis le menu (entrée « Langue / Language »), avec effet au prochain affichage. Il pilote aussi `listen.language` de Whisper (`fr` ou `en`) et la langue demandée à Claude dans les consignes.

## 4. Architecture

- `app/core/i18n.ts` : `t(key, params?)` pur, `setLanguage(lang)`, `languageOf(settings, systemLocale)`, formatage des nombres et des durées par `Intl` (remplace `core/numbers.ts` côté français).
- `app/core/locales/fr.ts` et `en.ts` : dictionnaires typés (`satisfies Messages`) ; la clé est une chaîne stable (`menu.voix.vitesse`), les paramètres sont nommés (`{nom}`), le pluriel est géré par une fonction de clé (`plural(n, one, many)`).
- **Garde-fous** : un test échoue si `en` n'a pas exactement les clés de `fr` ; un test statique repère les littéraux français hors de `locales/` (liste d'exceptions courte et justifiée, p. ex. les phrases japonaises) ; les paramètres inutilisés ou manquants sont détectés.
- **Catalogue** : `catalogue.ts` garde l'id et le kanji ; les noms et descriptions passent dans `locales/*.ts` par id de compétence (111 entrées × 2 langues), avec test d'exhaustivité.
- **Fenêtres** (`ui/*.ts`, `ui/*.html`) : les chaînes viennent d'un objet de textes fourni par le processus principal à l'ouverture (pas de réseau, pas de dépendance) ; les `aria-label` et `lang` du document suivent la langue.
- **Processus principal** : dialogues, tray, notifications, messages d'erreur du chiffrement et de la récupération passent par `t()`.
- **Cerveau** : `brain/prompt.ts` et la persona deviennent des modèles par langue ; la consigne « réponds en <langue> » est ajoutée ; aucune donnée personnelle n'entre dans ces modèles (règle existante).
- **Voix** : `keywords.py` accepte les mots anglais (« yes », « no », « all », « stop », « menu », « export »…) en plus des français ; `listen.language` suit le réglage ; les phrases japonaises du Sage ne changent pas.

## 5. Lots d'exécution

| Lot | Contenu | Qui | Effort |
|---|---|---|---|
| L1 | `i18n.ts`, dictionnaires vides, réglage `app.language`, entrée de menu, tests de cohérence | opus | high |
| L2 | `core/` : lignes, remarques, journal, croissance, émergentes, détecteurs, menu, états | sonnet ×2 | medium |
| L3 | `ui/` : onboarding, fin de séquence, fenêtres, aria, `lang` | sonnet | medium |
| L4 | `electron/` : dialogues, tray, récupération, export, erreurs | sonnet | medium |
| L5 | `brain/` : consignes, persona, politique (messages), `emergent` | opus | high |
| L6 | `voice/` : mots de commande anglais, Whisper, tests | Codex | medium |
| L7 | catalogue : 111 noms et descriptions anglais, vérifiés | sonnet + relecture opus | medium |
| L8 | documentation : README, PRIVACY, SECURITY déjà en anglais ; README en français aligné ; en-têtes bilingues | sonnet | low |
| L9 | garde-fou statique, e2e en anglais (onboarding, menu, tâche), revue finale opus | opus | high |

Chaque lot : tests d'abord, suite complète verte, commit à la convention (scopes `ui`, `orchestrator`, `brain`, `electron`, `voice`, `skills`).

## 6. Risques

1. **Régressions de formulations** : les tests existants vérifient des textes français ; ils restent exécutés en français par défaut, et des tests parallèles couvrent l'anglais.
2. **Qualité de la traduction** : traduction automatique relue ; les noms des compétences gardent leur kanji et un nom anglais court.
3. **Chaînes composées** (« 3 échecs »), pluriels et ordre des mots : tout passe par des clés avec paramètres, jamais par concaténation.
4. **Données déjà enregistrées** (journal, mémoire) en français : conservées telles quelles ; seule l'interface change.

## 7. Décisions (validées)

1. **Langue par défaut = langue du système** (anglais si le système est en anglais, sinon français, repli français). **Au premier lancement, l'utilisateur peut la changer** : un petit écran « Language / Langue » précède l'intro, avec la langue du système présélectionnée et deux boutons ; le choix est enregistré dans `app.language`. Modifiable ensuite depuis le menu.
2. **Anglais américain** pour tous les textes.
3. **Le nom du personnage suit la langue** : « Grand Sage » en français, « **Great Sage** » en anglais (menus, sous-titres, étiquettes, cartes, documents, noms de fenêtres). Le **mot d'éveil reconnu accepte les deux** (« Grand Sage » et « Great Sage ») dans les deux langues, pour qu'un changement de langue ne casse pas l'habitude ; l'affichage et la consigne à Claude suivent la langue.

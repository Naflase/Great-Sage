import type { Language } from "../core/i18n.js";
import type { Intent } from "./routeIntents.js";

/** One example request of an intent. `command` is the read-only command a simple intent of COMMAND_INTENTS runs. */
export interface RouteExample { intent: Intent; lang: Language; text: string; command?: string }

// Versioned input vocabulary (spec §7): invented requests the router compares with what the user says. Never displayed.
// Near misses (a simple intent's word in a request that is not simple) live in `autre`.
const plain = (intent: Intent, lang: Language, texts: string[]): RouteExample[] => texts.map((text) => ({ intent, lang, text }));
const withCommand = (intent: Intent, lang: Language, pairs: Array<[string, string]>): RouteExample[] =>
  pairs.map(([text, command]) => ({ intent, lang, text, command }));

export const ROUTE_EXAMPLES: readonly RouteExample[] = [
  // heure
  ...plain("heure", "fr", [
    "quelle heure est-il", "il est quelle heure", "on est quel jour", "quel jour sommes-nous", "quelle est la date d'aujourd'hui",
    "quelle heure il est là", "donne-moi l'heure", "dis-moi l'heure qu'il est", "on est le combien aujourd'hui", "c'est quel jour aujourd'hui",
    "quelle est l'heure actuelle", "tu as l'heure", "quel jour de la semaine on est", "la date du jour s'il te plaît", "heure actuelle",
    "il est quelle heure maintenant", "quelle date on est", "peux-tu me donner l'heure", "l'heure s'il te plaît", "on est quel jour de la semaine aujourd'hui",
    "quelle heure est-il ici", "quel est le jour d'aujourd'hui", "c'est quoi la date", "t'as l'heure", "tu peux me dire l'heure",
  ]),
  ...plain("heure", "en", [
    "what time is it", "what day is it", "what's today's date", "what is the date today", "tell me the time", "do you have the time",
    "what's the current time", "what day of the week is it", "what time is it now", "what's the time", "got the time", "what's the date",
    "what date is it today", "tell me today's date", "hey what time is it", "can you tell me what time it is", "what day is today", "what time is it here", "could you tell me the time",
    "what is the day today", "what's the time right now", "which day is it",
  ]),
  // meteo
  ...plain("meteo", "fr", [
    "quel temps fait-il", "il va pleuvoir aujourd'hui ?", "faut-il prendre un parapluie", "quelle est la météo", "la météo de demain",
    "quel temps demain à Lyon", "est-ce qu'il va neiger ce week-end", "quelle température fait-il dehors", "il fait combien de degrés",
    "fait-il chaud dehors", "il fait froid dehors ?", "y a-t-il de l'orage ce soir", "quelle est la météo à Nantes", "prévisions météo pour demain", "donne-moi la météo",
    "météo de la semaine", "va-t-il y avoir du soleil demain", "est-ce qu'il y a du vent aujourd'hui", "la météo pour ce week-end", "quel temps à Marseille",
    "est-ce qu'il pleut", "quelle température à Lille", "faut-il prévoir un parapluie demain",
  ]),
  ...plain("meteo", "en", [
    "what's the weather like", "will it rain tomorrow", "do I need an umbrella", "what's the weather in Paris", "weather forecast for tomorrow",
    "is it going to snow this weekend", "how hot is it outside", "what's the temperature outside", "is it cold outside", "will there be a storm tonight",
    "weather this week", "what's the forecast for the weekend", "is it windy today", "how many degrees is it", "is it sunny in Madrid",
    "will it be sunny tomorrow", "what's the weather in Berlin tomorrow", "is it raining", "check the weather please", "how cold is it in Oslo",
    "what's the temperature in Rome now", "weather for today",
  ]),
  // wifi
  ...plain("wifi", "fr", [
    "quels réseaux wifi sont disponibles", "à quel wifi je suis connecté", "suis-je connecté à internet", "est-ce que je suis en ligne",
    "liste les réseaux wifi autour de moi", "quel est le nom du réseau wifi actuel", "le wifi fonctionne-t-il bien", "y a-t-il du wifi ici",
    "sur quel réseau je suis", "quels réseaux sont à portée", "est-ce que j'ai internet", "est-ce que je suis connecté au wifi", "je suis connecté ou pas", "montre-moi les réseaux wifi",
    "quel réseau wifi j'utilise", "le mac est-il en ligne", "quels wifi je peux voir", "combien de réseaux wifi autour", "internet fonctionne-t-il",
    "je suis sur quel wifi", "y a-t-il un hotspot à proximité", "quel est mon ssid", "est-ce que le wifi marche", "quels sont les réseaux disponibles",
  ]),
  ...plain("wifi", "en", [
    "which wifi networks are around", "am I online", "what wifi am I connected to", "which network am I on", "am I connected to the internet",
    "list the wifi networks nearby", "is the wifi working", "is there wifi here", "what's my ssid", "show available networks", "how many wifi networks are there",
    "is my mac online", "do I have internet", "which wifi am I on", "is the internet working", "what networks can you see", "is there a hotspot nearby",
    "what's the name of the current network", "are we connected", "which wifi is the mac using", "are there any wifi networks around", "am I still connected",
  ]),
  // fichiers
  ...withCommand("fichiers", "fr", [
    ["combien de fichiers dans ce dossier", "ls"], ["liste les fichiers du dossier docs", "ls docs"], ["quels fichiers il y a ici", "ls"],
    ["montre les fichiers cachés", "ls -a"], ["combien de dossiers dans le projet", "ls"], ["liste les dossiers", "ls"],
    ["que contient le dossier src", "ls src"], ["montre-moi les fichiers du dossier assets", "ls assets"], ["quels sont les fichiers du projet", "ls"],
    ["affiche les fichiers", "ls"], ["y a-t-il des fichiers cachés", "ls -a"], ["combien de fichiers dans le dossier docs", "ls docs"],
    ["liste tout le contenu du dossier", "ls -a"], ["quels dossiers sont dans le projet", "ls"], ["donne-moi la liste des fichiers", "ls"], ["qu'est-ce qu'il y a dans ce dossier", "ls"],
    ["combien y a-t-il de fichiers ici", "ls"], ["tu peux lister les fichiers du dossier src", "ls src"], ["qu'y a-t-il dans le dossier data", "ls data"],
    ["liste les fichiers du dossier brain", "ls brain"], ["montre le dossier core", "ls core"], ["quels fichiers dans le dossier electron", "ls electron"],
    ["montre les fichiers du dossier lib", "ls lib"], ["liste les fichiers du dossier courant", "ls"],
  ]),
  ...withCommand("fichiers", "en", [
    ["how many files are in this folder", "ls"], ["show hidden files", "ls -a"], ["list the files in the docs folder", "ls docs"],
    ["what files are here", "ls"], ["list the folders", "ls"], ["how many folders are in the project", "ls"], ["what's in the src folder", "ls src"],
    ["show me the files in the assets folder", "ls assets"], ["list all files including hidden ones", "ls -a"], ["are there hidden files here", "ls -a"],
    ["list the files in this directory", "ls"], ["show the directory contents", "ls"], ["which files are in the project", "ls"],
    ["give me the file list", "ls"], ["how many files in the docs folder", "ls docs"], ["what's in the data folder", "ls data"], ["can you list the files here", "ls"],
    ["list the files in the core directory", "ls core"], ["show the lib folder", "ls lib"], ["what files are in the brain folder", "ls brain"],
    ["list files in the electron folder", "ls electron"], ["display the files in the current folder", "ls"], ["how many files do we have here", "ls"],
  ]),
  // terminal
  ...withCommand("terminal", "fr", [
    ["quel est le statut git", "git status"], ["sur quelle branche je suis", "git branch"], ["montre les cinq derniers commits", "git log --oneline -5"],
    ["combien de lignes dans le readme", "wc -l README.md"], ["quelle est la taille du dossier", "du -sh ."], ["quelle version de node j'ai", "node --version"],
    ["quel est le dossier courant", "pwd"], ["où suis-je", "pwd"], ["montre le diff actuel", "git diff"],
    ["où se trouve node", "which node"], ["quelle version de python j'ai", "python3 --version"], ["quelle version de git j'ai", "git --version"],
    ["cherche todo dans le projet", "rg -i todo"], ["affiche le chemin courant", "pwd"], ["montre les trois derniers commits", "git log --oneline -3"],
    ["quelles branches existent", "git branch"], ["liste les branches git", "git branch"], ["combien d'espace prend le projet", "du -sh ."],
    ["quelle est la taille du dossier src", "du -sh src"], ["cherche le mot bonjour dans le projet", "rg -i bonjour"], ["quel est l'état de git", "git status"],
    ["quelle version de cargo j'ai", "cargo --version"], ["je suis sur quelle branche", "git branch"],
    ["montre les dix derniers commits", "git log --oneline -10"], ["quel est le dernier commit", "git log --oneline -1"],
    ["combien d'espace il reste sur le disque", "df -h"],
  ]),
  ...withCommand("terminal", "en", [
    ["what's the git status", "git status"], ["which branch am I on", "git branch"], ["what version of node do I have", "node --version"],
    ["show the last five commits", "git log --oneline -5"], ["how many lines are in the readme", "wc -l README.md"], ["what's the size of the folder", "du -sh ."],
    ["where am I", "pwd"], ["what's the current folder", "pwd"], ["show the git diff", "git diff"], ["list the git branches", "git branch"],
    ["what python version do I have", "python3 --version"], ["what's the git version", "git --version"], ["where is node", "which node"],
    ["search for todo in the project", "rg -i todo"], ["search for the word hello in the project", "rg -i hello"], ["show the last three commits", "git log --oneline -3"],
    ["what's the path of the current directory", "pwd"], ["how much space does the project take", "du -sh ."], ["what's the size of the src folder", "du -sh src"],
    ["what version of cargo do I have", "cargo --version"], ["find todo in the project", "rg -i todo"], ["can you show me the git status", "git status"],
    ["which branches exist", "git branch"], ["what is the current directory", "pwd"], ["git status", "git status"], ["which branch is this", "git branch"],
    ["show the last ten commits", "git log --oneline -10"], ["what's the last commit", "git log --oneline -1"],
    ["how much disk space is left", "df -h"],
  ]),
  // code (write, fix, change, test, build, git writes, installs; and complaints with no verb of change)
  ...plain("code", "fr", [
    "corrige le bug de connexion", "ajoute un bouton de partage", "renomme la fonction parse", "écris un test pour le routeur", "refactorise le module météo",
    "supprime les fichiers inutiles", "pousse les changements sur git", "crée une branche pour la nouvelle fonction",
    "installe la dépendance zod", "lance les tests et corrige les erreurs", "change la couleur du bouton en bleu", "implémente la recherche",
    "mets à jour le readme", "déplace ce fichier dans le dossier utils", "ajoute une page de réglages", "fusionne la branche dans main",
    "la page wifi charge sans fin", "ça plante quand je clique sur envoyer",
    "les tests échouent depuis ce matin", "le build est cassé", "l'application se ferme toute seule", "il manque la traduction dans le menu",
    "la météo affichée est toujours la même",
    // no word of the guard, no anchor: the model's second line
    "la recherche renvoie deux fois le même résultat", "la saisie perd les accents", "le défilement saccade sur les longues listes",
  ]),
  ...plain("code", "en", [
    "fix the login bug", "add a share button", "rename the parse function", "write a test for the router", "refactor the weather module",
    "delete the unused files", "push the changes to git", "create a branch for the new feature", "install the zod dependency",
    "run the tests and fix the errors", "change the button color to blue", "implement the search", "update the readme", "move this file to the utils folder",
    "add a settings page", "merge the branch into main", "the wifi page loads forever", "the login button does nothing",
    "the build is broken", "the date shows wrong on the report", "tests are failing since this morning", "the app closes by itself",
    "the translation is missing in the menu", "it crashes when I click send",
    "results come up twice when typing", "scrolling stutters on long lists", "typing loses the accents",
  ]),
  // design
  ...plain("design", "fr", [
    "propose une nouvelle maquette pour la page d'accueil", "dessine le logo de l'application", "choisis une palette de couleurs douce",
    "quelle typographie irait avec ce thème", "imagine un écran d'accueil plus lumineux", "conçois l'interface des réglages",
    "améliore l'apparence du tableau de bord", "propose trois variantes du bouton principal", "fais une maquette de l'écran de connexion",
    "comment rendre l'interface plus aérée", "trouve un style d'icônes cohérent", "dessine un schéma de la navigation", "design d'une carte de profil",
    "harmonise les espacements de la page", "propose un thème sombre élégant", "réfléchis à l'animation d'ouverture", "quelle disposition pour la barre latérale",
    "invente un style visuel pour l'application", "esquisse un écran de bienvenue", "quelles couleurs pour les alertes", "propose une mise en page pour le rapport",
    "une présentation plus aérée pour l'accueil", "une typographie plus ronde pour les titres", "un aspect plus moderne pour le tableau de bord",
  ]),
  ...plain("design", "en", [
    "propose a new mockup for the home page", "draw the app logo", "pick a soft color palette", "which typeface would go with this theme",
    "imagine a brighter welcome screen", "design the settings interface", "improve the look of the dashboard", "propose three variants of the main button",
    "make a mockup of the login screen", "how can I make the interface airier", "find a consistent icon style", "sketch a navigation diagram",
    "design a profile card", "harmonize the spacing of the page", "propose an elegant dark theme", "think about the opening animation",
    "what layout for the sidebar", "invent a visual identity for the app", "sketch a welcome screen", "which colors for the alerts",
    "propose a layout for the report", "a warmer look for the home view", "a rounder typeface for the titles", "something more modern for the dashboard",
  ]),
  // analyse
  ...plain("analyse", "fr", [
    "analyse l'architecture du projet", "explique comment fonctionne l'orchestrateur", "fais un résumé du dépôt", "pourquoi ce test est-il instable",
    "compare ces deux approches de cache", "quels sont les points faibles de ce module", "évalue les risques de cette migration",
    "explique ce que fait cette fonction", "fais un audit de sécurité du projet", "qu'est-ce qui ralentit le démarrage", "analyse les dépendances du projet",
    "décris le flux des événements du cerveau", "quelles sont les causes possibles de cette fuite mémoire", "relis ce code et dis-moi ce que tu en penses",
    "résume les changements de la semaine", "explique la différence entre ces deux modules", "fais une revue de la logique de routage",
    "où sont les doublons dans le code", "que penses-tu de cette structure de dossiers", "trace le chemin d'une requête dans l'application",
    "analyse les performances de la recherche", "quels tests manquent dans ce projet",
    "quelles parties de l'orchestrateur sont fragiles", "où vont les données de la voix",
  ]),
  ...plain("analyse", "en", [
    "analyze the project architecture", "explain how the orchestrator works", "give me a summary of the repository", "why is this test flaky",
    "compare these two caching approaches", "what are the weak points of this module", "assess the risks of this migration", "explain what this function does",
    "do a security audit of the project", "what slows down the startup", "analyze the project dependencies", "describe the flow of the brain events",
    "what could cause this memory leak", "review this code and tell me what you think", "summarize this week's changes",
    "explain the difference between these two modules", "review the routing logic", "where are the duplicates in the code",
    "what do you think of this folder structure", "trace the path of a request through the app", "analyze the search performance", "which tests are missing in this project",
    "which parts of the orchestrator are fragile", "where does the voice data go",
  ]),
  // autre: everything else, with near misses of every simple intent
  ...plain("autre", "fr", [
    "à quelle heure ferme la poste", "rappelle-moi à quinze heures d'appeler le dentiste", "quelle est la date de sortie du prochain film",
    "combien d'heures de vol pour New York", "quel jour a lieu le marché samedi", "à quelle heure commence le match ce soir",
    "quel temps faisait-il à Rome en 1900", "explique-moi comment se forme la pluie", "combien de temps faut-il pour cuire un oeuf",
    "quelle est la température de fusion du fer", "écris un poème sur la neige", "pourquoi y a-t-il du vent sur la côte",
    "quel est le mot de passe du wifi de l'hôtel", "comment fonctionne un réseau de neurones", "explique le protocole internet", "qui a inventé internet",
    "comment sécuriser un réseau wifi domestique", "mon wifi est lent, quel routeur acheter", "comment organiser mes dossiers de photos",
    "quel est le meilleur format de fichier pour une image", "explique la différence entre un fichier et un dossier", "que veut dire répertoire en anglais",
    "pourquoi mon dossier de téléchargements est-il si lourd", "explique à quoi sert git", "quelle est la différence entre une branche et un fork",
    "quelle version de macOS est la plus stable", "comment écrire un bon message de commit", "explique la taille d'un entier en mémoire",
    "cherche une bonne recette de gratin", "quel est le contenu nutritionnel d'une banane", "où se trouve la tour Eiffel",
    "raconte-moi une blague", "traduis bonjour en japonais", "quelle est la capitale de l'Australie", "recommande-moi un bon livre",
  ]),
  ...plain("autre", "en", [
    "what time does the post office close", "remind me at 3 pm to call the dentist", "when is the release date of the next movie",
    "how many hours is the flight to New York", "what day does the market open on saturday", "what time does the match start tonight",
    "what was the weather like in Rome in 1900", "explain how rain forms", "how long does it take to boil an egg", "what is the melting temperature of iron",
    "write a poem about snow", "why is it windy on the coast", "what's the wifi password at the hotel", "how does a neural network work",
    "who invented the internet", "how do I secure a home wifi network", "which router should I buy for slow wifi", "how big can a folder get on macOS",
    "how do I organize my photo folders", "what is the best file format for an image", "explain the difference between a file and a folder",
    "what does directory mean in french", "why is my downloads folder so heavy", "explain what git is for", "what's the difference between a branch and a fork",
    "which macOS version is the most stable", "how do I write a good commit message", "explain the size of an integer in memory",
    "search for a good lasagna recipe", "what's the nutritional content of a banana", "where is the Eiffel Tower", "tell me a joke",
    "translate hello into japanese", "what is the capital of Australia", "recommend a good book", "what is the hottest place on earth",
  ]),
];

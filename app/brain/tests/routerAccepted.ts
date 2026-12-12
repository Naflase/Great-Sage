import type { SimpleIntent } from "../routeIntents.js";

// NOT a measure of usefulness: 100 % by construction. Simple requests the forms were written to accept, besides the examples;
// each form needs one that no other form accepts. Measure usefulness on requests written by someone who has not read the forms.
// All requests are invented. Nothing here is personal data.
export const ACCEPTED: Readonly<Record<SimpleIntent, readonly string[]>> = {
  heure: [
    "il est quelle heure là", "tu peux me donner l'heure s'il te plaît", "quelle heure il est maintenant", "on est quel jour déjà",
    "c'est quoi la date d'aujourd'hui", "c'est quoi la date aujourd'hui", "on est le combien", "quel jour on est", "what time is it please", "what day are we", "quelle heure il est",
    "quel jour on est aujourd'hui", "quelle heure est-il s'il te plaît", "what's the time please", "what time is it right now",
    "what's today's date please", "hey what day is it", "dis-moi quel jour on est", "peux-tu me dire quelle heure il est", "what time do you have",
    "current time", "salut, quelle heure est-il ?",
  ],
  meteo: [
    "il fait combien dehors", "est-ce qu'il pleut dehors", "il va pleuvoir demain ?", "quel temps il fera demain à Toulouse",
    "est-ce qu'il fera beau ce week-end", "je dois prendre un parapluie ?", "météo de demain", "c'est quoi la météo à Londres", "how's the weather",
    "what's the weather gonna be like tomorrow", "is it gonna rain today", "do I need an umbrella today", "what's the temperature in London",
    "how warm is it outside", "is it going to be cold tonight", "il fait beau dehors", "quel temps fait-il à Bordeaux",
    "quel temps il va faire demain", "est-ce qu'il va pleuvoir ce soir", "il va faire froid demain", "combien il fait dehors", "météo",
    "what's the weather today", "is it going to rain today", "will it be cold tomorrow", "what's the weather in Boston",
    "va-t-il pleuvoir ce soir à Nantes", "quel temps fait-il à Clermont-Ferrand demain", "quel temps fait-il à saint-étienne",
    "is it sunny in san francisco today", "what's the weather in London right now", "weather for the weekend", "check the weather",
    "il pleut là", "il va faire quel temps demain à Bordeaux", "la météo à Lyon", "la météo demain à Kyiv", "météo à Paris", "weather in Paris",
    "weather forecast in London this week", "weather tomorrow in Auckland", "quel temps fait-il à Monaco", "what's the weather in Phoenix",
  ],
  wifi: [
    "je suis connecté à quel réseau", "c'est quoi mon wifi", "montre les réseaux wifi autour", "est-ce qu'internet fonctionne", "what wifi am I on", "what wi-fi am I on",
    "am I connected to wifi", "show me the wifi networks", "is the internet down", "je suis connecté à quel wifi", "quel est le nom de mon wifi",
    "est-ce que j'ai du wifi ici", "liste les wifi disponibles", "am I on wifi", "what's my wifi called", "is the wifi ok",
    "which networks are available", "is there any internet here", "what networks are in range", "on est connecté à internet là",
  ],
  fichiers: [
    "y a quoi dans ce dossier", "liste les fichiers ici", "combien y a de fichiers dans ce dossier", "montre-moi ce qu'il y a dans le dossier docs",
    "quels fichiers il y a dans le projet", "what's in this folder", "show me what's in the docs folder",
    "how many files are there in this directory", "list everything in this folder", "liste les fichiers", "quels fichiers sont dans le dossier data",
    "combien de dossiers ici", "list the files", "how many files in this folder", "what's in the assets folder",
    "show me the files in the scripts folder", "combien de fichiers il y a dans ce dossier", "combien de fichiers contient le dossier tests",
    "please list the files in the scripts folder", "what's in the tests folder, please", "quels fichiers du projet", "affiche les dossiers cachés",
    "quels dossiers il y a dans le projet", "show hidden folders", "give me hidden files", "y a combien de fichiers ici", "il y a des fichiers cachés ici", "liste le dossier courant",
    "show the current folder", "liste les fichiers du dossier components", "what's in the pages folder", "show the locales folder", "what files do we have in the project",
  ],
  terminal: [
    "montre les derniers commits", "on est sur quelle branche", "je suis dans quel dossier", "combien de place il reste sur le disque",
    "quelle version de node est-ce que j'ai", "liste les branches", "show me the last commits", "what branch is this",
    "which version of python do I have", "how much disk space do I have left", "which directory am I in", "list branches", "montre le dernier commit",
    "what branch am I on", "show me the git log", "how big is this folder", "how many lines in the readme", "what folder am I in", "show me the diff",
    "statut git", "j'ai quelle version de python", "il fait quelle taille ce dossier", "combien il me reste d'espace disque",
    "how much space is left on my disk", "what's the current path", "quelle est la branche actuelle", "combien de branches il y a", "quelle taille fait ce dossier", "git diff", "git log",
    "what's the current branch", "how many branches are there", "how many branches do I have",
  ],
};

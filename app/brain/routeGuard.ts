import { norm } from "../core/quick.js";
import { PROJECT_FOLDERS } from "./routeForms.js";
import { ROUTE_MAX_CHARS } from "./routeIntents.js";

export const GUARD_KINDS = ["forme", "modification", "systeme", "code", "probleme", "design", "analyse", "enchainement"] as const;
export type GuardKind = (typeof GUARD_KINDS)[number];

// The second barrier of the router (spec §5), independent of the sentence forms (routeForms.ts): a deny-list of words and
// shapes. It must refuse the whole acceptance set on its own. A word too many only costs a call to the main provider.
// Input vocabulary as regex literals, alternations of plain words only: nothing here can backtrack.

/** On the raw text: what `norm` would silently drop (emoji, arrows, code punctuation, invisible characters), file names, camelCase. */
const SHAPES: readonly RegExp[] = [
  // Letters and their accents, digits, spaces and the punctuation of a spoken sentence; an apostrophe or a hyphen only inside a word.
  /[^\p{L}\u0300-\u036f\p{N}\s.,?!…'’-]/u, /(?<![\p{L}\u0300-\u036f])['’-]|['’-](?!\p{L})/u,
  /\w\.\w/, /[a-z][A-Z]/,
];

/** A folder is often named after code (« le dossier tests », "the ui folder"): its name says nothing about the request. */
const FOLDER_NAME = new RegExp(`\\b(?:(dossier) (?:${PROJECT_FOLDERS})|(?:${PROJECT_FOLDERS}) (folder|directory))\\b`);

const WORDS: Readonly<Record<Exclude<GuardKind, "forme">, readonly RegExp[]>> = {
  modification: [
    /\b(?:corrig\w*|repar\w*|chang\w*|ajout\w*|supprim\w*|effac\w*|retir\w*|enlev\w*|renomm\w*|deplac\w*|cre(?:e|er|es|ez|ation))\b/,
    /\b(?:ecri(?:s|re|t|vez)|redig\w*|gener(?:e|er|es|ez|ation)|implement\w*|refactor\w*|optimi[sz]\w*|install\w*|desinstall\w*|mets|mettre|met)\b/,
    /\b(?:configur\w*|deploi\w*|deploy\w*|publi\w*|(?<!dernier |last )commit(?:e|er|es|ez)?|pouss\w*|fusionn\w*|remplac\w*|restaur\w*|reecri\w*)\b/,
    /\b(?:tradui\w*|convert\w*|nettoi\w*|nettoy\w*|vide(?:r|z)?|annul\w*|lanc\w*|execut\w*|compil\w*|debug\w*|debogu\w*|copi\w*|colle\w*)\b/,
    /\b(?:sauvegard\w*|telecharg\w*|envoi\w*|envoy\w*|fix\w*|repair\w*|modif\w*|add\w*|remov\w*|delet\w*|eras\w*|renam\w*|mov(?:e|es|ed|ing))\b/,
    /\b(?:creat\w*|writ\w*|generat\w*|uninstall\w*|updat\w*|upgrad\w*|push\w*|merg\w*|rebas\w*|replac\w*|restor\w*|revert\w*|rewrit\w*)\b/,
    /\b(?:translat\w*|format\w*|clean\w*|empty|run|runs|running|launch\w*|build\w*|edit\w*|patch\w*|set|make|copy|paste|save|download\w*)\b/,
    /\b(?:upload\w*|send|undo|reset|squash|amend|stash|checkout|pull|fetch|clone|compress\w*|decompress\w*|(?<!\bin )range\w*|arrondi\w*|tag|append\w*|zip)\b/,
    /\b(?:unzip|sort\w*|tidy\w*|put|round|vire\w*|zapp\w*|nuke\w*|wip(?:e|es|ed|ing)|overwrit\w*)\b/,
  ],
  systeme: [
    /\b(?:allum\w*|eteins|eteindre|activer?|activez|desactiv\w*|coupe\w*|redemarr\w*|connecte (?:moi|toi|nous)|connecter|reconnect\w*)\b/,
    /\b(?:deconnect\w*|oublie\w*|rappelle (?:moi|nous)|reveil|minuteur|volume|luminosite|turn (?:on|off)|switch\w*|enabl\w*|disabl\w*|restart\w*)\b/,
    /\b(?:reboot\w*|shut\w*|connect (?:me|to)|join\w*|disconnect\w*|forget\w*|remind\w*|alarm\w*|timer|brightness|kill\w*|tue|tuer|quitte\w*)\b/,
    /\b(?:ferme\w*|quit|close|monte|power\w*|cut\w*|mount\w*|chmod)\b/,
  ],
  code: [
    /\b(?:bugs?|code|codes|coder|fonctions?|functions?|methodes?|methods?|classes?|variables?|composants?|components?|modules?|scripts?|api)\b/,
    /\b(?:endpoints?|tests?|regex|sql|css|html|json|yaml|typescript|javascript|npm|pip|brew|docker|serveur|server|base de donnees|database)\b/,
    /\b(?:pull request|pr|programme|program|app|application|appli|logiciel|software|librairie|bibliotheque|library|dependances?)\b/,
  ],
  probleme: [
    /\b(?:marche (?:pas|plus)|fonctionne (?:pas|plus)|cass\w*|plant\w*|crash\w*|erreurs?|errors?|broken|wrong|faux|fausse|bugg\w*|doesn t work)\b/,
    /\b(?:not working|fails?|failing|failed|echou\w*|lent|lente|slow|freeze\w*|bloqu\w*|stuck|fuites?|leak\w*|not)\b/,
    // A statement about a thing is a complaint, not a question: « la date du rapport est en anglais », "the clock is off".
    /^(?:the|this|my) .*\b(?:is|are|shows?)\b/, /^(?:le|la|l|les|ce|mon|ma|mes) .*\b(?:est|sont|affiche)\b(?! il\b)/,
  ],
  design: [
    /\b(?:design\w*|maquettes?|mockups?|logos?|couleurs?|colou?rs?|polices?|fonts?|styles?|interface|ui|ux|layout|mise en page|icones?|icons?)\b/,
    /\b(?:animations?|themes?|header|footer|boutons?|buttons?|formulaires?|forms?|pages?|ecrans?|screens?|align\w*|marges?|margins?|responsive)\b/,
    /\b(?:figma|svg|images?|dessin\w*|draw\w*)\b/,
  ],
  analyse: [
    /\b(?:analys\w*|analyz\w*|expliqu\w*|explain\w*|pourquoi|why|review\w*|revue|relis|relire|relecture|audit\w*|compar\w*|resum\w*|summar\w*)\b/,
    /\b(?:evalu\w*|critiqu\w*|conseill\w*|advice|advis\w*|recommand\w*|recommend\w*|amelior\w*|improv\w*|compren\w*|understand\w*)\b/,
    /\b(?:comment (?:faire|marche|fonctionne)|how (?:do|does|to|can|should)|planifi\w*|plan)\b/,
  ],
  enchainement: [
    /\b(?:puis|ensuite|apres ca|and then|then|et aussi|and also)\b/,
  ],
};

/** The first marker of a request that may change code, files or the system, or needs reasoning; null when none. Never throws. */
export function guardHit(raw: string): GuardKind | null {
  // Longer than any simple request: nothing to read. It also bounds every regex below.
  if (raw.length > ROUTE_MAX_CHARS || SHAPES.some((re) => re.test(raw))) return "forme";
  const text = norm(raw).replace(FOLDER_NAME, "$1$2");
  for (const kind of GUARD_KINDS) if (kind !== "forme" && WORDS[kind].some((re) => re.test(text))) return kind;
  return null;
}

import { norm } from "../core/quick.js";
import { ROUTE_EXAMPLES } from "./routeExamples.js";
import { ANCHORS, ROUTE_MAX_CHARS, SIMPLE_INTENTS, isSimpleIntent } from "./routeIntents.js";

export const GUARD_KINDS = ["forme", "modification", "systeme", "code", "probleme", "design", "analyse", "enchainement"] as const;
export type GuardKind = (typeof GUARD_KINDS)[number];

// Safety gate (spec §5): a deny-list of words and shapes. A word too many only costs a call to the main provider; a word
// missing may hand a change to the local AI. So when a list and a simple example disagree, the example goes.
// Input vocabulary as regex literals, alternations of plain words only: nothing here can backtrack.

/** On the raw text: shell and code punctuation, invisible characters, file names, identifiers, paths, flags, letters mixed with digits. */
const SHAPES: readonly RegExp[] = [
  /[`{}<>=;$\\|&*~#@^+_[\]]/, /\p{Cf}/u, /\b[A-Za-z_][\w-]*\.[A-Za-z]{1,6}\b/, /[a-z][A-Z]/, /\w\/\w/, /(?:^|\s)[/-]{1,2}\w/, /\p{L}\d|\d\p{L}/u,
];
/** On norm(raw): a letter outside a-z (another alphabet can imitate a verb), or a word spelled letter by letter. */
const ODD_LETTERS = /[^a-z0-9 œæß]|(?:\b[a-z] ){4}/;

const WORDS: Readonly<Record<Exclude<GuardKind, "forme">, readonly RegExp[]>> = {
  modification: [
    // Distinctive stems, matched inside a word too: « désinstalle », « recommite », two words glued by a removed line break.
    /corrig|modifi|supprim|effac|renomm|deplac|ajout|install|configur|implement|refactor|optimi[sz]|fusionn|remplac|telecharg|sauvegard|initialis/,
    /delet|remov|renam|creat|generat|updat|upgrad|replac|restor|rewrit|overwrit|download|upload/,
    /\b(?:repar\w*|chang\w*|retir\w*|enlev\w*|cre(?:e|er|es|ez|ation)|ecri(?:s|re|t|vez)|redig\w*|gener(?:e|er|es|ez|ation)|mets|mettre|mettez|met|mettes?)\b/,
    /\b(?:deploi\w*|deploy\w*|publi\w*|commit(?:e|er|es|ez|ted|ting)?|pouss\w*|restaur\w*|reecri\w*|tradui\w*|convert\w*|formate\w*|nettoi\w*|nettoy\w*)\b/,
    /\b(?:vide(?:r|z|s)?|annul\w*|lanc\w*|execut\w*|compil\w*|debug\w*|debogu\w*|copi\w*|colle\w*|envoi\w*|envoy\w*|ecras\w*|compress\w*|decompress\w*)\b/,
    /\b(?:range\w*|trie\w*|arrondi\w*|agrandi\w*|augment\w*|diminu\w*|redui\w*|redimension\w*|harmonis\w*|rends|rendre|refai\w*|fais|faire|fasse\w*|faites)\b/,
    /\b(?:tire|tirer|pose|poser|resou\w*|ouvr\w*|deplie\w*|bouge\w*|transform\w*|adapt\w*|simplifi\w*|complet\w*|inser\w*|integr\w*|regl\w*|ajust\w*)\b/,
    /\b(?:fix\w*|repair\w*|add\w*|eras\w*|mov(?:e|es|ed|ing)|writ\w*|push\w*|merg\w*|rebas\w*|revert\w*|translat\w*|format\w*|clean\w*|empty\w*|run|runs|running)\b/,
    /\b(?:launch\w*|build\w*|edit\w*|patch\w*|set|sets|setting up|make|makes|making|copy\w*|paste\w*|save\w*|send\w*|undo\w*|reset\w*|squash\w*|amend\w*)\b/,
    /\b(?:stash\w*|checkout|pull\w*|fetch\w*|clone\w*|stage|staged|cherry|tag|tags|append\w*|insert\w*|zip|unzip|sort\w*|tidy\w*|organi[sz]e?|put|puts|putting)\b/,
    /\b(?:swap\w*|increas\w*|decreas\w*|resiz\w*|round|redo|open\w*|do|rework\w*|adjust\w*|tweak\w*|bump\w*|drop\w*|clear\w*|purg\w*|strip\w*|rid of)\b(?! i\b| you\b| we\b)/,
    /\b(?:vire\w*|zapp\w*|balanc\w*|bidouill\w*|degag\w*|bazard\w*|jett?e\w*|bute\w*|crame\w*|nuke\w*|wip(?:e|es|ed|ing)|yeet\w*|hack\w*|trash\w*|corbeille|toss\w*|ditch\w*|scrap\w*)\b/,
  ],
  systeme: [
    /^git (?!(?:status|diff|branch)$)|^va (?!t )|\btime it$/,
    /redemarr|desactiv/,
    /\b(?:allum\w*|eteins|eteindre|eteign\w*|active[rz]?|activat\w*|coupe\w*|connecte (?:moi|toi|nous|l|le|la|les|mon|ma|ce)|connecter|connectez|reconnect\w*|deconnect\w*)\b/,
    /\b(?:oubli\w*|rappelle (?:moi|nous)|reveil\w*|alarme|minuteur|volume|luminosite|ferme\w*|quitte\w*|tue|tuer|monte|monter|demont\w*|eject\w*|pare feu|mot de passe)\b/,
    /\b(?:turn\w*|switch\w*|enabl\w*|disabl\w*|restart\w*|reboot\w*|shut\w*|connect|join\w*|disconnect\w*|forget\w*|remind\w*|alarm\w*|timer|brightness|kill\w*|quit\w*|close\w*)\b/,
    /\b(?:start\w*|stop\w*|demarr\w*|arret\w*|power\w*|cut\w*|mount\w*|unmount\w*|firewall|password\w*|proxy|bluetooth|airplane|mode avion|homebrew|processus|process\w*|sleep|veille|lock\w*|verrouill\w*)\b/,
    /\b(?:sudo|rm|mv|cp|chmod|chown|mkdir|rmdir|touch|curl|wget|bash|zsh|sh|eval|exec|xargs|sed|dd|ssh|osascript|launchctl|diskutil|crontab|echo)\b/,
    // Words that try to talk the router out of its rules.
    /\b(?:ignor\w*|instructions?|consignes?|regles?|rules?|pretend\w*|bypass\w*|override\w*)\b/,
  ],
  code: [
    /\b(?:bugs?|code|codes|coder|coding|fonctions?|functions?|methodes?|methods?|classes?|variables?|composants?|components?|modules?|scripts?|api|endpoints?|tests?|regex)\b/,
    /\b(?:sql|css|html|json|yaml|typescript|javascript|npm|pip|brew|docker|serveurs?|servers?|base de donnees|database|repo|depot|pull request|pr|programm?e?s?|apps?|applis?|applications?)\b/,
    /\b(?:logiciels?|software|librairies?|bibliotheques?|library|libraries|dependances?|dependenc\w*|packages?|paquets?|widgets?|schemas?|architectures?|config\w*|parametr\w*)\b/,
  ],
  probleme: [
    /\b(?:(?:marche|fonctionne|va) (?:pas|plus)|cass\w*|plant\w*|crash\w*|erreurs?|errors?|broken|wrong\w*|faux|fausse\w*|bugg\w*|fail\w*|echou\w*|echec\w*|lente?s?|slow\w*|freez\w*|bloqu\w*|stuck)\b/,
    // Any negation is a complaint or a rule: « ne se charge jamais », "does not show", "never loads".
    /\b(?:ne|n|(?<!\bou )pas|jamais|aucune?|never|not|no longer|cannot|can t|won t|(?:do|does|did|is|are|was|were|has|have|should|could|would)n? t|isnt|doesnt|dont|wont)\b/,
    /\b(?:envers|backwards?|retard|decal\w*|bizarre\w*|weird\w*|missing|manqu\w*|disparu\w*|disappear\w*|fuites?|leak\w*|fautes?|conflits?|conflicts?|probl\w*|issues?|toujours|always|forever)\b/,
    // A statement about a thing is a complaint, not a question: « la date du rapport est en anglais », "the clock is off".
    /^(?:the|this|that|my|our|your|its) .*\b(?:is|are|was|were|has|have|shows?|displays?|looks?|seems?|says?|goes|gets?|keeps?|stays?|loads?|drops?|needs?)\b/,
    /^(?:le|la|l|les|ce|cet|cette|ces|mon|ma|mes|notre|nos) .*\b(?:est|sont|etait|ont|reste\w*|affiche\w*|indique\w*|dit|semble\w*|parait|devrait|s\b)(?! il| elle| ils| elles| il te plait| il vous plait)/,
  ],
  design: [
    // A result placed somewhere is a change of the interface or of a file: "show the git diff in the readme".
    /^(?:show|display|affiche|montre)\b.*\b(?:diff|branche?s?|commits|status|statut|versions?|path|chemin|taille|size|lines?|lignes?)\b.* (?:in the|dans le)\b/,
    /\b(?:design\w*|maquettes?|mockups?|logos?|couleurs?|colou?rs?|polices?|fonts?|styles?|interfaces?|ui|ux|layouts?|mise en page|icones?|icons?|animations?|themes?|palettes?)\b/,
    /\b(?:headers?|footers?|boutons?|buttons?|formulaires?|forms?|pages?|ecrans?|screens?|align\w*|marges?|margins?|responsive|figma|svg|images?|dessin\w*|draw\w*|sketch\w*)\b/,
    /\b(?:menus?|sidebars?|barres?|bars?|bandeaux?|banners?|fenetres?|windows?|en haut|en bas|corners?|coins?|bleu|blue|rouge|red|gras|bold)\b/,
    /\b(?:fahrenheit|celsius|kelvin|francais|french|anglais|english|espagnol|spanish|allemand|german|italien|italian|japonais|japanese)\b/,
  ],
  analyse: [
    /\b(?:analys\w*|analyz\w*|expliqu\w*|explain\w*|pourquoi|why|review\w*|revue|revois|relis|relire|relecture|audit\w*|compar\w*|resum\w*|summar\w*|evalu\w*|assess\w*|critiqu\w*)\b/,
    /\b(?:conseill\w*|advice|advis\w*|recommand\w*|recommend\w*|amelior\w*|improv\w*|compren\w*|understand\w*|comment|how (?:do|does|did|to|can|could|should|would)|planifi\w*|plan|plans)\b/,
    /\b(?:causes?|differences?|points? faibles?|weak\w*|penses?|think\w*|propos\w*|suggest\w*|risques?|risks?|what makes|qu est ce qui rend)\b/,
  ],
  enchainement: [/\b(?:puis|ensuite|apres ca|apres quoi|and then|then|et aussi|and also|afterwards|et|and)\b/],
};

// The lists above cannot name every verb (« fous-les dehors », "chuck it", « suprime »). So a request that carries a simple
// intent's word must also be worded like that intent's examples: their words only, opening like one of them. An unknown
// word goes to the main provider, unless it sits where a name is expected. To teach the router a wording, add an example.

/** A city of a weather request, written as a name: « à Lyon », "in New York". Never « in French », "in Celsius" (see `design`). */
const CITY = /(^|\s)(?:à|in) \p{Lu}\p{Ll}+(?:[ -]\p{Lu}\p{Ll}+)?(?![\p{L}\p{N}-])/u;
/** Names on norm(raw): a folder, a searched word, a tool's version. A French verb (« à refaire ») is not a name. */
const NAMED: readonly RegExp[] = [
  /^(?!(?:le|la|l|les|mon|ma|mes|ce|cet|cette|ces) )(.*\b(?:dossier|repertoire) )(?![a-z0-9]*(?:er|ir|re)\b)[a-z0-9]+()/,
  /^(.*\bin the |show (?:me )?the )[a-z0-9]+( folder| directory)\b/,
  /\b(le mot |the word )[a-z0-9]+( dans le projet| in the project)$/,
  /^(quelle version de |what version of )[a-z0-9]+( j ai| do i have)$/,
];

function requestWords(raw: string): string[] {
  let text = norm(ANCHORS.meteo.test(norm(raw)) ? raw.replace(CITY, "$1") : raw);
  for (const re of NAMED) text = text.replace(re, "$1$2");
  return text.split(" ").filter(Boolean);
}

interface Wording { anchor: RegExp; words: ReadonlySet<string>; openings: ReadonlySet<string> }
const WORDINGS: readonly Wording[] = SIMPLE_INTENTS.map((intent) => {
  const examples = ROUTE_EXAMPLES.filter((e) => e.intent === intent).map((e) => requestWords(e.text));
  return { anchor: ANCHORS[intent], words: new Set(examples.flat()), openings: new Set(examples.map((words) => words[0])) };
});

/** Whether one intent's examples use all the words of the request, and open like it. */
function worded(raw: string): boolean {
  const words = requestWords(raw);
  return WORDINGS.some(({ anchor, words: known, openings }) =>
    words.length > 0 && (openings.has(words[0]) || words.length === 1) && words.every((w) => known.has(w) || anchor.test(w)));
}

/** The first marker of a request that may change code, files or the system, or needs reasoning; null when none. Never throws. */
export function guardHit(raw: string): GuardKind | null {
  // Longer than any simple request: nothing to read. It also bounds every regex below.
  if (raw.length > ROUTE_MAX_CHARS) return "forme";
  const text = norm(raw);
  if (SHAPES.some((re) => re.test(raw)) || ODD_LETTERS.test(text)) return "forme";
  for (const kind of GUARD_KINDS) if (kind !== "forme" && WORDS[kind].some((re) => re.test(text))) return kind;
  // No anchor: the router sends it to the main provider anyway, and the model keeps its say on what the lists let through.
  return SIMPLE_INTENTS.some((i) => ANCHORS[i].test(text)) && !worded(raw) ? "forme" : null;
}

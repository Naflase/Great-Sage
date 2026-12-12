import { norm } from "../core/quick.js";
import type { Language } from "../core/i18n.js";
import type { SimpleIntent } from "./routeIntents.js";

// The first barrier of the router (spec §5): the whole sentence of a simple request is written here, word for word, with
// closed lists of alternatives and a name only where a sentence expects one. Anything else goes to the main provider.
// To teach the router a wording, add a sentence: it never combines with the others. When a sentence is doubtful, leave it out.
// Patterns run on the output of `sentence`: lower case, no accents, « , » between clauses, one space between words.

/** `(?:a|b)`, optional and led by a space. */
const opt = (...alternatives: string[]): string => `(?: (?:${alternatives.join("|")}))?`;

// --- Cities: only known ones, a capital letter proves nothing ("weather in Dark Mode"). `sentence` writes them « @ »,
// or « @@ » for the ones only a full question may name.
const ZONES = /^(?:Africa|America|Asia|Australia|Europe)\/([^/]+)$/;
// Zone names that are also ordinary words.
const NOT_CITIES = new Set(["oral", "resolute"]);
// Also well-known names in software: "weather forecast in Phoenix" can be a code request, "what's the weather in Phoenix" cannot.
const SOFTWARE_CITIES = new Set(["phoenix", "monaco", "jakarta", "cairo", "darwin", "jersey", "panama", "lima", "istanbul"]);
const MORE_CITIES = `marseille|lyon|toulouse|nice|nantes|montpellier|strasbourg|bordeaux|lille|rennes|reims|toulon|grenoble|dijon|angers|nimes|brest|tours|amiens
limoges|annecy|perpignan|metz|besancon|orleans|rouen|mulhouse|caen|nancy|avignon|poitiers|versailles|cannes|ajaccio|bastia|calais|bayonne|biarritz|quimper
chambery|aix en provence|la rochelle|saint etienne|clermont ferrand|saint denis|saint malo|bruxelles|geneve|lausanne|liege|namur|charleroi|anvers|gand
montreal|quebec|ottawa|alger|oran|rabat|marrakech|fes|londres|milan|venise|florence|naples|barcelone|seville|lisbonne|athenes|vienne|varsovie|moscou|pekin
munich|francfort|hambourg|cologne|edimbourg|copenhague|venice|barcelona|frankfurt|hamburg|geneva|edinburgh|manchester|liverpool|birmingham|glasgow|leeds
bristol|oxford|cambridge|boston|seattle|miami|san francisco|san diego|las vegas|dallas|houston|austin|philadelphia|washington|atlanta|orlando|beijing|kyoto
osaka|delhi|new delhi|mumbai|bangalore|hanoi|marrakesh|cape town|rio de janeiro|tel aviv
kyiv|kolkata|auckland|honolulu|portland|chennai|mexico|hyderabad|guangzhou|shenzhen|chengdu|wuhan|tianjin|abu dhabi|doha|jeddah|ankara|izmir|valencia|porto
turin|palermo|bologna|krakow|rotterdam|antwerp|bruges|bern|berne|salzburg|stuttgart|dusseldorf|dresden|leipzig|nuremberg|gothenburg|bergen|belfast|cardiff
sheffield|alexandria|durban|pretoria|abuja|quito|brasilia|guadalajara|busan|nagoya|fukuoka|sapporo|hiroshima|yokohama|ho chi minh city|lahore|islamabad
pune|jaipur|kathmandu|minneapolis|salt lake city|san antonio|san jose|sacramento|nashville|new orleans|baltimore|pittsburgh|cleveland|tampa|calgary|canberra
wellington|singapour|philadelphie|teheran|beyrouth|bagdad|yaounde|cotonou|tananarive|noumea|papeete|fort de france|pointe a pitre`;
const CITIES = [...Intl.supportedValuesOf("timeZone").flatMap((zone) => norm(ZONES.exec(zone)?.[1].replace(/_/g, " ") ?? "") || []), ...MORE_CITIES.split(/[|\n]/)]
  .filter((city) => !NOT_CITIES.has(city));
const IN_CITY = new RegExp(`\\b(a|in) (${CITIES.join("|")})(?= |$)`);

// --- Names and closed lists shared by the two languages.
/**
 * The folders a sentence may name: usual ones of a project, after `norm`. An open slot would take « la taille du dossier
 * idéale », "the biggest folder", or the downloads of the user, which are not in the project.
 */
export const PROJECT_FOLDERS = `src|docs?|tests?|apps?|libs?|assets|data|core|ui|api|brain|electron|voice|skills|scripts?|bin|dist|build|static|components?
pages|styles|config|server|client|utils|tools|examples|packages|modules|templates|models|types|hooks|services|locales`.split("\n").join("|");
const FOLDER = `(?:${PROJECT_FOLDERS})`;
/** The tools whose version is a v1 local command (`isLocalCommand`). */
const TOOL = "(?:node|git|python|cargo|uv|go)";

// --- French
const OPEN_FR = "(?:(?:salut|hey|ok|alors|dis|dis moi|s il te plait|s il vous plait|stp)(?: ,)? )?";
const END_FR = "(?:(?: ,)? (?:s il te plait|s il vous plait|stp|svp|merci))?";
const CAN_FR = "(?:tu peux|peux tu|tu pourrais|pourrais tu|est ce que tu peux|est ce que tu pourrais)";
const TELL_FR = `(?:donne moi|donne|dis moi|${CAN_FR} me (?:dire|donner))`;
const SHOW_FR = `(?:liste|liste moi|montre|montre moi|affiche|affiche moi|donne moi|${CAN_FR} (?:me )?(?:lister|montrer|afficher|donner))`;
const WHAT_IS_FR = "(?:quelle est|quel est|c est quoi)";
const NOW_FR = opt("ici", "la", "maintenant", "actuellement", "en ce moment");
const TODAY_FR = opt("aujourd hui", "deja", "aujourd hui deja");
const DAY_FR = "(?:aujourd hui|demain|apres demain|demain matin|demain soir|ce matin|cet apres midi|ce soir|cette nuit|ce weekend|cette semaine|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)";
const WHEN_FR = opt(DAY_FR, "maintenant", "en ce moment");
const PLACE_FR = opt("dehors", "ici", "la", "a @@?");
const SKY_FR = `(?:${PLACE_FR}${WHEN_FR}|${WHEN_FR}${PLACE_FR})`;
const PERIOD_FR = `(?:${DAY_FR}|(?:de|pour) (?:${DAY_FR}|la semaine)|du jour|du weekend|d aujourd hui)`;
const THINGS_FR = "(?:de l orage|des orages|du vent|du soleil|de la pluie|de la neige)";
const NET_FR = "(?:reseaux|reseaux wifi|wifi)";
const NEAR_FR = opt("disponibles", "a portee", "a proximite", "autour", "autour de moi", "autour d ici", "ici");
const ONE_NET_FR = "(?:wifi|reseau|reseau wifi)";
const FOLDER_FR = `(?:ce dossier|ce repertoire|le dossier courant|le dossier ${FOLDER})`;
const OF_FOLDER_FR = `(?:de ce dossier|du dossier|du dossier courant|du dossier ${FOLDER}|du projet)`;
const IN_FR = opt("ici", `dans ${FOLDER_FR}`, "dans le projet", OF_FOLDER_FR);
const FILES_FR = "(?:fichiers|dossiers)(?: caches)?";
const COUNT_FR = "(?:deux|trois|quatre|cinq|six|sept|huit|neuf|dix|[1-9][0-9]?)";

const FRENCH: Readonly<Record<SimpleIntent, readonly string[]>> = {
  heure: [
    `quelle heure (?:est il|il est)${NOW_FR}`,
    `(?:il est|c est) quelle heure${NOW_FR}`,
    "(?:tu as|t as|as tu|vous avez|est ce que tu as) l heure",
    `${TELL_FR} (?:l heure(?: qu il est| actuelle| exacte)?|la date(?: du jour| d aujourd hui)?)`,
    `(?:dis moi|${CAN_FR} me dire) (?:quelle heure il est|quel jour on est|quel jour nous sommes)${NOW_FR}`,
    `${WHAT_IS_FR} (?:l heure(?: actuelle| exacte)?|la date(?: du jour| d aujourd hui| aujourd hui| actuelle)?|le jour d aujourd hui)`,
    "(?:l heure|l heure actuelle|heure actuelle|la date du jour|la date d aujourd hui)",
    `quel jour(?: de la semaine)? (?:on est|est on|sommes nous|nous sommes)${TODAY_FR}`,
    `on est (?:quel jour(?: de la semaine)?|quelle date|le combien)${TODAY_FR}`,
    `c est quel jour${TODAY_FR}`,
    `quelle date (?:on est|sommes nous)${TODAY_FR}`,
  ],
  meteo: [
    `quel temps (?:fait il|il fait|fera t il|il fera|va t il faire|il va faire)${SKY_FR}`,
    `il (?:fait|fera|va faire) quel temps${SKY_FR}`,
    `quel temps(?: ${DAY_FR} a @@?| a @@?${WHEN_FR})`,
    `(?:la )?meteo(?: ${DAY_FR} a @| a @${WHEN_FR})`,
    `${WHAT_IS_FR} la meteo(?: du jour| de la semaine| pour la semaine| de demain|${SKY_FR})`,
    `${TELL_FR} la meteo(?: ${PERIOD_FR})?`,
    `(?:la )?meteo(?: ${PERIOD_FR})?`,
    `(?:est ce qu il|il) (?:va|risque de) (?:pleuvoir|neiger)${SKY_FR}`,
    `va t il (?:pleuvoir|neiger)${SKY_FR}`,
    `(?:est ce qu il (?:pleut|neige)|(?:pleut|neige) t il|pleut il)${SKY_FR}`,
    "il (?:pleut|neige) (?:la|ici|dehors)",
    `(?:est ce qu il (?:fait|fera|va faire)|il (?:fait|fera|va faire)|fait il|fera t il|va t il faire) (?:chaud|froid|beau)${SKY_FR}`,
    `(?:il fait combien|combien (?:il fait|fait il)) (?:a @@?|dehors|de degres(?: dehors| a @@?)?)${WHEN_FR}`,
    `(?:quelle temperature(?: fait il| il fait)?|${WHAT_IS_FR} la temperature)${SKY_FR}`,
    `(?:faut il|est ce qu il faut|je dois|dois je|est ce que je dois) (?:prendre|prevoir) (?:un|mon) parapluie${WHEN_FR}`,
    `(?:y a t il|est ce qu il y a|va t il y avoir|est ce qu il va y avoir|il va y avoir) ${THINGS_FR}${SKY_FR}`,
    `previsions meteo(?: ${PERIOD_FR})?`,
  ],
  wifi: [
    `(?:quels|quels sont les|${SHOW_FR} les) ${NET_FR}${NEAR_FR}`,
    `quels ${NET_FR} (?:sont|il y a|y a t il)${NEAR_FR}`,
    `(?:quels|combien de) ${NET_FR} (?:je peux voir|tu vois|il y a|y a t il)${NEAR_FR}`,
    `combien de ${NET_FR}${NEAR_FR}`,
    `(?:a|sur) quel ${ONE_NET_FR} (?:je suis|suis je|est ce que je suis)(?: connecte)?`,
    `je suis (?:connecte a|connecte sur|sur) quel ${ONE_NET_FR}`,
    `quel ${ONE_NET_FR} (?:j utilise|est ce que j utilise)`,
    "(?:suis je|est ce que je suis|est ce qu on est) (?:en ligne|connecte(?: a internet| au wifi| au reseau| a un reseau)?)",
    "on est (?:connecte a internet|en ligne)(?: la)?",
    "je suis (?:en ligne|connecte(?: a internet| au wifi)?) ou (?:pas|non)",
    "(?:le|ce) mac est il (?:en ligne|connecte(?: a internet| au wifi)?)",
    "est ce (?:que le wifi|qu internet|que le reseau) (?:marche|fonctionne)(?: bien)?",
    "(?:le wifi|internet|le reseau) (?:marche|fonctionne) t il(?: bien)?",
    "(?:y a t il|est ce qu il y a) (?:du wifi|du reseau|internet|un hotspot)(?: ici| a proximite)?",
    "(?:est ce que j ai|est ce qu on a|ai je) (?:internet|du wifi|du reseau|une connexion internet)(?: ici)?",
    `${WHAT_IS_FR} (?:le nom (?:du|de mon) ${ONE_NET_FR}(?: actuel)?|mon (?:ssid|${ONE_NET_FR})|le ssid|le ${ONE_NET_FR} actuel)`,
  ],
  fichiers: [
    `${SHOW_FR} (?:les |tous les |la liste des )?${FILES_FR}${IN_FR}`,
    `${SHOW_FR} (?:tout )?le contenu ${OF_FOLDER_FR}`,
    `${SHOW_FR} (?:le (?:dossier|repertoire) (?:courant|actuel)|le dossier ${FOLDER}|ce qu il y a (?:ici|dans ${FOLDER_FR}))`,
    `(?:combien (?:de|y a t il de|il y a de|y a de)|(?:il )?y a combien de) ${FILES_FR}${IN_FR}`,
    `combien de ${FILES_FR} (?:il y a|y a t il)${IN_FR}`,
    `combien de ${FILES_FR} contient ${FOLDER_FR}`,
    `quels ${FILES_FR} (?:il y a|y a t il|sont|se trouvent)(?: ici| dans ${FOLDER_FR}| dans le projet)`,
    `quels (?:sont les )?${FILES_FR} (?:${OF_FOLDER_FR}|dans ${FOLDER_FR})`,
    `(?:qu est ce qu il y a|qu y a t il|il y a quoi|y a quoi) (?:ici|dans ${FOLDER_FR})`,
    `que contient ${FOLDER_FR}`,
    `(?:y a t il|est ce qu il y a|il y a) des fichiers caches(?: ici| dans ${FOLDER_FR})?`,
  ],
  terminal: [
    `(?:${WHAT_IS_FR}|${SHOW_FR}) (?:le statut|l etat)(?: de)? git`,
    "statut git",
    "(?:sur )?quelle branche (?:je suis|on est|suis je|est ce que je suis)",
    "(?:je suis|on est) sur quelle branche",
    `${WHAT_IS_FR} la branche (?:actuelle|courante)`,
    `(?:${SHOW_FR}|quels sont) les (?:${COUNT_FR} )?derniers commits`,
    `(?:${WHAT_IS_FR}|${SHOW_FR}) le dernier commit`,
    `${SHOW_FR} (?:le diff|le diff git|le diff actuel)`,
    `(?:quelles sont|combien y a t il de|${SHOW_FR}|${SHOW_FR} toutes) (?:les )?branches(?: git)?`,
    "quelles branches (?:existent|il y a|y a t il)",
    "combien de branches(?: il y a| y a t il)?",
    "combien de lignes (?:dans|il y a dans|y a t il dans|fait|contient) le readme",
    `quelle est la taille ${OF_FOLDER_FR}`,
    `(?:quelle taille fait|il fait quelle taille) ${FOLDER_FR}`,
    `combien (?:d espace|de place) (?:prend|occupe) (?:${FOLDER_FR}|le projet)`,
    "(?:combien (?:d espace|de place) (?:il )?(?:me )?reste(?: t il)?|il (?:me )?reste combien (?:d espace|de place)|combien il (?:me )?reste (?:d espace|de place))(?: disque| sur le disque| sur le mac)?",
    `(?:quelle version de ${TOOL} (?:j ai|ai je|est ce que j ai|tu as)|j ai quelle version de ${TOOL})`,
    `ou (?:se trouve|est) ${TOOL}`,
    `(?:${WHAT_IS_FR} le (?:dossier|repertoire|chemin)|${SHOW_FR} le chemin) (?:courant|actuel)`,
    "(?:ou suis je|je suis dans quel dossier|(?:dans )?quel dossier (?:je suis|suis je|on est))",
    "cherche (?:le mot |les )?todo dans le projet",
  ],
};

// --- English
const OPEN_EN = "(?:(?:hey|hi|hello|ok|so|please)(?: ,)? )?";
const END_EN = "(?:(?: ,)? (?:please|thanks|thank you))?";
const CAN_EN = "(?:can|could|would) you(?: please)?";
const TELL_EN = `(?:tell me|give me|${CAN_EN} (?:tell|give) me)`;
const SHOW_EN = `(?:list|show|show me|display|give me|${CAN_EN} (?:list|show|show me|display|give me))`;
const NOW_EN = opt("now", "right now", "here", "exactly", "currently", "at the moment");
const DAY_EN = "(?:today|tonight|tomorrow|tomorrow (?:morning|afternoon|evening|night)|this (?:morning|afternoon|evening|week|weekend)|next week|on (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))";
const WHEN_EN = opt(DAY_EN, "now", "right now");
const PLACE_EN = opt("outside", "here", "in @@?");
const SKY_EN = `(?:${PLACE_EN}${WHEN_EN}|${WHEN_EN}${PLACE_EN})`;
const PERIOD_EN = `(?:${DAY_EN}|for (?:${DAY_EN}|the week|the weekend))`;
const FEEL_EN = "(?:hot|cold|warm|sunny|windy|cloudy|foggy|humid|raining|snowing)";
const NEAR_EN = opt("here", "nearby", "around", "around here", "around me", "available", "in range");
const ONE_NET_EN = "(?:wifi|network|wifi network)";
const FOLDER_EN = `(?:(?:this|the current|the ${FOLDER}) (?:folder|directory))`;
const PROJECT_EN = "(?:the|this) project";
const IN_EN = opt("here", `in ${FOLDER_EN}`, `in ${PROJECT_EN}`);
const FILES_EN = "(?:hidden )?(?:files|folders)";
const COUNT_EN = "(?:two|three|four|five|six|seven|eight|nine|ten|[1-9][0-9]?)";

const ENGLISH: Readonly<Record<SimpleIntent, readonly string[]>> = {
  heure: [
    `what time is it${NOW_EN}`,
    `${TELL_EN} (?:the time|the date|the current time|today s date|what time it is${NOW_EN}|what day it is|what day is it)`,
    "(?:do you have|have you got|you got|got) the time",
    "what time do you have",
    `what is the (?:current |exact )?time${NOW_EN}`,
    "what is (?:the date|the current date|today s date|the date today|the day today)",
    "(?:the time|the current time|current time|today s date)",
    "(?:what|which) day(?: of the week)? (?:is it|is today|are we)(?: today)?",
    "what date is it(?: today)?",
  ],
  meteo: [
    `(?:what|how) is the weather(?: like)?(?: ${PERIOD_EN}|${SKY_EN})`,
    `what (?:is the weather (?:going to|gonna) be|will the weather be)(?: like)?${SKY_EN}`,
    `what is the (?:weather forecast|forecast|temperature)(?: ${PERIOD_EN}|${SKY_EN})`,
    `(?:${TELL_EN}|check|show me) (?:the weather|the weather forecast|the forecast)(?: ${PERIOD_EN})?`,
    `(?:the )?weather(?: forecast)?(?:(?: ${PERIOD_EN})?| in @(?: ${PERIOD_EN})?| ${PERIOD_EN} in @)`,
    `(?:is it|will it be|is it going to be|is it gonna be) ${FEEL_EN}${SKY_EN}`,
    `(?:will it|is it going to|is it gonna) (?:rain|snow)${SKY_EN}`,
    `how (?:hot|cold|warm|windy) is it${SKY_EN}`,
    `how many degrees is it${SKY_EN}`,
    `(?:do i need|should i take|will i need) (?:an|my) umbrella${WHEN_EN}`,
    `will there be (?:a storm|rain|snow|wind|sun)${SKY_EN}`,
  ],
  wifi: [
    `(?:what|which) (?:wifi )?networks (?:are (?:there|around|available|nearby|in range|here)|can you see|can i see)${NEAR_EN}`,
    `${SHOW_EN} (?:the |all the )?(?:available |nearby )?(?:wifi )?networks${NEAR_EN}`,
    `are there any (?:wifi )?networks${NEAR_EN}`,
    `how many (?:wifi )?networks (?:are there|can you see|are)${NEAR_EN}`,
    `(?:what|which) ${ONE_NET_EN} (?:am i|are we|is (?:my|the|this) mac) (?:on|using|connected to)`,
    "(?:am i|are we|is (?:my|the|this) mac) (?:still )?(?:online|connected(?: to (?:the internet|wifi|the wifi|a network|the network))?|on wifi|on the wifi)",
    "is (?:the|my) (?:wifi|internet)(?: connection)? (?:working|on|up|down|ok)",
    `is there (?:any |a )?(?:wifi|internet|hotspot|${ONE_NET_EN})(?: here| nearby| around)?`,
    "do (?:i|we) have (?:wifi|internet|an internet connection)(?: here)?",
    `what is (?:my (?:ssid|${ONE_NET_EN})(?: name| called)?|the ssid|the (?:wifi|network) name|the name of (?:the|my)(?: current)? ${ONE_NET_EN}|the current network)`,
  ],
  fichiers: [
    `${SHOW_EN} (?:all )?(?:the |my )?${FILES_EN}${IN_EN}`,
    `${SHOW_EN} (?:all (?:the )?files including (?:the )?hidden ones|the file list)`,
    `${SHOW_EN} (?:everything in ${FOLDER_EN}|what is in ${FOLDER_EN})`,
    `${SHOW_EN} (?:the (?:current|${FOLDER}) folder|the current directory|the directory contents|the contents of ${FOLDER_EN})`,
    `(?:what|which) ${FILES_EN} (?:are|are there|do i have|do we have)(?: here| in ${FOLDER_EN}| in ${PROJECT_EN})`,
    `how many ${FILES_EN} (?:are there|are|do i have|do we have)${IN_EN}`,
    `how many ${FILES_EN} in (?:${FOLDER_EN}|${PROJECT_EN})`,
    `what is (?:in|inside) ${FOLDER_EN}`,
    `are there (?:any )?hidden files${IN_EN}`,
  ],
  terminal: [
    `(?:what is|check|${SHOW_EN}) the git status`,
    "(?:git status|git diff|git log|git branch)",
    "(?:what|which) (?:git )?branch (?:am i on|are we on|is this)",
    "what is the current (?:git )?branch",
    `${SHOW_EN} the last (?:${COUNT_EN} )?commits`,
    `(?:what is|${SHOW_EN}) the last commit`,
    `${SHOW_EN} the (?:(?:git |current )?diff|git log)`,
    `${SHOW_EN} (?:the |all the )?(?:git )?branches`,
    "(?:what|which) branches (?:exist|are there)",
    "how many branches (?:are there|do i have)",
    "how many lines (?:are in|are there in|in) the readme",
    `what is the size of (?:the folder|${FOLDER_EN}|${PROJECT_EN})`,
    `how big is (?:the folder|${FOLDER_EN})`,
    `how much (?:disk )?space does (?:${FOLDER_EN}|${PROJECT_EN}) (?:take|use)(?: up)?`,
    "how much (?:free |disk )?space (?:is left|do i have|do i have left)(?: on (?:the|my) (?:disk|mac))?",
    `(?:what|which) version of ${TOOL} (?:do i have|am i using)`,
    `(?:what|which) ${TOOL} version (?:do i have|am i using)`,
    `what is (?:the|my) ${TOOL} version`,
    `where is ${TOOL}`,
    `(?:what is the (?:current (?:folder|directory)|(?:current path|path of the current (?:folder|directory)))|${SHOW_EN} the (?:current path|path of the current (?:folder|directory)))`,
    "(?:where am i|(?:what|which) (?:folder|directory) am i in)",
    "(?:search for|find) (?:the word )?todo in the project",
  ],
};

interface Form { intent: SimpleIntent; lang: Language; pattern: RegExp }
const formsOf = (lang: Language, open: string, end: string, table: Readonly<Record<SimpleIntent, readonly string[]>>): Form[] =>
  (Object.entries(table) as Array<[SimpleIntent, readonly string[]]>)
    .flatMap(([intent, list]) => list.map((body) => ({ intent, lang, pattern: new RegExp(`^${open}(?:${body})${end}$`) })));

export const FORMS: readonly Form[] = [...formsOf("fr", OPEN_FR, END_FR, FRENCH), ...formsOf("en", OPEN_EN, END_EN, ENGLISH)];

/** The request as the forms read it. A clause border stays visible: « du dossier, détruis tout » is not a folder's name. */
export function sentence(raw: string): string {
  return raw.split(/[.,?!…]+/).map(norm).filter(Boolean).join(" , ")
    .replace(/\bwi fi\b/g, "wifi").replace(/\bweek end\b/g, "weekend").replace(/\b(what|how|where|it) s\b/g, "$1 is")
    .replace(IN_CITY, (_, at: string, city: string) => `${at} ${SOFTWARE_CITIES.has(city) ? "@@" : "@"}`);
}

/**
 * Compiles every pattern ahead of the first request: V8 does it on the first two uses, which take 100 to 250 ms together,
 * and once per kind of string (a typographic apostrophe makes a two-byte one).
 */
export function warmForms(): void {
  for (const text of ["no form", "no form", "it’s no form", "it’s no form"]) simpleForm(text);
}

/** The simple intent whose form the whole request is, or null. */
export function simpleForm(raw: string): SimpleIntent | null {
  const text = sentence(raw);
  return FORMS.find(({ pattern }) => pattern.test(text))?.intent ?? null;
}

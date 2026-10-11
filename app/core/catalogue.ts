import { fmt } from "./numbers.js";
import type { Rank } from "./ranks.js";
import type { Measure } from "./skillTypes.js";
import { BIRTH_SKILLS, type BirthSkillId } from "./onboarding.js";

/** A value a skill raises (spec §4 [Bonus]); the strongest one of each parameter applies, never the sum. */
export interface Bonus {
  /** facts kept (base 100) */
  faits?: number;
  /** lessons kept (base 50) */
  lecons?: number;
  /** attempts of a task (base 3) */
  tentatives?: number;
  /** factor on the steps of a task (maxTurns) */
  etapes?: number;
  /** factor on the delay before « continuer ? » */
  continuer?: number;
  /** factor on how long a conversation is kept */
  conversation?: number;
  /** factor on growth points */
  points?: number;
  /** hearings before a name variant is proposed (base 3; lower is stronger) */
  variantes?: number;
  /** attempts after a network cut (base 0) */
  reprisesReseau?: number;
  /** factor on how long the herald of a skill announcement is held (base 1; lower is stronger) */
  annonce?: number;
  /** factor on how long a subtitle without voice stays on screen (base 1) */
  sousTitres?: number;
}

/** The colour themes a birth skill unlocks (spec onboarding §5); the default look is always allowed. */
export type ThemeId = "aube" | "plein-jour" | "crepuscule" | "nuit";
/** What an aptitude or an activation switches on (read by themes.ts abilities()). */
export type Ability = "reglages-voix" | "nom-dit";

export type EffectType = "titre" | "bonus" | "aptitude" | "activation" | "theme";
export interface Effet {
  type: EffectType; texte: string; bonus?: Bonus; /** already part of the app */ deja?: boolean;
  theme?: ThemeId; capacite?: Ability;
}

export type Obtention =
  | { type: "depart" }
  | { type: "raphael" }
  | { type: "usage"; mesure: Measure; seuil: number }
  | { type: "resistance"; mesure: Measure; seuil: number }
  | { type: "evolution"; de: string; mesure: Measure; seuil: number }
  | { type: "fusion"; sources: string[] }
  /** given once by the onboarding (growth.ts grantBirthSkills), never reached by a counter */
  | { type: "naissance" };

export interface SkillDef {
  n: number; id: string; kanji: string; nom: string; rang: Rank; obtention: Obtention; effet: Effet;
  /** An easier condition, valid only once the Sage is Raphael (spec §3), in addition to `obtention`. */
  raphael?: Obtention;
}

const titre = (texte = ""): Effet => ({ type: "titre", texte });
const bonus = (texte: string, b?: Bonus): Effet => (b ? { type: "bonus", texte, bonus: b } : { type: "bonus", texte });
const aptitude = (texte: string, deja = false): Effet => (deja ? { type: "aptitude", texte, deja } : { type: "aptitude", texte });
const activation = (texte: string): Effet => ({ type: "activation", texte });
const theme = (texte: string, t: ThemeId): Effet => ({ type: "theme", texte, theme: t });
const usage = (mesure: Measure, seuil: number): Obtention => ({ type: "usage", mesure, seuil });
const resist = (mesure: Measure, seuil: number): Obtention => ({ type: "resistance", mesure, seuil });
const evo = (de: string, mesure: Measure, seuil: number): Obtention => ({ type: "evolution", de, mesure, seuil });
const fusion = (...sources: string[]): Obtention => ({ type: "fusion", sources });
const DEPART: Obtention = { type: "depart" };

type Row = [n: number, id: string, kanji: string, nom: string, obtention: Obtention, effet: Effet, raphael?: Obtention];
const rows = (rang: Rank, list: Row[]): SkillDef[] =>
  list.map(([n, id, kanji, nom, obtention, effet, raphael]) => ({ n, id, kanji, nom, rang, obtention, effet, ...(raphael ? { raphael } : {}) }));

export const RESISTANCE_IDS = [
  "resistance-reseau", "resistance-delais", "resistance-echec", "resistance-refus", "resistance-tests", "resistance-confusion",
  "resistance-fatigue", "resistance-perte", "annulation-reseau", "annulation-echec", "annulation-confusion", "annulation-fatigue",
];

/** The birth skills, in BIRTH_SKILLS order; their catalogue ids are prefixed (« aube » and « perseverance » already exist). */
export const BIRTH_IDS = Object.keys(BIRTH_SKILLS) as BirthSkillId[];
export const birthCatalogueId = (id: BirthSkillId): string => `naissance-${id}`;

/** Real effect of each birth skill (spec onboarding §5 « Effets réels »). */
const BIRTH_EFFECTS: Record<BirthSkillId, Effet> = {
  "eveil-eclair": bonus("annonces de compétence 25 % plus rapides", { annonce: 0.75 }),
  "eveil-mesure": bonus("délai avant « continuer ? » +25 %", { continuer: 1.25 }),
  "eveil-patient": bonus("délai avant « continuer ? » +50 %", { continuer: 1.5 }),
  aube: theme("thème Aube (rose et or)", "aube"),
  "plein-jour": theme("thème Plein jour (turquoise vif, contraste fort)", "plein-jour"),
  crepuscule: theme("thème Crépuscule (violets et orangés)", "crepuscule"),
  nuit: theme("thème Nuit (fond noir profond)", "nuit"),
  "voix-choisie": { ...activation("réglages de voix : vitesse et intonation depuis le menu"), capacite: "reglages-voix" },
  "nom-recu": { ...aptitude("le Sage te répond par ton nom quand il se met à t'écouter", true), capacite: "nom-dit" },
  perseverance: bonus("4 tentatives au lieu de 3", { tentatives: 4 }),
  contemplation: bonus("sous-titres affichés 30 % plus longtemps", { sousTitres: 1.3 }),
};

/** The 100 skills of docs/superpowers/specs/2026-09-28-competences-catalogue.md, in its order, then the 11 birth skills (n° 101–111). */
export const CATALOGUE: SkillDef[] = [
  ...rows("intrinseque", [
    [1, "pensee-acceleree", "思考加速", "Pensée accélérée", DEPART, titre("l'analyse par Claude")],
    [2, "analyse-expertise", "解析鑑定", "Analyse et expertise", DEPART, titre("la lecture de projet")],
    [3, "parole", "詠唱", "Parole", DEPART, titre("la voix japonaise")],
    [4, "transmission", "念話", "Transmission", DEPART, titre("les sous-titres français")],
    [5, "perception", "感知", "Perception", DEPART, titre("l'écoute du mot d'éveil")],
  ]),
  ...rows("courante", [
    [6, "analyste", "解析者", "Analyste", usage("analyses", 10), titre()],
    [7, "executant", "実行者", "Exécutant", usage("executions", 10), titre()],
    [8, "prudence", "慎重", "Prudence", usage("confirmations", 10), titre()],
    [9, "memoire", "記憶者", "Mémoire", usage("faits", 5), titre()],
    [10, "explorateur", "探索者", "Explorateur", usage("fichiers", 1000), titre()],
    [11, "maitrise", "熟練", "Maîtrise", usage("taches", 100), titre()],
    [12, "lecture", "読解", "Lecture", usage("lectures", 500), titre()],
    [13, "recherche", "探知", "Recherche", usage("recherchesCode", 200), titre()],
    [14, "ecriture", "筆記", "Écriture", usage("fichiersModifies", 100), titre()],
    [15, "commande", "詠唱者", "Commande", usage("commandes", 100), titre()],
    [16, "regard-lointain", "遠見", "Regard lointain", usage("pagesWeb", 20), titre()],
    [17, "veille", "情報収集", "Veille", usage("recherchesWeb", 20), titre()],
    [18, "aube", "早起き", "Aube", usage("tachesAube", 10), titre()],
    [19, "nocturne", "夜行", "Nocturne", usage("tachesNuit", 10), titre()],
    [20, "assiduite", "継続", "Assiduité", usage("serie", 7), titre()],
    [21, "pionnier", "開拓", "Pionnier", usage("projets", 5), titre()],
    [22, "guide", "案内人", "Guide", usage("raccourcisAjoutes", 5), titre()],
    [23, "portier", "門番", "Portier", usage("raccourcisOuverts", 50), titre()],
    [24, "dialogue", "対話", "Dialogue", usage("dialogues", 30), titre()],
    [25, "oubli", "忘却", "Oubli", usage("oublis", 5), titre()],
    [26, "conteur", "語り部", "Conteur", usage("recits", 5), titre()],
    [27, "reparateur", "改善者", "Réparateur", usage("ameliorations", 1), titre()],
    [28, "conseil", "助言", "Conseil", usage("suggestions", 5), titre()],
    [29, "perseverance", "再挑戦", "Persévérance", usage("reprisesReussies", 5), titre()],
    [30, "confiance", "信頼", "Confiance", usage("toutAccepter", 20), titre()],
    [31, "silence", "静寂", "Silence", usage("demandesClavier", 20), titre()],
    [32, "voix-familiere", "声紋", "Voix familière", usage("demandesVoix", 200), titre()],
    [33, "rapporteur", "報告者", "Rapporteur", usage("notices", 50), titre()],
    [34, "horloge", "時計", "Horloge", usage("heure", 10), titre()],
    [35, "ordre", "整理", "Ordre", usage("menu", 10), titre()],
  ]),
  ...rows("extraordinaire", [
    [36, "analyse-rapide", "高速解析", "Analyse rapide", evo("analyste", "analyses", 100), bonus("rapports d'analyse plus directs")],
    [37, "execution-precise", "精密実行", "Exécution précise", evo("executant", "executions", 100), bonus("+25 % d'étapes par tâche", { etapes: 1.25 })],
    [38, "discernement", "洞察", "Discernement", evo("prudence", "confirmations", 100), aptitude("propose le mode de confirmation qui te correspond")],
    [39, "memoire-etendue", "記憶拡張", "Mémoire étendue", evo("memoire", "faits", 25), bonus("150 faits retenus (au lieu de 100)", { faits: 150 })],
    [40, "cartographe", "地図作成", "Cartographe", evo("explorateur", "fichiers", 5000), bonus("mémoire de projet plus détaillée")],
    [41, "expert", "達人", "Expert", evo("maitrise", "taches", 500), bonus("+10 % de points de croissance", { points: 1.1 })],
    [42, "lecture-rapide", "速読", "Lecture rapide", evo("lecture", "lectures", 5000), bonus("résumé de projet plus riche")],
    [43, "recherche-etendue", "全域探知", "Recherche étendue", evo("recherche", "recherchesCode", 2000), titre()],
    [44, "scribe", "書記", "Scribe", evo("ecriture", "fichiersModifies", 1000), titre()],
    [45, "commande-rapide", "高速詠唱", "Commande rapide", evo("commande", "commandes", 1000), titre()],
    [46, "clairvoyance", "千里眼", "Clairvoyance", evo("regard-lointain", "pagesWeb", 200), titre()],
    [47, "reseau-informations", "情報網", "Réseau d'informations", evo("veille", "recherchesWeb", 200), titre()],
    [48, "aurore", "暁", "Aurore", evo("aube", "tachesAube", 50), aptitude("un bonjour du matin avec ce qui t'attend")],
    [49, "maitre-nuit", "夜の支配者", "Maître de la nuit", evo("nocturne", "tachesNuit", 50), aptitude("rappel de pause la nuit")],
    [50, "constance", "不屈", "Constance", evo("assiduite", "serie", 30), titre()],
    [51, "conquerant", "開拓者", "Conquérant", evo("pionnier", "projets", 20), titre()],
    [52, "balise", "道標", "Balise", evo("guide", "raccourcisAjoutes", 15), titre()],
    [53, "maitre-dialogue", "対話の達人", "Maître du dialogue", evo("dialogue", "dialogues", 200), bonus("la conversation se garde deux fois plus longtemps", { conversation: 2 })],
    [54, "archiviste", "記録者", "Archiviste", evo("conteur", "recits", 30), aptitude("récit de la semaine proposé le dimanche")],
    [55, "auto-perfection", "自己改良", "Auto-perfection", evo("reparateur", "ameliorations", 10), titre()],
    [56, "stratege", "参謀", "Stratège", evo("conseil", "suggestions", 30), titre()],
    [57, "tenacite", "粘り強さ", "Ténacité", evo("perseverance", "reprisesReussies", 30), bonus("consigne de reprise plus précise")],
    [58, "confiance-totale", "全幅の信頼", "Confiance totale", evo("confiance", "toutAccepter", 100), activation("propose le mode Automatique")],
    [59, "ecoute-parfaite", "心話", "Écoute parfaite", evo("voix-familiere", "demandesVoix", 1000), bonus("apprend une variante du nom en 2 fois au lieu de 3", { variantes: 2 })],
    [60, "chroniqueur", "年代記", "Chroniqueur", evo("rapporteur", "notices", 500), titre()],
  ]),
  ...rows("unique", [
    [61, "grand-sage", "大賢者", "Grand Sage", DEPART, titre("le cœur du Sage ; évolue en Raphael")],
    [62, "pensee-parallele", "並列思考", "Pensée parallèle", fusion("analyse-rapide", "execution-precise"), aptitude("découpe les grosses tâches en étapes annoncées")],
    [63, "analyse-universelle", "万象解析", "Analyse universelle", fusion("lecture-rapide", "recherche-etendue"), bonus("contexte de projet plus riche"),
      evo("lecture-rapide", "recherchesCode", 1000)],
    [64, "indomptable", "不撓不屈", "Indomptable", fusion("tenacite", "constance"), bonus("4 tentatives au lieu de 3", { tentatives: 4 }),
      evo("tenacite", "serie", 15)],
    [65, "concentration", "集中", "Concentration profonde", fusion("execution-precise", "constance"), bonus("« continuer ? » deux fois moins souvent", { continuer: 2 }),
      evo("execution-precise", "serie", 15)],
    [66, "palais-memoire", "記憶の宮殿", "Palais de mémoire", fusion("memoire-etendue", "archiviste"), bonus("250 faits et 200 leçons", { faits: 250, lecons: 200 }),
      evo("memoire-etendue", "recits", 15)],
    [67, "lignes-force", "地脈", "Lignes de force", fusion("cartographe", "conquerant"), aptitude("rappelle où tu en étais sur le projet au premier lancement du jour"),
      evo("cartographe", "projets", 10)],
    [68, "celerite", "神速", "Célérité", fusion("commande-rapide", "scribe"), bonus("annonces plus brèves")],
    [69, "oeil-celeste", "天眼", "Œil céleste", fusion("clairvoyance", "reseau-informations"), activation("recherches web sans confirmation")],
    [70, "aube-crepuscule", "暁と宵", "Aube et crépuscule", fusion("aurore", "maitre-nuit"), aptitude("résumé du matin et bilan du soir"),
      evo("aurore", "tachesNuit", 25)],
    [71, "guide-supreme", "導き手", "Guide suprême", fusion("balise", "stratege"), aptitude("propose des raccourcis pour les sites que tu ouvres souvent")],
    [72, "resonance", "共鳴", "Résonance", fusion("maitre-dialogue", "ecoute-parfaite"), bonus("écoute plus longue après une question")],
    [73, "auto-evolution", "自己進化", "Auto-évolution", fusion("auto-perfection", "stratege"), aptitude("propose lui-même des lignes pour ameliorations.md")],
    [74, "lien-confiance", "信頼の絆", "Lien de confiance", fusion("confiance-totale", "discernement"), activation("« tout accepter » proposé pour les tâches répétitives")],
    [75, "roi-archives", "記録の王", "Roi des archives", fusion("archiviste", "chroniqueur"), aptitude("bilan du mois"),
      evo("archiviste", "notices", 250)],
    [76, "volonte-acier", "鋼の意志", "Volonté d'acier", fusion("constance", "expert"), bonus("+25 % de points de croissance", { points: 1.25 }),
      evo("expert", "serie", 15)],
    [77, "anticipation", "先見", "Anticipation", fusion("discernement", "stratege"), aptitude("propose la suite après une tâche")],
    [78, "oeil-expert", "鑑定眼", "Œil d'expert", fusion("analyse-rapide", "scribe"), aptitude("relit ses propres modifications avant le rapport")],
  ]),
  ...rows("ultime", [
    [79, "raphael", "智慧之王", "Raphael", { type: "raphael" }, aptitude("thème or, personnalité posée", true)],
    [80, "calcul-parallele", "並列演算", "Calcul parallèle", fusion("raphael", "concentration", "analyse-universelle"), activation("Claude peut lancer des sous-agents")],
    [81, "roi-memoire", "記憶之王", "Roi de la mémoire", fusion("raphael", "palais-memoire"), bonus("500 faits, mémoire de projet complète", { faits: 500 })],
    [82, "inalterable", "不滅", "Inaltérable", fusion("raphael", "indomptable", "volonte-acier"), bonus("5 tentatives", { tentatives: 5 })],
    [83, "filet-celeste", "天網", "Filet céleste", fusion("raphael", "oeil-celeste", "guide-supreme"), activation("lecture de pages web sans confirmation")],
    [84, "maitre-temps", "時空之王", "Maître du temps", fusion("raphael", "aube-crepuscule", "roi-archives"), aptitude("routines planifiées que tu valides")],
    [85, "autocreation", "自己創造", "Autocréation", fusion("raphael", "auto-evolution", "lien-confiance"), aptitude("enchaîne plusieurs améliorations (validées une par une)")],
    [86, "empathie", "共感", "Empathie", fusion("raphael", "resonance", "anticipation"), aptitude("adapte la longueur des réponses à ton rythme du moment")],
  ]),
  ...rows("origine", [
    [87, "origine", "起源", "Origine", fusion("raphael", "calcul-parallele", "roi-memoire", "inalterable", "filet-celeste", "maitre-temps", "autocreation", "empathie"),
      aptitude("Prédiction : propose de lui-même la prochaine étape après chaque tâche")],
    [88, "omniscience", "万能", "Omniscience", fusion("origine", ...RESISTANCE_IDS), titre("thème nacré, titre final")],
  ]),
  ...rows("resistance", [
    [89, "resistance-reseau", "通信耐性", "Résistance réseau", resist("echecsReseau", 10), bonus("réessaie après une coupure réseau", { reprisesReseau: 1 })],
    [90, "resistance-delais", "時間耐性", "Résistance aux délais", resist("delais", 10), bonus("délai avant « continuer ? » +50 %", { continuer: 1.5 })],
    [91, "resistance-echec", "失敗耐性", "Résistance à l'échec", resist("echecs", 20), bonus("la reprise cite les échecs précédents")],
    [92, "resistance-refus", "拒否耐性", "Résistance au refus", resist("refus", 20), aptitude("propose une autre approche au lieu d'insister")],
    [93, "resistance-tests", "試験耐性", "Résistance aux tests rouges", resist("testsRougesVerts", 10), titre()],
    [94, "resistance-confusion", "混乱耐性", "Résistance à la confusion", resist("repetitions", 20), bonus("apprend plus vite les variantes du nom", { variantes: 2 })],
    [95, "resistance-fatigue", "疲労耐性", "Résistance à la fatigue", resist("sessionsLongues", 20), titre()],
    [96, "resistance-perte", "喪失耐性", "Résistance à la perte", resist("sauvegardes", 10), titre()],
    [97, "annulation-reseau", "通信無効", "Annulation réseau", evo("resistance-reseau", "echecsReseau", 50), bonus("2 reprises après une coupure", { reprisesReseau: 2 })],
    [98, "annulation-echec", "失敗無効", "Annulation de l'échec", evo("resistance-echec", "echecs", 100), bonus("une tentative de plus", { tentatives: 4 })],
    [99, "annulation-confusion", "混乱無効", "Annulation de la confusion", evo("resistance-confusion", "repetitions", 100), bonus("demande moins souvent de répéter")],
    [100, "annulation-fatigue", "疲労無効", "Annulation de la fatigue", evo("resistance-fatigue", "sessionsLongues", 100), titre()],
  ]),
  ...rows("intrinseque", BIRTH_IDS.map((id, i): Row =>
    [101 + i, birthCatalogueId(id), BIRTH_SKILLS[id].kanji, BIRTH_SKILLS[id].nom, { type: "naissance" }, BIRTH_EFFECTS[id]])),
];

export const skillById = new Map(CATALOGUE.map((s) => [s.id, s]));
export const displayName = (s: { kanji: string; nom: string }) => `${s.kanji} · ${s.nom}`;

export const MEASURE_LABELS: Record<Measure, string> = {
  analyses: "analyses réussies", executions: "exécutions réussies", confirmations: "confirmations répondues", taches: "tâches réussies",
  lectures: "lectures de fichiers", recherchesCode: "recherches dans le code", fichiersModifies: "fichiers modifiés", commandes: "commandes lancées",
  pagesWeb: "pages web lues", recherchesWeb: "recherches web", tachesAube: "tâches entre 5 h et 8 h", tachesNuit: "tâches entre 0 h et 5 h",
  raccourcisAjoutes: "raccourcis ajoutés", raccourcisOuverts: "raccourcis ouverts", dialogues: "demandes qui continuent la conversation",
  oublis: "oublis demandés", recits: "récits « qu'as-tu vécu »", ameliorations: "améliorations de son code acceptées",
  suggestions: "suggestions acceptées", reprisesReussies: "tâches réussies après une nouvelle tentative", toutAccepter: "« tout accepter »",
  demandesClavier: "demandes par raccourci clavier", demandesVoix: "demandes à la voix", notices: "cartes Notice", heure: "fois l'heure demandée",
  menu: "fois le menu ouvert", echecsReseau: "erreurs réseau surmontées", delais: "tâches arrivées à « continuer ? »", echecs: "tâches échouées",
  refus: "actions refusées", testsRougesVerts: "tâches dont les tests échouaient puis ont réussi", repetitions: "« Pouvez-vous répéter ? »",
  sessionsLongues: "sessions de plus de 2 h", sauvegardes: "sauvegardes chiffrées réussies",
  fichiers: "fichiers différents lus", faits: "faits appris", projets: "projets différents", serie: "jours d'affilée avec une tâche",
};

const SINGULAR_MEASURE_LABELS: Record<Measure, string> = {
  analyses: "analyse réussie", executions: "exécution réussie", confirmations: "confirmation répondue", taches: "tâche réussie",
  lectures: "lecture de fichiers", recherchesCode: "recherche dans le code", fichiersModifies: "fichier modifié", commandes: "commande lancée",
  pagesWeb: "page web lue", recherchesWeb: "recherche web", tachesAube: "tâche entre 5 h et 8 h", tachesNuit: "tâche entre 0 h et 5 h",
  raccourcisAjoutes: "raccourci ajouté", raccourcisOuverts: "raccourci ouvert", dialogues: "demande qui continue la conversation",
  oublis: "oubli demandé", recits: "récit « qu'as-tu vécu »", ameliorations: "amélioration de son code acceptée",
  suggestions: "suggestion acceptée", reprisesReussies: "tâche réussie après une nouvelle tentative", toutAccepter: "« tout accepter »",
  demandesClavier: "demande par raccourci clavier", demandesVoix: "demande à la voix", notices: "carte Notice", heure: "fois l'heure demandée",
  menu: "fois le menu ouvert", echecsReseau: "erreur réseau surmontée", delais: "tâche arrivée à « continuer ? »", echecs: "tâche échouée",
  refus: "action refusée", testsRougesVerts: "tâche dont les tests échouaient puis ont réussi", repetitions: "« Pouvez-vous répéter ? »",
  sessionsLongues: "session de plus de 2 h", sauvegardes: "sauvegarde chiffrée réussie",
  fichiers: "fichier différent lu", faits: "fait appris", projets: "projet différent", serie: "jour d'affilée avec une tâche",
};

const measureLabel = (mesure: Measure, seuil: number) => (seuil === 1 ? SINGULAR_MEASURE_LABELS : MEASURE_LABELS)[mesure];


export function obtentionText(o: Obtention): string {
  switch (o.type) {
    case "depart": return "dès le départ";
    case "raphael": return "évolution du Grand Sage";
    case "usage":
    case "resistance": return `${fmt(o.seuil)} ${measureLabel(o.mesure, o.seuil)}`;
    case "evolution": return `${skillById.get(o.de)?.nom ?? o.de} + ${fmt(o.seuil)} ${measureLabel(o.mesure, o.seuil)}`;
    case "fusion": return o.sources.map((id) => skillById.get(id)?.nom ?? id).join(" + ");
    case "naissance": return "reçue à l'éveil";
  }
}

/** The usual condition, in French (the Raphael one is said only by skillKnowledge.ts, and only to Raphael). */
export const conditionText = (s: SkillDef): string => obtentionText(s.obtention);

/** Phase 1 runs titles and numeric bonuses; aptitudes, activations and bonuses without a number come later. */
export const effectToCome = (e: Effet): boolean =>
  e.type === "aptitude" || e.type === "activation" ? !e.deja : e.type === "bonus" && !e.bonus;

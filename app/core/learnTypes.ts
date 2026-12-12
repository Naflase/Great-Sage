// Types et seuils du mode apprentissage, partagés par l'app et l'extension.
// Pur : aucun import Node, Electron ni `vscode`.
import type { Language } from "./i18n.js";

export type { Language };
export type ProjectMode = "apprendre" | "direct" | "non";
export type Niveau = "debutant" | "intermediaire";
export type NotionEtat = "vue" | "a_revoir" | "pas_vue";
export type StepEtat = "a_faire" | "en_cours" | "faite";
export type Zoom = "carte" | "trajet" | "lignes";

export interface Extract {
  projet: string; fichier: string; langage: string; cle: string; empreinte: string; symbole: string;
  // Invariants : numeros.length === lignes.length ; debut === numeros[0] ;
  // numeros est strictement croissant mais PAS forcément contigu (ligne de signature + fenêtre
  // quand une fonction est repliée) ; lignes n'est donc pas toujours un bloc continu.
  debut: number;               // numéro (1-based) de la première ligne envoyée (= numeros[0])
  numeros: number[];           // numéro réel (1-based) de chaque entrée de `lignes`
  lignes: string[];            // EXTRACT_MIN_LINES..EXTRACT_MAX_LINES (moins si le fichier est plus court)
  replieesAvant: number; replieesApres: number;
  appels: string[];            // noms des fonctions appelées (≤ TRAJET_MAX)
}
export interface RoadmapStep { id: string; titre: string; minutes: number; fichiers: string[]; symbole: string | null; etat: StepEtat }
export interface Roadmap { objectif: string; etapes: RoadmapStep[]; validee: boolean; maj: string } // maj : ISO 8601
export interface AnimStep {
  ligne: number;               // rang 1-based dans Extract.lignes ; la vraie ligne du fichier vaut Extract.numeros[ligne - 1]
  texte: string; variables: { nom: string; valeur: string }[]; appel: string | null;
}
/**
 * The animated scene beside the code: a closed description only (kinds, short labels, indexes). Nothing here is markup, a
 * colour or a coordinate: the panel lays it out and draws it itself. Indexes are 0-based.
 */
export const SCENE_KINDS = ["entree", "donnee", "traitement", "condition", "boucle", "ressource", "sortie"] as const;
export type SceneKind = (typeof SCENE_KINDS)[number];
export interface SceneStep { noeuds: number[]; liens: number[]; valeur: { noeud: number; texte: string } | null }
export interface Scene {
  noeuds: { genre: SceneKind; nom: string }[];
  liens: { de: number; vers: number; nom: string | null }[];
  etapes: SceneStep[];         // one per step of the animation, in the same order
}
/** scene: absent when Claude gave none or an invalid one, and in explanations cached before it existed. */
export interface Animation { cle: string; empreinte: string; titre: string; etapes: AnimStep[]; recap: string; idee: string; surTonCode: string; notions: string[]; exemple: true; scene?: Scene }
export interface TrajetPlan { cle: string; empreinte: string; etapes: Omit<AnimStep, "texte">[]; notions: string[]; scene?: Scene } // sortie de l'appel 1 (D10)
export interface Carte { fichiers: string[]; liens: [number, number][] } // liens : [indexSource, indexCible] dans Carte.fichiers
export interface Trajet { action: string; fonctions: { nom: string; fichier: string }[] }
// lignes : nombre de lignes de l'extrait ; secondes : durée estimée de l'animation, en secondes
export interface Proposal { etape: RoadmapStep; fichier: string; symbole: string | null; lignes: number; secondes: number }

export type Order =
  | { type: "annonce"; projet: string }                         // affiche « Nouveau projet … » dans l'éditeur aussi
  | { type: "proposer"; proposition: Proposal }
  | { type: "expliquerCurseur" }                                 // voix « explique ça »
  // reextraire: numeros are only 1..n placeholders (a review from the cache): the extension re-extracts by cle and plays only
  // when the fingerprint still equals animation.empreinte
  | { type: "jouer"; animation: Animation; numeros: number[]; niveau: 1 | 2 | 3; reextraire?: true }
  | { type: "objectif" }                                        // the panel shows the « Que veux-tu construire ? » field
  | { type: "lancer"; etape: string }                           // voix « lance » on a pending proposal
  | { type: "code"; cle: string; lignes: string[] }              // « Montre le code »
  | { type: "feuille"; fichiers: string[] }                      // motifs donnés ou acceptés par l'utilisateur (aucun par défaut)
  | { type: "entrees" }                                         // T19: which usual entry files exist at the root (names only)?
  | { type: "verifier"; etape: string; fichier: string; symbole: string | null; tests: "non" | "confirmer" | "auto" }
  | { type: "montrerFeuille"; feuille: Roadmap }
  | { type: "montrerMemoire"; resume: { vues: string[]; aRevoir: string[]; pasVues: string[] } }
  | { type: "controle"; action: "pause" | "rejouer" | "ralentir" | "passer" }
  | { type: "controle"; action: "zoom"; vers: Zoom | "remonter" }
  | { type: "arreter" };

export interface WaitResponse { ordres: Order[]; langue: Language; mode: ProjectMode | null }

export type LearnEvent =
  | { type: "choixProjet"; projet: string; choix: ProjectMode | "plusTard" }
  | { type: "proposition"; projet: string; etape: string; choix: "lancer" | "plusTard" | "jeConnais" }
  | { type: "etape"; cle: string; n: number }                     // la voix lit l'étape n (n 1-based)
  | { type: "fin"; cle: string; choix: "compris" | "rejouer" | "aRevoir" }
  | { type: "niveau"; cle: string; n: 1 | 2 | 3 }
  | { type: "montreCode"; cle: string }
  | { type: "question"; cle: string; texte: string }
  | { type: "tests"; projet: string; etape: string; resultat: "ok" | "echec" | "refuse" | "absent" | "delai" }
  | { type: "feuilleModif"; projet: string; feuille: Roadmap }
  | { type: "objectif"; projet: string; texte: string }
  | { type: "enregistre"; projet: string; fichier: string }
  // T19: the names (never the content) of the usual entry files found at the root, at most ROADMAP_FILES_MAX
  | { type: "entrees"; projet: string; fichiers: string[] };
export interface WaitRequest { fenetre: string; projet: string | null }
export interface ExplainRequest { fenetre: string; extrait: Extract; niveau: 1 | 2 | 3; zoom: Zoom }
export interface RoadmapRequest { fenetre: string; projet: string; fichiers: { chemin: string; texte: string }[] }
export interface VerifyRequest { fenetre: string; projet: string; etape: string; extrait: Extract }

// Seuils (spec et plan 18, « Global Constraints »).
export const EXTRACT_MIN_LINES = 10;
export const EXTRACT_MAX_LINES = 25;
export const EXTRACT_MAX_CHARS = 4_000;
export const LINE_MAX_CHARS = 200;
export const GENERATED_LINE_CHARS = 500;
export const GENERATED_AVG_CHARS = 160;
export const ANIM_STEPS_MAX = 6;
export const STEP_MS = 4_000;
export const ANIM_MAX_MS = 30_000;
export const SLOW_FACTOR = 1.5;
export const ANIM_TEXT_MAX = 140;
export const VARS_MAX = 4;
export const VAR_NAME_MAX = 24;
export const VAR_VALUE_MAX = 40;
export const RECAP_MAX = 160;
export const EXPLAIN_MAX = 400;
export const SHOW_CODE_MAX_LINES = 25;
export const TRAJET_MAX = 6;
export const CARTE_FILES_MAX = 8;
export const ROADMAP_MIN = 4;
export const ROADMAP_MAX = 8;
export const STEP_TITLE_MAX = 80;
export const STEP_FILES_MAX = 3;
export const STEP_MINUTES_MAX = 120;
export const GOAL_MAX = 200;
// No list of files decided for the user (2026-11-01): a file is read for the roadmap only when the user gives it
// (apprentissage.fichiersFeuille) or answers « Oui » / « Oui pour tout » when the Sage offers it (learnRunner, entry files).
export const ROADMAP_FILES_MAX = 5;
export const ROADMAP_FILE_MAX_BYTES = 8_192;
/** A roadmap file longer than this is cut (whole lines), never skipped: by the extension, then again by the Sage. */
export const ROADMAP_FILE_MAX_CHARS = 4_000;
export const ROADMAP_FILE_MAX_LINES = 100;
export const CACHE_MAX = 300;
export const CACHE_TTL_DAYS = 60;
export const CACHE_ENTRY_MAX_CHARS = 10_000; // 8 000 before the scenes (about 1 500 more)
export const SCENE_NODES_MAX = 6;
export const SCENE_LINKS_MAX = 8;
export const SCENE_LABEL_MAX = 40;
export const SCENE_LINK_LABEL_MAX = 20;
export const PROJECTS_MAX = 30;
export const NOTIONS_MAX = 100;
export const NOTION_ID_MAX = 40;
export const NOTIONS_PER_ANIM = 3;
export const PLUS_TARD_MAX = 3;
export const LEARN_PAUSE_MS = 3_600_000;
export const WAIT_MS = 20_000;
export const ORDERS_MAX = 5;
export const VERIFY_DEBOUNCE_MS = 30_000;
export const VERIFY_MIN_MS = 5 * 60_000;
export const TESTS_TIMEOUT_MS = 5 * 60_000;
export const PLAN_TIMEOUT_MS = 35_000;
export const TEXT_TIMEOUT_MS = 20_000;
export const LEARN_MAX_TURNS = 2;

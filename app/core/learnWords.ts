import { norm } from "./quick.js";
import { STEP_TITLE_MAX, type Niveau, type Zoom } from "./learnTypes.js";

export type LearnCommand =
  | { kind: "expliqueCa" } | { kind: "pauseHeure" } | { kind: "pasCeProjet" } | { kind: "plusTard" } | { kind: "jeConnais" }
  | { kind: "lancer" } | { kind: "rejoue" } | { kind: "ralentis" } | { kind: "passe" } | { kind: "compris" } | { kind: "aRevoir" }
  | { kind: "plusDeDetails" } | { kind: "montreCode" } | { kind: "zoom"; vers: Zoom | "remonter" }
  | { kind: "niveau"; niveau: Niveau } | { kind: "feuille" } | { kind: "cestBon" } | { kind: "ajouteEtape"; titre: string }
  | { kind: "testsAuto"; on: boolean } | { kind: "memoire" } | { kind: "lireToutNon" };

const COMMANDS: [RegExp, LearnCommand][] = [
  [/^(?:explique ca|explain this)$/, { kind: "expliqueCa" }],
  [/^(?:pause une heure|pause for an hour)$/, { kind: "pauseHeure" }],
  [/^(?:pas pour ce projet|not for this project)$/, { kind: "pasCeProjet" }],
  [/^(?:plus tard|later)$/, { kind: "plusTard" }],
  [/^(?:je connais|i know this)$/, { kind: "jeConnais" }],
  [/^(?:lancer|lance|start)$/, { kind: "lancer" }],
  [/^(?:rejoue|replay)$/, { kind: "rejoue" }],
  [/^(?:ralentis|slower)$/, { kind: "ralentis" }],
  [/^(?:passe|skip)$/, { kind: "passe" }],
  [/^(?:compris|understood)$/, { kind: "compris" }],
  [/^(?:a revoir|review later)$/, { kind: "aRevoir" }],
  [/^(?:plus de details|more details)$/, { kind: "plusDeDetails" }],
  [/^(?:montre le code|show me the code)$/, { kind: "montreCode" }],
  [/^(?:zoome|zoom in)$/, { kind: "zoom", vers: "lignes" }],
  [/^(?:remonte|go up)$/, { kind: "zoom", vers: "remonter" }],
  [/^(?:montre la carte|show the map)$/, { kind: "zoom", vers: "carte" }],
  [/^(?:montre le trajet|show the route)$/, { kind: "zoom", vers: "trajet" }],
  [/^(?:niveau debutant|beginner level)$/, { kind: "niveau", niveau: "debutant" }],
  [/^(?:niveau intermediaire|intermediate level)$/, { kind: "niveau", niveau: "intermediaire" }],
  [/^(?:ma feuille de route|my roadmap)$/, { kind: "feuille" }],
  [/^(?:ce que je sais|what i know)$/, { kind: "memoire" }],
  [/^(?:c est bon|looks good)$/, { kind: "cestBon" }],
  [/^(?:lance les tests sans demander pour ce projet|run the tests without asking for this project)$/, { kind: "testsAuto", on: true }],
  [/^(?:demande avant les tests|ask before running tests)$/, { kind: "testsAuto", on: false }],
  [/^(?:demande avant de lire mes fichiers|ask before reading my files)$/, { kind: "lireToutNon" }],
];

export function matchLearnCommand(command: string): LearnCommand | null {
  const step = /^\s*(?:ajoute\s+une\s+[ée]tape|add\s+a\s+step)\s*:?\s+(.+)$/i.exec(command);
  if (step) {
    const titre = step[1].trim().slice(0, STEP_TITLE_MAX);
    return norm(titre) ? { kind: "ajouteEtape", titre } : null;
  }
  const n = norm(command);
  for (const [pattern, result] of COMMANDS) {
    if (pattern.test(n)) return { ...result };
  }
  return null;
}

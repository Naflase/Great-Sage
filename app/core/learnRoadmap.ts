import { cleanRoadmap, matchesPattern, validateOrder } from "./learnProtocol.js";
import { canExplain } from "./learnExtract.js";
import { ROADMAP_FILES_MAX, ROADMAP_MAX, STEP_TITLE_MAX, type Proposal, type Roadmap, type RoadmapStep } from "./learnTypes.js";
import { strikesFrom, type Strike } from "./tasks.js";
import { cleanShort } from "./untrusted.js";

// Same character rule as the protocol validator (`pattern` in learnProtocol.ts, not exported).
const PATTERN_CHARS = /^[A-Za-z0-9_.*\/ -]{1,120}$/;
const SOURCE_MAX = 200;

/** The patterns the user gave (apprentissage.fichiersFeuille); none by default. */
export function roadmapFiles(setting: readonly string[] | undefined): readonly string[] {
  const list = Array.isArray(setting) ? setting : [];
  return [...new Set(list)].filter(p => typeof p === "string" && PATTERN_CHARS.test(p) && matchesPattern(p, p)).slice(0, ROADMAP_FILES_MAX);
}

/** A file the Sage may ask to read: one plain file (no star), a safe relative path, never sensitive nor secret-looking. */
export function canAskToRead(fichier: unknown): fichier is string {
  return typeof fichier === "string" && !fichier.includes("*") && roadmapFiles([fichier]).length === 1 && canExplain(fichier)
    && validateOrder({ type: "feuille", fichiers: [fichier] }) !== null;
}

function normalise(r: Roadmap): Roadmap {
  let current = false;
  return { ...r, etapes: r.etapes.map(s => {
    if (s.etat === "faite") return { ...s, fichiers: [...s.fichiers] };
    const etat = current ? "a_faire" : "en_cours";
    current = true;
    return { ...s, fichiers: [...s.fichiers], etat };
  }) };
}

export function currentStep(r: Roadmap): RoadmapStep | null {
  return normalise(r).etapes.find(s => s.etat === "en_cours") ?? null;
}

/** `vers` is 1-based (1 = head, n = tail); `apres: null` inserts at the head. */
export type RoadmapEdit =
  | { type: "modifier"; id: string; titre: string }
  | { type: "ajouter"; titre: string; apres: string | null }
  | { type: "deplacer"; id: string; vers: number }
  | { type: "supprimer"; id: string }
  | { type: "valider" };

export function editRoadmap(r: Roadmap, e: RoadmapEdit, now: string): Roadmap {
  const etapes = r.etapes.map(s => ({ ...s, fichiers: [...s.fichiers] }));
  switch (e.type) {
    case "modifier": {
      const step = etapes.find(s => s.id === e.id);
      const titre = cleanShort(e.titre, STEP_TITLE_MAX);
      if (!step || !titre) return r;
      step.titre = titre;
      break;
    }
    case "ajouter": {
      const titre = cleanShort(e.titre, STEP_TITLE_MAX);
      const index = e.apres === null ? -1 : etapes.findIndex(s => s.id === e.apres);
      if (!titre || etapes.length >= ROADMAP_MAX || (e.apres !== null && index === -1)) return r;
      let n = 1;
      while (etapes.some(s => s.id === `etape-${n}`)) n++;
      etapes.splice(index + 1, 0, { id: `etape-${n}`, titre, minutes: 1, fichiers: [], symbole: null, etat: "a_faire" });
      break;
    }
    case "deplacer": {
      const index = etapes.findIndex(s => s.id === e.id);
      if (index < 0 || !Number.isInteger(e.vers) || e.vers < 1 || e.vers > etapes.length) return r;
      const [step] = etapes.splice(index, 1);
      etapes.splice(e.vers - 1, 0, step);
      break;
    }
    case "supprimer": {
      const index = etapes.findIndex(s => s.id === e.id);
      if (etapes.length <= 1 || index < 0) return r;
      etapes.splice(index, 1);
      break;
    }
    case "valider": break;
  }
  const cleaned = cleanRoadmap({ ...r, etapes, maj: now, validee: e.type === "valider" || r.validee }, 1);
  return cleaned ? normalise(cleaned) : r;
}

export function markDone(r: Roadmap, id: string, source: string, now: string): { feuille: Roadmap; rayure: Strike } | null {
  const step = r.etapes.find(s => s.id === id);
  if (!step || step.etat === "faite") return null;
  return {
    feuille: normalise({ ...r, maj: now, etapes: r.etapes.map(s => s.id === id ? { ...s, etat: "faite" } : s) }),
    rayure: { id, commit: cleanShort(source, SOURCE_MAX) ?? "", at: now, auto: true },
  };
}

/** Undoes the latest automatic strike whose step is still done. The caller removes the returned `annulee` from its strike list. */
export function undoLast(r: Roadmap, rayures: Strike[]): { feuille: Roadmap; annulee: Strike } | null {
  const annulee = [...rayures].reverse().find(s => s.auto && r.etapes.some(e => e.id === s.id && e.etat === "faite"));
  if (!annulee) return null;
  return {
    feuille: normalise({ ...r, etapes: r.etapes.map(s => s.id === annulee.id ? { ...s, etat: "a_faire" } : s) }),
    annulee,
  };
}

export function stepsFromCommits(r: Roadmap, commits: { hash: string; sujet: string }[], refusees: Set<string>, now: string): Strike[] {
  return strikesFrom(r.etapes.filter(s => s.etat !== "faite").map(s => ({ id: s.id, texte: s.titre, source: "fichier" })), commits, refusees, now);
}

/** Measurements are filled by the extension once it has extracted the code (C18). */
export function proposalFor(step: RoadmapStep, _lignes: number): Proposal {
  return { etape: step, fichier: step.fichiers[0] ?? "", symbole: step.symbole, lignes: 0, secondes: 0 };
}

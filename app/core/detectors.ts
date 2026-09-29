import { commandText, dayKey, type JournalData } from "./journal.js";
import { norm } from "./quick.js";
import type { Observations, Suggestion } from "./suggestions.js";

export type Detected = Omit<Suggestion, "id" | "etat" | "date" | "maj">;
const DAY = 24 * 60 * 60 * 1000;
const within = (iso: string, now: Date, days: number) => now.getTime() - new Date(iso).getTime() <= days * DAY;

/** « de vansage lance YouTube » then « Grand Sage, lance YouTube » → « de vansage ». */
const FILLERS = new Set(["bon", "alors", "donc", "voila", "voilà", "merci", "euh", "bah", "ben", "hein", "okay", "ouais",
  "mais", "puis", "enfin", "bref", "tiens", "ecoute", "écoute", "attends", "stp", "s'il", "plait", "plaît"]);

export function variantFrom(previous: string, command: string): string | null {
  const p = norm(previous), c = norm(command);
  if (!c || !p.endsWith(c) || p === c) return null;
  const prefix = p.slice(0, p.length - c.length).trim();
  const words = prefix.split(" ").filter(Boolean);
  if (!words.length || words.length > 4 || prefix.replace(/ /g, "").length < 3 || words.includes("stop")) return null;
  // A name needs one real word: « le », « de », « bon », « alors » alone are too general and would wake the Sage by mistake.
  if (!words.some((w) => w.length >= 4 && !FILLERS.has(w))) return null;
  return prefix;
}

export function detectSelf(o: Observations, now: Date,
  current: { silenceMs: number; confirmation: "toujours" | "risque" | "auto"; variants: string[];
    /** hearings before a variant is proposed (3; 2 with Écoute parfaite / Résistance à la confusion) */ seuilVariante?: number }): Detected[] {
  const found: Detected[] = [];
  for (const [variante, dates] of Object.entries(o.variantes)) {
    const n = dates.filter((d) => within(d, now, 14)).length;
    if (n >= (current.seuilVariante ?? 3) && !current.variants.includes(variante)) {
      found.push({ cle: `variante:${variante}`, famille: "reglage", titre: `Ajouter « ${variante} » comme variante de mon nom`,
        detail: `Entendu ${n} fois juste avant que tu répètes « Grand Sage ».`, action: { type: "variante", texte: variante } });
    }
  }
  const cuts = o.coupures.filter((d) => within(d, now, 7)).length;
  if (cuts >= 3 && current.silenceMs < 1200) {
    const ms = Math.min(1200, current.silenceMs + 150);
    found.push({ cle: `silence:${ms}`, famille: "reglage", titre: `Attendre un peu plus avant de considérer ta phrase finie (${ms} ms)`,
      detail: `Je t'ai coupé ${cuts} fois cette semaine.`, action: { type: "silence", ms } });
  }
  const recent = o.confirmations.filter((c) => within(c.date, now, 14));
  if (current.confirmation === "toujours" && recent.filter((c) => c.ok).length >= 20 && !recent.some((c) => !c.ok)) {
    found.push({ cle: "confirmation:risque", famille: "reglage", titre: "Ne demander confirmation que pour les actions risquées",
      detail: `Tu as accepté ${recent.length} modifications de fichiers sans en refuser aucune.`, action: { type: "confirmation" } });
  }
  return found;
}

export function detectFailures(j: JournalData, now: Date): Detected[] {
  const byCommand = new Map<string, { texte: string; days: Set<string>; n: number }>();
  for (const e of j.entries) {
    if (e.type !== "tache" || e.issue !== "echouee" || !within(e.date, now, 14)) continue;
    const texte = commandText(e.texte);
    if (texte === "(commande masquée)") continue;
    const k = norm(texte);
    const v = byCommand.get(k) ?? { texte, days: new Set<string>(), n: 0 };
    v.n++;
    v.days.add(dayKey(new Date(e.date)));
    byCommand.set(k, v);
  }
  return [...byCommand].filter(([, v]) => v.n >= 3 && v.days.size >= 2).map(([k, v]) => ({
    cle: `cause:${k}`, famille: "projet" as const, titre: `Chercher pourquoi « ${v.texte} » échoue`,
    detail: `Échec ${v.n} fois sur ${v.days.size} jours.`, action: { type: "cause" as const, commande: v.texte },
  }));
}

/** Open lines of docs/ameliorations.md, and errors repeated 3 times in the last 2000 lines of sage.log. */
export function detectCode(backlog: string | null, log: string | null): Detected[] {
  const found: Detected[] = [];
  for (const m of (backlog ?? "").matchAll(/^- \[ \] (.+)$/gm)) {
    const ligne = m[1].trim();
    found.push({ cle: `code:backlog:${norm(ligne)}`, famille: "code", titre: `Améliorer mon code : ${ligne}`,
      detail: "Point laissé pour plus tard par une revue.", action: { type: "code", source: "backlog", ligne } });
  }
  const counts = new Map<string, { ligne: string; n: number }>();
  for (const raw of (log ?? "").split("\n").slice(-2000)) {
    const l = raw.trim();
    if (!/^(Error|TypeError|RangeError|Uncaught|Traceback)\b/.test(l)) continue;
    const k = norm(l.replace(/\d+/g, ""));
    counts.set(k, { ligne: l.slice(0, 160), n: (counts.get(k)?.n ?? 0) + 1 });
  }
  for (const [k, v] of counts) {
    if (v.n >= 3) found.push({ cle: `code:log:${k}`, famille: "code", titre: `Corriger une erreur répétée : ${v.ligne}`,
      detail: `Vue ${v.n} fois dans mon journal technique.`, action: { type: "code", source: "log", ligne: v.ligne } });
  }
  return found;
}

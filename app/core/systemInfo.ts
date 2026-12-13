import { formatCount, t } from "./i18n.js";
import type { Line } from "./lines.js";

/** What the Sage reads of this computer by itself, without an AI: numbers only, never a file name. */
export type SystemAsk = "stockage" | "batterie" | "memoire";
export type SystemInfo = { kind: "stockage"; libre: number; total: number } | { kind: "batterie"; pourcent: number; branche: boolean } | { kind: "batterie"; absente: true }
  | { kind: "memoire"; libre: number; total: number };

const WORDS_MAX = 14;
const ASKS: [SystemAsk, RegExp, RegExp][] = [
  ["stockage", /\b(?:stockage|espace disque|espace (?:de|du) (?:disque|stockage)|(?:place|espace) (?:(?:me |il |libre |reste |t il |disponible )*)(?:sur|dans) (?:le |mon |ma |l |cet )?(?:disque|mac|ordi|ordinateur|pc|machine)|storage|disk space|space (?:is )?(?:left |free )?on (?:my |the |this )?(?:disk|drive|mac|computer|pc))\b/,
    /\b(?:reste|restant|restante|libre|libres|dispo|disponible|combien|left|free|remaining|available|how much)\b/],
  ["batterie", /\b(?:batterie|battery)\b/, /\b(?:reste|restant|restante|combien|niveau|pourcentage|pourcent|etat|charge|left|remaining|how much|level|percentage|percent)\b/],
  ["memoire", /\b(?:ram|memoire vive)\b/, /\b(?:reste|restant|restante|libre|dispo|disponible|combien|utilisee|left|free|remaining|available|how much|used)\b/],
];
// another device, advice, or work on code and files: a request, not a reading of this computer
const OTHER = /\b(?:iphone|ipad|telephone|phone|android|montre|watch|airpods|casque|souris|mouse|clavier|keyboard|manette|voiture|car|icloud|drive google|google|dropbox|cloud|serveur|server|cle|usb|externe|external|pourquoi|why|comment|explique|explain|libere|liberer|vide|vider|nettoie|nettoyer|clean|supprime|delete|fichiers?|files?|dossiers?|folders?|projets?|project|code|fonction|function|script|app|application|apps|local storage|localstorage|variable|ecris|write|cree|create|ajoute|add|corrige|fix|alerte|previens|quand|when|si|if)\b/;

/** `n`: the normalized phrase (quick.ts norm). Loose on the words around, since a transcription drops some of them. */
export function systemAsk(n: string): SystemAsk | null {
  if (n.split(" ").length > WORDS_MAX || OTHER.test(n)) return null;
  return ASKS.find(([, what, how]) => what.test(n) && how.test(n))?.[0] ?? null;
}

const go = (bytes: number, unit = 1e9): number => Math.round(bytes / unit);

export function systemLine(i: SystemInfo): Line {
  if (i.kind === "batterie") {
    if ("absente" in i) return { jp: "解。バッテリーは見つかりません。", fr: t("system.noBattery") };
    return { jp: `解。バッテリーの残量は、${i.pourcent}パーセントです。`, fr: t(i.branche ? "system.batteryPlugged" : "system.battery", { percent: i.pourcent }) };
  }
  // disks are sold and shown by macOS in billions of bytes, memory in powers of two
  const unit = i.kind === "stockage" ? 1e9 : 2 ** 30;
  const [free, total] = [go(i.libre, unit), go(i.total, unit)];
  if (i.kind === "stockage") return { jp: `解。ストレージの空き容量は、${free}ギガバイトです。`, fr: t("system.storage", { free: formatCount(free), total: formatCount(total) }) };
  return { jp: `解。使用可能なメモリは、およそ${free}ギガバイトです。`, fr: t("system.memory", { free: formatCount(free), total: formatCount(total) }) };
}

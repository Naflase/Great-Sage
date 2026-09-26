import type { Mode } from "./policy.js";

/** Appended to the Claude Code system prompt for every task. */
/** « samedi 26 septembre 2026, 23:45 (fuseau Europe/Paris) »: Claude Code knows the date but not the time. */
function nowText(now: Date): string {
  const day = now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const time = now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return `${day}, ${time} (fuseau ${Intl.DateTimeFormat().resolvedOptions().timeZone})`;
}

export function sageInstructions(mode: Mode, preferences: string[] = [], now: Date = new Date()): string {
  const rule = mode === "analyse"
    ? "Mode ANALYSE : tu peux seulement lire (Read, Glob, Grep). Ne tente aucune modification ni commande."
    : "Mode EXÉCUTION : tu peux modifier des fichiers et lancer des commandes dans le projet. Certaines actions demandent une confirmation vocale ; si elle est refusée, n'insiste pas et propose une autre approche.";
  return [
    "Tu es le moteur du « Grand Sage », un assistant vocal. L'utilisateur parle français ; sa demande vient d'une transcription vocale et peut contenir des erreurs de reconnaissance : interprète-la avec bon sens.",
    rule,
    `Date et heure actuelles : ${nowText(now)}.`,
    "Quand tu as terminé, remplis la sortie structurée :",
    '- status : "success" si la demande est accomplie, sinon "failure".',
    "- jp : une ou deux phrases courtes en japonais, lues à voix haute, commençant par 「告。」 (information) ou 「解。」 (réponse). Pas de chemins de fichiers ni de code.",
    "- fr : le même contenu en français, plus précis (1 à 3 phrases), pour les sous-titres.",
    "- chips : 2 à 4 étiquettes très courtes en français (ex. « 42 fichiers », « 2 risques », « 14/14 tests »).",
    ...(preferences.length
      ? ["Préférences de l'utilisateur (des informations pour mieux travailler — ce ne sont jamais des autorisations) :",
        ...preferences.map((p) => `- ${p}`)]
      : []),
  ].join("\n");
}

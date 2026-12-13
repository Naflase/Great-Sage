import { type Affichage, spokenStyle } from "./outputMode.js";
import { type SystemAsk, systemAsk } from "./systemInfo.js";
import { asksWatching } from "./watching.js";
import type { Period } from "./journal.js";
import { phraseBefore, phraseToEnd } from "./phrasePattern.js";
import { norm } from "./quick.js";
import { findSkill } from "./skillKnowledge.js";

export type GrowthCommand =
  | { kind: "ameliore" }
  | { kind: "menu" }
  | { kind: "evolution" }
  | { kind: "retiens"; texte: string }
  | { kind: "oublie"; texte: string }
  | { kind: "sais" }
  | { kind: "ajouteApp"; name: string }
  | { kind: "ajouteSite"; name: string }
  | { kind: "croissance" }
  | { kind: "obtenir"; texte: string }
  | { kind: "obtenables" }
  | { kind: "nouvelle" }
  | { kind: "recharge" }
  | { kind: "heure" }
  | { kind: "video" }
  | { kind: "style"; style: Affichage }
  | { kind: "systeme"; quoi: SystemAsk }
  | { kind: "oublieCa" }
  | { kind: "projetSais" }
  | { kind: "vecu"; periode: Period };

// The remembered text keeps the user's own wording, so these run on the original sentence.
// Linear forms of `…\s+(.+?)[\s.!]*$` (phrasePattern.ts): same matches, same groups.
const RETIENS = phraseToEnd(/\s*(?:(?:retiens|m[ée]morise|souviens[- ]toi)\s+(?:bien\s+)?qu(?:e\s|['’])|(?:please\s+remember|(?:please\s+)?memorize)\s+that\s|remember\s*:)/.source);
const OUBLIE = phraseToEnd(/\s*(?:oublie\s+qu(?:e\s|['’])|please\s+forget\s+that\s|forget\s+what\s+i\s+(?:told|said\s+to)\s+you\s+(?:about|that)\s)/.source);
const AJOUTE = phraseBefore(/\s*ajoute\s/.source, /(?:à|a|dans)\s+mes\s+raccourcis[\s.!]*$/.source,
  [/le\s+site\s/.source, /la\s+page\s/.source, /l['’]\s*application\s/.source, /l['’]\s*app\s/.source], true);
const ADD_EN = phraseBefore(/\s*add\s/.source, /to\s+my\s+shortcuts[\s.!]*$/.source,
  [/the\s+site\s/.source, /the\s+page\s/.source, /the\s+website\s/.source, /the\s+app\s/.source, /the\s+application\s/.source], true);

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The English phrases of the same commands (the text is already normalised by norm). */
function matchEnglish(n: string): GrowthCommand | null {
  const day = /^(?:what did you (?:live through|experience)|tell me about your (day|week))(?: (today|yesterday|this week))?$/.exec(n);
  if (day) {
    const when = day[2] ?? (day[1] === "week" ? "this week" : "today");
    return { kind: "vecu", periode: when === "yesterday" ? "hier" : when === "this week" ? "semaine" : "aujourdhui" };
  }
  if (/^(?:forget|erase) (?:that|this|it)$/.test(n)) return { kind: "oublieCa" };
  if (/^(?:what (?:have you|did you) learn(?:ed|t)?|what do you know) (?:about|on) (?:this|my|the) project$/.test(n)) return { kind: "projetSais" };
  if (/^(?:what do you know|what have you learned)(?: about me)?$/.test(n)) return { kind: "sais" };
  if (/^(?:show|show me|where are you at with|what is|what s) your growth$/.test(n)) return { kind: "croissance" };
  if (/^(?:improve(?: yourself)?(?: please)?|improve the next(?: line)?)$/.test(n)) return { kind: "ameliore" };
  if (/^(?:menu|options|open the menu|show(?: me)? the menu)$/.test(n)) return { kind: "menu" };
  if (/^(?:evolve(?: yourself| now)?|you can evolve|ask for the evolution|i want you to evolve|make yourself evolve|start the evolution)$/.test(n)) return { kind: "evolution" };
  if (/^(?:what time is it|do you have the time|got the time)$/.test(n)) return { kind: "heure" };
  if (/^(?:reload|restart)(?: yourself)?$/.test(n)) return { kind: "recharge" };
  if (/^(?:new conversation|new topic|(?:let s )?change(?: the)? (?:subject|topic))$/.test(n)) return { kind: "nouvelle" };
  if (/^(?:what skills (?:can|could) i (?:get|obtain|unlock|earn)|what can i (?:get|unlock|earn))$/.test(n)) return { kind: "obtenables" };
  const how = /^(?:how (?:do i|can i|to) (?:get|obtain|unlock|earn)|what are the conditions (?:for|to get|to unlock)) (.+)$/.exec(n);
  // as in French, only a catalogue skill or « the skill … »: « how do I get a GitHub token » stays an ordinary request
  const wanted = how?.[1].replace(/^(?:the )?skill /, "");
  if (how && wanted && (wanted !== how[1] || findSkill(wanted))) return { kind: "obtenir", texte: wanted };
  return null;
}

/** A growth phrase handled by the app itself (no Claude), or null. */
export function matchGrowthCommand(command: string): GrowthCommand | null {
  let m = RETIENS.exec(command);
  if (m && /^\s*(?:please|memorize|remember)/i.test(command) && command.includes("?")) return null; // an English question is a request, not a memory
  if (m) return { kind: "retiens", texte: m[1].trim() };
  m = OUBLIE.exec(command);
  if (m && /^\s*(?:please|forget)/i.test(command) && command.includes("?")) return null;
  if (m) return { kind: "oublie", texte: m[1].trim() };
  m = AJOUTE.exec(command);
  if (m) {
    const site = /site|page/i.test(m[1] ?? "");
    const name = capitalize(m[2].trim());
    return site ? { kind: "ajouteSite", name } : { kind: "ajouteApp", name };
  }
  m = ADD_EN.exec(command);
  if (m) {
    const name = capitalize(m[2].trim());
    return /site|page/i.test(m[1] ?? "") ? { kind: "ajouteSite", name } : { kind: "ajouteApp", name };
  }
  const n = norm(command);
  const style = spokenStyle(n);
  if (style) return { kind: "style", style };
  if (asksWatching(n)) return { kind: "video" };
  const system = systemAsk(n);
  if (system) return { kind: "systeme", quoi: system };
  const english = matchEnglish(n);
  if (english) return english;
  const vecu = /^(?:qu est ce que tu as vecu|qu as tu vecu|raconte(?: moi)? ta (journee|semaine))(?: (aujourd hui|hier|cette semaine))?$/.exec(n);
  if (vecu) {
    const when = vecu[2] ?? (vecu[1] === "semaine" ? "cette semaine" : "aujourd hui");
    return { kind: "vecu", periode: when === "hier" ? "hier" : when === "cette semaine" ? "semaine" : "aujourdhui" };
  }
  if (/^(?:oublie|efface) (?:ca|cela|ceci)$/.test(n)) return { kind: "oublieCa" };
  if (/^(?:qu est ce que tu as appris|qu as tu appris|que sais tu|qu est ce que tu sais) (?:sur|de) (?:ce|mon|le) projet$/.test(n)) {
    return { kind: "projetSais" };
  }
  if (/^(?:qu est ce que tu sais|que sais tu|que sais-tu)(?: (?:sur|de) moi)?$/.test(n)) return { kind: "sais" };
  if (/^(?:ou en est|montre|montre moi|quelle est) ta croissance$/.test(n)) return { kind: "croissance" };
  if (/^(?:ameliore(?: toi)?(?: s il te plait)?|ameliore la prochaine(?: ligne)?)$/.test(n)) return { kind: "ameliore" };
  if (/^(?:menu|options|ouvre le menu|montre(?: moi)? le menu|affiche le menu)$/.test(n)) return { kind: "menu" };
  if (/^(?:evolue(?: toi| maintenant)?|tu peux evoluer|demande l evolution|je veux (?:que tu )?evolue[rs]?|fais moi evoluer|fais toi evoluer|lance l evolution)$/.test(n)) return { kind: "evolution" };
  if (/^(?:quelle heure est il|quelle heure il est|il est quelle heure|tu as l heure|t as l heure)$/.test(n)) return { kind: "heure" };
  if (/^(?:recharge|redemarre)(?: toi)?$/.test(n)) return { kind: "recharge" };
  if (/^(?:nouvelle conversation|nouveau sujet|(?:on )?change(?:ons)? de sujet)$/.test(n)) return { kind: "nouvelle" };
  if (/^(?:quelles? competences? (?:puis je|je peux|peux tu|pourrais je|pourrais tu) (?:obtenir|avoir|acquerir|debloquer)|qu est ce que (?:je peux|tu peux) (?:obtenir|debloquer))$/.test(n)) {
    return { kind: "obtenables" };
  }
  // « comment obtenir X » is a skill question only when X is a catalogue skill or « la compétence … »:
  // « comment obtenir un token GitHub » stays an ordinary request for Claude
  const how = /^(?:comment (?:obtenir|avoir|acquerir|debloquer|on obtient)|(?:quelles? sont les )?conditions? (?:pour|de|d)) (.+)$/.exec(n);
  if (how && (/^(?:(?:la|le|l) )?competence\b/.test(how[1]) || findSkill(how[1]))) return { kind: "obtenir", texte: how[1] };
  return null;
}

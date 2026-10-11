import type { BirthSkillId } from '../core/onboarding.js';

export type Demo = 'speed' | 'timer25' | 'timer50' | 'theme-aube' | 'theme-jour' | 'theme-crepuscule'
  | 'theme-nuit' | 'sliders' | 'name' | 'retry' | 'caption';
export type Frame = 'dial' | 'horizon' | 'capsule' | 'badge' | 'hex' | 'diamond';

export interface FinEntry {
  effet: string; description: string; demo: Demo; frame: Frame; moment: string;
  /** The effect is announced but nothing in the app uses it yet: labelled « à venir », never counted as unlocked (none today). */
  avenir?: true;
}

/** Typed French table for the final sequence. Kanji and names come from BIRTH_SKILLS. */
export const FIN_ENTRIES: Record<BirthSkillId, FinEntry> = {
  'eveil-eclair': { effet: 'Animations vives', description: "Les annonces de fin de tâche se jouent 25 % plus vite : moins d'attente entre deux demandes.", demo: 'speed', frame: 'dial', moment: 'DURÉE · MOINS DE 90 S' },
  'eveil-mesure': { effet: 'Rythme posé', description: 'Le délai avant « continuer ? » est allongé de 25 % : tu as le temps de relire avant de répondre.', demo: 'timer25', frame: 'dial', moment: 'DURÉE · 90 S À 4 MIN' },
  'eveil-patient': { effet: 'Longue patience', description: 'Le délai avant « continuer ? » est allongé de 50 % et le Sage attend un peu plus avant de te couper la parole.', demo: 'timer50', frame: 'dial', moment: 'DURÉE · PLUS DE 4 MIN' },
  aube: { effet: 'Thème Aube débloqué', description: 'Une palette douce, rose et or, pour les premières heures. Le Sage te salue au premier réveil du jour.', demo: 'theme-aube', frame: 'horizon', moment: 'MOMENT · MATIN' },
  'plein-jour': { effet: 'Thème Plein jour débloqué', description: 'Un contraste plus fort et un turquoise vif, lisibles en pleine lumière.', demo: 'theme-jour', frame: 'horizon', moment: 'MOMENT · APRÈS-MIDI' },
  crepuscule: { effet: 'Thème Crépuscule débloqué', description: 'Des violets et des orangés chauds pour la fin de journée, avec des lueurs adoucies.', demo: 'theme-crepuscule', frame: 'horizon', moment: 'MOMENT · SOIR' },
  nuit: { effet: 'Thème Nuit débloqué', description: "Un fond noir profond, des lueurs réduites qui reposent les yeux. Il s'active tout seul après 21 h.", demo: 'theme-nuit', frame: 'horizon', moment: 'MOMENT · NUIT' },
  'voix-choisie': { effet: 'Réglages de voix', description: 'Une entrée « Voix » apparaît dans le menu : la vitesse et l\'intonation du Sage se règlent d\'un clic ou à la voix, et s\'appliquent tout de suite.', demo: 'sliders', frame: 'capsule', moment: 'VOIX · MODÈLE POSÉ' },
  'nom-recu': { effet: 'Il te nomme', description: 'Quand le Sage se met à t\'écouter, il te répond par ton nom (« Je t\'écoute, … »), et le dit en japonais si tu as écrit sa prononciation. Seulement si tu l\'as autorisé, au plus une fois toutes les 5 minutes.', demo: 'name', frame: 'badge', moment: 'NOM · DONNÉ' },
  perseverance: { effet: 'Une tentative de plus', description: 'Après un échec, le Sage essaie une quatrième fois au lieu de trois avant d\'abandonner.', demo: 'retry', frame: 'hex', moment: 'RAFRAÎCHISSEMENTS · 2 OU PLUS' },
  contemplation: { effet: 'Sous-titres posés', description: 'Les sous-titres restent 30 % plus longtemps à l\'écran, pour mieux les lire.', demo: 'caption', frame: 'badge', moment: 'INTRO · VUE EN ENTIER' },
};

export const FIN_LABELS = {
  reussiteKanji: ['成功', 'しました'], reussite: 'RÉUSSITE', reussiteMicro: 'CONFIGURATION TERMINÉE',
  termineKanji: ['了'], termine: 'TERMINÉ',
  effetTag: 'EFFET DÉBLOQUÉ', effetTagAvenir: 'EFFET À VENIR', grandSage: 'Grand Sage', grandSageKanji: '大賢者',
  initKanji: '大賢者 初期化中', init: 'INITIALISATION DU GRAND SAGE',
  demoName: 'Je t\'écoute, Naflase.',
  demoLabels: {
    speed: 'ANNONCE · −25 %', timer25: '« CONTINUER ? » · +25 %', timer50: '« CONTINUER ? » · +50 %',
    'theme-aube': 'THÈME · AUBE', 'theme-jour': 'THÈME · PLEIN JOUR', 'theme-crepuscule': 'THÈME · CRÉPUSCULE',
    'theme-nuit': 'THÈME · NUIT', sliders: 'VITESSE · INTONATION', name: 'SOUS-TITRE',
    retry: 'TENTATIVES · 3 → 4', caption: 'SOUS-TITRE · +30 %',
  } as Record<Demo, string>,
  summary: {
    reussite: 'Configuration réussie', acquise: 'Compétence acquise : ', effet: 'Effet débloqué : ', effetAvenir: 'Effet à venir : ',
    grandSage: 'Le Grand Sage s\'éveille', init: 'Initialisation du Grand Sage', termine: 'Terminé',
  },
};

export const countLabel = (n: number): string => `${n} COMPÉTENCE${n > 1 ? 'S' : ''}`;
export const effectsLabel = (n: number): string => `${n} EFFET${n > 1 ? 'S' : ''} DÉBLOQUÉ${n > 1 ? 'S' : ''}`;

/** Skills whose effect really works now (the others are « à venir » and not counted). */
export const realEffects = (ids: readonly BirthSkillId[]): number => ids.filter((id) => !FIN_ENTRIES[id].avenir).length;
/** The final cards show at most this many skills; the count still includes every earned one (spec §5). */
export const MAX_CARDS = 5;

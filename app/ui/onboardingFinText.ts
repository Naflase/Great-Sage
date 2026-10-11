import { plural, t, type MessageKey } from '../core/i18n.js';
import type { BirthSkillId } from '../core/onboarding.js';
import { live } from './i18nDom.js';

export type Demo = 'speed' | 'timer25' | 'timer50' | 'theme-aube' | 'theme-jour' | 'theme-crepuscule'
  | 'theme-nuit' | 'sliders' | 'name' | 'retry' | 'caption';
export type Frame = 'dial' | 'horizon' | 'capsule' | 'badge' | 'hex' | 'diamond';

export interface FinEntry {
  effet: string; description: string; demo: Demo; frame: Frame; moment: string;
  /** The effect is announced but nothing in the app uses it yet: labelled (coming soon), never counted as unlocked (none today). */
  avenir?: true;
}

const ENTRY_SPECS: Record<BirthSkillId, { demo: Demo; frame: Frame; avenir?: true }> = {
  'eveil-eclair': { demo: 'speed', frame: 'dial' },
  'eveil-mesure': { demo: 'timer25', frame: 'dial' },
  'eveil-patient': { demo: 'timer50', frame: 'dial' },
  aube: { demo: 'theme-aube', frame: 'horizon' },
  'plein-jour': { demo: 'theme-jour', frame: 'horizon' },
  crepuscule: { demo: 'theme-crepuscule', frame: 'horizon' },
  nuit: { demo: 'theme-nuit', frame: 'horizon' },
  'voix-choisie': { demo: 'sliders', frame: 'capsule' },
  'nom-recu': { demo: 'name', frame: 'badge' },
  perseverance: { demo: 'retry', frame: 'hex' },
  contemplation: { demo: 'caption', frame: 'badge' },
};

const camel = (id: string): string => id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

/** Table for the final sequence: texts (effet, description, moment) follow the active language. Kanji and names come from BIRTH_SKILLS. */
export const FIN_ENTRIES = Object.fromEntries(Object.entries(ENTRY_SPECS).map(([id, spec]) => [id, live({
  effet: () => t(`ui.fin.${camel(id)}.effect` as MessageKey),
  description: () => t(`ui.fin.${camel(id)}.description` as MessageKey),
  moment: () => t(`ui.fin.${camel(id)}.moment` as MessageKey),
  demo: spec.demo, frame: spec.frame, ...(spec.avenir ? { avenir: true as const } : {}),
})])) as Record<BirthSkillId, FinEntry>;

const message = (key: MessageKey) => () => t(key);
const withName = (key: MessageKey, upper = false) => () => t(key, { name: upper ? t('app.name').toUpperCase() : t('app.name') });

export const FIN_LABELS = live({
  reussiteKanji: ['成功', 'しました'], reussite: message('ui.fin.success'), reussiteMicro: message('ui.fin.successMicro'),
  termineKanji: ['了'], termine: message('ui.fin.done'),
  effetTag: message('ui.fin.effectTag'), effetTagAvenir: message('ui.fin.effectTagFuture'),
  grandSage: () => t('app.name'), grandSageKanji: '大賢者',
  initKanji: '大賢者 初期化中', init: withName('ui.fin.init', true),
  demoName: message('ui.fin.demoName'),
  demoLabels: {
    speed: message('ui.fin.demo.speed'), timer25: message('ui.fin.demo.timer25'), timer50: message('ui.fin.demo.timer50'),
    'theme-aube': message('ui.fin.demo.dawn'), 'theme-jour': message('ui.fin.demo.day'), 'theme-crepuscule': message('ui.fin.demo.dusk'),
    'theme-nuit': message('ui.fin.demo.night'), sliders: message('ui.fin.demo.sliders'), name: message('ui.fin.demo.name'),
    retry: message('ui.fin.demo.retry'), caption: message('ui.fin.demo.caption'),
  },
  summary: {
    reussite: message('ui.fin.summary.success'), acquise: message('ui.fin.summary.acquired'), effet: message('ui.fin.summary.effect'),
    effetAvenir: message('ui.fin.summary.effectFuture'), grandSage: withName('ui.fin.summary.awakens'),
    init: withName('ui.fin.summary.init'), termine: message('ui.fin.summary.done'),
  },
}) as unknown as {
  reussiteKanji: string[]; reussite: string; reussiteMicro: string; termineKanji: string[]; termine: string;
  effetTag: string; effetTagAvenir: string; grandSage: string; grandSageKanji: string; initKanji: string; init: string; demoName: string;
  demoLabels: Record<Demo, string>;
  summary: { reussite: string; acquise: string; effet: string; effetAvenir: string; grandSage: string; init: string; termine: string };
};

export const countLabel = (n: number): string => plural(n, { one: t('ui.fin.skillsOne'), other: t('ui.fin.skillsOther') });
export const effectsLabel = (n: number): string => plural(n, { one: t('ui.fin.effectsOne'), other: t('ui.fin.effectsOther') });

/** Skills whose effect really works now (the others are (coming soon) and not counted). */
export const realEffects = (ids: readonly BirthSkillId[]): number => ids.filter((id) => !FIN_ENTRIES[id].avenir).length;
/** The final cards show at most this many skills; the count still includes every earned one (spec §5). */
export const MAX_CARDS = 5;

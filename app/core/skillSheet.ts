import { t } from "./i18n.js";
import { BASE_BONUSES, type Bonuses } from "./bonuses.js";
import { type Effet, type SkillDef, type ThemeId, effectToCome, obtentionText } from "./catalogue.js";
import type { GrowthData } from "./growth.js";
import { measure } from "./obtention.js";
import { BIRTH_SKILLS, type BirthSkillId } from "./onboarding.js";
import { HERALD_MS } from "./ranks.js";
import { localizedSkillEffect } from "./skillText.js";

/**
 * The fiche of an owned skill in the Croissance panel (spec 2026-10-12 « Croissance » fusion E): what it really gives, how it is obtained,
 * its progress. Everything comes from the catalogue, bonuses.ts and the counters; a title says « Sans bonus », never an invented effect.
 */

/** A small animated proof of a measurable bonus, drawn by the panel; every number comes from the catalogue or bonuses.ts. */
export type SkillDemo =
  /** two bars: without and with the bonus (annonce in seconds, factors, counts) */
  | { kind: "barres"; mesure: BarMeasure; base: number; avec: number }
  /** attempts of a task, one more circle */
  | { kind: "tentatives"; base: number; avec: number }
  /** retries after a network cut */
  | { kind: "reseau"; base: number; avec: number }
  /** the colour theme it unlocks */
  | { kind: "theme"; theme: ThemeId }
  /** the Sage answers with your name */
  | { kind: "nom" };

export type BarMeasure = "annonce" | "continuer" | "sousTitres" | "faits" | "lecons" | "etapes" | "conversation" | "points" | "variantes";

export interface SkillSheet {
  /** catalogue number (№); none for emergent, portal and language skills */
  n: number | null;
  /** what it gives, localized and prefixed; null for a title (« Sans bonus ») */
  effet: string | null;
  /** what a title stands for, when it says something */
  designe: string | null;
  /** the effect is announced but not active yet */
  aVenir: boolean;
  obtention: string;
  /** counter / threshold (or sources owned / needed) of the way it was obtained */
  progression: { count: number; target: number } | null;
  demo: SkillDemo | null;
}

/** The first measurable parameter of a bonus decides its demo. */
const DEMO_ORDER: Array<keyof Bonuses> = ["annonce", "continuer", "sousTitres", "faits", "lecons", "tentatives", "reprisesReseau", "etapes",
  "conversation", "points", "variantes"];

function demoOf(e: Effet): SkillDemo | null {
  if (e.type === "theme" && e.theme) return { kind: "theme", theme: e.theme };
  if (e.capacite === "nom-dit") return { kind: "nom" };
  const b = e.bonus;
  if (!b) return null;
  for (const k of DEMO_ORDER) {
    const v = b[k];
    if (v === undefined) continue;
    const base = BASE_BONUSES[k];
    if (k === "tentatives") return { kind: "tentatives", base, avec: v };
    if (k === "reprisesReseau") return { kind: "reseau", base, avec: v };
    // the herald of a skill announcement, in seconds (ranks.ts HERALD_MS × the factor)
    if (k === "annonce") return { kind: "barres", mesure: k, base: HERALD_MS / 1000, avec: +((HERALD_MS / 1000) * v).toFixed(2) };
    return { kind: "barres", mesure: k, base, avec: v };
  }
  return null;
}

const sentence = (text: string): string => (/[.!?…]$/.test(text) ? text : `${text}.`);

function effectLine(e: Effet, texte: string): string | null {
  switch (e.type) {
    case "titre": return null;
    case "bonus": return t("ui.growth.sheet.bonus", { text: sentence(texte) });
    case "aptitude": return t("ui.growth.sheet.aptitude", { text: sentence(e.deja ? t("ui.growth.sheet.already", { text: texte }) : texte) });
    case "activation":
    case "theme": return t("ui.growth.sheet.unlocks", { text: sentence(texte) });
  }
}

function progressOf(s: SkillDef, d: GrowthData, has: Set<string>): SkillSheet["progression"] {
  const o = s.obtention;
  if (o.type === "usage" || o.type === "resistance" || o.type === "evolution") return { count: measure(d, o.mesure), target: o.seuil };
  if (o.type === "fusion") return { count: o.sources.filter((id) => has.has(id)).length, target: o.sources.length };
  return null;
}

function obtentionOf(s: SkillDef): string {
  if (s.obtention.type !== "naissance") return obtentionText(s.obtention);
  const birth = s.id.slice("naissance-".length) as BirthSkillId;
  const detail = Object.hasOwn(BIRTH_SKILLS, birth) ? BIRTH_SKILLS[birth].parametre : "";
  return detail ? t("ui.growth.sheet.birth", { base: obtentionText(s.obtention), detail }) : obtentionText(s.obtention);
}

/** The fiche of a catalogue skill the Sage owns. */
export function catalogueSheet(s: SkillDef, d: GrowthData, has: Set<string>): SkillSheet {
  const texte = localizedSkillEffect(s.id, s.effet.texte);
  const aVenir = effectToCome(s.effet);
  return {
    n: s.n,
    effet: effectLine(s.effet, texte),
    designe: s.effet.type === "titre" && texte ? texte : null,
    aVenir,
    obtention: obtentionOf(s),
    progression: progressOf(s, d, has),
    demo: aVenir ? null : demoOf(s.effet),
  };
}

/** The fiche of a skill that is not in the catalogue (emergent, portal, language): its own effect text, no number, no demo. */
export function ownSheet(kind: "emergent" | "other", effet: string, obtention: string): SkillSheet {
  return {
    n: null,
    effet: effet ? t(kind === "emergent" ? "ui.growth.sheet.emergent" : "ui.growth.sheet.effect", { text: sentence(effet) }) : null,
    designe: null, aVenir: false, obtention, progression: null, demo: null,
  };
}

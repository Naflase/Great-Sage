// Palette Sage du panneau d'apprentissage, en variables CSS (dérivée de PALETTES.sage).
import { PALETTES } from "../ui/scene/themes.js";

const sage = PALETTES.sage;

export const SAGE_CSS_VARS: Readonly<Record<string, string>> = {
  "--sage-cyan": sage.rings[0],
  "--sage-vert": sage.frame,
  "--sage-bleu": sage.rings[1],
  "--sage-orange": sage.edit,
  "--sage-fond": "#02101a",
  "--sage-texte": "#e8fffb",
};

/** Palette « Néant » (the intro theme, chosen for the learn panel): constant deep night blue, turquoise, violet for success, amber for « to review ». */
export const NEANT_CSS_VARS: Readonly<Record<string, string>> = {
  "--neant-fond-haut": "#060d1f",
  "--neant-fond-bas": "#0a1633",
  "--neant-turquoise": "#7ff0e4",
  "--neant-vert": "#7df09a",
  "--neant-violet": "#9d8cff",
  "--neant-ambre": "#ffb45f",
  "--neant-bleu": "#6aa8ff",
  "--neant-gris": "#8a9bb0",
  "--neant-texte": "#e6fbf9",
};

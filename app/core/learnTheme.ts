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

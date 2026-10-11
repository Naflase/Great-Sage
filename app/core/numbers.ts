import { formatNumber } from "./i18n.js";

/** Number formatting in the active language (« 12 500 » in French, « 12,500 » in English): delegates to i18n. */
export const fmt = (n: number): string => formatNumber(n);

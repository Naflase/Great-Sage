/** French number formatting (« 12 500 »): the narrow and non-breaking spaces become plain ones. */
export const fmt = (n: number) => n.toLocaleString("fr-FR").replace(/[  ]/g, " ");

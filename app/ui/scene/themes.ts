import type { Theme } from "./geometry.js";

export interface Palette {
  /** Translucent veil over the desktop, then coloured clouds [colour, x, y, radius] (fractions of the screen). */
  veil: string;
  clouds: Array<[string, number, number, number]>;
  rays: string[];
  /** Great Sage: gyroscope rings; Raphael: band colours (gold, lavender). */
  rings: string[];
  /** Great Sage: hexagon; Raphael: diamond. */
  frame: string;
  deep: string;
  tiles: string[];
  core: [string, string, string, string];
  node: string;
  edit: string;
  denied: string;
  label: string;
  labelStroke: string;
  wave: string;
  feather: string;
}

/** A failed announcement: the same structures, all in red (the failure stays red after the evolution too). */
export const FAILURE_TINT: Partial<Palette> = {
  veil: "rgba(14, 3, 5, 0.86)",
  clouds: [["rgba(200, 30, 50, 0.45)", 0.45, 0.5, 0.4], ["rgba(120, 10, 30, 0.45)", 0.3, 0.7, 0.3]],
  rays: ["#ffffff", "#ff8a95", "#ff5a6e"],
  rings: ["#ff5a6e", "#ff8a95"],
  frame: "#ff5a6e",
  deep: "#4a0d14",
  tiles: ["#ff5a6e", "#ff8a95"],
  core: ["#ffffff", "#ffe0e3", "rgba(255, 90, 110, 0.75)", "rgba(255, 40, 60, 0)"],
  node: "#ffd6da",
  wave: "#ffb3ba",
  feather: "#ff8a95",
};

export const paletteOf = (theme: Theme, failure = false): Palette =>
  failure ? { ...PALETTES[theme], ...FAILURE_TINT } : PALETTES[theme];

export const PALETTES: Record<Theme, Palette> = {
  sage: {
    veil: "rgba(2, 8, 14, 0.82)",
    clouds: [["rgba(50, 200, 110, 0.55)", 0.3, 0.6, 0.36], ["rgba(40, 110, 255, 0.45)", 0.56, 0.38, 0.32], ["rgba(40, 220, 210, 0.4)", 0.44, 0.48, 0.28]],
    rays: ["#ffffff", "#ffffff", "#6ff5e8", "#6aa8ff", "#6dffa0"],
    rings: ["#6ff5e8", "#6aa8ff"],
    frame: "#6dffa0",
    deep: "#0c4a4a",
    tiles: ["#6ff5e8", "#6aa8ff", "#6dffa0"],
    core: ["#ffffff", "#e8fffb", "rgba(111, 245, 232, 0.75)", "rgba(63, 216, 138, 0)"],
    node: "#eafffb",
    edit: "#ffb45f",
    denied: "#ff5a6e",
    label: "#ffffff",
    labelStroke: "#02101a",
    wave: "#9fd8ff",
    feather: "#b8ffd9",
  },
  raphael: {
    veil: "rgba(8, 4, 1, 0.84)",
    clouds: [["rgba(150, 90, 15, 0.55)", 0.4, 0.5, 0.42], ["rgba(90, 50, 8, 0.5)", 0.25, 0.7, 0.3]],
    rays: ["#fff1c4", "#ffc94a", "#ffd98a"],
    rings: ["#ffc94a", "#c9b2ff"],
    frame: "#ffc94a",
    deep: "#6b3a0c",
    tiles: ["#ffc94a"],
    core: ["#ffffff", "#fff4c9", "rgba(255, 181, 46, 0.8)", "rgba(184, 106, 8, 0)"],
    node: "#fff1c4",
    edit: "#ff8a3d",
    denied: "#ff5a6e",
    label: "#fff1c4",
    labelStroke: "#1a0c02",
    wave: "#fff2c4",
    feather: "#c9b2ff",
  },
};

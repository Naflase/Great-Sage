import type { Theme } from "./scene/geometry.js";
import type { ThemeSetting } from "../core/themes.js";

const C = 60;
const TAU = Math.PI * 2;
const f = (n: number) => n.toFixed(2);
const pt = (a: number, r: number, sy = 1) => `${f(C + Math.cos(a) * r)},${f(C + Math.sin(a) * r * sy)}`;
const poly = (n: number, r: number, rot = 0, sy = 1) => Array.from({ length: n }, (_, k) => pt(rot + (k * TAU) / n, r, sy)).join(" ");

/**
 * Each moving part is its own layer (a div holding a static SVG) turned or scaled by CSS transforms only:
 * the glow filters are painted once and the compositor moves the layers, so the orb costs nothing at rest.
 */
const svg = (body: string) => `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
const layer = (cls: string, body: string, style = "") => `<div class="layer ${cls}"${style ? ` style="${style}"` : ""}>${svg(body)}</div>`;

const defs = (shadow: string, core: string) => `<defs>
  <filter id="mini-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.8" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="mini-shadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="0" stdDeviation="2.2" flood-color="${shadow}" flood-opacity=".85"/></filter>
  <radialGradient id="mini-core">${core}</radialGradient></defs>`;

const ripples = (color: string) =>
  [layer("ripple", `<circle cx="60" cy="60" r="48" fill="none" stroke="${color}" stroke-width="2"/>`),
    layer("ripple late", `<circle cx="60" cy="60" r="48" fill="none" stroke="${color}" stroke-width="2"/>`)].join("");

function sage(night = false): string {
  const colors = night ? ["#6f7c8a", "#8d99a8", "#434e5d"] : ["#6ff5e8", "#6aa8ff", "#6dffa0"];
  const tilesColors = night ? ["#aeb7c2", "#838f9f", "#596575"] : ["#9ff7ee", "#8fbcff", "#8dffb4"];
  const frame = night ? "#596575" : "#6dffa0";
  const ripple = night ? "#6f7c8a" : "#5ff5e6";
  const core = night
    ? '<stop offset="0" stop-color="#f0f2f5"/><stop offset=".4" stop-color="#c5ccd5"/><stop offset=".7" stop-color="#687586" stop-opacity=".7"/><stop offset="1" stop-color="#252c35" stop-opacity="0"/>'
    : '<stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="#e8fffb"/><stop offset=".7" stop-color="#5ff5e6" stop-opacity=".6"/><stop offset="1" stop-color="#3fd88a" stop-opacity="0"/>';
  const rays = Array.from({ length: 16 }, (_, i) => {
    const a = (i * Math.PI) / 8 + 0.1, r = i % 2 ? 40 : 52;
    return `<line x1="${f(C + Math.cos(a) * 14)}" y1="${f(C + Math.sin(a) * 14)}" x2="${f(C + Math.cos(a) * r)}" y2="${f(C + Math.sin(a) * r)}" stroke="${["#ffffff", ...colors][i % 4]}" stroke-width=".9" opacity=".7"/>`;
  }).join("");
  const tiles = Array.from({ length: 7 }, (_, i) => {
    const a = (i * TAU) / 7, x = C + Math.cos(a) * 44, y = C + Math.sin(a) * 44 * 0.55;
    const fill = i % 3 ? tilesColors[i % 3] : "none";
    return `<rect x="${f(x - 4)}" y="${f(y - 2.5)}" width="8" height="5" fill="${fill}" stroke="${colors[i % 3]}" stroke-width=".8" opacity=".9" transform="rotate(${i * 13 - 20} ${f(x)} ${f(y)})"/>`;
  }).join("");
  // a gyroscope ring: tilted wrapper, inner layer flattened and raised by a CSS scaleY
  const ring = (r: number, rot: number, w: number, dur: number, min: number, color: string) =>
    `<div class="layer" style="transform: rotate(${rot}deg)">${layer("gyro", `
      <circle cx="${C - 1.2}" cy="${C}" r="${r}" fill="none" stroke="#ff4d6d" stroke-opacity=".45" stroke-width="${w}"/>
      <circle cx="${C + 1.2}" cy="${C}" r="${r}" fill="none" stroke="#4dd8ff" stroke-opacity=".45" stroke-width="${w}"/>
      <circle cx="${C}" cy="${C}" r="${r}" fill="none" stroke="${color}" stroke-width="${w}" filter="url(#mini-glow)"/>`,
    `--g: ${dur}s; --m: ${min}`)}</div>`;
  return `<div class="orb sage">
    <svg class="layer" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${defs(night ? "#10141a" : "#021018", core)}
      <polygon points="${poly(6, 30, Math.PI / 6, 1.2)}" fill="none" stroke="${frame}" stroke-width="3" opacity=".75" transform="rotate(-15 60 60)" filter="url(#mini-shadow)"/></svg>
    ${ripples(ripple)}
    ${layer("spin", `<g filter="url(#mini-shadow)">${rays}</g>`, "--t: 24s")}
    ${layer("spin rev", `<g filter="url(#mini-shadow)">${tiles}</g>`, "--t: 18s")}
    ${ring(34, -20, 4.5, 7, 0.35, colors[0]!)}${ring(28, 40, 2.6, 9, 0.29, colors[1]!)}
    ${layer("breathe", `<circle cx="60" cy="60" r="26" fill="url(#mini-core)"/><circle cx="60" cy="60" r="8" fill="${night ? "#e4e8ed" : "#fff"}" filter="url(#mini-glow)"/>`)}
  </div>`;
}

function raphael(): string {
  const rays = Array.from({ length: 24 }, (_, i) => {
    const a = (i * Math.PI) / 12 + 0.05, l = i % 3 ? 42 : 56;
    return `<line x1="${f(C + Math.cos(a) * 18)}" y1="${f(C + Math.sin(a) * 18)}" x2="${f(C + Math.cos(a) * l)}" y2="${f(C + Math.sin(a) * l)}" stroke="#ffd98a" stroke-width="${i % 3 ? 0.7 : 1.3}" opacity=".7"/>`;
  }).join("");
  const dots = Array.from({ length: 36 }, (_, i) => {
    const a = (i * Math.PI) / 18, x = C + Math.cos(a) * 47, y = C + Math.sin(a) * 47;
    return `<rect x="${f(x - 1.6)}" y="${f(y - 0.8)}" width="${i % 4 ? 3.2 : 5}" height="1.6" fill="#ffc94a" opacity=".85" transform="rotate(${i * 10 + 90} ${f(x)} ${f(y)})"/>`;
  }).join("");
  return `<div class="orb raphael">
    <svg class="layer" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${defs("#1a0c02",
      '<stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="#fff2c4"/><stop offset=".75" stop-color="#ffb52e" stop-opacity=".6"/><stop offset="1" stop-color="#b86a08" stop-opacity="0"/>')}
      <circle cx="60" cy="60" r="56" fill="#1f1004" opacity=".6"/>
      <polygon points="${poly(4, 40, -Math.PI / 2)}" fill="none" stroke="#7a4a12" stroke-width="5"/>
      <polygon points="${poly(4, 40, -Math.PI / 2)}" fill="none" stroke="#ffc94a" stroke-width="1.4" filter="url(#mini-shadow)"/></svg>
    ${ripples("#ffd98a")}
    ${layer("spin", `<g filter="url(#mini-shadow)">${rays}</g>`, "--t: 30s")}
    ${layer("spin rev", `<g filter="url(#mini-shadow)">${dots}</g>`, "--t: 40s")}
    ${layer("breathe", `<circle cx="60" cy="60" r="24" fill="url(#mini-core)"/>
      <polygon points="${poly(12, 17, Math.PI / 12)}" fill="none" stroke="#fff6d6" stroke-width="3.2" filter="url(#mini-glow)"/>`)}
  </div>`;
}

/** Floating orb (form A), original design: our own static markup, no user data inside. */
export function miniMarkup(theme: Theme, skin: ThemeSetting = "defaut"): string {
  return theme === "raphael" ? raphael() : sage(skin === "nuit");
}

import type { Theme } from "./scene/geometry.js";

const C = 60;
const TAU = Math.PI * 2;
const pt = (a: number, r: number, sy = 1) => `${(C + Math.cos(a) * r).toFixed(2)},${(C + Math.sin(a) * r * sy).toFixed(2)}`;
const poly = (n: number, r: number, rot = 0, sy = 1) => Array.from({ length: n }, (_, k) => pt(rot + (k * TAU) / n, r, sy)).join(" ");

const filters = (id: string, shadow: string) => `<defs>
  <filter id="g-${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.8" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="o-${id}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="0" stdDeviation="2.2" flood-color="${shadow}" flood-opacity=".85"/></filter>`;

const ripples = (color: string) =>
  `<circle class="ripple" cx="60" cy="60" r="48" fill="none" stroke="${color}" stroke-width="2"/><circle class="ripple late" cx="60" cy="60" r="48" fill="none" stroke="${color}" stroke-width="2"/>`;

function sage(still: boolean): string {
  const colors = ["#6ff5e8", "#6aa8ff", "#6dffa0"];
  const rays = Array.from({ length: 16 }, (_, i) => {
    const a = (i * Math.PI) / 8 + 0.1, r = i % 2 ? 40 : 52;
    return `<line x1="${(C + Math.cos(a) * 14).toFixed(2)}" y1="${(C + Math.sin(a) * 14).toFixed(2)}" x2="${(C + Math.cos(a) * r).toFixed(2)}" y2="${(C + Math.sin(a) * r).toFixed(2)}" stroke="${["#ffffff", ...colors][i % 4]}" stroke-width=".9" opacity=".7"/>`;
  }).join("");
  const tiles = Array.from({ length: 7 }, (_, i) => {
    const a = (i * TAU) / 7, x = C + Math.cos(a) * 44, y = C + Math.sin(a) * 44 * 0.55;
    const fill = i % 3 ? ["#9ff7ee", "#8fbcff", "#8dffb4"][i % 3] : "none";
    return `<rect x="${(x - 4).toFixed(2)}" y="${(y - 2.5).toFixed(2)}" width="8" height="5" fill="${fill}" stroke="${colors[i % 3]}" stroke-width=".8" opacity=".9" transform="rotate(${i * 13 - 20} ${x.toFixed(2)} ${y.toFixed(2)})"/>`;
  }).join("");
  const ring = (rx: number, rot: number, w: number, dur: number, vals: string, color: string) => {
    const anim = still ? "" : `<animate attributeName="ry" values="${vals}" dur="${dur}s" repeatCount="indefinite"/>`;
    const e = (dx: number, stroke: string, extra: string) => `<ellipse cx="${C + dx}" cy="${C}" rx="${rx}" ry="${rx}" fill="none" stroke="${stroke}" stroke-width="${w}" ${extra}>${anim}</ellipse>`;
    return `<g transform="rotate(${rot} ${C} ${C})">${e(-1.2, "#ff4d6d", 'stroke-opacity=".45"')}${e(1.2, "#4dd8ff", 'stroke-opacity=".45"')}${e(0, color, 'style="filter:url(#g-mini)"')}</g>`;
  };
  return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${filters("mini", "#021018")}
    <radialGradient id="c-mini"><stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="#e8fffb"/><stop offset=".7" stop-color="#5ff5e6" stop-opacity=".6"/><stop offset="1" stop-color="#3fd88a" stop-opacity="0"/></radialGradient></defs>
    <circle cx="60" cy="60" r="56" fill="#041a1f" opacity=".55"/>
    <g style="filter:url(#o-mini)">${ripples("#5ff5e6")}
      <g class="spin" style="--t:24s">${rays}</g><g class="spin rev" style="--t:18s">${tiles}</g>
      <polygon points="${poly(6, 30, Math.PI / 6, 1.2)}" fill="none" stroke="#6dffa0" stroke-width="3" opacity=".75" transform="rotate(-15 60 60)"/>
      ${ring(34, -20, 4.5, 7, "34;12;34", "#5ff5e6")}${ring(28, 40, 2.6, 9, "28;8;28", "#6aa8ff")}
      <g class="breathe"><circle cx="60" cy="60" r="26" fill="url(#c-mini)"/><circle cx="60" cy="60" r="8" fill="#fff" style="filter:url(#g-mini)"/></g>
    </g></svg>`;
}

function raphael(): string {
  const rays = Array.from({ length: 24 }, (_, i) => {
    const a = (i * Math.PI) / 12 + 0.05, l = i % 3 ? 42 : 56;
    return `<line x1="${(C + Math.cos(a) * 18).toFixed(2)}" y1="${(C + Math.sin(a) * 18).toFixed(2)}" x2="${(C + Math.cos(a) * l).toFixed(2)}" y2="${(C + Math.sin(a) * l).toFixed(2)}" stroke="#ffd98a" stroke-width="${i % 3 ? 0.7 : 1.3}" opacity=".7"/>`;
  }).join("");
  const dots = Array.from({ length: 36 }, (_, i) => {
    const a = (i * Math.PI) / 18, x = C + Math.cos(a) * 47, y = C + Math.sin(a) * 47;
    return `<rect x="${(x - 1.6).toFixed(2)}" y="${(y - 0.8).toFixed(2)}" width="${i % 4 ? 3.2 : 5}" height="1.6" fill="#ffc94a" opacity=".85" transform="rotate(${i * 10 + 90} ${x.toFixed(2)} ${y.toFixed(2)})"/>`;
  }).join("");
  return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${filters("mini", "#1a0c02")}
    <radialGradient id="c-mini"><stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="#fff2c4"/><stop offset=".75" stop-color="#ffb52e" stop-opacity=".6"/><stop offset="1" stop-color="#b86a08" stop-opacity="0"/></radialGradient></defs>
    <circle cx="60" cy="60" r="56" fill="#1f1004" opacity=".6"/>
    <g style="filter:url(#o-mini)">${ripples("#ffd98a")}
      <g class="spin" style="--t:30s">${rays}</g><g class="spin rev" style="--t:40s">${dots}</g>
      <polygon points="${poly(4, 40, -Math.PI / 2)}" fill="none" stroke="#7a4a12" stroke-width="5"/>
      <polygon points="${poly(4, 40, -Math.PI / 2)}" fill="none" stroke="#ffc94a" stroke-width="1.4"/>
      <g class="breathe"><circle cx="60" cy="60" r="24" fill="url(#c-mini)"/>
        <polygon points="${poly(12, 17, Math.PI / 12)}" fill="none" stroke="#fff6d6" stroke-width="3.2" style="filter:url(#g-mini)"/></g>
    </g></svg>`;
}

/** Floating orb (form A), original design: our own static markup, no user data inside. */
export function miniSvg(theme: Theme, still = false): string {
  return theme === "raphael" ? raphael() : sage(still);
}

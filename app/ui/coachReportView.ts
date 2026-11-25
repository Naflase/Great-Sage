import { reportViewOf, type ReportCurve, type ReportView } from "../core/coach/report.js";

const SVG = "http://www.w3.org/2000/svg";

const fill = (el: HTMLElement | null, rows: readonly string[]): void => {
  if (!el) return;
  el.replaceChildren(...rows.map((text) => {
    const d = document.createElement("div");
    d.textContent = text;
    return d;
  }));
};

/** The curve as one svg in a 100 x 100 box: x from the first to the last minute, y = 100 - pct, a dot at each tip. Numbers only. */
function curveSvg(c: ReportCurve): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  const first = c.points[0].minute;
  const span = c.points[c.points.length - 1].minute - first;
  const x = (minute: number): number => Math.round(((minute - first) / span) * 1000) / 10;
  const mid = document.createElementNS(SVG, "line");
  for (const [k, v] of Object.entries({ x1: "0", y1: "50", x2: "100", y2: "50", class: "mid" })) mid.setAttribute(k, v);
  const line = document.createElementNS(SVG, "polyline");
  line.setAttribute("points", c.points.map((p) => `${x(p.minute)},${100 - p.pct}`).join(" "));
  svg.append(mid, line);
  for (const tip of c.tips) {
    const at = c.points.find((p) => p.minute === tip.minute);
    if (!at) continue;
    const dot = document.createElementNS(SVG, "circle");
    dot.setAttribute("cx", String(x(at.minute)));
    dot.setAttribute("cy", String(100 - at.pct));
    // A near-zero radius with a thick screen-space stroke: a round dot although the box is stretched.
    dot.setAttribute("r", "0.01");
    svg.append(dot);
  }
  return svg;
}

/** Paints a report; text only, never HTML. null leaves nothing painted. */
export function showReport(root: HTMLElement, v: ReportView | null): void {
  const box = root.querySelector<HTMLElement>("#report");
  const curve = root.querySelector<HTMLElement>("#curve");
  const plot = root.querySelector<HTMLElement>("#plot");
  fill(root.querySelector<HTMLElement>("#rows"), v?.rows ?? []);
  fill(root.querySelector<HTMLElement>("#tips"), v?.curve?.tips.map((t) => t.row) ?? []);
  plot?.replaceChildren(...(v?.curve ? [curveSvg(v.curve)] : []));
  if (curve) curve.hidden = !v?.curve;
  if (box) box.hidden = v === null;
}

/** The page's one handler: each payload checked by reportViewOf, then painted; one it refuses leaves nothing painted. */
export const reportHandler = (root: HTMLElement) => (raw: unknown): void => showReport(root, reportViewOf(raw));

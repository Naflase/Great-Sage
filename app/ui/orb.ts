import type { OrbPlace } from "../core/outputMode.js";

/** Size of #mini (sage.css), the gap kept with the screen edges (the orb grows a little while listening), and the default corner. */
const ORB = 120;
const MARGIN = 16;
const CORNER = 28;
/** A press that moves less than this is a click. */
const THRESHOLD = 5;
const STEP = 16;
const SAVE_MS = 400;

interface Spot { left: number; top: number }
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), Math.max(min, max));
const round = (n: number) => Math.round(n * 1e4) / 1e4;

/** Pixels of the orb's top left corner: always fully inside a w × h window. */
export function spotOf(place: OrbPlace | null, w: number, h: number): Spot {
  const at = (f: number | undefined, size: number) =>
    clamp(f === undefined ? size - ORB - CORNER : MARGIN + f * (size - ORB - 2 * MARGIN), MARGIN, size - ORB - MARGIN);
  return { left: at(place?.x, w), top: at(place?.y, h) };
}

export function placeOf(s: Spot, w: number, h: number): OrbPlace {
  const at = (px: number, size: number) => round(clamp((px - MARGIN) / Math.max(1, size - ORB - 2 * MARGIN), 0, 1));
  return { x: at(s.left, w), y: at(s.top, h) };
}

export interface OrbDeps {
  movable(): boolean;
  /** A plain click (or Enter): the typed box. */
  open(): void;
  /** The press started or ended; `over`: the pointer is still on the orb. */
  held(on: boolean, over: boolean): void;
  save(place: OrbPlace | null): void;
}

/**
 * Click, drag and arrow keys of the orb. Its place is kept as fractions (--ox / --oy in pixels on the root for the CSS);
 * data-side / data-edge say which screen half it is in, so what is attached to it opens where there is room.
 */
export function mountOrb(orb: HTMLElement, root: HTMLElement, deps: OrbDeps): { place(p: OrbPlace | null): void; isHeld(): boolean; release(): void } {
  let place: OrbPlace | null = null;
  let press: { id: number; x: number; y: number; from: Spot } | null = null;
  let dragged = false;
  let saving: ReturnType<typeof setTimeout> | undefined;

  function draw(): void {
    const s = spotOf(place, window.innerWidth, window.innerHeight);
    root.style.setProperty("--ox", `${Math.round(s.left)}px`);
    root.style.setProperty("--oy", `${Math.round(s.top)}px`);
    root.dataset.side = s.left + ORB / 2 >= window.innerWidth / 2 ? "right" : "left";
    root.dataset.edge = s.top + ORB / 2 >= window.innerHeight / 2 ? "bottom" : "top";
    root.dataset.moving = "on"; // follows the pointer at once; only the menu glides (sage.css)
  }
  const moveTo = (s: Spot) => {
    place = placeOf(s, window.innerWidth, window.innerHeight);
    draw();
  };

  /** Every way a press can end: released, cancelled, capture lost, window left. The mouse is given back here. */
  function release(over = false): void {
    if (!press) return;
    const { id } = press;
    press = null;
    try { orb.releasePointerCapture?.(id); } catch { /* already lost */ }
    delete root.dataset.dragging;
    if (dragged) deps.save(place);
    deps.held(false, over);
  }

  orb.addEventListener("pointerdown", (ev) => {
    dragged = false;
    if (ev.button !== 0 || ev.ctrlKey || !deps.movable()) return;
    press = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, from: spotOf(place, window.innerWidth, window.innerHeight) };
    try { orb.setPointerCapture?.(ev.pointerId); } catch { /* the pointer is already gone: the next move releases */ }
    deps.held(true, true);
  });
  orb.addEventListener("pointermove", (ev) => {
    if (!press || ev.pointerId !== press.id) return;
    if (ev.buttons === 0) return release(); // the button went up where this window could not see it
    const dx = ev.clientX - press.x, dy = ev.clientY - press.y;
    if (!dragged && Math.hypot(dx, dy) < THRESHOLD) return;
    dragged = true;
    root.dataset.dragging = "on";
    moveTo({ left: press.from.left + dx, top: press.from.top + dy });
  });
  orb.addEventListener("pointerup", (ev) => {
    if (ev.pointerId !== press?.id) return;
    const r = orb.getBoundingClientRect();
    release(ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom);
  });
  orb.addEventListener("pointercancel", () => release());
  orb.addEventListener("lostpointercapture", () => release());
  orb.addEventListener("click", () => {
    if (dragged) { dragged = false; return; } // the click that ends a drag
    deps.open();
  });
  orb.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); deps.open(); return; }
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[ev.key];
    if ((!d && ev.key !== "Home") || press || !deps.movable()) return;
    ev.preventDefault();
    if (d) {
      const s = spotOf(place, window.innerWidth, window.innerHeight);
      const step = ev.shiftKey ? STEP * 4 : STEP;
      moveTo({ left: s.left + d[0] * step, top: s.top + d[1] * step });
    } else {
      place = null;
      draw();
    }
    clearTimeout(saving); // one save for a held key
    saving = setTimeout(() => deps.save(place), SAVE_MS);
  });
  window.addEventListener("resize", draw);
  draw();

  return {
    place(p) { release(); clearTimeout(saving); place = p; draw(); },
    isHeld: () => press !== null,
    release: () => release(),
  };
}

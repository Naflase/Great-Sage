import type { View } from "../core/types.js";
import { reduced } from "./motion.js";

type Menu = NonNullable<View["menu"]>;

/** Up to this many options fit on one ring without touching. */
const RING = 8;
const SIDE_ROWS = [29, 50, 71];

/**
 * Where each option goes (centre of its card, in % of the menu). A few options stand on a ring; more would overlap there,
 * so they go clockwise round the orb: a row above, three on each side, a row below. `cols` widens the menu (sage.css).
 */
export function menuSpots(n: number): { cols: number; spots: Array<{ left: number; top: number }> } {
  if (n <= RING) {
    const spots = Array.from({ length: n }, (_, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      return { left: 50 + Math.cos(a) * 35, top: 50 + Math.sin(a) * 40 };
    });
    return { cols: 5, spots };
  }
  const above = Math.ceil((n - 2 * SIDE_ROWS.length) / 2);
  const below = n - 2 * SIDE_ROWS.length - above;
  const cols = Math.max(5, above);
  const row = (count: number, edge: number, inward: number) => Array.from({ length: count }, (_, i) => {
    const left = 50 + ((i - (count - 1) / 2) * 95) / cols;
    return { left, top: edge + inward * Math.abs((left - 50) / 50) ** 2 * 5 }; // a slight arch, as on the ring
  });
  const gap = 50 / cols;
  const side = (right: boolean) => SIDE_ROWS.map((top) => { const x = top === 50 ? gap - 7 / cols : gap; return { left: right ? 100 - x : x, top }; });
  return { cols, spots: [...row(above, 5, 1), ...side(true), ...row(below, 95, -1).reverse(), ...side(false).reverse()] };
}

/** The closing animation (sage.css [data-closing]). */
export const FOLD_MS = 320;
let folding: ReturnType<typeof setTimeout> | undefined;

function clear(root: HTMLElement): void {
  root.querySelectorAll(".node").forEach((n) => n.remove());
  delete root.dataset.closing;
  root.inert = false;
}

/** The ring menu (« Grand Sage, menu »): one node per option around the orb; text only, never HTML. */
export function showMenu(doc: Document, menu: Menu | null): void {
  const root = doc.getElementById("ring-menu");
  if (!root) return;
  const page = menu?.page ?? "";
  const items = menu?.items ?? [];
  const signature = `${page}|${items.map((i) => i.key).join(",")}`;
  if (root.dataset.signature !== signature) { // a new page: the nodes are rebuilt and appear again
    root.dataset.signature = signature;
    clearTimeout(folding);
    if (!menu && root.dataset.page && !reduced()) { // closed: the cards fold back into the seal, dead to the mouse and the keyboard
      root.dataset.page = "";
      root.dataset.closing = "on";
      root.inert = true;
      folding = setTimeout(() => { clear(root); }, FOLD_MS);
      return;
    }
    clear(root);
    if (!menu) { root.dataset.page = ""; return; }
    const { cols, spots } = menuSpots(items.length);
    root.style.setProperty("--cols", String(cols));
    // a thread of light from the seal to each card (a fixed picture: numbers only)
    const wide = 1.78 * (cols / 5); // the menu's shape: lengths along a thread are then true
    const rays = root.querySelector(".rays")!;
    rays.setAttribute("viewBox", `0 0 ${(100 * wide).toFixed(1)} 100`);
    rays.innerHTML = spots.map(({ left, top }, i) => {
      const at = (f: number) => `${((50 + (left - 50) * f) * wide).toFixed(2)} ${(50 + (top - 50) * f).toFixed(2)}`;
      // from the seal's outer circle (64 % of the height, sage.css) whatever the direction
      const edge = 31.4 / Math.hypot((left - 50) * wide, top - 50);
      const d = `pathLength="1" d="M${at(edge)}L${at(1)}"`;
      return `<g style="--i:${i}"><path class="thread" ${d}/><path class="spark" ${d}/></g>`;
    }).join("");
    items.forEach((item, i) => {
      const node = doc.createElement("button");
      node.type = "button";
      node.className = "node";
      node.dataset.key = item.key;
      node.style.left = `${spots[i].left.toFixed(2)}%`;
      node.style.top = `${spots[i].top.toFixed(2)}%`;
      node.style.setProperty("--i", String(i));
      for (const cls of ["k", "fr", "v"]) node.appendChild(doc.createElement("span")).className = cls;
      const thread = rays.children[i]; // the pointed card calls more light from the seal
      for (const [on, off] of [["mouseenter", "mouseleave"], ["focus", "blur"]]) {
        node.addEventListener(on, () => thread.classList.add("lit"));
        node.addEventListener(off, () => thread.classList.remove("lit"));
      }
      root.appendChild(node);
    });
  }
  root.dataset.page = page;
  items.forEach((item) => {
    const node = root.querySelector(`.node[data-key="${item.key}"]`);
    if (!node) return;
    node.classList.toggle("sel", item.sel === true);
    node.classList.toggle("on", item.on === true); // a switch: its own look, not the highlight of a choice
    node.classList.toggle("off", item.on === false);
    node.querySelector(".k")!.textContent = item.k;
    node.querySelector(".fr")!.textContent = item.fr;
    node.querySelector(".v")!.textContent = item.v ?? "";
  });
}

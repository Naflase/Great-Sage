import type { View } from "../core/types.js";

type Menu = NonNullable<View["menu"]>;

/** The ring menu (« Grand Sage, menu »): one node per option around the orb; text only, never HTML. */
export function showMenu(doc: Document, menu: Menu | null): void {
  const root = doc.getElementById("ring-menu");
  if (!root) return;
  const page = menu?.page ?? "";
  const items = menu?.items ?? [];
  const signature = `${page}|${items.map((i) => i.key).join(",")}`;
  if (root.dataset.signature !== signature) { // a new page: the nodes are rebuilt and appear again
    root.dataset.signature = signature;
    root.querySelectorAll(".node").forEach((n) => n.remove());
    items.forEach((item, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / items.length;
      const node = doc.createElement("button");
      node.type = "button";
      node.className = "node";
      node.dataset.key = item.key;
      node.style.left = `${(50 + Math.cos(a) * 30).toFixed(2)}%`;
      node.style.top = `${(50 + Math.sin(a) * 34).toFixed(2)}%`;
      node.style.setProperty("--i", String(i));
      for (const cls of ["k", "fr", "v"]) node.appendChild(doc.createElement("span")).className = cls;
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

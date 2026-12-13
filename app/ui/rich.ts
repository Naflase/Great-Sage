import { type Piece, richPieces } from "../core/richText.js";

const drawn = new WeakMap<Element, string>();

/** Writes an answer with its bold, italic and code. Every word goes in as text, never as HTML. `raw`: exactly as it is. */
export function setRich(el: Element, text: string, raw = false): void {
  const key = `${raw}${text}`;
  if (drawn.get(el) === key) return; // kept as is: a refresh must not drop the user's selection
  drawn.set(el, key);
  el.replaceChildren(...(raw ? [{ text }] : richPieces(text)).map((p: Piece) => {
    if (!p.style) return el.ownerDocument.createTextNode(p.text);
    const node = el.ownerDocument.createElement(p.style);
    node.textContent = p.text;
    return node;
  }));
}

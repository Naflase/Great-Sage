// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Note } from "../../core/notes.js";
import { setLanguage } from "../../core/i18n.js";
import { showNotes } from "../notes.js";

const note = (o: Partial<Note> & { id: string }): Note => ({ jp: "日", fr: "texte", important: false, at: 0, ...o });
const act = () => ({ close: vi.fn(), answer: vi.fn() });
const buttons = () => [...document.querySelectorAll("#notes button")].map((b) => b.textContent);

describe("showNotes", () => {
  beforeEach(() => { document.body.innerHTML = '<div id="notes"></div>'; });

  it("renders notes as text only", () => {
    showNotes(document, [note({ id: "a", fr: "<img src=x onerror=1>", jp: "<b>x</b>" })], act());
    expect(document.querySelector("#notes img")).toBeNull();
    expect(document.querySelector("#notes b")).toBeNull();
    expect(document.querySelector("#notes .fr")!.textContent).toBe("<img src=x onerror=1>");
    expect(document.querySelector("#notes .jp")!.textContent).toBe("<b>x</b>");
  });

  it("a confirmation note offers yes and no, and yes to all only when allowed", () => {
    const a = act();
    const n = (allowAll: boolean) => note({ id: "c1", important: true, confirm: { kind: "action", allowAll } });
    showNotes(document, [n(false)], a);
    expect(buttons()).toEqual(["Oui", "Non"]);
    showNotes(document, [n(true)], a);
    expect(buttons()).toEqual(["Oui", "Non", "Oui pour tout"]);
    (document.querySelector("#notes button") as HTMLElement).click();
    expect(a.answer).toHaveBeenCalledWith("c1", true, false);
    (document.querySelectorAll("#notes button")[2] as HTMLElement).click();
    expect(a.answer).toHaveBeenCalledWith("c1", true, true);
  });

  it("an important note can be closed; an ordinary one has no button", () => {
    const a = act();
    showNotes(document, [note({ id: "i", important: true }), note({ id: "o" })], a);
    expect(document.querySelectorAll("#notes button")).toHaveLength(1);
    (document.querySelector("#notes button") as HTMLElement).click();
    expect(a.close).toHaveBeenCalledWith("i");
  });

  it("re-rendering the same notes keeps the nodes (no flash)", () => {
    showNotes(document, [note({ id: "a" }), note({ id: "b" })], act());
    const first = document.querySelector('[data-id="a"]');
    showNotes(document, [note({ id: "a", fr: "autre" }), note({ id: "b" }), note({ id: "c" })], act());
    expect(document.querySelector('[data-id="a"]')).toBe(first);
    expect(first!.querySelector(".fr")!.textContent).toBe("autre");
    showNotes(document, [note({ id: "b" })], act());
    expect(document.querySelector('[data-id="a"]')).toBeNull();
    expect(document.querySelectorAll("#notes li")).toHaveLength(1);
  });

  it("keyboard focus survives a refresh", () => {
    const n = note({ id: "i", important: true });
    showNotes(document, [n], act());
    const b = document.querySelector("#notes button") as HTMLElement;
    b.focus();
    showNotes(document, [n, note({ id: "x" })], act());
    expect(document.querySelector("#notes button")).toBe(b);
    expect(document.activeElement).toBe(b);
  });

  it("button labels follow the language on refresh", () => {
    const n = note({ id: "i", important: true });
    showNotes(document, [n], act());
    expect(buttons()).toEqual(["Fermer"]);
    setLanguage("en");
    try {
      showNotes(document, [n], act());
      expect(buttons()).toEqual(["Close"]);
    } finally { setLanguage("fr"); }
  });
});

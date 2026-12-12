/** The question the main process asks before it writes an agent's configuration (electron/agentConfirm.ts). */
export interface AgentConfirmQuestion { id: string; agent: string; title: string; message: string; detail: string; ok: string; cancel: string }

export interface AgentConfirmDeps {
  /** The dialog is on screen: without this, the main process refuses the question. */
  shown(id: string): void;
  answer(id: string, accepted: boolean): void;
  /** Opened or closed: the overlay takes the mouse, or gives it back to the apps underneath. */
  changed(): void;
}

/**
 * The confirmation dialog of the overlay. Only a click on its own button accepts: Cancel has the focus, Escape and a
 * second question refuse. While it is open the keyboard stays in it. Every text is written as plain text.
 */
export function mountAgentConfirm(doc: Document, d: AgentConfirmDeps): { isOpen(): boolean; open(q: AgentConfirmQuestion): void; close(id: string): void } {
  const $ = (id: string) => doc.getElementById(id)!;
  const box = $("agent-confirm");
  const detail = $("agent-confirm-detail");
  const cancel = $("agent-confirm-cancel");
  const ok = $("agent-confirm-ok");
  const stops = [detail, cancel, ok]; // page order; the detail is one of them, so the keyboard can scroll it
  let current: string | null = null;
  let before: HTMLElement | null = null;

  const hide = (): void => {
    current = null;
    box.hidden = true;
    before?.focus();
    before = null;
    d.changed();
  };
  const answer = (accepted: boolean): void => {
    if (current === null) return;
    const id = current;
    hide();
    d.answer(id, accepted);
  };
  cancel.addEventListener("click", () => answer(false));
  ok.addEventListener("click", (ev) => {
    if (ev.detail > 1) return; // the end of a double-click on the menu, not an answer to a question nobody has read
    answer(true);
  });
  // On the document, first: the focus may be nowhere (a click on the veil), and nothing behind the dialog gets the key.
  doc.addEventListener("keydown", (ev) => {
    if (current === null || (ev.key !== "Escape" && ev.key !== "Tab")) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.key === "Escape") return answer(false);
    const at = stops.indexOf(doc.activeElement as HTMLElement);
    const next = at < 0 ? stops.indexOf(cancel) : at + (ev.shiftKey ? -1 : 1);
    stops[(next + stops.length) % stops.length].focus();
  }, true);
  doc.addEventListener("focusin", (ev) => {
    if (current !== null && !box.contains(ev.target as Node)) cancel.focus();
  });

  return {
    isOpen: () => current !== null,
    open(q) {
      if (current !== null) d.answer(current, false); // never two questions: the first one is refused
      else before = doc.activeElement instanceof HTMLElement && doc.activeElement !== doc.body ? doc.activeElement : null;
      current = q.id;
      for (const part of ["agent", "title", "message", "detail", "ok", "cancel"] as const) $(`agent-confirm-${part}`).textContent = q[part];
      box.hidden = false;
      detail.scrollTop = 0;
      cancel.focus({ preventScroll: true }); // on a small screen the card stays at its top: the question is read first
      d.changed();
      d.shown(q.id);
    },
    close(id) { if (id === current) hide(); },
  };
}

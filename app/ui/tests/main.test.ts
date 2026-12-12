// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { View } from "../../core/types.js";
import { bodyMarkup } from "./htmlBody.js";

const HTML = readFileSync(join(import.meta.dirname, "../index.html"), "utf8");
const base: View = { phase: "veille", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null,
  warning: null, voiceOnline: true, micOnline: true, celebration: null, growth: null };
const calls: Array<[string, unknown[]]> = [];
let acceptTyped = true;
let pushView: (v: View) => void = () => {};
let closeFromMain: () => void = () => {};
let playFromMain: (p: { id: string; url: string | null; ms: number; more?: boolean }) => void = () => {};
let playNextFromMain: (p: { id: string; url: string | null; ms: number; more: boolean }) => void = () => {};
let cutFromMain: () => void = () => {};
let askFromMain: (q: { id: string; agent: string; title: string; message: string; detail: string; ok: string; cancel: string }) => void = () => {};
let closeAskFromMain: (id: string) => void = () => {};
let coachFromMain: (p: { id: string; url: string; ms: number }) => void = () => {};

describe("screen bridge (review fixes)", () => {
  it("applies the language carried by the main-process view", () => {
    pushView({ ...base, lang: "en" });
    expect(document.documentElement.lang).toBe("en");
    expect(document.title).toBe("Great Sage");
    pushView({ ...base, lang: "fr" });
    expect(document.documentElement.lang).toBe("fr");
  });
  let pushNotes: (n: unknown[]) => void = () => {};
  beforeAll(async () => {
    document.body.innerHTML = bodyMarkup(HTML);
    (window as any).sage = {
      onView: (cb: (v: View) => void) => { pushView = cb; },
      onPlay: (cb: (p: { id: string; url: string | null; ms: number }) => void) => { playFromMain = cb; },
      onPlayNext: (cb: typeof playNextFromMain) => { playNextFromMain = cb; },
      onCut: (cb: () => void) => { cutFromMain = cb; },
      onCoachPlay: (cb: (p: { id: string; url: string; ms: number }) => void) => { coachFromMain = cb; },
      coachEnded: (...a: unknown[]) => calls.push(["coachEnded", a]),
      onNotes: (cb: (n: unknown[]) => void) => { pushNotes = cb; },
      closeNote: (...a: unknown[]) => calls.push(["closeNote", a]),
      speechEnded: (...a: unknown[]) => calls.push(["speechEnded", a]),
      click: (...a: unknown[]) => calls.push(["click", a]),
      setInteractive: (...a: unknown[]) => calls.push(["setInteractive", a]),
      typed: async (...a: unknown[]) => { calls.push(["typed", a]); return acceptTyped; },
      typing: (...a: unknown[]) => calls.push(["typing", a]),
      onCloseTyped: (cb: () => void) => { closeFromMain = cb; },
      menuPick: (...a: unknown[]) => calls.push(["menuPick", a]),
      onAgentConfirm: (cb: typeof askFromMain) => { askFromMain = cb; },
      onAgentConfirmClose: (cb: (id: string) => void) => { closeAskFromMain = cb; },
      agentConfirmShown: (...a: unknown[]) => calls.push(["agentConfirmShown", a]),
      agentConfirmResult: (...a: unknown[]) => calls.push(["agentConfirmResult", a]),
    };
    await import("../main.js");
  });

  it("a cut from the main process stops the phrase at once and never reports it as heard", () => {
    vi.useFakeTimers();
    try {
      const before = calls.length;
      playFromMain({ id: "s1", url: null, ms: 1000 });
      expect(document.getElementById("sage")!.dataset.speaking).toBe("on");
      cutFromMain();
      expect(document.getElementById("sage")!.dataset.speaking).toBe("off");
      vi.advanceTimersByTime(2000);
      expect(calls.slice(before).filter(([n]) => n === "speechEnded")).toEqual([]); // the orchestrator ends it itself
    } finally {
      vi.useRealTimers();
    }
  });

  describe("a long phrase in parts", () => {
    const audio = () => document.getElementById("voice") as HTMLAudioElement;
    const speaking = () => document.getElementById("sage")!.dataset.speaking;
    const ended = (from: number) => calls.slice(from).filter(([n]) => n === "speechEnded");
    const end = () => audio().dispatchEvent(new Event("ended"));
    const url = (n: number) => `file:///tmp/p${n}.wav`;

    it("plays the parts one after the other and ends once, after the last", () => {
      vi.spyOn(audio(), "play").mockResolvedValue();
      const before = calls.length;
      playFromMain({ id: "p", url: url(1), ms: 1000, more: true });
      playNextFromMain({ id: "p", url: url(2), ms: 1000, more: true });
      expect(audio().src).toBe(url(1)); // the part being played is not replaced
      end();
      expect(audio().src).toBe(url(2));
      end(); // the next one is late: the phrase is not over
      expect([speaking(), ended(before)]).toEqual(["on", []]);
      playNextFromMain({ id: "p", url: url(3), ms: 1000, more: false });
      expect(audio().src).toBe(url(3));
      end();
      expect([speaking(), ended(before)]).toEqual(["off", [["speechEnded", ["p"]]]]);
    });

    it("ends when the rest could not be made, whether the last part is still playing or not", () => {
      vi.spyOn(audio(), "play").mockResolvedValue();
      const before = calls.length;
      playFromMain({ id: "q", url: url(1), ms: 1000, more: true });
      playNextFromMain({ id: "q", url: null, ms: 0, more: false });
      expect(ended(before)).toEqual([]);
      end();
      playFromMain({ id: "r", url: url(1), ms: 1000, more: true });
      end();
      playNextFromMain({ id: "r", url: null, ms: 0, more: false });
      expect(ended(before)).toEqual([["speechEnded", ["q"]], ["speechEnded", ["r"]]]);
    });

    it("a sound that fails twice (event and refused play) is passed once: the next one is not skipped", async () => {
      vi.useFakeTimers();
      try {
        vi.spyOn(audio(), "play").mockRejectedValueOnce(new Error("format")).mockResolvedValue();
        playFromMain({ id: "v", url: url(1), ms: 100, more: true });
        playNextFromMain({ id: "v", url: url(2), ms: 100, more: true });
        playNextFromMain({ id: "v", url: url(3), ms: 100, more: false });
        audio().dispatchEvent(new Event("error"));
        await vi.advanceTimersByTimeAsync(500);
        expect(audio().src).toBe(url(2));
        cutFromMain();
      } finally {
        vi.useRealTimers();
      }
    });

    it("drops the parts of a phrase that was cut or replaced", () => {
      vi.spyOn(audio(), "play").mockResolvedValue();
      playFromMain({ id: "s", url: url(1), ms: 1000, more: true });
      playNextFromMain({ id: "s", url: url(2), ms: 1000, more: false });
      playFromMain({ id: "t", url: url(5), ms: 1000 });
      playNextFromMain({ id: "s", url: url(3), ms: 1000, more: false });
      const before = calls.length;
      end();
      expect([audio().src, ended(before)]).toEqual([url(5), [["speechEnded", ["t"]]]]);
      playFromMain({ id: "u", url: url(1), ms: 1000, more: true });
      end();
      cutFromMain();
      playNextFromMain({ id: "u", url: url(2), ms: 1000, more: false });
      expect([audio().src, speaking()]).toEqual([url(1), "off"]);
    });
  });

  describe("coach phrases on their own channel", () => {
    const coachAudio = () => document.getElementById("coach-voice") as HTMLAudioElement;
    const ended = (from: number) => calls.slice(from).filter(([n]) => n === "coachEnded");
    it("coach-play plays on #coach-voice and reports coachEnded on ended and on error", () => {
      const play = vi.spyOn(coachAudio(), "play").mockResolvedValue();
      const before = calls.length;
      coachFromMain({ id: "k1", url: "file:///tmp/k1.wav", ms: 1000 });
      expect(play).toHaveBeenCalledTimes(1);
      expect(coachAudio().src).toBe("file:///tmp/k1.wav");
      coachAudio().dispatchEvent(new Event("ended"));
      expect(ended(before)).toEqual([["coachEnded", ["k1"]]]);
      coachFromMain({ id: "k2", url: "file:///tmp/k2.wav", ms: 1000 });
      coachAudio().dispatchEvent(new Event("error"));
      expect(ended(before)).toEqual([["coachEnded", ["k1"]], ["coachEnded", ["k2"]]]);
      play.mockRestore();
    });
    it("a Sage play in progress still reports its own speechEnded", () => {
      vi.useFakeTimers();
      const play = vi.spyOn(coachAudio(), "play").mockResolvedValue();
      try {
        const before = calls.length;
        playFromMain({ id: "s9", url: null, ms: 1000 });
        coachFromMain({ id: "k3", url: "file:///tmp/k3.wav", ms: 500 });
        coachAudio().dispatchEvent(new Event("ended"));
        expect(document.getElementById("sage")!.dataset.speaking).toBe("on");
        vi.advanceTimersByTime(1000);
        expect(calls.slice(before).filter(([n]) => n === "speechEnded" || n === "coachEnded"))
          .toEqual([["coachEnded", ["k3"]], ["speechEnded", ["s9"]]]);
        expect(document.getElementById("sage")!.dataset.speaking).toBe("off");
      } finally {
        play.mockRestore();
        vi.useRealTimers();
      }
    });
  });

  it("written notes: a close button sends the note id, a confirmation note answers through click", () => {
    pushNotes([{ id: "n1", jp: "x", fr: "y", important: true, at: 0 }, { id: "c1", jp: "x", fr: "q", important: true, at: 0, confirm: { kind: "action", allowAll: false } }]);
    const b = document.querySelectorAll("#notes button");
    (b[0] as HTMLElement).click();
    (b[1] as HTMLElement).click();
    expect(calls).toContainEqual(["closeNote", ["n1"]]);
    expect(calls).toContainEqual(["click", ["c1", true, false]]);
    pushNotes([]);
  });

  it("only the confirmation box takes the mouse, and the click names the confirmation", () => {
    pushView({ ...base, phase: "confirmation", mode: "execution",
      confirm: { id: "c7", kind: "action", detail: "Edit a.ts", reason: "modification de fichier" } });
    expect(calls.filter(([n]) => n === "setInteractive")).toEqual([]); // the rest of the screen stays click-through
    const box = document.getElementById("confirm")!;
    box.dispatchEvent(new Event("mouseenter"));
    expect(calls.at(-1)).toEqual(["setInteractive", [true]]);
    document.getElementById("yes")!.click();
    expect(calls.at(-1)).toEqual(["click", ["c7", true, false]]);
    document.getElementById("all")!.click();
    expect(calls.at(-1)).toEqual(["click", ["c7", true, true]]);
    box.dispatchEvent(new Event("mouseleave"));
    expect(calls.at(-1)).toEqual(["setInteractive", [false]]);
  });

  it("gives the mouse back when the confirmation disappears", () => {
    document.getElementById("confirm")!.dispatchEvent(new Event("mouseenter"));
    pushView({ ...base, phase: "travail", mode: "execution" });
    expect(calls.at(-1)).toEqual(["setInteractive", [false]]);
  });

  it("« Passer » takes the mouse while pointed, and gives it back when it hides under the cursor or the window blurs", () => {
    pushView({ ...base, phase: "annonce", celebration: { kind: "evolution", step: "ok" } as never });
    const skip = document.getElementById("evo-skip")!;
    skip.dispatchEvent(new Event("mouseover", { bubbles: true }));
    expect(calls.at(-1)).toEqual(["setInteractive", [true]]);
    pushView({ ...base, phase: "annonce", celebration: { kind: "evolution", step: "emb" } as never }); // hidden, no mouseout ever comes
    expect(calls.at(-1)).toEqual(["setInteractive", [false]]);
    pushView({ ...base, phase: "annonce", celebration: { kind: "evolution", step: "ring" } as never });
    skip.dispatchEvent(new Event("mouseover", { bubbles: true }));
    expect(calls.at(-1)).toEqual(["setInteractive", [true]]);
    pushView({ ...base, phase: "annonce", celebration: { kind: "evolution", step: "veins" } as never }); // still shown: it keeps the mouse
    expect(calls.at(-1)).toEqual(["setInteractive", [true]]);
    window.dispatchEvent(new Event("blur"));
    expect(calls.at(-1)).toEqual(["setInteractive", [false]]);
  });

  it("the ring menu: an option clicked is sent, and the ring takes the mouse only while pointed", () => {
    pushView({ ...base, phase: "menu", menu: { page: "main", items: [{ key: "croissance", k: "成長", fr: "Croissance", v: "64 %" },
      { key: "memoire", k: "記憶", fr: "Mémoire" }] } });
    const node = document.querySelector('#ring-menu .node[data-key="memoire"]') as HTMLElement;
    node.dispatchEvent(new Event("mouseover", { bubbles: true }));
    expect(calls.at(-1)).toEqual(["setInteractive", [true]]);
    node.click();
    expect(calls.at(-1)).toEqual(["menuPick", ["memoire"]]);
  });
  it("opens a focused text box from the orb, sends on Enter and clears it", async () => {
    pushView(base);
    document.getElementById("mini")!.click();
    const input = document.getElementById("typed-input") as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(document.getElementById("typed-box")!.hidden).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(calls.at(-1)).toEqual(["typing", [true]]);
    input.value = "analyse ce projet";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(calls.at(-1)).toEqual(["typed", ["analyse ce projet"]]);
    await Promise.resolve();
    expect(calls.at(-1)).toEqual(["typing", [false]]);
    expect(input.value).toBe("");
    expect(document.getElementById("typed-box")!.hidden).toBe(true);
  });
  it("keeps a rejected request and shows a French hint, then clears an accepted stop", async () => {
    pushView({ ...base, phase: "travail", mode: "execution" });
    document.getElementById("mini")!.click();
    const input = document.getElementById("typed-input") as HTMLInputElement;
    acceptTyped = false;
    input.value = "analyse <b>ce projet</b>";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await Promise.resolve();
    expect(input.value).toBe("analyse <b>ce projet</b>");
    expect(document.getElementById("typed-box")!.hidden).toBe(false);
    expect(document.getElementById("typed-hint")!.textContent).toContain("Le Sage travaille");
    expect(document.getElementById("typed-hint")!.querySelector("b")).toBeNull();
    acceptTyped = true;
    input.value = "stop";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await Promise.resolve();
    expect(input.value).toBe("");
    expect(document.getElementById("typed-box")!.hidden).toBe(true);
    pushView(base);
  });

  it("closes on Esc, an outside click or loss of window focus", () => {
    for (const close of [
      () => document.getElementById("typed-input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
      () => document.body.click(),
      () => window.dispatchEvent(new Event("blur")),
      () => closeFromMain(),
    ]) {
      document.getElementById("mini")!.click();
      close();
      expect(document.getElementById("typed-box")!.hidden).toBe(true);
      expect(calls.at(-1)).toEqual(["typing", [false]]);
    }
  });
  it("ignores orb clicks during confirmation and closes an existing draft", () => {
    document.getElementById("mini")!.click();
    pushView({ ...base, phase: "confirmation", confirm: { id: "typed-c", kind: "action", detail: "Edit a.ts", reason: "modification" } });
    document.getElementById("mini")!.click();
    expect(document.getElementById("typed-box")!.hidden).toBe(true);
    expect((document.getElementById("typed-input") as HTMLInputElement).disabled).toBe(true);
    pushView(base);
  });
  it("takes the mouse only over the orb or the open box, retaining hover across view updates", () => {
    const orb = document.getElementById("mini")!;
    const box = document.getElementById("typed-box")!;
    orb.dispatchEvent(new Event("mouseenter"));
    expect(calls.at(-1)).toEqual(["setInteractive", [true]]);
    pushView(base);
    expect(calls.at(-1)).toEqual(["setInteractive", [true]]);
    orb.click();
    orb.dispatchEvent(new Event("mouseleave"));
    expect(calls.at(-1)).toEqual(["setInteractive", [false]]);
    box.dispatchEvent(new Event("mouseenter"));
    expect(calls.at(-1)).toEqual(["setInteractive", [true]]);
    box.dispatchEvent(new Event("mouseleave"));
    expect(calls.at(-1)).toEqual(["setInteractive", [false]]);
    document.body.dispatchEvent(new Event("mouseenter"));
    expect(calls.at(-1)).toEqual(["setInteractive", [false]]);
    window.dispatchEvent(new Event("blur"));
    box.dispatchEvent(new Event("mouseenter"));
    expect(calls.filter(([name]) => name === "setInteractive").at(-1)).toEqual(["setInteractive", [false]]);
    box.dispatchEvent(new Event("mouseleave"));
    orb.dispatchEvent(new Event("mouseenter"));
    orb.click();
    document.getElementById("typed-input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }));
    expect(box.hidden).toBe(false);
    window.dispatchEvent(new Event("blur"));
    orb.dispatchEvent(new Event("mouseleave"));
  });

  it("keeps an invisible orb click-through while the full scene replaces it", () => {
    const orb = document.getElementById("mini")!;
    pushView(base);
    orb.dispatchEvent(new Event("mouseenter"));
    pushView({ ...base, phase: "reflexion", mode: "analyse" });
    expect(calls.at(-1)).toEqual(["setInteractive", [false]]);
    orb.click();
    expect(document.getElementById("typed-box")!.hidden).toBe(true);
    pushView(base);
    orb.dispatchEvent(new Event("mouseleave"));
  });

  describe("growth panel close button", () => {
    const growthView = (extra: Partial<View> = {}): View => ({ ...base, phase: "annonce", celebration: { kind: "croissance" }, ...extra });
    const close = () => document.getElementById("growth-close") as HTMLButtonElement;
    const sets = () => calls.filter(([n]) => n === "setInteractive");
    it("is a labelled keyboard-reachable button inside the panel, in both languages", () => {
      expect(close().tagName).toBe("BUTTON");
      expect(close().closest("#growth")).not.toBeNull();
      expect(close().textContent).toBe("Fermer");
      expect(close().getAttribute("aria-label")).toBe("Fermer le panneau Croissance");
      pushView({ ...base, lang: "en" });
      expect(close().textContent).toBe("Close");
      expect(close().getAttribute("aria-label")).toBe("Close the Growth panel");
      pushView({ ...base, lang: "fr" });
    });
    it("takes the mouse only while pointed, and a click asks the Sage to close", () => {
      pushView(growthView());
      close().dispatchEvent(new Event("mouseenter"));
      expect(calls.at(-1)).toEqual(["setInteractive", [true]]);
      close().click();
      expect(calls.at(-1)).toEqual(["typed", ["close"]]);
      close().dispatchEvent(new Event("mouseleave"));
      expect(calls.filter(([n]) => n === "setInteractive").at(-1)).toEqual(["setInteractive", [false]]);
    });
    it("gives the mouse back when the panel disappears under the pointer", () => {
      pushView(growthView());
      close().dispatchEvent(new Event("mouseenter"));
      expect(sets().at(-1)).toEqual(["setInteractive", [true]]);
      pushView(base);
      expect(sets().at(-1)).toEqual(["setInteractive", [false]]);
      pushView(growthView());
      expect(sets().at(-1)).toEqual(["setInteractive", [false]]); // no stale hover on the next panel
      pushView(base);
    });
  });

  describe("agent confirmation dialog", () => {
    const box = () => document.getElementById("agent-confirm")!;
    const el = (id: string) => document.getElementById(`agent-confirm-${id}`)!;
    const ask = (id: string, over = {}) => askFromMain({ id, agent: "Claude Code", title: "Connecter Claude Code", message: "Le Sage va modifier /x.",
      detail: "+ /bin/x --agent claude-code", ok: "Appliquer", cancel: "Annuler", ...over });
    const key = (k: string, target: Element = document.activeElement!, shiftKey = false) => {
      const ev = new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true, cancelable: true });
      target.dispatchEvent(ev);
      return ev;
    };
    const mouse = (from = 0) => calls.slice(from).filter(([n]) => n === "setInteractive").map(([, a]) => a[0]);
    const results = (from: number) => calls.slice(from).filter(([n]) => n === "agentConfirmResult").map(([, a]) => a);
    afterEach(() => { if (!box().hidden) el("cancel").click(); });

    it("shows the question as plain text, says it is shown, names the agent, takes the mouse", () => {
      pushView(base);
      const before = calls.length;
      const evil = '<img src=x onerror="alert(1)"><b>x</b>';
      ask("q1", { agent: evil, title: evil, message: evil, detail: evil, ok: evil, cancel: evil });
      expect(box().hidden).toBe(false);
      for (const id of ["agent", "title", "message", "detail", "ok", "cancel"]) {
        expect(el(id).textContent, id).toBe(evil);
        expect(el(id).children, id).toHaveLength(0);
      }
      expect(calls.slice(before)).toContainEqual(["agentConfirmShown", ["q1"]]);
      expect(calls.slice(before)).toContainEqual(["setInteractive", [true]]);
      expect(box().getAttribute("aria-describedby")).toBe("agent-confirm-message");
    });

    it("Cancel has the focus: a stray Enter never accepts", () => {
      ask("q2");
      expect(document.activeElement).toBe(el("cancel"));
    });

    it("each button answers once, for its own question; the mouse goes back to the apps", () => {
      const before = calls.length;
      ask("q3");
      el("ok").click();
      el("ok").click();
      expect(box().hidden).toBe(true);
      expect(mouse(before)).toEqual([true, false]);
      ask("q4");
      el("cancel").click();
      expect(results(before)).toEqual([["q3", true], ["q4", false]]);
    });

    it("the second click of a double-click on the menu does not accept", () => {
      const before = calls.length;
      ask("q5");
      el("ok").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
      expect(box().hidden).toBe(false);
      expect(results(before)).toEqual([]);
      el("ok").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      expect(results(before)).toEqual([["q5", true]]);
    });

    it("a second question refuses the first one and is answered alone", () => {
      const before = calls.length;
      ask("q6");
      ask("q7", { title: "Connecter Codex" });
      expect(results(before)).toEqual([["q6", false]]);
      expect(el("title").textContent).toBe("Connecter Codex");
      el("ok").click();
      expect(results(before)).toEqual([["q6", false], ["q7", true]]);
    });

    it("the main process closes its own question only, without an answer", () => {
      const before = calls.length;
      ask("q8");
      closeAskFromMain("q7");
      expect(box().hidden).toBe(false);
      closeAskFromMain("q8");
      expect(box().hidden).toBe(true);
      expect(results(before)).toEqual([]);
    });

    it("Escape refuses wherever the focus is, and reaches nothing behind the dialog", () => {
      for (const target of [() => el("ok"), () => document.body]) {
        const before = calls.length;
        let behind = 0;
        const spy = () => { behind++; };
        document.addEventListener("keydown", spy);
        ask("q9");
        expect(key("Escape", target()).defaultPrevented).toBe(true);
        document.removeEventListener("keydown", spy);
        expect(box().hidden).toBe(true);
        expect(results(before)).toEqual([["q9", false]]);
        expect(behind).toBe(0);
      }
    });

    it("Tab and Shift+Tab stay in the dialog, even after a click on the veil took the focus away", () => {
      ask("q10");
      const tab = (shift = false) => { key("Tab", document.activeElement ?? document.body, shift); return document.activeElement!.id; };
      expect([tab(), tab(), tab(), tab()]).toEqual(["agent-confirm-ok", "agent-confirm-detail", "agent-confirm-cancel", "agent-confirm-ok"]);
      expect([tab(true), tab(true), tab(true)]).toEqual(["agent-confirm-cancel", "agent-confirm-detail", "agent-confirm-ok"]);
      (document.activeElement as HTMLElement).blur();
      tab();
      expect(box().contains(document.activeElement)).toBe(true);
    });

    it("a script behind the dialog cannot take the focus; the previous focus comes back when it closes", () => {
      const orb = document.getElementById("mini")!;
      orb.focus();
      ask("q11");
      orb.focus();
      expect(document.activeElement).toBe(el("cancel"));
      ask("q12"); // a replacement keeps the first focus to restore
      el("cancel").click();
      expect(document.activeElement).toBe(orb);
      orb.focus(); // free again
      expect(document.activeElement).toBe(orb);
      orb.blur();
    });

    it("the mouse stays taken when the pointer leaves the ring node that opened the dialog", () => {
      const ring = document.getElementById("ring-menu")!;
      ring.insertAdjacentHTML("beforeend", '<button class="node" id="t-node"></button>');
      const node = document.getElementById("t-node")!;
      const before = calls.length;
      node.dispatchEvent(new Event("mouseover", { bubbles: true }));
      ask("q13");
      node.dispatchEvent(new Event("mouseout", { bubbles: true })); // the dialog now covers the node
      expect(mouse(before)).toEqual([true]);
      el("cancel").click();
      expect(mouse(before)).toEqual([true, false]);
      node.remove();
    });
  });
});

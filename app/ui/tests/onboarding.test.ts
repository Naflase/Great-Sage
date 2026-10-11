// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initialState, type OnboardingState } from "../onboardingState.js";
import { render, type OnboardingActions } from "../onboardingView.js";

const HTML = readFileSync(join(import.meta.dirname, "../onboarding.html"), "utf8");

function acts(): OnboardingActions & Record<string, ReturnType<typeof vi.fn>> {
  const names = ["introDone", "introSkip", "openFolder", "refresh", "voiceContinue", "voiceSkip", "nameInput", "readingInput", "toggleSay", "nameContinue", "nameSkip"];
  return Object.fromEntries(names.map((n) => [n, vi.fn()])) as never;
}
const st = (p: Partial<OnboardingState>): OnboardingState => ({ ...initialState(), ...p });
const buttons = () => [...document.querySelectorAll("button")].map((b) => b.textContent);
const esc = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

describe("onboarding view", () => {
  beforeEach(() => {
    document.body.innerHTML = HTML.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
  });

  it("intro: real orb, tag and skip actions", () => {
    const a = acts();
    render(document, st({}), a);
    expect(document.querySelector("#mini .orb.sage")).not.toBeNull();
    expect(document.querySelector(".kj")!.textContent).toBe("告");
    document.querySelector<HTMLElement>(".intro-actions .skip")!.click();
    expect(a.introSkip).toHaveBeenCalledTimes(1);
    expect(a.introDone).not.toHaveBeenCalled();
  });

  it("intro: Escape skips it", () => {
    const a = acts();
    render(document, st({}), a);
    esc();
    expect(a.introSkip).toHaveBeenCalledTimes(1);
  });

  it("voice, missing: two rows, hint, OUVRIR / RAFRAÎCHIR / PASSER, no CONTINUER", () => {
    render(document, st({ step: "voice", voice: { voicevox: true, rvc: false } }), acts());
    expect([...document.querySelectorAll(".row")].map((r) => r.textContent)).toEqual(["Moteur VOICEVOXTROUVÉ", "Modèle de voix (RVC)ABSENT"]);
    expect(document.querySelector(".hint")!.textContent).toBe("Dépose un fichier .pth (et son .index) dans : voices/rvc/, puis clique sur Rafraîchir.");
    expect(buttons()).toEqual(["OUVRIR LE DOSSIER", "RAFRAÎCHIR", "PASSER"]);
    expect(buttons()).not.toContain("CONTINUER");
    expect(document.querySelector(".bu.no")).not.toBeNull();
  });

  it("voice: RAFRAÎCHIR is highlighted once the folder was opened", () => {
    render(document, st({ step: "voice", voice: { voicevox: true, rvc: false }, folderOpened: true }), acts());
    const refresh = [...document.querySelectorAll("button")].find((b) => b.textContent === "RAFRAÎCHIR")!;
    expect(refresh.classList.contains("yes")).toBe(true);
    expect(document.querySelector(".say")!.textContent).toContain("Rafraîchir");
  });

  it("voice, found: CONTINUER replaces PASSER", () => {
    const a = acts();
    render(document, st({ step: "voice", voice: { voicevox: true, rvc: true } }), a);
    expect(buttons()).toContain("CONTINUER");
    expect(buttons()).not.toContain("PASSER");
    expect(document.querySelectorAll(".bu.ok")).toHaveLength(2);
    [...document.querySelectorAll("button")].find((b) => b.textContent === "CONTINUER")!.click();
    expect(a.voiceContinue).toHaveBeenCalled();
  });

  it("voice: buttons call actions and Escape passes", () => {
    const a = acts();
    render(document, st({ step: "voice", voice: { voicevox: false, rvc: false } }), a);
    [...document.querySelectorAll("button")].find((b) => b.textContent === "RAFRAÎCHIR")!.click();
    [...document.querySelectorAll("button")].find((b) => b.textContent === "OUVRIR LE DOSSIER")!.click();
    expect(a.refresh).toHaveBeenCalled();
    expect(a.openFolder).toHaveBeenCalled();
    esc();
    expect(a.voiceSkip).toHaveBeenCalledTimes(1);
  });

  it("name: real input, 40 max, labelled; Enter submits; Escape passes", () => {
    const a = acts();
    render(document, st({ step: "name", name: "Sage" }), a);
    const input = document.querySelector<HTMLInputElement>("input")!;
    expect(input.maxLength).toBe(40);
    expect(input.getAttribute("aria-label")).toBeTruthy();
    expect(document.querySelector("#dire")!.getAttribute("aria-label")).toBeTruthy();
    input.value = "Naflase";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(a.nameInput).toHaveBeenCalledWith("Naflase");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(a.nameContinue).toHaveBeenCalledTimes(1);
    esc();
    expect(a.nameSkip).toHaveBeenCalledTimes(1);
  });

  it("name: optional reading field, katakana label and hint, 24 max, Enter submits", () => {
    const a = acts();
    render(document, st({ step: "name", name: "Sage" }), a);
    const input = document.querySelector<HTMLInputElement>("#lecture")!;
    expect(input.maxLength).toBe(24);
    expect(input.placeholder).toBe("ex. ナフラセ");
    expect(input.lang).toBe("ja");
    expect(input.getAttribute("aria-label")).toBeTruthy();
    expect(document.querySelector("label[for=lecture]")!.textContent).toBe("Comment le prononcer ? (facultatif, en katakana)");
    input.value = "セージ";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(a.readingInput).toHaveBeenCalledWith("セージ");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(a.nameContinue).toHaveBeenCalledTimes(1);
  });

  it("name: the reading error and the name error are shown as French text", () => {
    const a = acts();
    render(document, st({ step: "name", name: "Sage", error: "reading" }), a);
    expect(document.querySelector("#nom-erreur")!.textContent).toContain("katakana");
    render(document, st({ step: "name", name: "Sage", error: "name" }), a);
    expect(document.querySelector("#nom-erreur")!.textContent).toContain("n'a pas pu être enregistré");
  });

  it("name: CONTINUER disabled and seal hidden until the name is valid, then patched without rebuilding", () => {
    const a = acts();
    render(document, st({ step: "name" }), a);
    const input = document.querySelector("input")!;
    expect((document.querySelector("#continuer") as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector(".stamp.on")).toBeNull();
    render(document, st({ step: "name", name: "Sage", sayName: true }), a);
    expect(document.querySelector("input")).toBe(input);
    expect((document.querySelector("#continuer") as HTMLButtonElement).disabled).toBe(false);
    expect(document.querySelector(".stamp.on")).not.toBeNull();
    expect(document.querySelector("#dire")!.getAttribute("aria-checked")).toBe("true");
  });

  it("name: a hostile name stays text", () => {
    render(document, st({ step: "name", name: "<img src=x onerror=1>", error: "<b>x</b>" }), acts());
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("b > b")).toBeNull();
    expect(document.querySelector("#nom-erreur")!.textContent).toBe("<b>x</b>");
  });

  it("fin: only a host element, kept across re-renders", () => {
    const a = acts();
    render(document, st({ step: "fin" }), a);
    const host = document.getElementById("fin-host");
    expect(host).not.toBeNull();
    render(document, st({ step: "fin", voice: { voicevox: true, rvc: true } }), a);
    expect(document.getElementById("fin-host")).toBe(host);
    esc();
    expect(a.nameSkip).not.toHaveBeenCalled();
  });

  it("reduced motion adds the reduced class", () => {
    render(document, st({}), acts(), { reduced: true });
    expect(document.getElementById("ob")!.classList.contains("reduced")).toBe(true);
    render(document, st({}), acts(), { reduced: false });
    expect(document.getElementById("ob")!.classList.contains("reduced")).toBe(false);
  });
});

// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initialState, type OnboardingState } from "../onboardingState.js";
import { INTRO_STEPS, introButtonsMs, render, type OnboardingActions } from "../onboardingView.js";
import { bodyMarkup } from "./htmlBody.js";

const HTML = readFileSync(join(import.meta.dirname, "../onboarding.html"), "utf8");

function acts(): OnboardingActions & Record<string, ReturnType<typeof vi.fn>> {
  const names = ["introDone", "introSkip", "openFolder", "refresh", "voiceContinue", "voiceSkip", "nameInput", "readingInput", "toggleSay", "nameContinue", "nameSkip", "selectLanguage", "chooseLanguage", "providerChosen", "providerSkip"];
  return Object.fromEntries(names.map((n) => [n, vi.fn()])) as never;
}
const st = (p: Partial<OnboardingState>): OnboardingState => ({ ...initialState(), ...p });
const buttons = () => [...document.querySelectorAll("button")].map((b) => b.textContent);
const esc = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

describe("onboarding view", () => {
  beforeEach(() => {
    document.body.innerHTML = bodyMarkup(HTML);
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

  it("intro: no full-screen white layer, a local glow instead", () => {
    render(document, st({}), acts());
    expect(document.querySelector(".intro .white")).toBeNull();
    expect(document.querySelector(".intro .glow")).not.toBeNull();
    const css = readFileSync(join(import.meta.dirname, "../onboarding.css"), "utf8");
    expect(css).not.toMatch(/\.white|@keyframes white|filter:\s*blur/);
  });

  it("intro: a « Passer » button is there from the first frame and leaves the intro", () => {
    const a = acts();
    render(document, st({}), a);
    const pass = document.querySelector<HTMLButtonElement>(".intro > .btn.pass")!;
    expect(pass.textContent).toBe("PASSER");
    expect(pass.disabled).toBe(false);
    pass.click();
    expect(a.introSkip).toHaveBeenCalledTimes(1);
  });

  it("intro: the buttons are usable within 5 s and the sequence has no hold over a second", () => {
    expect(introButtonsMs()).toBeLessThanOrEqual(5000);
    expect(INTRO_STEPS.at(-1)!.ready).toBe(true);
    for (const step of INTRO_STEPS) expect(step.pause ?? 0).toBeLessThanOrEqual(1000);
  });

  it("intro: reduced motion shows the final state at once (no hidden step, no « Passer »)", () => {
    render(document, st({}), acts(), { reduced: true });
    const intro = document.querySelector(".intro")!;
    expect(intro.classList.contains("seq")).toBe(false);
    expect(document.getElementById("ob")!.classList.contains("reduced")).toBe(true);
    expect(intro.querySelector(".intro-actions .yes")).not.toBeNull();
  });

  it("intro: Escape skips it", () => {
    const a = acts();
    render(document, st({}), a);
    esc();
    expect(a.introSkip).toHaveBeenCalledTimes(1);
  });

  describe("provider step", () => {
    const prov = (p: Partial<OnboardingState> = {}) => st({ step: "provider", report: { claude: "connecte", codex: "absent" }, recommended: "claude", ...p });
    const card = (id: string) => document.querySelector<HTMLElement>(`.pcard[data-provider="${id}"]`)!;

    it("shows three cards, the recommended one outlined with the mark, statuses, the footer and PASSER", () => {
      render(document, prov(), acts());
      expect(document.querySelector("h1")!.textContent).toBe("Qui doit réfléchir pour toi ?");
      expect([...document.querySelectorAll(".pcard")].map((c) => c.getAttribute("data-provider"))).toEqual(["claude", "codex", "local"]);
      expect(card("claude").classList.contains("rec")).toBe(true);
      expect(card("claude").textContent).toContain("◆ recommandé");
      expect(card("codex").classList.contains("rec")).toBe(false);
      expect(card("claude").querySelector(".pst")!.textContent).toBe("trouvé et connecté");
      expect(card("codex").querySelector(".pst")!.textContent).toBe("non installé");
      expect(document.querySelector(".pfoot")!.textContent).toBe("Tu pourras changer ce choix dans le menu.");
      expect(buttons()).toContain("PASSER");
    });

    it("the recommendation follows the report (Codex connected, Claude not)", () => {
      render(document, prov({ report: { claude: "installe", codex: "connecte" }, recommended: "codex" }), acts());
      expect(card("codex").classList.contains("rec")).toBe(true);
      expect(card("claude").classList.contains("rec")).toBe(false);
      expect(card("claude").querySelector(".pst")!.textContent).toBe("trouvé, non connecté");
      expect(card("claude").textContent).toContain("claude auth login");
      expect(card("codex").querySelector(".pst")!.textContent).toBe("trouvé et connecté");
    });

    it("Codex absent: the card says how to install it, in French and English", async () => {
      render(document, prov(), acts());
      expect(card("codex").querySelector(".phint")!.textContent).toBe("Installe le CLI Codex d'OpenAI, puis lance « codex login » dans un terminal.");
      expect(card("codex").querySelector("a")).toBeNull(); // no invented link
      const { setLanguage } = await import("../../core/i18n.js");
      setLanguage("en");
      try {
        document.getElementById("ob")!.removeAttribute("data-step");
        render(document, prov(), acts());
        expect(card("codex").querySelector(".phint")!.textContent).toBe("Install OpenAI's Codex CLI, then run \"codex login\" in a terminal.");
        expect(document.querySelector(".pfoot")!.textContent).toBe("You can change this choice in the menu.");
      } finally { setLanguage("fr"); }
    });

    it("Claude Code absent (public build): the card says to install it or choose Codex, in French and English", async () => {
      render(document, prov({ report: { claude: "absent", codex: "installe" } }), acts());
      expect(card("claude").querySelector(".pst")!.textContent).toBe("non installé");
      expect(card("claude").querySelector(".phint")!.textContent).toBe("Installe Claude Code (claude.com/claude-code), puis lance « claude auth login » dans un terminal. Ou choisis Codex.");
      const { setLanguage } = await import("../../core/i18n.js");
      setLanguage("en");
      try {
        document.getElementById("ob")!.removeAttribute("data-step");
        render(document, prov({ report: { claude: "absent", codex: "installe" } }), acts());
        expect(card("claude").querySelector(".phint")!.textContent).toBe("Install Claude Code (claude.com/claude-code), then run \"claude auth login\" in a terminal. Or choose Codex.");
      } finally { setLanguage("fr"); }
    });

    it("Codex found but not signed in says so", () => {
      render(document, prov({ report: { claude: "connecte", codex: "installe" } }), acts());
      expect(card("codex").querySelector(".pst")!.textContent).toBe("trouvé, non connecté");
    });

    it("the Codex card carries the privacy text, in French and English", async () => {
      render(document, prov(), acts());
      const text = card("codex").querySelector(".ppriv")!.textContent!;
      expect(text).toContain("part chez OpenAI");
      expect(text).toContain("ne modifie rien");
      expect(text).toContain("pas ton dossier personnel");
      expect(text).toContain("parties de macOS communes à tous les comptes");
      expect(text).not.toContain("jamais le reste de ton Mac");
      expect(text).toContain("secrets compris");
      expect(text).not.toContain("peut lire d'autres fichiers de ton Mac");
      expect(card("codex").querySelector(".pdesc")!.textContent).not.toMatch(/lecture seule dans le dossier/);
      expect(card("claude").querySelector(".ppriv")).toBeNull();
      const { setLanguage } = await import("../../core/i18n.js");
      setLanguage("en");
      try {
        document.getElementById("ob")!.removeAttribute("data-step");
        render(document, prov(), acts());
        const en = card("codex").querySelector(".ppriv")!.textContent!;
        expect(en).toContain("sent to OpenAI");
        expect(en).toContain("does not change anything");
        expect(en).toContain("not your personal folder");
        expect(en).toContain("parts of macOS shared by every account");
        expect(en).not.toContain("never the rest of your Mac");
        expect(en).toContain("secrets included");
        expect(en).not.toContain("can read other files on your Mac");
        expect(document.querySelector("h1")!.textContent).toBe("Who should think for you?");
      } finally { setLanguage("fr"); }
    });

    it("clicking a ready card chooses it; a missing provider and the local card do nothing", () => {
      const a = acts();
      render(document, prov(), a);
      card("claude").click();
      expect(a.providerChosen).toHaveBeenCalledWith("claude");
      card("codex").click(); // not installed
      card("local").click();
      expect(a.providerChosen).toHaveBeenCalledTimes(1);
      render(document, prov({ report: { claude: "connecte", codex: "installe" } }), a);
      document.getElementById("ob")!.removeAttribute("data-step");
      render(document, prov({ report: { claude: "connecte", codex: "installe" } }), a);
      card("codex").click();
      expect(a.providerChosen).toHaveBeenLastCalledWith("codex");
    });

    it("the local card is greyed, tagged « bientôt », not a button and not focusable", () => {
      render(document, prov(), acts());
      const local = card("local");
      expect(local.classList.contains("soon")).toBe(true);
      expect(local.textContent).toContain("BIENTÔT");
      expect(local.tagName).not.toBe("BUTTON");
      expect(local.getAttribute("aria-disabled")).toBe("true");
      expect(local.hasAttribute("tabindex")).toBe(false);
      const a = acts();
      render(document, prov(), a);
      document.getElementById("ob")!.removeAttribute("data-step");
      render(document, prov(), a);
      card("local").click();
      expect(a.providerChosen).not.toHaveBeenCalled();
      expect(a.providerSkip).not.toHaveBeenCalled();
    });

    it("Escape and PASSER ignore the choice", () => {
      const a = acts();
      render(document, prov(), a);
      esc();
      expect(a.providerSkip).toHaveBeenCalledTimes(1);
      [...document.querySelectorAll("button")].find((b) => b.textContent === "PASSER")!.click();
      expect(a.providerSkip).toHaveBeenCalledTimes(2);
      expect(a.introSkip).not.toHaveBeenCalled();
    });

    it("without a report yet, cards show « vérification… »; Claude (the default) stays choosable, Codex waits", () => {
      const a = acts();
      render(document, st({ step: "provider" }), a);
      expect(card("claude").querySelector(".pst")!.textContent).toBe("vérification…");
      card("codex").click();
      expect(a.providerChosen).not.toHaveBeenCalled();
      card("claude").click();
      expect(a.providerChosen).toHaveBeenCalledWith("claude");
    });

    it("an error is announced", () => {
      render(document, prov({ error: "provider" }), acts());
      expect(document.querySelector(".wrap .err")!.getAttribute("role")).toBe("alert");
      expect(document.querySelector(".wrap .err")!.textContent).toContain("n'a pas pu être enregistré");
    });
  });

  it("voice, missing: two rows, hint, OUVRIR / RAFRAÎCHIR / PASSER, no CONTINUER", () => {
    render(document, st({ step: "voice", voice: { voicevox: true, rvc: false } }), acts());
    expect([...document.querySelectorAll(".row")].map((r) => r.textContent)).toEqual(["Moteur VOICEVOXTROUVÉ", "Modèle de voix (RVC)ABSENT"]);
    expect(document.querySelector(".hint")!.textContent).toBe("Dépose un fichier .pth (et son .index) dans le dossier des modèles de voix, puis clique sur Rafraîchir.");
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

  describe("language step", () => {
    const lang = (p: Partial<OnboardingState> = {}) => st({ step: "lang", lang: "fr", ...p });
    const key = (k: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

    it("shows its texts in both languages and two large buttons, Français then English", () => {
      render(document, lang(), acts());
      expect(document.getElementById("ob")!.dataset.step).toBe("lang");
      expect(document.querySelector(".langwrap h1")!.textContent).toBe("Language · Langue");
      const leads = [...document.querySelectorAll(".langwrap .s")];
      expect(leads.map((p) => p.getAttribute("lang"))).toEqual(["en", "fr"]);
      expect(leads[0].textContent).toContain("Choose your language");
      expect(leads[1].textContent).toContain("Choisis ta langue");
      expect(buttons()).toEqual(["Français", "English"]);
      const [frB, enB] = document.querySelectorAll<HTMLButtonElement>(".langs .btn");
      expect(frB.lang).toBe("fr");
      expect(enB.lang).toBe("en");
      expect(frB.getAttribute("aria-label")).toBe("Choisir le français");
      expect(enB.getAttribute("aria-label")).toBe("Choose English");
      expect(document.querySelector(".langs")!.getAttribute("role")).toBe("group");
    });

    it.each(["fr", "en"] as const)("preselects and focuses %s", (l) => {
      render(document, lang({ lang: l }), acts());
      const sel = document.querySelector<HTMLButtonElement>(".langs .btn.sel")!;
      expect(sel.lang).toBe(l);
      expect(sel.getAttribute("aria-pressed")).toBe("true");
      expect(document.querySelectorAll('.langs .btn[aria-pressed="false"]').length).toBe(1);
      expect(document.activeElement).toBe(sel);
    });

    it("a click chooses that language", () => {
      const a = acts();
      render(document, lang(), a);
      document.querySelector<HTMLButtonElement>('.langs .btn[lang="en"]')!.click();
      expect(a.chooseLanguage).toHaveBeenCalledWith("en");
    });

    it("the arrows move the selection, Escape keeps the selected one", () => {
      const a = acts();
      render(document, lang({ lang: "fr" }), a);
      key("ArrowRight");
      expect(a.selectLanguage).toHaveBeenCalledWith("en");
      render(document, lang({ lang: "en" }), a);
      key("ArrowLeft");
      expect(a.selectLanguage).toHaveBeenLastCalledWith("fr");
      esc();
      expect(a.chooseLanguage).toHaveBeenCalledWith("en");
      expect(a.introSkip).not.toHaveBeenCalled();
    });

    it("an error is shown in both languages", () => {
      render(document, lang({ error: "lang" }), acts());
      const err = document.querySelector(".langwrap .err")!;
      expect(err.getAttribute("role")).toBe("alert");
      expect(err.textContent).toContain("The language could not be saved.");
      expect(err.textContent).toContain("La langue n'a pas pu être enregistrée.");
      render(document, lang(), acts());
      expect(document.querySelector(".langwrap .err")!.textContent).toBe("");
    });
  });
});

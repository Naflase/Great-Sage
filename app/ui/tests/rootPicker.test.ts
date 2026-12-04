// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../../core/i18n.js";
import { answerText, initRootPicker, type RootPickAnswer } from "../rootPicker.js";

const html = readFileSync(join(import.meta.dirname, "..", "rootPicker.html"), "utf8");
const body = html.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => { setLanguage("fr"); });

describe("root picker window", () => {
  it("uses the onboarding style and says what to pick and how to clone", () => {
    expect(html).toContain('href="onboarding.css"');
    document.body.innerHTML = body;
    initRootPicker(document, { choose: async () => ({ ok: false, reason: "annule" }) }, () => {});
    expect(document.querySelector("h1")!.textContent).toBe("Où est ton dossier Great-Sage ?");
    expect(document.querySelector(".clone code")!.textContent).toBe("git clone https://github.com/Naflase/Great-Sage.git");
    expect(document.activeElement?.id).toBe("choose");
  });

  it("follows the ?lang= of the window (English)", () => {
    document.body.innerHTML = body;
    history.replaceState(null, "", "?lang=en");
    try {
      initRootPicker(document, { choose: async () => ({ ok: true }) }, () => {});
      expect(document.querySelector("h1")!.textContent).toBe("Where is your Great-Sage folder?");
      expect(document.getElementById("choose")!.textContent).toBe("CHOOSE THE FOLDER");
    } finally {
      history.replaceState(null, "", "?");
    }
  });

  it("shows the refusal of a wrong folder, then lets the user try again", async () => {
    document.body.innerHTML = body;
    const answers: RootPickAnswer[] = [{ ok: false, reason: "invalide" }, { ok: true }];
    initRootPicker(document, { choose: async () => answers.shift()! }, () => {});
    const choose = document.getElementById("choose") as HTMLButtonElement;
    choose.click();
    await tick();
    expect(document.getElementById("msg")!.textContent).toContain("voice/ et settings.json");
    expect(choose.disabled).toBe(false);
    choose.click();
    await tick();
    expect(document.getElementById("msg")!.textContent).toBe("Dossier trouvé. Je redémarre…");
    expect(choose.disabled).toBe(true);
  });

  it("QUITTER closes the window", () => {
    document.body.innerHTML = body;
    let closed = 0;
    initRootPicker(document, { choose: async () => ({ ok: true }) }, () => { closed++; });
    (document.getElementById("quit") as HTMLButtonElement).click();
    expect(closed).toBe(1);
  });

  it("answer texts", () => {
    expect(answerText({ ok: false, reason: "annule" })).toBe("");
    expect(answerText({ ok: false, reason: "ecriture" })).toBe("Le choix n'a pas pu être enregistré. Réessaie.");
    expect(answerText({ ok: false, reason: "refuse" })).toBe("Le choix n'a pas pu être fait. Réessaie.");
    setLanguage("en");
    expect(answerText({ ok: false, reason: "invalide" })).toMatch(/must contain voice\/ and settings\.json/);
  });
});

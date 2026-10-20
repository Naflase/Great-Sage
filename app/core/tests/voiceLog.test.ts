import { describe, expect, it } from "vitest";
import { INITIAL } from "../state.js";
import type { Effect, Heard, SageState } from "../types.js";
import { heardOutcome, understood } from "../voiceLog.js";

const heard = (h: Partial<Heard>): Heard => ({ text: "", wake: false, command: "", stop: false, confirm: null, ...h });
const at = (phase: SageState["phase"], extra: Partial<SageState> = {}): SageState => ({ ...INITIAL, phase, ...extra });

describe("understood", () => {
  it.each([
    [{ wake: true, command: "analyse ce projet" }, "éveil ✓ · commande : analyse ce projet"],
    [{ wake: true }, "éveil ✓"],
    [{ confirm: "yes" as const }, "réponse OUI"],
    [{ confirm: "no" as const }, "réponse NON"],
    [{ wake: true, stop: true }, "éveil ✓ · arrêt"],
    [{ text: "on regarde un film" }, "—"],
  ])("%o → %s", (h, expected) => {
    expect(understood(heard(h))).toBe(expected);
  });
});

describe("heardOutcome", () => {
  const E = (...effects: Effect[]) => effects;
  it("names what the Sage did", () => {
    expect(heardOutcome(heard({ wake: true }), at("veille"), at("reflexion"), E({ type: "startTask", command: "x" }))).toBe("tâche lancée");
    expect(heardOutcome(heard({ wake: true }), at("veille"), at("annonce"), E({ type: "open", target: "https://y" }))).toBe("commande rapide");
    expect(heardOutcome(heard({ wake: true }), at("veille"), at("reflexion"),
      E({ type: "growth", command: { kind: "nouvelle" } }))).toBe("commande de l'application");
    expect(heardOutcome(heard({ wake: true, stop: true }), at("travail"), at("travail"), E({ type: "stopTask" }))).toBe("arrêt demandé");
    expect(heardOutcome(heard({ confirm: "yes" }), at("confirmation"), at("travail"), E({ type: "answer", id: "c1", ok: true }))).toBe("confirmation acceptée");
    expect(heardOutcome(heard({ confirm: "no" }), at("confirmation"), at("travail"), E({ type: "answer", id: "c1", ok: false }))).toBe("confirmation refusée");
    expect(heardOutcome(heard({ wake: true }), at("veille"), at("ecoute"), E({ type: "listenTimer", on: true }))).toBe("écoute la commande…");
    expect(heardOutcome(heard({ wake: true, stop: true }), at("ecoute"), at("veille"), E({ type: "listenTimer", on: false }))).toBe("écoute annulée");
    expect(heardOutcome(heard({ wake: true, stop: true }), at("annonce"), at("veille"), E())).toBe("annonce fermée");
  });

  it("says why a phrase was ignored", () => {
    expect(heardOutcome(heard({ text: "un film" }), at("veille"), at("veille"), E())).toBe("ignoré (pas de « Grand Sage »)");
    expect(heardOutcome(heard({ confirm: "yes" }), at("confirmation", { asked: false }), at("confirmation", { asked: false }), E()))
      .toBe("ignoré (question pas encore finie)");
    expect(heardOutcome(heard({ wake: true, command: "autre chose" }), at("travail"), at("travail"), E())).toBe("ignoré (tâche en cours)");
    expect(heardOutcome(heard({ confirm: "yes" }), at("travail"), at("travail"), E())).toBe("ignoré (tâche en cours)");
    expect(heardOutcome(heard({ text: "euh" }), at("ecoute"), at("ecoute"), E())).toBe("ignoré (rien de compris)");
  });
});

it("a mode word is logged as a mode change, even during a task", () => {
  const h = heard({ wake: true, command: "tais-toi", mode: "mute" });
  const phase = (p: SageState["phase"]): SageState => ({ ...INITIAL, phase: p });
  expect(heardOutcome(h, phase("travail"), phase("travail"), [{ type: "setMode", mode: "mute" }])).toBe("mode changé");
});

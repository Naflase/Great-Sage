import { describe, expect, it } from "vitest";
import { statusOf, STATUS_OBSERVE, STATUS_PAUSE, STATUS_ASK } from "../src/status.js";
import type { Choice } from "../src/consent.js";

describe("statusOf", () => {
  it("expose les libellés exacts", () => {
    expect(STATUS_OBSERVE).toBe("◇ Grand Sage · observe");
    expect(STATUS_PAUSE).toBe("◇ Grand Sage · en pause");
    expect(STATUS_ASK).toBe("◇ Grand Sage · à autoriser");
  });
  it.each<[boolean, Choice | undefined, boolean, string, string]>([
    [true, "oui", true, "◇ Grand Sage · en pause", "Observation en pause — cliquer pour reprendre"],
    [true, "non", false, "◇ Grand Sage · en pause", "Observation en pause — cliquer pour reprendre"],
    [false, "non", true, "◇ Grand Sage · en pause", "Observation refusée pour ce projet — cliquer pour redemander"],
    [false, undefined, false, "◇ Grand Sage · à autoriser", "Projet pas encore autorisé — cliquer pour autoriser"],
    [false, "oui", true, "◇ Grand Sage · observe", "Grand Sage observe ce projet — cliquer pour mettre en pause"],
    [false, "oui", false, "◇ Grand Sage · observe", "Grand Sage observe ce projet — cliquer pour mettre en pause (Grand Sage injoignable)"],
  ])("pause=%s choix=%s joignable=%s", (paused, choice, reachable, text, tooltip) => {
    expect(statusOf({ paused, choice, reachable })).toEqual({ text, tooltip });
  });
});

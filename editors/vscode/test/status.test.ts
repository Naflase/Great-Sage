import { describe, expect, it } from "vitest";
import { statusOf, STATUS_OBSERVE, STATUS_PAUSE, STATUS_ASK } from "../src/status.js";
import type { Choice } from "../src/consent.js";

describe("statusOf", () => {
  it("expose les libellés exacts", () => {
    expect(STATUS_OBSERVE()).toBe("◇ Great Sage · observing");
    expect(STATUS_PAUSE()).toBe("◇ Great Sage · paused");
    expect(STATUS_ASK()).toBe("◇ Great Sage · needs your OK");
  });
  it.each<[boolean, Choice | undefined, boolean, string, string]>([
    [true, "oui", true, "◇ Great Sage · paused", "Observation paused — click to resume"],
    [true, "non", false, "◇ Great Sage · paused", "Observation paused — click to resume"],
    [false, "non", true, "◇ Great Sage · paused", "Observation refused for this project — click to be asked again"],
    [false, undefined, false, "◇ Great Sage · needs your OK", "Project not yet allowed — click to allow it"],
    [false, "oui", true, "◇ Great Sage · observing", "Great Sage is observing this project — click to pause"],
    [false, "oui", false, "◇ Great Sage · observing", "Great Sage is observing this project — click to pause (Great Sage unreachable)"],
  ])("pause=%s choix=%s joignable=%s", (paused, choice, reachable, text, tooltip) => {
    expect(statusOf({ paused, choice, reachable })).toEqual({ text, tooltip });
  });
});

import { describe, expect, it } from "vitest";
import { sageInstructions } from "../prompt.js";

describe("sageInstructions", () => {
  it("gives Claude the current date, time and time zone (it has no clock in Analyse mode)", () => {
    const text = sageInstructions("analyse", [], new Date(2026, 8, 26, 23, 45));
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(text).toContain(`Date et heure actuelles : samedi 26 septembre 2026, 23:45 (fuseau ${zone}).`);
  });
});

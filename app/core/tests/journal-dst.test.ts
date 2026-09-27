import { describe, expect, it } from "vitest";
import { EMPTY_JOURNAL, entriesFor } from "../journal.js";

process.env.TZ = "Europe/Paris"; // the clocks go back on 25 October 2026 (a 25-hour day)

describe("periods across a clock change", () => {
  it("« hier » the day after the change is the whole 25-hour day", () => {
    const early = { date: "2026-10-24T22:30:00.000Z", type: "tache" as const, texte: "à 00:30 le 25" }; // 25 oct 00:30 (UTC+2)
    const j = { ...EMPTY_JOURNAL, entries: [early] };
    expect(entriesFor(j, "hier", new Date("2026-10-26T09:00:00.000Z"))).toEqual([early]);
  });

  it("« cette semaine » starts at midnight six days before, not one hour later", () => {
    const first = { date: "2026-10-19T22:30:00.000Z", type: "tache" as const, texte: "20 oct 00:30" };
    const j = { ...EMPTY_JOURNAL, entries: [first] };
    expect(entriesFor(j, "semaine", new Date("2026-10-26T09:00:00.000Z"))).toEqual([first]);
  });
});

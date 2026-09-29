import { describe, expect, it } from "vitest";
import { fakeNameSkill } from "../fake.js";

describe("fakeNameSkill", () => {
  it("names every skill the same way, with a phrase only when one is asked", async () => {
    expect(await fakeNameSkill({ consigne: "phrase : 2 à 4 mots français…" })).toEqual({ kanji: "開拓", nom: "Éclaireur du projet",
      description: "Relance ton analyse habituelle.", phrase: "nouvelle route" });
    expect((await fakeNameSkill({ consigne: "phrase : null." })).phrase).toBeNull();
  });
});

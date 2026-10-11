// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { introFor } from "../recuperation.js";

describe("recovery window text", () => {
  it("a key mismatch says so in French; a lost key keeps the page's own text", () => {
    const i = introFor("?cas=differente");
    expect(i?.title).toMatch(/différente/);
    expect(i?.text).toMatch(/n'ouvre pas ta mémoire/);
    expect(i?.text).toMatch(/Rien n'est modifié/);
    expect(introFor("?cas=perdue")).toBeNull();
    expect(introFor("")).toBeNull();
  });
});

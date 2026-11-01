import { describe, expect, it } from "vitest";
import { menuKey } from "../menu.js";

describe("provider menu words", () => {
  it.each([
    ["fournisseur", "fournisseur"],
    ["utilise Claude", "fournisseur"],
    ["utilise Codex", "fournisseur"],
    ["use Codex", "fournisseur"],
    ["use Claude", "fournisseur"],
  ])("recognizes %s", (phrase, key) => {
    expect(menuKey("main", phrase)).toBe(key);
  });
});

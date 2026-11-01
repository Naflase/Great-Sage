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

  it.each(["utilise Codex pour corriger ce bug", "use Claude to explain this"])(
    "does not treat a task request as the provider menu command: %s",
    (phrase) => expect(menuKey("main", phrase)).toBeNull(),
  );
});

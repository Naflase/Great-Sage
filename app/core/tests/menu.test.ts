import { describe, expect, it } from "vitest";
import { SPOKEN_PROVIDER, menuKey } from "../menu.js";

describe("provider menu words", () => {
  it.each([
    ["fournisseur", "fournisseur"],
    ["provider", "fournisseur"],
    ["Fournisseur.", "fournisseur"],
  ])("recognizes %s", (phrase, key) => {
    expect(menuKey("main", phrase)).toBe(key);
  });

  // « utilise X » / « use X » sets X: the orchestrator intercepts it before the menu (a menu key would toggle instead)
  it.each(["utilise Claude", "utilise Codex", "use Codex", "use Claude"])(
    "leaves the named provider phrase to the orchestrator: %s",
    (phrase) => expect(menuKey("main", phrase)).toBeNull(),
  );

  it("one spoken provider pattern, named provider captured", () => {
    expect(SPOKEN_PROVIDER.exec("utilise codex")?.[1]).toBe("codex");
    expect(SPOKEN_PROVIDER.exec("use claude")?.[1]).toBe("claude");
    expect(SPOKEN_PROVIDER.test("utilise codex pour corriger ce bug")).toBe(false);
  });

  it.each(["utilise Codex pour corriger ce bug", "use Claude to explain this"])(
    "does not treat a task request as the provider menu command: %s",
    (phrase) => expect(menuKey("main", phrase)).toBeNull(),
  );
});

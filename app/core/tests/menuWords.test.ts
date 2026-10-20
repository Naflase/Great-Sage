import { expect, it } from "vitest";
import { menuKey, MENU_CLOSE } from "../menu.js";
import { matchGrowthCommand } from "../memory.js";
import { setLanguage } from "../i18n.js";

it.each([
  ["growth", "croissance"], ["progress", "croissance"], ["confirmations", "confirmations"],
  ["memory", "memoire"], ["improvement", "amelioration"], ["self-improve", "amelioration"],
  ["reload", "recharger"], ["update", "majour"], ["intro", "intro"], ["replay intro", "intro"],
  ["theme", "theme"], ["voice", "voix"], ["language", "langue"], ["export", "export"],
])("accepts %s on the main menu in both UI languages", (word, key) => {
  try {
    for (const lang of ["fr", "en"] as const) {
      setLanguage(lang);
      expect(menuKey("main", word, new Set(["reglages-voix"]))).toBe(key);
    }
  } finally { setLanguage("fr"); }
});
it("has an Agents entry on the main page", () => {
  expect(menuKey("main", "agents")).toBe("agents");
});
it.each(["menu", "options"])("opens the menu with %s", word => {
  expect(matchGrowthCommand(word)).toEqual({ kind: "menu" });
});
it("retains voice ability gating and accepts English submenus and cancel", () => {
  expect(menuKey("main", "voice")).toBeNull();
  expect(menuKey("voix", "speed", new Set(["reglages-voix"]))).toBe("vitesse");
  expect(menuKey("confirmations", "always")).toBe("toujours");
  expect(menuKey("confirmations", "risky")).toBe("risque");
  expect(menuKey("confirmations", "automatic")).toBe("auto");
  expect(menuKey("voix", "back")).toBe("retour");
  expect(MENU_CLOSE.test("cancel")).toBe(true);
});
it("main page knows muet and aide", () => {
  for (const [word, key] of [["mode muet", "muet"], ["mute", "muet"], ["muet", "muet"], ["aide au code", "aide"], ["coding help", "aide"],
    ["apprendre", "aide"], ["learn", "aide"]] as const) expect(menuKey("main", word), word).toBe(key);
});

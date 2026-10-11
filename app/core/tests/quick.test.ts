import { describe, expect, it } from "vitest";
import { isPanelClose, matchQuick, quickLine } from "../quick.js";

const SHORTCUTS = { YouTube: "https://www.youtube.com", Discord: "app:Discord" };

describe("matchQuick", () => {
  it.each([
    ["lance-moi YouTube", "YouTube"], ["Lance moi youtube.", "YouTube"], ["ouvre youtube", "YouTube"],
    ["Ouvre le site YouTube !", "YouTube"], ["lance Discord", "Discord"], ["ouvre l'application Discord", "Discord"],
    ["démarre discord", "Discord"], ["ouvrir Discord", "Discord"], ["Lance-moi You Tube", "YouTube"],
  ])("%s → %s", (command, name) => {
    expect(matchQuick(command, SHORTCUTS)).toEqual({ name, target: SHORTCUTS[name as keyof typeof SHORTCUTS] });
  });

  it.each(["ouvre youtube et cherche des chats", "analyse youtube", "ouvre netflix", "youtube", "lance les tests", ""])(
    "%s goes to Claude", (command) => {
      expect(matchQuick(command, SHORTCUTS)).toBeNull();
    });
});

describe("quickLine", () => {
  it("acknowledges in Japanese with a French subtitle", () => {
    expect(quickLine("YouTube")).toEqual({ jp: "了。YouTubeを開きます。", fr: "Compris. J'ouvre YouTube." });
  });
});

describe("isPanelClose", () => {
  it.each(["ferme", "Ferme !", "fermer", "ferme le panneau", "ferme la fenêtre", "ferme ça", "close", "Close.", "close it", "close the panel", "close this"])("%s closes", (c) => {
    expect(isPanelClose(c)).toBe(true);
  });
  it.each(["ferme le menu", "ferme le navigateur", "close the door", "ferme toutes les fenêtres chrome", "analyse ce projet", "", "fermer le fichier"])("%s does not", (c) => {
    expect(isPanelClose(c)).toBe(false);
  });
});

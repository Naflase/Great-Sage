import { describe, expect, it } from "vitest";
import { decide } from "../policy.js";

const act = (command: string, confirmation: "auto" | "risque" | "toujours" = "auto", mode: "analyse" | "execution" = "execution") =>
  decide("Bash", { command }, mode, confirmation, import.meta.dirname).action;

describe("Steam links at the auto level", () => {
  it.each(['open "steam://url/SteamWorkshopPage/2868840"', "open steam://store/2868840", 'open -a Steam "steam://url/SteamWorkshopPage/2868840"', "open steam://run/2868840", "open steam://rungameid/2868840",
    "open steam://open/games", "open steam://nav/games/details/2868840", 'open "steam://openurl/https://steamcommunity.com/app/2868840/workshop/"'])("%s is not asked", (c) => { expect(act(c)).toBe("allow"); });
  it.each(["open steam://uninstall/2868840", "open steam://install/2868840", "open steam://run/2868840//-x/", "open steam://connect/1.2.3.4", 'open "steam://url/../../etc/passwd"', "open steam://openurl/https://evil.com/x",
    "open steam://openurl/file:///etc/passwd", 'open "steam://url/$X"', "open steam://store/1 /etc/passwd", "open steam://store/1; rm -rf ~"])("%s still asks", (c) => { expect(act(c)).toBe("ask"); });
  it("the other levels and the analysis mode do not change", () => {
    const c = "open steam://store/2868840";
    expect([act(c, "risque"), act(c, "toujours"), act(c, "auto", "analyse")]).toEqual(["ask", "ask", "deny"]);
  });
});

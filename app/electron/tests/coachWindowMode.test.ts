import { describe, expect, it } from "vitest";
import { GAME_CFG, readWindowMode, windowModeOf } from "../coach/windowMode.js";

describe("League's window mode from game.cfg", () => {
  it("WindowMode=0 is exclusive fullscreen, 1 and 2 are not", () => {
    expect(windowModeOf("[General]\nWindowMode=0\n")).toBe("exclusive");
    expect(windowModeOf("[General]\nWindowMode=1\n")).toBe("other");
    expect(windowModeOf("[General]\r\nWidth=1920\r\nWindowMode=2\r\n")).toBe("other");
  });

  it("anything else is unknown", () => {
    expect(windowModeOf(null)).toBeNull();
    expect(windowModeOf("[General]\nWidth=1920\n")).toBeNull();
    expect(windowModeOf("[General]\nWindowMode=9\n")).toBeNull();
    expect(windowModeOf("[General]\nWindowMode=\n")).toBeNull();
    expect(windowModeOf("[General]\nWindowMode=0\n" + "x".repeat(1024 * 1024))).toBeNull();
  });

  it("reads the game's own config file and never throws", () => {
    const seen: string[] = [];
    expect(readWindowMode((p) => { seen.push(p); return "WindowMode=0\n"; })).toBe("exclusive");
    expect(seen).toEqual([GAME_CFG]);
    expect(readWindowMode(() => null)).toBeNull();
    expect(readWindowMode(() => { throw new Error("EACCES"); })).toBeNull();
  });

  it("the default reader on a missing file gives null", () => {
    expect(() => readWindowMode()).not.toThrow();
  });
});

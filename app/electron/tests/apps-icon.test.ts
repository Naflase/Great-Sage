import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { APP_DIRS, findApp } from "../apps.js";
import { goldCrystalPng } from "../trayIcon.js";

describe("findApp", () => {
  const list = ["Discord.app", "Spotify.app", "Visual Studio Code.app", "notes.txt"];
  it.each([["spotify", "Spotify"], ["Visual studio code", "Visual Studio Code"], ["DISCORD", "Discord"]])("%s → %s", (name, app) => {
    expect(findApp(name, list)).toBe(app);
  });
  it.each(["Netflix", "notes", "../Spotify", ""])("%s is not an installed app", (name) => {
    expect(findApp(name, list)).toBeNull();
  });
});

describe("goldCrystalPng", () => {
  it("is a valid 18×18 RGBA PNG with gold, transparent pixels", () => {
    const png = goldCrystalPng(18);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(png.readUInt32BE(16)).toBe(18);
    expect(png.readUInt32BE(20)).toBe(18);
    const idat = png.indexOf("IDAT");
    const len = png.readUInt32BE(idat - 4);
    const raw = inflateSync(png.subarray(idat + 4, idat + 4 + len));
    expect(raw.length).toBe(18 * (1 + 18 * 4));
    const pixel = (x: number, y: number) => raw.subarray(y * 73 + 1 + x * 4, y * 73 + 1 + x * 4 + 4);
    expect(pixel(0, 0)[3]).toBe(0); // corner transparent
    const centre = pixel(9, 9);
    expect(centre[3]).toBe(255);
    expect(centre[0]).toBeGreaterThan(centre[2]); // gold: more red than blue
  });
});


describe("review fix I3", () => {
  it("looks for apps where macOS keeps them, not only in /Applications", () => {
    expect(APP_DIRS).toEqual(expect.arrayContaining(["/Applications", "/System/Applications", "/Applications/Utilities"]));
    expect(APP_DIRS.some((d) => d.endsWith("/Applications") && d.startsWith("/Users/"))).toBe(true);
  });
});

import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { withToolPaths } from "../macos.js";
import { sageIconPng } from "../trayIcon.js";

describe("withToolPaths", () => {
  it("adds Homebrew and local tool folders that a Finder launch does not have", () => {
    const path = withToolPaths("/usr/bin:/bin:/usr/sbin:/sbin", "/Users/me");
    expect(path.split(":")).toEqual(expect.arrayContaining(["/opt/homebrew/bin", "/usr/local/bin", "/Users/me/.local/bin", "/usr/bin"]));
  });
  it("keeps existing entries first and adds nothing twice", () => {
    const path = withToolPaths("/opt/homebrew/bin:/usr/bin", "/Users/me");
    expect(path.startsWith("/opt/homebrew/bin:/usr/bin")).toBe(true);
    expect(path.split(":").filter((p) => p === "/opt/homebrew/bin")).toHaveLength(1);
  });
  it("works without any PATH", () => {
    expect(withToolPaths(undefined, "/Users/me").split(":")).toContain("/usr/bin");
  });
});

describe("sageIconPng", () => {
  it("is a square RGBA PNG: turquoise crystal on a dark tile, transparent corners", () => {
    const size = 64;
    const png = sageIconPng(size);
    expect(png.readUInt32BE(16)).toBe(size);
    const idat = png.indexOf("IDAT");
    const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
    const stride = 1 + size * 4;
    const pixel = (x: number, y: number) => raw.subarray(y * stride + 1 + x * 4, y * stride + 5 + x * 4);
    expect(pixel(0, 0)[3]).toBe(0); // rounded tile
    const centre = pixel(size / 2, size / 2);
    expect(centre[3]).toBe(255);
    expect(centre[2]).toBeGreaterThan(centre[0]); // turquoise: more blue than red
    const tile = pixel(10, size / 2);
    expect(tile[3]).toBe(255);
    expect(tile[0] + tile[1] + tile[2]).toBeLessThan(200); // dark background
  });
});

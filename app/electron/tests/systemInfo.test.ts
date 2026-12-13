import { describe, expect, it } from "vitest";
import { parseBattery, parseMemory, readSystem } from "../systemInfo.js";

describe("readings of this Mac", () => {
  it("battery", () => {
    expect(parseBattery("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t86%; discharging; 4:31 remaining present: true\n")).toEqual({ kind: "batterie", pourcent: 86, branche: false });
    expect(parseBattery("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t100%; charged; 0:00 remaining present: true\n")).toEqual({ kind: "batterie", pourcent: 100, branche: true });
    expect(parseBattery("Now drawing from 'AC Power'\n")).toEqual({ kind: "batterie", absente: true });
    expect(parseBattery("garbage")).toBeNull();
  });
  it("memory", () => {
    expect(parseMemory("System-wide memory free percentage: 50%\n", 16)).toEqual({ kind: "memoire", libre: 8, total: 16 });
    expect(parseMemory("garbage", 16)).toBeNull();
  });
  it("storage is read for real; a command that fails gives null", async () => {
    const s = await readSystem("stockage");
    expect(s?.kind === "stockage" && s.libre > 0 && s.libre < s.total).toBe(true);
    expect(await readSystem("batterie", async () => { throw new Error("x"); })).toBeNull();
  });
});

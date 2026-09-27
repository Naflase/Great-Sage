import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_GROWTH } from "../growth.js";
import { loadGrowth, saveGrowth } from "../growthStore.js";

const dir = () => mkdtempSync(join(tmpdir(), "growth-"));

describe("growth store", () => {
  it("starts empty when the file is missing", () => {
    expect(loadGrowth(join(dir(), "croissance.json"))).toEqual({ data: EMPTY_GROWTH, warning: null });
  });

  it("saves atomically and reads back", () => {
    const p = join(dir(), "sub", "croissance.json");
    const data = { ...EMPTY_GROWTH, points: 42, preferences: [{ texte: "pnpm", date: "d" }] };
    saveGrowth(p, data);
    expect(existsSync(`${p}.tmp`)).toBe(false);
    expect(loadGrowth(p).data).toEqual(data);
  });

  it("puts a corrupted file aside and starts over with a warning", () => {
    const d = dir();
    const p = join(d, "croissance.json");
    writeFileSync(p, "{ pas du json");
    const r = loadGrowth(p, new Date("2026-09-26T12:00:00.000Z"));
    expect(r.data).toEqual(EMPTY_GROWTH);
    expect(r.warning).toMatch(/corrompu-2026-09-26T12-00-00-000Z/);
    expect(readdirSync(d)).toEqual(["croissance.json.corrompu-2026-09-26T12-00-00-000Z"]);
    expect(readFileSync(join(d, "croissance.json.corrompu-2026-09-26T12-00-00-000Z"), "utf8")).toBe("{ pas du json");
  });

  it("treats a wrong shape as corrupted too", () => {
    const p = join(dir(), "croissance.json");
    writeFileSync(p, JSON.stringify({ version: 2, points: "beaucoup" }));
    expect(loadGrowth(p).warning).not.toBeNull();
  });

  it("fills missing fields from an older file", () => {
    const p = join(dir(), "croissance.json");
    writeFileSync(p, JSON.stringify({ version: 1, points: 7 }));
    expect(loadGrowth(p)).toEqual({ data: { ...EMPTY_GROWTH, points: 7 }, warning: null });
  });

  it("drops unsafe shortcuts from the file", () => {
    const p = join(dir(), "croissance.json");
    writeFileSync(p, JSON.stringify({ ...EMPTY_GROWTH, raccourcis: {
      Spotify: "app:Spotify", Netflix: "https://www.netflix.com", Evil: "javascript:alert(1)",
      Local: "file:///etc/passwd", Shell: "app:Terminal; rm -rf ~" } }));
    expect(loadGrowth(p).data.raccourcis).toEqual({ Spotify: "app:Spotify", Netflix: "https://www.netflix.com" });
  });

  it("keeps the date the evolution was postponed", () => {
    const f = join(mkdtempSync(join(tmpdir(), "g-")), "croissance.json");
    writeFileSync(f, JSON.stringify({ ...EMPTY_GROWTH, evolutionReportee: "2026-09-27T10:00:00.000Z" }));
    expect(loadGrowth(f).data.evolutionReportee).toBe("2026-09-27T10:00:00.000Z");
    writeFileSync(f, JSON.stringify({ ...EMPTY_GROWTH, evolutionReportee: 3 }));
    expect(loadGrowth(f).data.evolutionReportee).toBeNull();
  });
});

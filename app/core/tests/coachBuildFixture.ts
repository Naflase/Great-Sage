// Test-only builds table. TEST_BUILDS_FILE is a frozen, hand-written table: tests that pin numbers use it,
// so building the real table (T20) breaks none. It holds no player data.
import { loadBuilds, type BuildEntry, type Builds, type BuildsFile } from "../coach/buildTable.js";

function deepFreeze<T>(o: T): T {
  if (typeof o === "object" && o !== null) {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
}

/** A valid entry with nothing in it but the games and the position share. */
const minimal = (share: number): BuildEntry => ({
  games: 80, wins: 40, positionShare: share, runes: [], starts: [], core: [], csPerMin: null,
  lengths: [{ games: 0, wins: 0 }, { games: 0, wins: 0 }, { games: 0, wins: 0 }],
});

export const TEST_BUILDS_FILE: BuildsFile = deepFreeze({
  v: 1,
  meta: { patch: "15.1", platform: "euw1", tier: "EMERALD", games: 900, builtAt: "2026-11-01T00:00:00.000Z" },
  entries: {
    "garen:TOP": {
      games: 120, wins: 63, positionShare: 0.92,
      runes: [
        { primary: 8000, sub: 8400, perks: [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001], games: 90, wins: 50 },
        { primary: 8400, sub: 8000, perks: [8437, 8446, 8429, 8451, 9111, 9104, 5008, 5008, 5001], games: 20, wins: 10 },
        { primary: 8000, sub: 8400, perks: [8008, 9111, 9104, 8014, 8444, 9999, 5005, 5008, 5001], games: 10, wins: 5 },   // 9999: unknown to the client
      ],
      starts: [{ items: [1055, 2003], games: 70 }, { items: [1054, 2003], games: 40 }],
      core: [3078, 6631, 3053],
      csPerMin: 7,
      lengths: [{ games: 40, wins: 24 }, { games: 50, wins: 26 }, { games: 30, wins: 13 }],
    },
    // Two rune pages: the rune offer has to reopen for Darius after a champion swap (T11).
    "darius:TOP": {
      ...minimal(0.88),
      runes: [
        { primary: 8000, sub: 8400, perks: [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001], games: 50, wins: 27 },
        { primary: 8400, sub: 8000, perks: [8437, 8446, 8429, 8451, 9111, 9104, 5008, 5008, 5001], games: 30, wins: 14 },
      ],
    },
    "sett:TOP": minimal(0.55),
    "sett:UTILITY": minimal(0.40),
    "leesin:JUNGLE": minimal(0.97),
    "ahri:MIDDLE": minimal(0.95),
    "jinx:BOTTOM": minimal(0.98),
    "thresh:UTILITY": minimal(0.96),
  },
  matchups: { "garen:TOP:darius": { games: 52, wins: 24 } },
});

export function testBuilds(): Builds {
  return loadBuilds(TEST_BUILDS_FILE)!;
}

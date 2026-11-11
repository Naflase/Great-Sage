import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gzipSync } from "node:zlib";
import { encodeRecording, type RecordedLine, readRecording } from "../../electron/coach/recorder.js";
import { anonymise, AnonymiseError, fixtureProblems } from "../coach/anonymise.js";

const header: RecordedLine = { kind: "header", v: 1, startedAt: "2026-01-01T00:00:00.000Z", anonymised: false, synthetic: false, peer: null };
const names = ["Zed Main", "Ahri.*[x]", "Fîre🔥", "Bad‮name", "Kai", "Lux", "Nami", "Jinx", "Vi", "Teemo"];
function game(extra: Record<string, unknown> = {}, events: unknown[] = []): string {
  return JSON.stringify({
    activePlayer: { summonerName: names[0], riotId: `${names[0]}#EUW`, riotIdGameName: names[0], riotIdTagLine: "EUW", abilities: { Q: {} }, fullRunes: {} },
    allPlayers: names.map((n, i) => ({
      summonerName: n, riotId: `${n}#EUW`, riotIdGameName: n, riotIdTagLine: "EUW", championName: `Champ${i}`, skinID: 3, skinName: "Cool",
      summonerSpells: { summonerSpellOne: { rawDescription: "x" } }, runes: { keystone: {} },
    })),
    events: { Events: events },
    ...extra,
  });
}
const sample = (t: number, body = game()): RecordedLine => ({ kind: "sample", t, status: 200, body });
const bodies = (l: RecordedLine[]) => l.filter((x): x is Extract<RecordedLine, { kind: "sample" }> => x.kind === "sample").map((x) => JSON.parse(x.body));

describe("anonymise", () => {
  it("the same player gets the same placeholder in allPlayers and in events", () => {
    const ev = [{ EventName: "ChampionKill", KillerName: names[2], VictimName: names[6], Assisters: [names[1]] }];
    const out = anonymise([header, sample(0, game({}, ev))]);
    const b = bodies(out)[0];
    expect(b.allPlayers[2].summonerName).toBe("Joueur3");
    expect(b.allPlayers[6].riotIdGameName).toBe("Joueur7");
    expect(b.events.Events[0]).toMatchObject({ KillerName: "Joueur3", VictimName: "Joueur7", Assisters: ["Joueur2"] });
    expect(b.allPlayers[2].riotId).toBe("Joueur3#TEST");
    expect(b.allPlayers[2].riotIdTagLine).toBe("TEST");
    expect(out[0]).toMatchObject({ kind: "header", anonymised: true });
  });

  it("a name hidden in an unknown field throws AnonymiseError", () => {
    expect(() => anonymise([header, sample(0, game({ note: "Zed Main was here" }))])).toThrow(AnonymiseError);
  });

  it("a name with regex characters, an emoji or U+202E is replaced", () => {
    const text = JSON.stringify(anonymise([header, sample(0)]));
    for (const n of [names[1], names[2], names[3]]) expect(text).not.toContain(JSON.stringify(n).slice(1, -1));
    expect(bodies(anonymise([header, sample(0)]))[0].allPlayers[3].summonerName).toBe("Joueur4");
  });

  it("Turret_T2_L_03_A stays", () => {
    const ev = [{ EventName: "TurretKilled", KillerName: names[0], TurretKilled: "Turret_T2_L_03_A" }, { EventName: "ChampionKill", KillerName: "Minion_T200L0S1", VictimName: names[4] }];
    const b = bodies(anonymise([header, sample(0, game({}, ev))]))[0];
    expect(b.events.Events[0].TurretKilled).toBe("Turret_T2_L_03_A");
    expect(b.events.Events[1].KillerName).toBe("Minion_T200L0S1");
  });

  it("enemy summonerSpells are gone from the output", () => {
    const text = JSON.stringify(anonymise([header, sample(0)]));
    for (const k of ["summonerSpells", "rawDescription", "fullRunes", "abilities", "runes", "skinName", "skinID"]) expect(text).not.toContain(`"${k}"`);
  });

  it("a sample that is not JSON is dropped", () => {
    const out = anonymise([header, sample(0), { kind: "sample", t: 5000, status: 200, body: "{oops" }]);
    expect(out.map((l) => l.kind)).toEqual(["header", "sample"]);
  });

  it("everyMs 10000 keeps one sample in two and the header", () => {
    const out = anonymise([header, sample(0), sample(5000), sample(10_000), sample(15_000)], { everyMs: 10_000 });
    expect(out.map((l) => (l.kind === "sample" ? l.t : l.kind))).toEqual(["header", 0, 10_000]);
  });

  it("fromMs and toMs cut the recording", () => {
    const out = anonymise([header, sample(0), sample(5000), sample(10_000)], { fromMs: 5000, toMs: 5000 });
    expect(out.map((l) => (l.kind === "sample" ? l.t : l.kind))).toEqual(["header", 5000]);
  });
});

describe("fixtureProblems", () => {
  it("is empty for an anonymised recording", () => {
    expect(fixtureProblems(anonymise([header, sample(0)]))).toEqual([]);
  });
  it("reports a header neither anonymised nor synthetic", () => {
    expect(fixtureProblems([header]).join()).toContain("neither");
  });
  it("reports a player name that is not Joueur\\d{1,2}", () => {
    expect(fixtureProblems([{ ...header, synthetic: true }, sample(0)]).join()).toContain("placeholder");
  });
  it("reports a file over 400 KB", () => {
    const pad = Array.from({ length: 60_000 }, () => Math.random().toString(36).slice(2)).join("");
    const big = JSON.stringify({ allPlayers: [], pad });
    expect(fixtureProblems([{ ...header, synthetic: true }, { kind: "sample", t: 0, status: 200, body: big }]).join()).toContain("over");
  });
  it("measures the size the writer produces: one gzip member per line", () => {
    const many: RecordedLine[] = [{ ...header, synthetic: true }, ...Array.from({ length: 10_000 }, (_, i): RecordedLine => ({ kind: "gap", t: i, code: "EPIPE" }))];
    const single = gzipSync(many.map((l) => JSON.stringify(l)).join("\n")).length;
    expect(single).toBeLessThan(400 * 1024);
    expect(encodeRecording(many).length).toBeGreaterThan(400 * 1024);
    expect(fixtureProblems(many).join()).toContain("over");
  });
  it("every file of core/tests/fixtures/coach has no problem", () => {
    const dir = join(import.meta.dirname, "fixtures/coach");
    let files: string[] = [];
    try { files = readdirSync(dir).filter((f) => f.endsWith(".jsonl.gz")); } catch { /* no fixtures yet */ }
    for (const f of files) {
      expect(statSync(join(dir, f)).size, f).toBeLessThanOrEqual(400 * 1024);
      expect(fixtureProblems(readRecording(join(dir, f))), f).toEqual([]);
    }
  });
});

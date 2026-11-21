import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { encodeLcuRecording, readLcuRecording, type LcuRecordedLine } from "../../electron/coach/lcuRecorder.js";
import type { LcuRead } from "../coach/lcuData.js";
import { AnonymiseError } from "../coach/anonymise.js";
import { anonymiseLcu, lcuFixtureProblems, STATIC_KEEP } from "../coach/lcuAnonymise.js";
import { rawChampSelect, rawGameflow, rawPages, rawStatics, SECRET_PUUID } from "./coachLcuFixture.js";

const header: LcuRecordedLine = { kind: "header", v: 1, source: "lcu", startedAt: "2026-01-01T00:00:00.000Z", anonymised: false, synthetic: false, peer: null };
const sample = (read: LcuRead, body: unknown, t = 0): LcuRecordedLine => ({ kind: "sample", t, read, status: 200, body: JSON.stringify(body) });
const bodiesOf = (lines: LcuRecordedLine[], read: LcuRead): any[] =>
  lines.filter((l): l is Extract<LcuRecordedLine, { kind: "sample" }> => l.kind === "sample" && l.read === read).map((l) => JSON.parse(l.body));
const text = (lines: LcuRecordedLine[]): string => lines.map((l) => JSON.stringify(l)).join("\n");

/** A champion select whose five allies and five enemies each carry their own identity. */
function named(): any {
  const s = rawChampSelect();
  const people = ["Zed Fanatique", "Lux d'Or", "Paul Dupont", "Marie_Curie", "Bob", "Kaï Sorcier", "Mme Michu", "Jean-Pierre", "Chloé77", "Mordekaiser Fan"];
  [...s.myTeam, ...s.theirTeam].forEach((c: any, i: number) => {
    c.gameName = people[i];
    c.puuid = `real-puuid-${String(i).padStart(2, "0")}-${"x".repeat(30)}`;
    c.summonerId = 5_000_000 + i;
    c.tagLine = `T${i}${i}${i}9`;
  });
  return s;
}
const summonerOf = (puuid: string, name = "Zed Fanatique", summonerId = 5_000_000) =>
  ({ accountId: 42_424_242, displayName: name, gameName: name, internalName: name.toLowerCase(), puuid, summonerId, tagLine: "T0009", summonerLevel: 300 });

describe("anonymiseLcu", () => {
  it("replaces the puuid and the names everywhere, the same original by the same placeholder across reads", () => {
    const cs = named();
    const me = cs.myTeam[2];
    const out = anonymiseLcu([header, sample("champSelect", cs), sample("summoner", summonerOf(me.puuid, me.gameName, me.summonerId), 100), sample("gameflow", { gameData: { teamOne: [{ puuid: me.puuid, summonerId: me.summonerId }] } }, 200)]);
    expect(out[0]).toMatchObject({ kind: "header", anonymised: true, source: "lcu" });
    const blob = text(out);
    for (const c of [...cs.myTeam, ...cs.theirTeam]) {
      expect(blob).not.toContain(c.puuid);
      expect(blob).not.toContain(c.gameName);
    }
    const mine = bodiesOf(out, "champSelect")[0].myTeam[2];
    expect(mine.puuid).toBe(`p${"3".padStart(43, "0")}`);
    expect(mine.puuid).toMatch(/^p\d{43}$/);
    expect(mine.gameName).toBe("Joueur3");
    expect(mine.tagLine).toBe("TEST");
    expect(typeof mine.summonerId).toBe("number");
    expect(bodiesOf(out, "summoner")[0]).toMatchObject({ puuid: mine.puuid, gameName: "Joueur3", displayName: "Joueur3", tagLine: "TEST", summonerId: mine.summonerId, summonerLevel: 300 });
    expect(bodiesOf(out, "gameflow")[0].gameData.teamOne[0]).toEqual({ puuid: mine.puuid, summonerId: mine.summonerId });
    // Ten different players, ten different placeholders.
    const all = [...bodiesOf(out, "champSelect")[0].myTeam, ...bodiesOf(out, "champSelect")[0].theirTeam];
    expect(new Set(all.map((c: any) => c.puuid)).size).toBe(10);
    expect(new Set(all.map((c: any) => c.gameName)).size).toBe(10);
  });

  it("the fixture's own SECRET_PUUID is replaced, and the output has no problem", () => {
    const out = anonymiseLcu([header, sample("champSelect", rawChampSelect()), sample("summoner", { puuid: SECRET_PUUID, gameName: "Joueur1" }, 50)]);
    expect(text(out)).not.toContain("SECRET");
    const a = bodiesOf(out, "champSelect")[0].myTeam[0].puuid;
    expect(bodiesOf(out, "summoner")[0].puuid).toBe(a);
    expect(a).toBe(`p${"1".padStart(43, "0")}`);
    expect(lcuFixtureProblems(out)).toEqual([]);
  });

  it("the obfuscated keys and the empty or zero hidden values are handled", () => {
    const cs = rawChampSelect();
    cs.myTeam[0].obfuscatedPuuid = "OBFUSCATED-puuid-value-0123456789";
    cs.myTeam[0].obfuscatedSummonerId = 987_654_321;
    cs.myTeam[0].playerAlias = "Surnom Secret";
    cs.myTeam[0].accountId = "acct-ZZZ-1234";
    const out = anonymiseLcu([header, sample("champSelect", cs)]);
    const blob = text(out);
    for (const s of ["OBFUSCATED", "987654321", "Surnom Secret", "acct-ZZZ"]) expect(blob).not.toContain(s);
    const cell = bodiesOf(out, "champSelect")[0].myTeam[1];
    expect(cell.obfuscatedPuuid).toBe("");
    expect(cell.obfuscatedSummonerId).toBe(0);
  });

  it("a name hidden in an unknown field throws AnonymiseError", () => {
    const cs = named();
    cs.somethingNew = { note: "paul dupont was here" };
    expect(() => anonymiseLcu([header, sample("champSelect", cs)])).toThrow(AnonymiseError);
    const cs2 = named();
    cs2.myTeam[0].puuid = "real-puuid-00-" + "x".repeat(30);
    cs2.extra = ["prefix real-puuid-00-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx suffix"];
    expect(() => anonymiseLcu([header, sample("champSelect", cs2)])).toThrow(AnonymiseError);
  });

  it("a name under three characters is not searched", () => {
    const cs = rawChampSelect();
    cs.myTeam[0].gameName = "Vi";
    cs.note = "Vi";
    expect(() => anonymiseLcu([header, sample("champSelect", cs)])).not.toThrow();
  });

  it("a tag that is also the region is not a leak, the region is kept", () => {
    const cs = rawChampSelect();
    const out = anonymiseLcu([header, sample("champSelect", cs), sample("region", { locale: "fr_FR", region: "EUW", webLanguage: "fr", webRegion: "EUW" })]);
    expect(bodiesOf(out, "region")[0]).toMatchObject({ region: "EUW" });
    expect(bodiesOf(out, "champSelect")[0].myTeam[0].tagLine).toBe("TEST");
  });

  it("a page named « Smurf de Paul » becomes « Page 1 », « Grand Sage » stays", () => {
    const pages = rawPages([{ id: 1, name: "Smurf de Paul" }, { id: 2, name: "Grand Sage" }, { id: 3, name: "Smurf de Paul" }, { id: 4, name: "Ma page Garen" }]);
    const out = anonymiseLcu([header, sample("pages", pages)]);
    expect(bodiesOf(out, "pages")[0].map((p: any) => p.name)).toEqual(["Page 1", "Grand Sage", "Page 1", "Page 2"]);
    expect(text(out)).not.toContain("Smurf");
  });

  it("the client's preset page names that the style list also holds are not a leak", () => {
    const st = rawStatics();
    const out = anonymiseLcu([header, sample("pages", rawPages()), sample("styles", st.styles)]);
    expect(bodiesOf(out, "styles")[0].map((s: any) => s.name)).toContain("Précision");
    expect(bodiesOf(out, "pages")[0].map((p: any) => p.name)).toEqual(["Page 1", "Page 2"]);
  });

  it("names of champions, items and perks are not touched", () => {
    const st = rawStatics();
    const out = anonymiseLcu([header, sample("champions", st.champions), sample("items", st.items), sample("perks", st.perks)]);
    expect(bodiesOf(out, "champions")[0]).toEqual(st.champions);
    expect(bodiesOf(out, "items")[0]).toEqual(st.items);
    expect(bodiesOf(out, "perks")[0]).toEqual(st.perks);
  });

  it("items is cut to 40 entries, as the other static lists", () => {
    const many = Array.from({ length: 600 }, (_, i) => ({ id: 1000 + i, name: `Objet ${i}`, priceTotal: 100, from: [] }));
    const out = anonymiseLcu([header, sample("items", many), sample("champions", many), sample("perks", many), sample("styles", many), sample("pages", many.slice(0, 50))]);
    expect(STATIC_KEEP).toBe(40);
    for (const read of ["items", "champions", "perks", "styles"] as const) expect(bodiesOf(out, read)[0]).toHaveLength(40);
    expect(bodiesOf(out, "items")[0][0].id).toBe(1000);
    expect(bodiesOf(out, "pages")[0]).toHaveLength(50);
  });

  it("an object body of a static read is left alone, a body that is not JSON is dropped, a gap is kept", () => {
    const out = anonymiseLcu([header, { kind: "sample", t: 0, read: "phase", status: 200, body: "{oops" }, sample("phase", "ChampSelect", 5),
      { kind: "gap", t: 9, code: "status404" }, sample("region", { region: "EUW" }, 10)]);
    expect(out.map((l) => l.kind)).toEqual(["header", "sample", "gap", "sample"]);
    expect(bodiesOf(out, "phase")).toEqual(["ChampSelect"]);
  });

  it("does not modify its input and gives the same output twice", () => {
    const input = [header, sample("champSelect", named()), sample("gameflow", rawGameflow())];
    const frozen = JSON.stringify(input);
    const a = anonymiseLcu(input);
    expect(JSON.stringify(input)).toBe(frozen);
    expect(anonymiseLcu(input)).toEqual(a);
    // Running it on its own output is stable.
    expect(anonymiseLcu(a)).toEqual(a);
  });
});

describe("lcuFixtureProblems", () => {
  const okFile = (): LcuRecordedLine[] => anonymiseLcu([header, sample("champSelect", named()), sample("summoner", summonerOf("real-puuid-00-" + "x".repeat(30)), 10)]);

  it("is empty for an anonymised file", () => {
    expect(lcuFixtureProblems(okFile())).toEqual([]);
  });

  it("reports a raw file and a file with a real puuid", () => {
    const raw = [header, sample("champSelect", named())];
    const problems = lcuFixtureProblems(raw);
    expect(problems.join("\n")).toMatch(/neither anonymised nor synthetic/);
    expect(problems.join("\n")).toMatch(/puuid/);
    expect(lcuFixtureProblems([{ ...header, anonymised: true }, sample("summoner", { puuid: SECRET_PUUID })]).join("\n")).toMatch(/puuid/);
    expect(lcuFixtureProblems([{ ...header, anonymised: true }, sample("summoner", { obfuscatedPuuid: "real-one-0123456789" })]).join("\n")).toMatch(/puuid/);
  });

  it("accepts a synthetic file without anonymisation", () => {
    expect(lcuFixtureProblems([{ ...header, synthetic: true }, sample("phase", "Lobby")])).toEqual([]);
  });

  it("reports a missing header and a body that is not JSON", () => {
    expect(lcuFixtureProblems([sample("phase", "Lobby")]).join("\n")).toMatch(/header/);
    expect(lcuFixtureProblems([{ ...header, anonymised: true }, { kind: "sample", t: 0, read: "phase", status: 200, body: "{oops" }]).join("\n")).toMatch(/not JSON/);
  });

  it("reports a 500 KB file", () => {
    const big = [{ ...header, anonymised: true }, sample("pages", [{ id: 1, name: "Grand Sage", pad: randomBytes(450 * 1024).toString("base64") }])];
    expect(encodeLcuRecording(big).length).toBeGreaterThan(400 * 1024);
    expect(lcuFixtureProblems(big).join("\n")).toMatch(/over/);
  });

  it("every lcu-*.jsonl.gz of core/tests/fixtures/coach has no problem", () => {
    const dir = join(import.meta.dirname, "fixtures/coach");
    let files: string[] = [];
    try { files = readdirSync(dir).filter((f) => /^lcu-.+\.jsonl\.gz$/.test(f)); } catch { /* no fixtures yet */ }
    for (const f of files) expect(lcuFixtureProblems(readLcuRecording(join(dir, f))), f).toEqual([]);
  });
});

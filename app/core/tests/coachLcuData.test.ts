import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  EOG_DAMAGE_MAX, LCU_HOST, LCU_LOCKFILE, LCU_PATHS, LCU_USER, LOCKFILE_MAX_BYTES, PLATFORMS, RIFT_MAP, RIFT_QUEUES, pagePath,
  parseChampSelect, parseChampions, parseEog, parseGameflow, parseInventory, parseItems, parseLockfile, parsePages, parsePerks, parsePhase,
  parseRegion, parseStyles, parseSummoner,
} from "../coach/lcuData.js";
import { SECRET_PUUID, fullChampSelect, rawChampSelect, rawEog, rawGameflow, rawPages, rawStatics } from "./coachLcuFixture.js";

// Claim under test: lcuData.ts is the only place that knows the League client, and its parsers are a
// trust boundary: a body of any shape yields a bounded, validated value or null, never a throw, never an
// inherited field, and never an identity or a summoner spell of a champion-select cell.

const J = JSON.stringify;
const LOCK = "LeagueClient:12345:54321:AbCdEf_-1234:https";

/** Defines a non-enumerable field on Object.prototype for the length of `run`. */
function polluted<T>(key: string, value: unknown, run: () => T): T {
  Object.defineProperty(Object.prototype, key, { value, configurable: true, writable: true, enumerable: false });
  try { return run(); } finally { delete (Object.prototype as Record<string, unknown>)[key]; }
}

describe("the client's facts", () => {
  it("names the client, its lockfile and its paths in one place", () => {
    expect(LCU_HOST).toBe("127.0.0.1");
    expect(LCU_LOCKFILE).toBe("/Applications/League of Legends.app/Contents/LoL/lockfile");
    expect(LCU_USER).toBe("riot");
    expect(LOCKFILE_MAX_BYTES).toBe(256);
    expect(LCU_PATHS.champSelect).toBe("/lol-champ-select/v1/session");
    expect(LCU_PATHS.region).toBe("/riotclient/region-locale");
    expect(pagePath(42)).toBe("/lol-perks/v1/pages/42");
    expect(LCU_PATHS.eog).toBe("/lol-end-of-game/v1/eog-stats-block");
    expect(EOG_DAMAGE_MAX).toBe(1_000_000);
    expect(RIFT_MAP).toBe(11);
    expect([...RIFT_QUEUES].sort()).toEqual([400, 420, 430, 440, 490]);
    expect(RIFT_QUEUES.has(450)).toBe(false);
    expect(PLATFORMS).toHaveLength(17);
  });
});

describe("parseLockfile", () => {
  it("reads the port and the password of a well-formed lockfile", () => {
    expect(parseLockfile(LOCK)).toEqual({ port: 54321, password: "AbCdEf_-1234" });
    expect(parseLockfile(`${LOCK}\n`)).toEqual({ port: 54321, password: "AbCdEf_-1234" });
    expect(parseLockfile("LeagueClient:1:1024:abcdefgh:https")).toEqual({ port: 1024, password: "abcdefgh" });
    expect(parseLockfile("LeagueClient:1:65535:abcdefgh:https")?.port).toBe(65535);
    expect(parseLockfile(LOCK.padEnd(LOCKFILE_MAX_BYTES, " "))).not.toBeNull();
  });

  it("refuses anything else", () => {
    for (const bad of [
      "LeagueClient:12345:54321:AbCdEf_-1234", `${LOCK}:x`, "RiotClient:12345:54321:AbCdEf_-1234:https",
      "LeagueClient:12345:0:AbCdEf_-1234:https", "LeagueClient:12345:70000:AbCdEf_-1234:https", "LeagueClient:12345:5x:AbCdEf_-1234:https",
      "LeagueClient:12345:1023:AbCdEf_-1234:https", "LeagueClient:12345: 54321:AbCdEf_-1234:https", "LeagueClient:12345:0x2000:AbCdEf_-1234:https",
      "LeagueClient:12345:1e4:AbCdEf_-1234:https", "LeagueClient:12345:54321:short:https", "LeagueClient:12345:54321:AbCd Ef_-1234:https",
      `LeagueClient:12345:54321:${"a".repeat(129)}:https`, "LeagueClient:12345:54321:AbCdEf_-1234:http", "LeagueClient:12a45:54321:AbCdEf_-1234:https",
      "LeagueClient::54321:AbCdEf_-1234:https", LOCK.padEnd(300, " "), "",
    ]) expect(parseLockfile(bad)).toBeNull();
    expect(parseLockfile(undefined as never)).toBeNull();
  });
});

describe("parsePhase and parseGameflow", () => {
  it("maps the client's phase names", () => {
    expect(parsePhase('"ChampSelect"')).toBe("champSelect");
    expect(parsePhase('"InProgress"')).toBe("inProgress");
    expect(parsePhase('"GameStart"')).toBe("gameStart");
    expect(parsePhase('"None"')).toBe("none");
    expect(parsePhase('"ReadyCheck"')).toBe("readyCheck");
    for (const end of ["WaitingForStats", "PreEndOfGame", "EndOfGame"]) expect(parsePhase(J(end))).toBe("endOfGame");
    for (const other of ["Banana", "constructor", "__proto__", "toString", "champselect"]) expect(parsePhase(J(other))).toBe("other");
    for (const bad of ["42", "{oops", "null", '{"phase":"ChampSelect"}', ""]) expect(parsePhase(bad)).toBeNull();
  });

  it("reads the queue and the map of the session", () => {
    expect(parseGameflow(J(rawGameflow(420)))).toEqual({ queue: 420, map: 11 });
    expect(parseGameflow(J(rawGameflow(450, 12)))).toEqual({ queue: 450, map: 12 });
    expect(parseGameflow(J(rawGameflow(420.5)))).toBeNull();
    expect(parseGameflow(J({ ...rawGameflow(), map: undefined }))).toBeNull();
    expect(parseGameflow(J({ ...rawGameflow(), gameData: { queue: { id: "420" } } }))).toBeNull();
    expect(J(parseGameflow(J(rawGameflow())))).not.toContain("SECRET");
    for (const bad of ["null", "[]", "{oops"]) expect(parseGameflow(bad)).toBeNull();
  });
});

describe("parseChampSelect", () => {
  const view = (raw: unknown) => parseChampSelect(J(raw));

  it("reads my side, position, locked champion, the locked allies and the shown enemies", () => {
    expect(view(rawChampSelect())).toEqual({ timer: "banPick", side: "ORDER", position: "TOP", champion: 86, allies: [64, 103], enemies: [122] });
    expect(view(fullChampSelect())).toEqual({
      timer: "finalization", side: "ORDER", position: "TOP", champion: 86, allies: [64, 103, 222, 412], enemies: [122, 62, 1, 22, 875],
    });
  });

  it("keeps no identity and no summoner spell of any cell", () => {
    const raw = rawChampSelect();
    expect(J(raw)).toContain(SECRET_PUUID);
    for (const body of [raw, fullChampSelect()]) {
      const out = J(view(body));
      for (const leak of ["SECRET", "Joueur", "777", "spell", "EUW", "puuid", "summoner"]) expect(out).not.toContain(leak);
    }
  });

  it("names none of the identity or spell fields in its source", () => {
    const source = parseChampSelect.toString();
    for (const field of ["summonerId", "puuid", "gameName", "tagLine", "nameVisibilityType", "spell1Id", "spell2Id", "championPickIntent"]) {
      expect(source).not.toContain(field);
    }
    const file = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../coach/lcuData.ts"), "utf8");
    for (const field of ["summonerId", "gameName", "tagLine", "nameVisibilityType", "spell1Id", "spell2Id", "championPickIntent"]) {
      expect(file).not.toContain(field);
    }
  });

  it("a hover is not a pick", () => {
    const out = view(rawChampSelect());
    expect(out?.allies).not.toContain(51);
    expect(out?.allies).toHaveLength(2);
  });

  it("before my pick, champion is null even when my cell shows the hovered champion", () => {
    const raw = rawChampSelect();
    for (const turn of raw.actions) for (const a of turn) if (a.actorCellId === 2) a.completed = false;
    expect(raw.myTeam[2].championId).toBe(86);
    expect(view(raw)?.champion).toBeNull();
  });

  it("my cell showing no champion: the last of my completed picks wins, a ban or an enemy's pick never counts", () => {
    const raw = rawChampSelect();
    raw.myTeam[2].championId = 0;   // the cell's own id goes first once locked (B-I1): here it gives none
    raw.actions.push([{ actorCellId: 2, championId: 75, completed: true, type: "pick" }], [{ actorCellId: 2, championId: 99, completed: true, type: "ban" }]);
    expect(view(raw)?.champion).toBe(75);
    expect(view(rawChampSelect())?.allies).not.toContain(122);
    expect(view(rawChampSelect())?.champion).not.toBe(555);
  });

  it("a trade in finalization (actions unchanged, the cells swapped): my new champion and my ally's (B-I1)", () => {
    const raw = fullChampSelect();
    raw.myTeam[1].championId = 86;    // cell 1 locked Ahri (103) and traded with me
    raw.myTeam[2].championId = 103;   // I locked Garen (86): my cell now shows Ahri
    const before = J(raw.actions);
    expect(view(raw)).toEqual({
      timer: "finalization", side: "ORDER", position: "TOP", champion: 103, allies: [64, 86, 222, 412], enemies: [122, 62, 1, 22, 875],
    });
    expect(J(raw.actions)).toBe(before);
    // a cell's id that is not a champion id: the locked pick stands
    const odd = fullChampSelect();
    odd.myTeam[2].championId = 0;
    odd.myTeam[0].championId = "103";
    expect(view(odd)).toMatchObject({ champion: 86, allies: [64, 103, 222, 412] });
    // still nothing of identity or spells comes out of a traded body
    const out = J(view(raw));
    for (const leak of ["SECRET", "Joueur", "777", "spell", "EUW", "puuid", "summoner"]) expect(out).not.toContain(leak);
  });

  it("a cell without a cellId matches no action", () => {
    const raw = rawChampSelect();
    delete raw.myTeam[4].cellId;
    raw.actions.push([{ championId: 40, completed: true, type: "pick" }]);
    expect(view(raw)?.allies).toEqual([64, 103]);
  });

  it("reads the team, the position and the timer phase", () => {
    const cellOver = (o: Record<string, unknown>) => {
      const raw = rawChampSelect();
      Object.assign(raw.myTeam[2], o);
      return view(raw);
    };
    expect(cellOver({ team: 2 })?.side).toBe("CHAOS");
    expect(cellOver({ team: 3 })?.side).toBeNull();
    expect(cellOver({ team: "1" })?.side).toBeNull();
    expect(cellOver({ assignedPosition: "" })?.position).toBeNull();
    expect(cellOver({ assignedPosition: "utility" })?.position).toBe("UTILITY");
    expect(cellOver({ assignedPosition: "jungle" })?.position).toBe("JUNGLE");
    expect(cellOver({ assignedPosition: "middle" })?.position).toBe("MIDDLE");
    expect(cellOver({ assignedPosition: "bottom" })?.position).toBe("BOTTOM");
    expect(cellOver({ assignedPosition: "TOP" })?.position).toBeNull();
    expect(cellOver({ assignedPosition: "constructor" })?.position).toBeNull();
    const timer = (phase: unknown) => view(rawChampSelect({ timer: { phase } }))?.timer;
    expect(timer("PLANNING")).toBe("planning");
    expect(timer("FINALIZATION")).toBe("finalization");
    expect(timer("GAME_STARTING")).toBe("other");
    expect(timer("toString")).toBe("other");
    expect(view(rawChampSelect({ timer: undefined }))?.timer).toBe("other");
  });

  it("refuses a spectated select and a body whose shape changed", () => {
    const sixth = rawChampSelect();
    sixth.myTeam.push({ ...sixth.myTeam[0], cellId: 10 });
    const longTurn = rawChampSelect();
    longTurn.actions.push(Array.from({ length: 11 }, () => ({ type: "pick" })));
    const notMine = rawChampSelect({ localPlayerCellId: 7 });
    for (const raw of [
      rawChampSelect({ isSpectating: true }), sixth, rawChampSelect({ myTeam: [] }), rawChampSelect({ myTeam: [1, 2] }),
      rawChampSelect({ theirTeam: Array.from({ length: 6 }, () => ({})) }), rawChampSelect({ theirTeam: undefined }),
      rawChampSelect({ actions: {} }), rawChampSelect({ actions: Array.from({ length: 31 }, () => []) }), rawChampSelect({ actions: [[1]] }),
      rawChampSelect({ actions: [{}] }), longTurn, rawChampSelect({ localPlayerCellId: "2" }), rawChampSelect({ localPlayerCellId: 2.5 }), notMine,
    ]) expect(view(raw)).toBeNull();
    expect(view(rawChampSelect({ theirTeam: [] }))?.enemies).toEqual([]);
    expect(view(rawChampSelect({ actions: Array.from({ length: 30 }, () => []) }))?.champion).toBeNull();
  });

  it("a champion id that is not a positive integer is no champion", () => {
    const raw = rawChampSelect();
    raw.actions[3][1].championId = "86";
    raw.theirTeam[1].championId = -3;
    raw.theirTeam[2].championId = 2.5;
    raw.theirTeam[3].championId = "122";
    expect(view(raw)).toMatchObject({ champion: null, enemies: [122] });
  });

  it("reads no inherited field", () => {
    const body = J(rawChampSelect({ localPlayerCellId: undefined }));
    const viaProto = `{"__proto__":{"localPlayerCellId":2},${body.slice(1)}`;
    expect(JSON.parse(viaProto).localPlayerCellId).toBeUndefined();
    expect(parseChampSelect(viaProto)).toBeNull();
    expect(polluted("localPlayerCellId", 2, () => parseChampSelect(body))).toBeNull();
    expect(polluted("isSpectating", true, () => parseChampSelect(J(rawChampSelect({ isSpectating: undefined }))))).not.toBeNull();
    const noTeam = rawChampSelect();
    delete noTeam.myTeam[2].team;
    expect(polluted("team", 1, () => parseChampSelect(J(noTeam)))?.side).toBeNull();
  });

  it("never throws", () => {
    for (const bad of ["null", "[]", '"x"', "{oops", "", "1", "[".repeat(100_000)]) expect(parseChampSelect(bad)).toBeNull();
    expect(parseChampSelect(undefined as never)).toBeNull();
  });
});

describe("the client's own lists", () => {
  const s = rawStatics();

  it("champions: id → alias key and cleaned display name", () => {
    const map = parseChampions(J(s.champions));
    expect(map.size).toBe(10);
    expect(map.get(86)).toEqual({ key: "Garen", name: "Garen" });
    expect(map.get(62)).toEqual({ key: "MonkeyKing", name: "Wukong" });
    expect(map.get(64)).toEqual({ key: "LeeSin", name: "Lee Sin" });
    const hostile = parseChampions(J([...s.champions, { id: 7, alias: "Leblanc", name: "<b>x</b>‮" },
      { id: 9, alias: "Fiddle Sticks", name: "Fiddlesticks" }, { id: -1, alias: "None", name: "Aucun" }, { id: 8, alias: "", name: "x" }, "x", null]));
    expect(hostile.get(7)).toEqual({ key: "Leblanc", name: null });
    expect(hostile.has(9)).toBe(false);
    expect(hostile.has(-1)).toBe(false);
    expect(hostile.has(8)).toBe(false);
    expect(hostile.size).toBe(11);
    expect(parseChampions(J(Array.from({ length: 401 }, (_, i) => ({ id: i + 1, alias: "A", name: "A" })))).size).toBe(0);
    expect(parseChampions(J(Array.from({ length: 400 }, (_, i) => ({ id: i + 1, alias: "A", name: "A" })))).size).toBe(400);
    for (const bad of ["{oops", "{}", "null"]) expect(parseChampions(bad).size).toBe(0);
  });

  it("items: name, total price and components; a malformed entry drops only itself", () => {
    const map = parseItems(J(s.items));
    expect(map.size).toBe(8);
    expect(map.get(3078)).toEqual({ id: 3078, name: "Trinité", price: 3333, components: [3057, 3067] });
    expect(map.get(1055)).toEqual({ id: 1055, name: "Lame de Doran", price: 450, components: [] });
    const extra = [
      { id: 4001, name: "Lame‮", priceTotal: 100 }, { id: 4002, name: "Gratuit", priceTotal: -1 },
      { id: 4003, name: "Énorme", priceTotal: 100, from: [1, 2, 3, 4, 5, 6, 7] }, { id: 4004, name: "Sans recette", priceTotal: 20_000 },
      { id: 1_000_000, name: "Trop loin", priceTotal: 1 }, { id: 4005, name: "Cher", priceTotal: 20_001 }, { id: 4006, name: "Mal", priceTotal: 1, from: null },
      { id: 4007, name: "Composant faux", priceTotal: 1, from: [0] }, { id: 4008, name: "<script>", priceTotal: 1 },
    ];
    const hostile = parseItems(J([...s.items, ...extra]));
    expect(extra.map((e) => e.id).filter((id) => hostile.has(id))).toEqual([4004]);
    expect(hostile.get(4004)?.components).toEqual([]);
    expect(hostile.size).toBe(9);
    expect(parseItems(J(Array.from({ length: 1501 }, (_, i) => ({ id: i + 1, name: "Objet", priceTotal: 1 })))).size).toBe(0);
    for (const bad of ["{oops", "{}", "null"]) expect(parseItems(bad).size).toBe(0);
  });

  it("perks keep their id when the name is refused; styles are ids", () => {
    const perks = parsePerks(J([...s.perks, { id: 9999, name: "Conquérant‍" }, { id: 0, name: "Zéro" }, { id: "8010", name: "x" }]));
    expect(perks.get(8010)).toBe("Conquérant");
    expect(perks.get(9104)).toBe("Légende : alacrité");
    expect(perks.get(8437)).toBe("Poigne de l'immortel");
    expect(perks.has(9999)).toBe(true);
    expect(perks.get(9999)).toBeNull();
    expect(perks.size).toBe(15);
    expect(parsePerks(J(Array.from({ length: 401 }, (_, i) => ({ id: i + 1, name: "R" })))).size).toBe(0);
    expect([...parseStyles(J(s.styles))].sort()).toEqual([8000, 8100, 8200, 8300, 8400]);
    expect(parseStyles(J([...s.styles, { id: "8500" }, { id: -2 }, 7])).size).toBe(5);
    expect(parseStyles(J(Array.from({ length: 13 }, (_, i) => ({ id: i + 1 })))).size).toBe(0);
    for (const bad of ["{oops", "{}"]) { expect(parsePerks(bad).size).toBe(0); expect(parseStyles(bad).size).toBe(0); }
  });
});

describe("pages, inventory, summoner and region", () => {
  it("pages keep current, styles and perks; one malformed page refuses the list", () => {
    expect(parsePages(J(rawPages()))).toEqual([
      { id: 1001, name: "Ma page Garen", editable: true, current: true, primary: 8000, sub: 8400, perks: [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001] },
      { id: 50, name: "Précision", editable: false, current: false, primary: 8000, sub: 8400, perks: [8008, 9111, 9104, 8014, 8446, 8429, 5005, 5008, 5001] },
    ]);
    expect(parsePages(J(rawPages([{ id: 12, name: "<b>‮", selectedPerkIds: undefined }])))).toEqual([
      { id: 12, name: "<b>", editable: true, current: false, primary: 8000, sub: 8400, perks: [] },
    ]);
    expect(parsePages(J(rawPages([{ id: 12, name: "​" }])))?.[0].name).toBe("");
    expect(parsePages("[]")).toEqual([]);
    const twelve = [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001, 5007, 5010, 5013];
    expect(parsePages(J(rawPages([{ id: 3, selectedPerkIds: twelve }])))?.[0].perks).toEqual(twelve);
    for (const over of [{ id: "12" }, { id: 0 }, { name: 3 }, { isEditable: "true" }, { current: undefined }, { primaryStyleId: 8000.5 },
      { subStyleId: null }, { selectedPerkIds: [8010, "9111"] }, { selectedPerkIds: {} }, { selectedPerkIds: null },
      { selectedPerkIds: [8010, 0] }, { selectedPerkIds: [8010, -5005] }, { selectedPerkIds: Array.from({ length: 13 }, () => 5008) }]) {
      expect(parsePages(J(rawPages([{ id: 1, name: "ok" }, { id: 2, name: "ok", ...over }])))).toBeNull();
    }
    expect(parsePages(J(rawPages(Array.from({ length: 101 }, (_, i) => ({ id: i + 1 })))))).toBeNull();
    expect(parsePages(J(rawPages(Array.from({ length: 100 }, (_, i) => ({ id: i + 1 })))))).toHaveLength(100);
    for (const bad of ["{oops", "{}", "null", "[1]"]) expect(parsePages(bad)).toBeNull();
  });

  it("inventory is the owned page count", () => {
    expect(parseInventory(J({ ownedPageCount: 5 }))).toBe(5);
    expect(parseInventory(J({ ownedPageCount: 0 }))).toBe(0);
    for (const n of [500, 101, -1, 2.5, "5", null]) expect(parseInventory(J({ ownedPageCount: n }))).toBeNull();
    expect(polluted("ownedPageCount", 5, () => parseInventory("{}"))).toBeNull();
    expect(parseInventory("{oops")).toBeNull();
  });

  it("the summoner is an opaque puuid and nothing else", () => {
    expect(SECRET_PUUID).toHaveLength(44);
    expect(SECRET_PUUID).toContain("SECRET");
    expect(parseSummoner(J({ puuid: SECRET_PUUID, gameName: "Joueur1", tagLine: "EUW", summonerId: 777, summonerLevel: 120 }))).toBe(SECRET_PUUID);
    for (const p of ["a".repeat(10), "a".repeat(39), "a".repeat(101), `${SECRET_PUUID}/x`, `${SECRET_PUUID} `, 42]) {
      expect(parseSummoner(J({ puuid: p }))).toBeNull();
    }
    expect(parseSummoner(J({ puuid: "a".repeat(100) }))).toBe("a".repeat(100));
    expect(polluted("puuid", SECRET_PUUID, () => parseSummoner("{}"))).toBeNull();
    expect(parseSummoner("{oops")).toBeNull();
  });

  it("the region maps to a Riot platform", () => {
    expect(parseRegion(J({ locale: "fr_FR", region: "EUW", webLanguage: "fr", webRegion: "euw" }))).toBe("euw1");
    const table: Record<string, string> = {
      EUW: "euw1", EUNE: "eun1", NA: "na1", KR: "kr", JP: "jp1", BR: "br1", LAN: "la1", LAS: "la2", OCE: "oc1", TR: "tr1", RU: "ru",
      ME: "me1", PH: "ph2", SG: "sg2", TH: "th2", TW: "tw2", VN: "vn2",
    };
    for (const [region, platform] of Object.entries(table)) expect(parseRegion(J({ region }))).toBe(platform);
    expect(new Set(Object.values(table))).toEqual(new Set(PLATFORMS));
    for (const region of ["XX", "euw", "constructor", "__proto__", "", 1, null]) expect(parseRegion(J({ region }))).toBeNull();
    expect(parseRegion("{oops")).toBeNull();
  });
});

describe("parseEog (to confirm (plan 24 T14))", () => {
  const WANT = { champion: 86, seconds: 1201, damage: 12000, teamDamage: 40000 };
  /** rawEog() with `edit` applied to a copy. */
  const edited = (edit: (b: any) => void): string => { const b = rawEog(); edit(b); return J(b); };
  const mates = (b: any): any[] => b.teams[0].players;

  it("reads the champion, the length, my damage to champions and my team's", () => {
    const got = parseEog(J(rawEog()));
    expect(got).toEqual(WANT);
    // No identity, no game id, no spell survives the parse.
    const text = J(got);
    for (const s of ["SECRET", "Pseudo", "7123456789", "777", "spell", "EUW"]) expect(text).not.toContain(s);
  });

  it("finds the player's team in either place and rounds the damage", () => {
    expect(parseEog(edited((b) => b.teams.reverse()))).toEqual(WANT);
    expect(parseEog(edited((b) => {
      b.localPlayer.stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS = 12000.4;
      mates(b)[0].stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS = 12000.4;
      mates(b)[1].stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS = 8000.3;
    }))).toEqual({ ...WANT, teamDamage: 40001 });
    expect(parseEog(edited((b) => { b.teams[0].players = [b.localPlayer]; }))).toEqual({ ...WANT, teamDamage: 12000 });
    expect(parseEog(edited((b) => { b.gameLength = 0; }))).toEqual({ ...WANT, seconds: 0 });
    expect(parseEog(edited((b) => { b.gameLength = 14_400; }))).toEqual({ ...WANT, seconds: 14_400 });
  });

  it("reads none of the identities: changing them changes nothing", () => {
    const changed = edited((b) => {
      for (const p of [b.localPlayer, ...b.teams.flatMap((t: any) => t.players)]) {
        for (const k of ["summonerName", "riotIdGameName", "riotIdTagLine", "puuid", "summonerId", "spell1Id", "spell2Id", "items", "championName", "perks"]) delete p[k];
      }
      delete b.gameId;
      b.teams[1].players = [{}];   // the other team's players are never read
    });
    expect(parseEog(changed)).toEqual(WANT);
  });

  it("refuses a body of the wrong shape, each fault alone", () => {
    const refused: Array<[string, string]> = [
      ["both teams are mine", edited((b) => { b.teams[1].isPlayerTeam = true; })],
      ["neither team is mine", edited((b) => { b.teams[0].isPlayerTeam = false; })],
      ["isPlayerTeam is not true itself", edited((b) => { b.teams[0].isPlayerTeam = "true"; })],
      ["three teams", edited((b) => { b.teams.push({ ...b.teams[1] }); })],
      ["one team", edited((b) => { b.teams.pop(); })],
      ["teams not a list", edited((b) => { b.teams = { 0: b.teams[0], 1: b.teams[1] }; })],
      ["six players", edited((b) => { mates(b).push({ ...mates(b)[4] }); })],
      ["no player", edited((b) => { b.teams[0].players = []; })],
      ["a player that is not an object", edited((b) => { mates(b)[3] = 6000; })],
      ["my damage as a string", edited((b) => { b.localPlayer.stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS = "12000"; })],
      ["a mate's damage as a string", edited((b) => { mates(b)[2].stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS = "10000"; })],
      ["my damage negative", edited((b) => { b.localPlayer.stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS = -1; })],
      ["a mate's damage negative", edited((b) => { mates(b)[1].stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS = -1; })],
      ["my damage above the bound", edited((b) => { b.localPlayer.stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS = 2e6; })],
      ["a mate's damage above the bound", edited((b) => { mates(b)[4].stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS = 2e6; })],
      ["a mate without stats", edited((b) => { delete mates(b)[4].stats; })],
      ["a game of 20 000 s", edited((b) => { b.gameLength = 20000; })],
      ["a negative length", edited((b) => { b.gameLength = -1; })],
      ["a length that is not an integer", edited((b) => { b.gameLength = 1201.5; })],
      ["champion 0", edited((b) => { b.localPlayer.championId = 0; })],
      ["champion 86.5", edited((b) => { b.localPlayer.championId = 86.5; })],
      ["no local player", edited((b) => { delete b.localPlayer; })],
      ["my team below my own damage", edited((b) => { mates(b).forEach((p: any, i: number) => { p.stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS = [3000, 2000, 2000, 1000, 1000][i]; }); })],
      ["null", "null"], ["a list", "[]"], ["a string", '"x"'], ["not JSON", "{oops"], ["empty", ""],
    ];
    for (const [why, body] of refused) {
      expect(() => parseEog(body), why).not.toThrow();
      expect(parseEog(body), why).toBeNull();
    }
    expect(parseEog(undefined as unknown as string)).toBeNull();
    // The bound itself is a damage; one more is not.
    const atBound = (d: number) => edited((b) => { b.localPlayer.stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS = d; mates(b)[0].stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS = d; });
    expect(parseEog(atBound(EOG_DAMAGE_MAX))).toEqual({ ...WANT, damage: EOG_DAMAGE_MAX, teamDamage: EOG_DAMAGE_MAX + 28_000 });
    expect(parseEog(atBound(EOG_DAMAGE_MAX + 1))).toBeNull();
  });

  it("reads own fields only, never an inherited one", () => {
    const { gameLength: _drop, ...rest } = rawEog();
    const body = `{"__proto__":{"gameLength":1201},${J(rest).slice(1)}`;
    expect(Object.hasOwn(JSON.parse(body), "gameLength")).toBe(false);
    expect(parseEog(body)).toBeNull();
    expect(polluted("gameLength", 1201, () => parseEog(J(rest)))).toBeNull();
    // An inherited isPlayerTeam would make both teams mine.
    expect(polluted("isPlayerTeam", true, () => parseEog(edited((b) => { delete b.teams[1].isPlayerTeam; })))).toEqual(WANT);
    // An inherited damage would stand for a mate's missing one.
    expect(polluted("TOTAL_DAMAGE_DEALT_TO_CHAMPIONS", 0, () => parseEog(edited((b) => { delete mates(b)[4].stats.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS; })))).toBeNull();
    expect(polluted("localPlayer", rawEog().localPlayer, () => parseEog(edited((b) => { delete b.localPlayer; })))).toBeNull();
  });
});

describe("one file knows the client's paths", () => {
  const appDir = join(dirname(fileURLToPath(import.meta.url)), "../..");
  const LCU_PATH = /["'`]\/lol-/;
  function sources(dir: string, out: string[] = []): string[] {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "tests" && e.name !== "node_modules") sources(p, out); }
      else if (/\.c?ts$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
    }
    return out;
  }
  const holders = (files: string[], read: (f: string) => string): string[] => files.filter((f) => LCU_PATH.test(read(f)));

  it(`lcuData.ts holds the only "/lol- of app/{core,electron} outside tests/`, () => {
    const files = [...sources(join(appDir, "core")), ...sources(join(appDir, "electron"))];
    expect(files.length).toBeGreaterThan(50);
    expect(holders(files, (f) => readFileSync(f, "utf8")).map((f) => relative(appDir, f))).toEqual([join("core", "coach", "lcuData.ts")]);
  });

  it("the scan would catch a path written elsewhere", () => {
    const planted = new Map([["a.ts", 'get("/lol-perks/v1/pages")'], ["b.ts", "`/lol-x/${id}`"], ["c.ts", "// the lol-perks pages"]]);
    expect(holders([...planted.keys()], (f) => planted.get(f)!)).toEqual(["a.ts", "b.ts"]);
  });
});

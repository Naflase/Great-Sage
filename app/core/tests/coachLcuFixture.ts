// Test-only bodies of the League client (LCU), in the shape public documentation gives (to confirm
// (T19) against a recording). Every champion-select cell carries a puuid, a summoner id, a Riot ID and
// two summoner spells on purpose: the parsers must read none of them.

/** 44 characters, a valid puuid shape, "SECRET" inside so a leak is easy to find. */
export const SECRET_PUUID = `SECRET-puuid-${"0".repeat(31)}`;

const IDENTITY = { puuid: SECRET_PUUID, summonerId: 777, gameName: "Joueur1", tagLine: "EUW", spell1Id: 4, spell2Id: 14 };

/** One `myTeam` / `theirTeam` cell. */
function cell(cellId: number, team: 1 | 2, assignedPosition: string, championId: number, championPickIntent = 0): Record<string, unknown> {
  return {
    cellId, team, assignedPosition, championId, championPickIntent, selectedSkinId: championId * 1000, wardSkinId: -1,
    nameVisibilityType: "VISIBLE", obfuscatedPuuid: "", obfuscatedSummonerId: 0, ...IDENTITY,
  };
}

let nextAction = 1;
function action(actorCellId: number, type: "ban" | "pick", championId: number, completed: boolean): Record<string, unknown> {
  return { id: nextAction++, actorCellId, championId, completed, type, isAllyAction: actorCellId < 5, isInProgress: !completed, pickTurn: 1 };
}

const bans = (): Record<string, unknown>[] => [action(0, "ban", 157, true), action(1, "ban", 238, true), action(2, "ban", 555, true), action(3, "ban", 84, true), action(4, "ban", 11, true),
  action(5, "ban", 145, true), action(6, "ban", 233, true), action(7, "ban", 897, true), action(8, "ban", 266, true), action(9, "ban", 950, true)];

function session(phase: string, myTeam: unknown[], theirTeam: unknown[], actions: unknown[][]): Record<string, unknown> {
  return {
    actions, allowBattleBoost: false, allowDuplicatePicks: false, allowLockedEvents: false, allowRerolling: false, allowSkinSelection: true,
    bans: { myTeamBans: [157, 238, 555, 84, 11], theirTeamBans: [145, 233, 897, 266, 950], numBans: 10 },
    benchChampions: [], benchEnabled: false, boostableSkinCount: 1, chatDetails: { mucJwtDto: { channelClaim: "", domain: "", jwt: "", targetRegion: "" }, multiUserChatId: "", multiUserChatPassword: "" },
    counter: 12, gameId: 7000000001, hasSimultaneousBans: true, hasSimultaneousPicks: false, isCustomGame: false, isSpectating: false,
    localPlayerCellId: 2, lockedEventIndex: -1, myTeam, pickOrderSwaps: [], recoveryCounter: 0, rerollsRemaining: 0, skipChampionSelect: false,
    theirTeam, timer: { adjustedTimeLeftInPhase: 27000, internalNowInEpochMs: 1_763_700_000_000, isInfinite: false, phase, totalTimeInPhase: 30000 }, trades: [],
  };
}

/**
 * A ranked draft in BAN_PICK. I am cell 2 (top, Garen locked); cell 0 locked Lee Sin, cell 1 Ahri;
 * cell 3 has an uncompleted pick of 51 (a hover); the enemy side shows Darius only.
 */
export function rawChampSelect(over: Record<string, unknown> = {}): any {
  const myTeam = [cell(0, 1, "jungle", 64), cell(1, 1, "middle", 103), cell(2, 1, "top", 86), cell(3, 1, "bottom", 0, 51), cell(4, 1, "utility", 0)];
  const theirTeam = [cell(5, 2, "", 122), cell(6, 2, "", 0), cell(7, 2, "", 0), cell(8, 2, "", 0), cell(9, 2, "", 0)];
  const actions = [bans(), [action(0, "pick", 64, true)], [action(5, "pick", 122, true)], [action(1, "pick", 103, true), action(2, "pick", 86, true)],
    [action(3, "pick", 51, false), action(4, "pick", 0, false)], [action(6, "pick", 0, false), action(7, "pick", 0, false)]];
  return { ...session("BAN_PICK", myTeam, theirTeam, actions), ...over };
}

/** The same draft in FINALIZATION, all ten champions locked. */
export function fullChampSelect(): any {
  const myTeam = [cell(0, 1, "jungle", 64), cell(1, 1, "middle", 103), cell(2, 1, "top", 86), cell(3, 1, "bottom", 222), cell(4, 1, "utility", 412)];
  const theirTeam = [cell(5, 2, "", 122), cell(6, 2, "", 62), cell(7, 2, "", 1), cell(8, 2, "", 22), cell(9, 2, "", 875)];
  const actions = [bans(), [action(0, "pick", 64, true)], [action(5, "pick", 122, true), action(6, "pick", 62, true)],
    [action(1, "pick", 103, true), action(2, "pick", 86, true)], [action(7, "pick", 1, true), action(8, "pick", 22, true)],
    [action(3, "pick", 222, true), action(4, "pick", 412, true)], [action(9, "pick", 875, true)]];
  return session("FINALIZATION", myTeam, theirTeam, actions);
}

/** `/lol-gameflow/v1/session` in champion select. */
export function rawGameflow(queue = 420, map = 11): any {
  return {
    phase: "ChampSelect",
    gameClient: { observerServerIp: "", observerServerPort: 0, running: false, serverIp: "", serverPort: 0, visible: false },
    gameData: {
      gameId: 7000000001, gameName: "", isCustomGame: false, password: "", playerChampionSelections: [], spectatorsAllowed: false,
      queue: { id: queue, mapId: map, gameMode: "CLASSIC", type: "RANKED_SOLO_5x5", isRanked: queue === 420 || queue === 440, description: "" },
      teamOne: [{ puuid: SECRET_PUUID, summonerId: 777 }], teamTwo: [],
    },
    map: { id: map, name: "Faille de l'invocateur", gameMode: "CLASSIC", mapStringId: "SR", isRGM: false },
  };
}

const champion = (id: number, name: string, alias: string) => ({ id, name, alias, squarePortraitPath: `/lol-game-data/assets/v1/champion-icons/${id}.png`, roles: [] });
const item = (id: number, name: string, priceTotal: number, from: number[] = []) =>
  ({ id, name, description: "", active: false, inStore: true, from, to: [], categories: [], maxStacks: 1, price: priceTotal, priceTotal, iconPath: "" });
const perk = (id: number, name: string) => ({ id, name, majorChangePatchVersion: "", tooltip: "", shortDesc: "", longDesc: "", iconPath: "" });
const style = (id: number, name: string) => ({ id, name, idName: name, tooltip: "", iconPath: "", allowedSubStyles: [], slots: [] });

/** The client's own lists: champion summary, items, perks and styles, in French. */
export function rawStatics(): { champions: any; items: any; perks: any; styles: any } {
  return {
    champions: [champion(86, "Garen", "Garen"), champion(122, "Darius", "Darius"), champion(64, "Lee Sin", "LeeSin"), champion(103, "Ahri", "Ahri"),
      champion(222, "Jinx", "Jinx"), champion(412, "Thresh", "Thresh"), champion(875, "Sett", "Sett"), champion(62, "Wukong", "MonkeyKing"),
      champion(1, "Annie", "Annie"), champion(22, "Ashe", "Ashe")],
    items: [item(1054, "Bouclier de Doran", 450), item(1055, "Lame de Doran", 450), item(2003, "Potion de soin", 50), item(3057, "Brillance", 700),
      item(3067, "Bracelet de Kindlegem", 400), item(3078, "Trinité", 3333, [3057, 3067]), item(6631, "Briseur de foulées", 3300),
      item(3053, "Gage de Sterak", 3200)],
    perks: [perk(8010, "Conquérant"), perk(8437, "Poigne de l'immortel"), perk(8008, "Rythme fatal"), perk(9111, "Triomphe"),
      perk(9104, "Légende : alacrité"), perk(8014, "Coup de grâce"), perk(8444, "Second souffle"), perk(8242, "Inébranlable"),
      perk(8446, "Démolition"), perk(8429, "Conditionnement"), perk(8451, "Envahissement"), perk(5005, "Vitesse d'attaque"),
      perk(5008, "Force adaptative"), perk(5001, "PV croissants")],
    styles: [style(8000, "Précision"), style(8100, "Domination"), style(8200, "Sorcellerie"), style(8300, "Inspiration"), style(8400, "Volonté")],
  };
}

const PAGE = {
  autoModifiedSelections: [], current: false, id: 0, isActive: false, isDeletable: true, isEditable: true, isRecommendationOverride: false,
  isTemporary: false, isValid: true, lastModified: 1_763_600_000_000, name: "", order: 0, primaryStyleId: 8000, recommendationChampionId: 0,
  selectedPerkIds: [8010, 9111, 9104, 8014, 8444, 8242, 5005, 5008, 5001], subStyleId: 8400, uiPerks: [],
};

/** A game id of ten digits: the anonymiser must replace it and then find it nowhere. */
export const SECRET_GAME_ID = 7123456789;

/** One end-of-game player, named `Pseudo<n>`: the same identity fields as `localPlayer`, never a `Joueur<n>` placeholder. */
function eogPlayer(n: number, championId: number, damage: number): Record<string, unknown> {
  const name = `Pseudo${n}`;
  return {
    championId, summonerName: name, riotIdGameName: name, riotIdTagLine: "EUW", puuid: `SECRET-puuid-${String(n).padStart(31, "0")}`,
    summonerId: 7_770_000 + n, spell1Id: 4, spell2Id: 12, items: [1054], stats: { TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: damage, WARD_PLACED: 9 },
  };
}

/**
 * `/lol-end-of-game/v1/eog-stats-block` (to confirm (plan 24 T14)) of a won ranked game of 20:01 on Garen: my damage to
 * champions 12 000, my team's 40 000. Every player carries a name, a Riot ID, a puuid, a summoner id, spells and items on
 * purpose: the parser must read none of them, the anonymiser must replace every identity.
 */
export function rawEog(over: Record<string, unknown> = {}): any {
  const localPlayer = (): Record<string, unknown> => ({
    championId: 86, summonerName: "Pseudo1", riotIdGameName: "Pseudo1", riotIdTagLine: "EUW", puuid: SECRET_PUUID, summonerId: 777,
    spell1Id: 4, spell2Id: 14, items: [3078], stats: { TOTAL_DAMAGE_DEALT_TO_CHAMPIONS: 12000, WARD_PLACED: 9 },
  });
  const mine = [localPlayer(), eogPlayer(2, 64, 8000), eogPlayer(3, 103, 10000), eogPlayer(4, 222, 6000), eogPlayer(5, 412, 4000)];
  const theirs = [eogPlayer(6, 122, 9000), eogPlayer(7, 62, 11000), eogPlayer(8, 1, 7000), eogPlayer(9, 22, 5000), eogPlayer(10, 875, 3000)];
  return {
    gameId: SECRET_GAME_ID, reportGameId: SECRET_GAME_ID, gameLength: 1201, gameMode: "CLASSIC", queueType: "RANKED_SOLO_5x5", ranked: true,
    localPlayer: localPlayer(),
    teams: [
      { teamId: 100, isPlayerTeam: true, isWinningTeam: true, players: mine },
      { teamId: 200, isPlayerTeam: false, isWinningTeam: false, players: theirs },
    ],
    ...over,
  };
}

/**
 * `/lol-perks/v1/pages`: each given entry is laid over a full editable page. Default: the user's own
 * current page and one preset page the client does not let anyone edit.
 */
export function rawPages(pages?: Array<Record<string, unknown>>): any {
  const given = pages ?? [
    { id: 1001, name: "Ma page Garen", current: true, order: 0 },
    { id: 50, name: "Précision", isEditable: false, isDeletable: false, order: 1,
      selectedPerkIds: [8008, 9111, 9104, 8014, 8446, 8429, 5005, 5008, 5001] },
  ];
  return given.map((p) => ({ ...PAGE, ...p }));
}

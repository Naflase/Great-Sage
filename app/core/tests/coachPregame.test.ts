import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "../i18n.js";
import { EMPTY_BUILDS, buildKey, loadBuilds, type Builds } from "../coach/buildTable.js";
import { parseChampions, parseChampSelect, parseItems, parsePerks, parseStyles, type ChampSelectView } from "../coach/lcuData.js";
import { planOf, type ClientLists, type RunePick } from "../coach/matchPlan.js";
import { planCard, planRows, type CardView, type ProfileRows } from "../coach/card.js";
import type { CoachFunction } from "../coach/settings.js";
import type { CoachJpKey } from "../coach/lines.js";
import type { LessonKind } from "../coach/postgame.js";
import { PREGAME_START, matchPlanFrom, offerOpen, offeredPick, stepPregame, type ImportResult, type PregameCtx, type PregameInput, type PregameState } from "../coach/pregame.js";
import { fullChampSelect, rawChampSelect, rawStatics } from "./coachLcuFixture.js";
import { TEST_BUILDS_FILE, testBuilds } from "./coachBuildFixture.js";
import { placeholderModel } from "./coachWinFixture.js";

// planCard is the real one, wrapped so that one test can stand for a card whose offer row the six-row limit cut.
vi.mock("../coach/card.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../coach/card.js")>();
  return { ...real, planCard: vi.fn(real.planCard) };
});

// Claim under test: the pre-game session shows the card and says one phrase per moment (the plan, the rune
// import's outcome, the first percentage), updates the card silently otherwise, and hands on the plan only for
// the champion actually played.

const J = JSON.stringify;
const statics = rawStatics();
const lists = (): ClientLists => ({
  champions: parseChampions(J(statics.champions)), items: parseItems(J(statics.items)),
  perks: parsePerks(J(statics.perks)), styles: parseStyles(J(statics.styles)),
});
const GAREN = 86, DARIUS = 122, LEE = 64, AHRI = 103, JINX = 222, THRESH = 412, SETT = 875, WUKONG = 62, ANNIE = 1, ASHE = 22;

/** The context the wiring gives: the client's lists, the table, a model, every function on but `off`. */
function ctx(over: Partial<PregameCtx> = {}, off: readonly CoachFunction[] = []): PregameCtx {
  return { lists: lists(), builds: testBuilds(), model: placeholderModel(), on: (f) => !off.includes(f), lessons: () => [], ...over };
}

const view = (raw: unknown): ChampSelectView => parseChampSelect(J(raw))!;
const select = (raw: unknown = rawChampSelect()): PregameInput => ({ type: "select", view: view(raw) });

/**
 * A champion-select body in the client's shape: I am cell 2 (top); the four allies sit in cells 0, 1, 3, 4
 * (0 = nothing locked); the enemy side shows `enemies`. Built over the fixture's cells, identities included.
 */
function draft(o: { phase: "BAN_PICK" | "FINALIZATION"; me: number; allies: number[]; enemies: number[] }): any {
  const base = rawChampSelect();
  const mine = [o.allies[0], o.allies[1], o.me, o.allies[2], o.allies[3]];
  const myTeam = base.myTeam.map((c: any, i: number) => ({ ...c, championId: mine[i], championPickIntent: 0 }));
  const theirTeam = base.theirTeam.map((c: any, i: number) => ({ ...c, championId: o.enemies[i] ?? 0 }));
  const picks = mine.map((id, cell) => ({ id: 100 + cell, actorCellId: cell, championId: id, completed: id !== 0, type: "pick", isAllyAction: true, isInProgress: id === 0, pickTurn: 1 }));
  return { ...base, myTeam, theirTeam, actions: [base.actions[0], picks], timer: { ...base.timer, phase: o.phase } };
}

/** The client's answers arrive about every second, 0 to 300 ms late; seeded so a failure replays. */
function pollTimes(n: number, start = 0, seed = 11): number[] {
  const out: number[] = [];
  let t = start, x = seed;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    t += 1000 + (x % 301);
    out.push(t);
  }
  return out;
}

interface Out { at: number; input: PregameInput["type"]; card?: CardView | null; say?: CoachJpKey; hasCard: boolean }
/** Steps the inputs in time order from `from`; returns every output and the last state. */
function play(steps: Array<{ at: number; input: PregameInput }>, c: PregameCtx = ctx(), from: PregameState = PREGAME_START) {
  let state = from;
  const outs: Out[] = [];
  for (const { at, input } of [...steps].sort((a, b) => a.at - b.at)) {
    const r = stepPregame(state, input, c);
    state = r.state;
    outs.push({ at, input: input.type, card: r.card, say: r.say, hasCard: "card" in r });
  }
  return { state, outs, says: outs.flatMap((o) => (o.say ? [o.say] : [])), cards: outs.filter((o) => o.hasCard).map((o) => o.card) };
}
const at = (times: number[], input: PregameInput) => times.map((t) => ({ at: t, input }));
const one = (s: PregameState, i: PregameInput, c: PregameCtx = ctx()) => stepPregame(s, i, c);
const rowsOf = (c: CardView | null | undefined): string[] => (c && c.kind === "plan" ? c.rows : []);

const GAREN_ROWS = [
  "Face à Darius : 46 % sur 52 parties",
  "Départ : Lame de Doran ou Bouclier de Doran",
  "Fort avant 25 min · faible après 35 min",
  "Objectif : 7 sbires/min",
  "Runes : Conquérant · Poigne de l'immortel",
  "« oui » importe Conquérant",
];
/** Garen's first page in the table (Darius's first page there is the same one). */
const CONQUERANT: RunePick = planOf(view(rawChampSelect()), lists(), testBuilds())!.runes[0];
const PROFILES: ProfileRows = { allies: ["Lee Sin · Émeraude II · 54 % (120)"], enemies: ["Darius · Diamant IV · 51 % (300)"] };

beforeEach(() => setLanguage("fr"));

describe("champion select", () => {
  it("bans then the opponent is known: the plan card and one phrase; the same view again sends and says nothing", () => {
    const first = one(PREGAME_START, select());
    expect(first.card).toEqual({ kind: "plan", rows: GAREN_ROWS, offer: 5 });
    expect(first.say).toBe("planReady");
    expect(first.state.stage).toBe("select");
    const again = one(first.state, select());
    expect("card" in again).toBe(false);
    expect(again.say).toBeUndefined();
  });

  it("twelve polls of bans with Darius known: one card, one phrase", () => {
    const r = play(at(pollTimes(12), select()));
    expect(r.cards).toEqual([{ kind: "plan", rows: GAREN_ROWS, offer: 5 }]);
    expect(r.says).toEqual(["planReady"]);
  });

  it("once ready, the plan card stays through the phase read as \"other\" before loading (R22)", () => {
    const times = pollTimes(6);
    const starting = select({ ...fullChampSelect(), timer: { ...fullChampSelect().timer, phase: "GAME_STARTING" } });
    expect((starting as { view: ChampSelectView }).view.timer).toBe("other");
    const r = play([...at(times.slice(0, 3), select(fullChampSelect())), ...at(times.slice(3), starting)]);
    expect(r.cards).toHaveLength(1);
    expect(r.says).toEqual(["planReady"]);
    expect(rowsOf(r.state.card)[0]).toBe("Face à Darius (probable) : 46 % sur 52 parties");
    expect(rowsOf(r.state.card).at(-1)).toBe("« oui » importe Conquérant");
    expect(offerOpen(r.state)).toBe(true);
  });

  it("once ready on a sure opponent, a pick that makes him unsure keeps the card (R22)", () => {
    const times = pollTimes(5);
    const unsure = select(draft({ phase: "BAN_PICK", me: GAREN, allies: [LEE, AHRI, 0, 0], enemies: [DARIUS, SETT] }));
    const r = play([...at(times.slice(0, 2), select()), ...at(times.slice(2), unsure)]);
    expect(r.says).toEqual(["planReady"]);
    expect(r.cards).toHaveLength(2);
    expect(r.cards[1]).not.toBeNull();
    expect(rowsOf(r.state.card)).toEqual(GAREN_ROWS.slice(1));
    expect(offerOpen(r.state)).toBe(true);
  });

  it("a new run starts not ready: a dodge, then the phase \"other\" shows nothing", () => {
    const shown = play(at(pollTimes(2), select(fullChampSelect()))).state;
    const gone = one(shown, { type: "gone" }).state;
    const r = one(gone, select({ ...fullChampSelect(), timer: { ...fullChampSelect().timer, phase: "GAME_STARTING" } }));
    expect("card" in r).toBe(false);
    expect(r.say).toBeUndefined();
    expect(r.state.card).toBeNull();
  });

  it("no lock, no card", () => {
    const raw = draft({ phase: "BAN_PICK", me: 0, allies: [LEE, AHRI, 0, 0], enemies: [DARIUS] });
    const r = play(at(pollTimes(5), select(raw)));
    expect(r.cards).toEqual([]);
    expect(r.says).toEqual([]);
    expect(r.state.plan).toBeNull();
  });

  it("no client lists: no plan, no card", () => {
    const r = play(at(pollTimes(3), select()), ctx({ lists: null }));
    expect(r.cards).toEqual([]);
    expect(r.says).toEqual([]);
  });

  it("Sett during bans: nothing; at finalization against Sett, Lee Sin, Ahri, Jinx and Thresh: the card with « Face à Sett (probable) » and one phrase", () => {
    const allies = [WUKONG, ANNIE, ASHE, DARIUS];
    const bans = select(draft({ phase: "BAN_PICK", me: GAREN, allies, enemies: [SETT] }));
    const final = select(draft({ phase: "FINALIZATION", me: GAREN, allies, enemies: [SETT, LEE, AHRI, JINX, THRESH] }));
    const times = pollTimes(10);
    const r = play([...at(times.slice(0, 6), bans), ...at(times.slice(6), final)]);
    expect(r.outs.slice(0, 6).every((o) => !o.hasCard && o.say === undefined)).toBe(true);
    expect(r.cards).toHaveLength(1);
    expect(rowsOf(r.cards[0])[0]).toBe("Face à Sett (probable)");
    expect(r.says).toEqual(["planReady"]);
    expect(r.outs[6].say).toBe("planReady");
  });

  it("a champion swap in finalization updates the card silently and keeps an open offer on the new first page", () => {
    // A trade with the ally in cell 3: Garen and Darius change places.
    const before = select(draft({ phase: "FINALIZATION", me: GAREN, allies: [LEE, AHRI, DARIUS, THRESH], enemies: [SETT, WUKONG, ANNIE, ASHE, JINX] }));
    const after = select(draft({ phase: "FINALIZATION", me: DARIUS, allies: [LEE, AHRI, GAREN, THRESH], enemies: [SETT, WUKONG, ANNIE, ASHE, JINX] }));
    const times = pollTimes(8);
    const r = play([...at(times.slice(0, 4), before), ...at(times.slice(4), after)]);
    expect(r.says).toEqual(["planReady"]);
    expect(r.cards).toHaveLength(2);
    expect(r.outs[4].hasCard).toBe(true);
    expect(r.outs[4].say).toBeUndefined();
    expect(rowsOf(r.cards[1])).toEqual(["Face à Sett (probable)", "Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant"]);
    expect(r.state.plan?.champion).toBe("Darius");
    expect(offerOpen(r.state)).toBe(true);
  });

  it("a swap whose first page differs reopens the offer after a failed import, silently", () => {
    // Darius's two pages in the other order, so his first page is not Garen's.
    const darius = TEST_BUILDS_FILE.entries["darius:TOP"];
    const swapped: Builds = loadBuilds({ ...TEST_BUILDS_FILE, entries: { ...TEST_BUILDS_FILE.entries, "darius:TOP": { ...darius, runes: [darius.runes[1], darius.runes[0]] } } })!;
    const c = ctx({ builds: swapped });
    const before = select(draft({ phase: "FINALIZATION", me: GAREN, allies: [LEE, AHRI, DARIUS, THRESH], enemies: [SETT, WUKONG, ANNIE, ASHE, JINX] }));
    const after = select(draft({ phase: "FINALIZATION", me: DARIUS, allies: [LEE, AHRI, GAREN, THRESH], enemies: [SETT, WUKONG, ANNIE, ASHE, JINX] }));
    const times = pollTimes(8);
    const r = play([...at(times.slice(0, 4), before), { at: times[1] + 420, input: { type: "offer", result: "noSlot", pick: CONQUERANT } }, ...at(times.slice(4), after)], c);
    expect(r.says).toEqual(["planReady", "runesFailed"]);
    expect(r.outs.filter((o) => o.at === times[2] || o.at === times[3]).every((o) => !o.hasCard && o.say === undefined)).toBe(true);
    // The failure stays on the card over the next Garen polls (R5), then Darius's page is offered.
    expect(r.state.offer).toBe("open");
    expect(rowsOf(r.cards.at(-1)).at(-1)).toBe("« oui » importe Poigne de l'immortel");
    expect(r.state.offered?.keystone).toBe("Poigne de l'immortel");
    expect(offerOpen(r.state)).toBe(true);
  });
});

describe("the rune offer", () => {
  const opened = () => one(PREGAME_START, select()).state;

  it("is open once the card carries its row", () => {
    const s = opened();
    expect(s.offer).toBe("open");
    expect(s.offered?.keystone).toBe("Conquérant");
    expect(offerOpen(s)).toBe(true);
  });

  it("the import's outcome: imported shows its row and says it once; the same pick polled again keeps it", () => {
    const r = one(opened(), { type: "offer", result: "imported", pick: CONQUERANT });
    expect(rowsOf(r.card).at(-1)).toBe("Runes importées : Conquérant");
    expect(r.say).toBe("runesImported");
    expect(offerOpen(r.state)).toBe(false);
    const times = pollTimes(4);
    const later = play([...at(times, select()), { at: times[1] + 380, input: { type: "offer", result: "imported", pick: CONQUERANT } }], ctx(), r.state);
    expect(later.cards).toEqual([]);
    expect(later.says).toEqual([]);
    expect(later.state.offer).toBe("imported");
    expect(offerOpen(later.state)).toBe(false);
  });

  it("no slot: its row and the failure phrase, kept over the next polls and never repeated (R4, R5)", () => {
    const r = one(opened(), { type: "offer", result: "noSlot", pick: CONQUERANT });
    expect(rowsOf(r.card).at(-1)).toBe("Aucune page de runes libre : le Sage n'en supprime aucune");
    expect(r.say).toBe("runesFailed");
    expect(offerOpen(r.state)).toBe(false);
    const times = pollTimes(5);
    const later = play([...at(times, select()), { at: times[2] + 510, input: { type: "offer", result: "noSlot", pick: CONQUERANT } }], ctx(), r.state);
    expect(later.cards).toEqual([]);
    expect(later.says).toEqual([]);
    expect(later.state.offer).toBe("noSlot");
  });

  it("failed: its row and the failure phrase", () => {
    const r = one(opened(), { type: "offer", result: "failed", pick: CONQUERANT });
    expect(rowsOf(r.card).at(-1)).toBe("Import des runes impossible");
    expect(r.say).toBe("runesFailed");
    expect(r.state.offer).toBe("failed");
  });

  it("a result outside champion select changes nothing", () => {
    const loading = one(one(PREGAME_START, select(fullChampSelect())).state, { type: "loading" }).state;
    for (const s of [PREGAME_START, loading]) {
      const r = one(s, { type: "offer", result: "imported", pick: CONQUERANT });
      expect(r.state).toBe(s);
      expect("card" in r).toBe(false);
      expect(r.say).toBeUndefined();
    }
  });

  it("is not open while the card is not shown, nor when it lacks the offer row", () => {
    const bans = one(PREGAME_START, select(draft({ phase: "BAN_PICK", me: GAREN, allies: [WUKONG, ANNIE, ASHE, DARIUS], enemies: [SETT] }))).state;
    expect(bans.card).toBeNull();
    expect(bans.offer).toBe("open");
    expect(offerOpen(bans)).toBe(false);
    expect(offeredPick(bans)).toBeNull();
    expect(offerOpen({ ...opened(), stage: "loading" })).toBe(false);
  });

  it("a card whose offer row the six-row limit cut is not open (fail-closed)", () => {
    // Today's rows never exceed six; this card stands for one where the offer row fell past the limit.
    vi.mocked(planCard).mockImplementationOnce((p, o) => ({ kind: "plan", rows: planRows(p!, o).slice(0, 5), offer: null }));
    const s = one(PREGAME_START, select()).state;
    expect(rowsOf(s.card)).toEqual(GAREN_ROWS.slice(0, 5));
    expect(s.offer).toBe("open");
    expect(offerOpen(s)).toBe(false);
    expect(offeredPick(s)).toBeNull();
  });

  it("the offer row is read when the card is built, in that moment's language (R23)", () => {
    setLanguage("en");
    const en = one(PREGAME_START, select()).state;
    expect(rowsOf(en.card)[0]).toBe("Against Darius: 46% over 52 games");
    expect(offerOpen(en)).toBe(true);
    setLanguage("fr");   // between the poll and the « oui »
    expect(offerOpen(en)).toBe(true);
    const fr = one(PREGAME_START, select()).state;
    setLanguage("en");
    expect(offerOpen(fr)).toBe(true);
  });

  it("offeredPick gives the page on the card only while the offer is open", () => {
    const s = opened();
    expect(offeredPick(s)).toEqual(CONQUERANT);
    expect(offeredPick(one(s, { type: "offer", result: "imported", pick: CONQUERANT }).state)).toBeNull();
    expect(offeredPick(one(s, { type: "settings" }, ctx({}, ["runes"])).state)).toBeNull();
  });

  it("a result for the page no longer offered changes nothing: no row, no phrase, the offer stays open on the new page (R21)", () => {
    const darius = TEST_BUILDS_FILE.entries["darius:TOP"];
    const swapped: Builds = loadBuilds({ ...TEST_BUILDS_FILE, entries: { ...TEST_BUILDS_FILE.entries, "darius:TOP": { ...darius, runes: [darius.runes[1], darius.runes[0]] } } })!;
    const c = ctx({ builds: swapped });
    const enemies = [SETT, WUKONG, ANNIE, ASHE, JINX];
    const before = select(draft({ phase: "FINALIZATION", me: GAREN, allies: [LEE, AHRI, DARIUS, THRESH], enemies }));
    const after = select(draft({ phase: "FINALIZATION", me: DARIUS, allies: [LEE, AHRI, GAREN, THRESH], enemies }));
    const times = pollTimes(5);
    // « oui » on Garen's page at the second poll, the trade at the third, the write's end after it.
    const r = play([...at(times.slice(0, 2), before), ...at(times.slice(2), after), { at: times[2] + 600, input: { type: "offer", result: "imported", pick: CONQUERANT } }], c);
    const late = r.outs.find((o) => o.input === "offer")!;
    expect(late.hasCard).toBe(false);
    expect(late.say).toBeUndefined();
    expect(r.says).toEqual(["planReady"]);
    expect(r.state.offer).toBe("open");
    expect(offerOpen(r.state)).toBe(true);
    expect(offeredPick(r.state)?.keystone).toBe("Poigne de l'immortel");
    expect(rowsOf(r.state.card).at(-1)).toBe("« oui » importe Poigne de l'immortel");
  });

  it("a writer can never reopen the offer: the type refuses \"open\"", () => {
    // @ts-expect-error: an offer result is imported, noSlot or failed
    const input: PregameInput = { type: "offer", result: "open", pick: CONQUERANT };
    expect(input.type).toBe("offer");
  });

  it("a plan missing on one poll keeps a held result and its page (R25)", () => {
    for (const result of ["imported", "noSlot"] as const) {
      const held = one(opened(), { type: "offer", result, pick: CONQUERANT }).state;
      const blank = one(held, select(), ctx({ lists: null }));
      expect(blank.card).toBeNull();
      expect(blank.say).toBeUndefined();
      expect(blank.state.offer).toBe(result);
      expect(blank.state.offered).toEqual(CONQUERANT);
      expect(offerOpen(blank.state)).toBe(false);
      const back = one(blank.state, select());
      expect(back.say).toBeUndefined();
      expect(back.state.offer).toBe(result);
      expect(rowsOf(back.card).at(-1)).toBe(result === "imported" ? "Runes importées : Conquérant" : "Aucune page de runes libre : le Sage n'en supprime aucune");
    }
  });

  it("an open offer is closed while the plan is missing and open again when it comes back", () => {
    const blank = one(opened(), select(), ctx({ lists: null })).state;
    expect(offerOpen(blank)).toBe(false);
    expect(offeredPick(blank)).toBeNull();
    const back = one(blank, select()).state;
    expect(offerOpen(back)).toBe(true);
  });

  it("runes off: no offer at all", () => {
    const s = one(PREGAME_START, select(), ctx({}, ["runes"])).state;
    expect(s.offer).toBeNull();
    expect(offerOpen(s)).toBe(false);
  });

  it("a page the table gives alone is not offered (two choices at least)", () => {
    const garen = TEST_BUILDS_FILE.entries["garen:TOP"];
    const single = loadBuilds({ ...TEST_BUILDS_FILE, entries: { ...TEST_BUILDS_FILE.entries, "garen:TOP": { ...garen, runes: [garen.runes[0]] } } })!;
    const s = one(PREGAME_START, select(), ctx({ builds: single })).state;
    expect(s.offer).toBeNull();
    expect(offerOpen(s)).toBe(false);
  });
});

describe("the loading screen", () => {
  const selected = (c: PregameCtx = ctx(), raw: unknown = fullChampSelect()) => one(PREGAME_START, select(raw), c).state;

  it("with the personal level on: the first percentage and its phrase", () => {
    const r = one(selected(), { type: "loading" });
    expect(r.card).toEqual({ kind: "loading", head: "Départ estimé : 51 %", allies: [], enemies: [] });
    expect(r.say).toBe("firstPercent");
    expect(r.state.stage).toBe("loading");
    expect(r.state.first).toBe(51);
    expect(offerOpen(r.state)).toBe(false);
  });

  it("a second loading says nothing and sends nothing", () => {
    const s = one(selected(), { type: "loading" }).state;
    const r = one(s, { type: "loading" });
    expect("card" in r).toBe(false);
    expect(r.say).toBeUndefined();
  });

  it("after an incomplete select: no head, so no card and no phrase", () => {
    const r = one(selected(ctx(), rawChampSelect()), { type: "loading" });
    expect(r.card).toBeNull();
    expect(r.say).toBeUndefined();
  });

  it("with no model (placeholder refused by the wiring): no head, no phrase, no card", () => {
    const c = ctx({ model: null });
    const r = one(selected(c), { type: "loading" }, c);
    expect(r.card).toBeNull();
    expect(r.say).toBeUndefined();
    expect(r.state.first).toBeNull();
  });

  it("pourcentage off: no head", () => {
    const c = ctx({}, ["pourcentage"]);
    const r = one(selected(c), { type: "loading" }, c);
    expect(r.card).toBeNull();
    expect(r.say).toBeUndefined();
  });

  it("from idle a loading changes nothing", () => {
    const r = one(PREGAME_START, { type: "loading" });
    expect(r.state).toBe(PREGAME_START);
    expect("card" in r).toBe(false);
    expect(r.say).toBeUndefined();
  });

  it("profiles at loading: the card gains the rows, no phrase", () => {
    const s = one(selected(), { type: "loading" }).state;
    const r = one(s, { type: "profiles", rows: PROFILES });
    expect(r.card).toEqual({ kind: "loading", head: "Départ estimé : 51 %", ...PROFILES });
    expect(r.say).toBeUndefined();
  });

  it("profiles without a first percentage still show", () => {
    const c = ctx({ model: null });
    const s = one(selected(c), { type: "loading" }, c).state;
    const r = one(s, { type: "profiles", rows: PROFILES }, c);
    expect(r.card).toEqual({ kind: "loading", head: null, ...PROFILES });
    expect(r.say).toBeUndefined();
  });

  it("profiles during select are ignored, and so are profiles with profils off", () => {
    const s = selected();
    const r = one(s, { type: "profiles", rows: PROFILES });
    expect(r.state).toBe(s);
    expect("card" in r).toBe(false);
    const c = ctx({}, ["profils"]);
    const l = one(selected(c), { type: "loading" }, c).state;
    const off = one(l, { type: "profiles", rows: PROFILES }, c);
    expect(off.state.profiles).toBeNull();
    expect("card" in off).toBe(false);
  });
});

describe("the game starts and ends", () => {
  const loaded = () => one(one(PREGAME_START, select(fullChampSelect())).state, { type: "loading" }).state;

  it("live with the locked champion: the card goes, the plan reaches the in-game coach", () => {
    const r = one(loaded(), { type: "live", champion: "Garen" });
    expect(r.card).toBeNull();
    expect(r.say).toBeUndefined();
    expect(r.state.stage).toBe("game");
    expect(matchPlanFrom(r.state, () => true)).toEqual({ items: r.state.plan!.core, csPerMin: 7, champion: "Garen" });
    expect(r.state.plan?.core.map((i) => i.id)).toEqual([3078, 6631, 3053]);
  });

  it("the loading card's time is over (B-I2): the card goes, silently, the plan stays for messages 5 and 8", () => {
    const r = one(loaded(), { type: "loadingOver" });
    expect(r.card).toBeNull();
    expect(r.say).toBeUndefined();
    expect(r.state.stage).toBe("game");
    expect(matchPlanFrom(r.state, () => true)?.champion).toBe("Garen");
    expect(one(r.state, { type: "profiles", rows: PROFILES }).card).toBeUndefined();   // profiles too late: nothing shown
    const live = one(r.state, { type: "live", champion: "Garen" });
    expect(matchPlanFrom(live.state, () => true)?.champion).toBe("Garen");
    expect("card" in live).toBe(false);   // nothing on screen any more
    // outside the loading screen it changes nothing
    for (const s of [PREGAME_START, one(PREGAME_START, select(fullChampSelect())).state, live.state]) {
      const o = one(s, { type: "loadingOver" });
      expect(o.state).toBe(s);
      expect("card" in o).toBe(false);
    }
  });

  it("the key is compared as the table does, whatever its case", () => {
    expect(matchPlanFrom(one(loaded(), { type: "live", champion: "GAREN" }).state, () => true)?.champion).toBe("Garen");
  });

  it("live with another champion: the plan of another champion never reaches message n° 5", () => {
    const r = one(loaded(), { type: "live", champion: "Darius" });
    expect(r.state.plan).toBeNull();
    expect(matchPlanFrom(r.state, () => true)).toBeNull();
  });

  it("plan off: nothing handed on", () => {
    const s = one(loaded(), { type: "live", champion: "Garen" }).state;
    expect(matchPlanFrom(s, (f) => f !== "plan")).toBeNull();
  });

  it("ended: back to the start, the card already gone sends nothing", () => {
    const s = one(loaded(), { type: "live", champion: "Garen" }).state;
    const r = one(s, { type: "ended" });
    expect(r.state).toEqual(PREGAME_START);
    expect("card" in r).toBe(false);
    expect(matchPlanFrom(r.state, () => true)).toBeNull();
  });

  it("a live game with no select before it: no plan, no card", () => {
    const r = one(PREGAME_START, { type: "live", champion: "Garen" });
    expect(r.state.stage).toBe("game");
    expect(matchPlanFrom(r.state, () => true)).toBeNull();
    expect("card" in r).toBe(false);
  });
});

describe("a dodge", () => {
  it("select, then gone: the card goes; a second select is a new run that says its plan again", () => {
    const times = pollTimes(10);
    const r = play([
      ...at(times.slice(0, 4), select()),
      { at: times[1] + 300, input: { type: "offer", result: "imported", pick: CONQUERANT } },
      { at: times[4], input: { type: "gone" } },
      ...at(times.slice(6), select()),
    ]);
    expect(r.says).toEqual(["planReady", "runesImported", "planReady"]);
    expect(r.outs[5]).toMatchObject({ input: "gone", hasCard: true, card: null });
    // Nothing of the first run: the same page is offered again, not shown as imported.
    expect(r.state.offer).toBe("open");
    expect(rowsOf(r.cards.at(-1))).toEqual(GAREN_ROWS);
  });

  it("a second select with no lock yet shows no row, offer or plan of the first", () => {
    const first = play([...at(pollTimes(3), select()), { at: 3500, input: { type: "offer", result: "imported", pick: CONQUERANT } }, { at: 4200, input: { type: "gone" } }]);
    const r = play(at(pollTimes(4, 6000), select(draft({ phase: "BAN_PICK", me: 0, allies: [LEE, 0, 0, 0], enemies: [] }))), ctx(), first.state);
    expect(r.cards).toEqual([]);
    expect(r.says).toEqual([]);
    expect(r.state.plan).toBeNull();
    expect(r.state.offer).toBeNull();
    expect(r.state.offered).toBeNull();
    expect(r.state.said).toEqual([]);
  });

  it("a loading after gone shows nothing", () => {
    const s = play([...at(pollTimes(3), select(fullChampSelect())), { at: 4000, input: { type: "gone" } }]).state;
    const r = one(s, { type: "loading" });
    expect(r.state).toEqual(PREGAME_START);
    expect("card" in r).toBe(false);
    expect(r.say).toBeUndefined();
  });

  it("gone at the loading screen drops the plan: a game that follows on another champion gets nothing", () => {
    const s = play([...at(pollTimes(3), select(fullChampSelect())), { at: 4000, input: { type: "loading" } }, { at: 4600, input: { type: "gone" } }]).state;
    const r = one(s, { type: "live", champion: "Darius" });
    expect(matchPlanFrom(r.state, () => true)).toBeNull();
  });

  it("a select after the loading screen or a game is a new run: nothing of the last one is kept", () => {
    const times = pollTimes(9);
    const first = play([
      ...at(times.slice(0, 3), select(fullChampSelect())),
      { at: times[1] + 250, input: { type: "offer", result: "imported", pick: CONQUERANT } },
      { at: times[3], input: { type: "loading" } },
    ]);
    expect(first.says).toEqual(["planReady", "runesImported", "firstPercent"]);
    const again = play(at(times.slice(4, 6), select()), ctx(), first.state);
    expect(again.says).toEqual(["planReady"]);
    expect(again.cards).toEqual([{ kind: "plan", rows: GAREN_ROWS, offer: 5 }]);
    expect(again.state.said).toEqual(["planReady"]);
    expect(again.state.first).toBeNull();
    const game = one(again.state, { type: "live", champion: "Garen" }).state;
    const next = play(at(times.slice(6), select()), ctx(), game);
    expect(next.says).toEqual(["planReady"]);
    expect(next.state.offer).toBe("open");
  });

  it("gone with no card shown sends nothing", () => {
    const r = one(PREGAME_START, { type: "gone" });
    expect("card" in r).toBe(false);
  });
});

describe("switches", () => {
  const shown = () => one(PREGAME_START, select()).state;

  it("plan off: the card keeps only the two rune rows; runes off too: no card; silent", () => {
    const a = one(shown(), { type: "settings" }, ctx({}, ["plan"]));
    expect(a.card).toEqual({ kind: "plan", rows: ["Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant"], offer: 1 });
    expect(a.say).toBeUndefined();
    const b = one(a.state, { type: "settings" }, ctx({}, ["plan", "runes"]));
    expect(b.card).toBeNull();
    expect(b.say).toBeUndefined();
    expect(offerOpen(b.state)).toBe(false);
  });

  it("runes on again reopens the offer on the card", () => {
    const off = one(shown(), { type: "settings" }, ctx({}, ["runes"])).state;
    expect(rowsOf(off.card)).toEqual(GAREN_ROWS.slice(0, 4));
    const on = one(off, { type: "settings" });
    expect(rowsOf(on.card)).toEqual(GAREN_ROWS);
    expect(on.say).toBeUndefined();
    expect(offerOpen(on.state)).toBe(true);
  });

  it("an import's result survives runes switched off and on", () => {
    const imported = one(shown(), { type: "offer", result: "imported", pick: CONQUERANT }).state;
    const off = one(imported, { type: "settings" }, ctx({}, ["runes"])).state;
    const on = one(off, { type: "settings" });
    expect(rowsOf(on.card).at(-1)).toBe("Runes importées : Conquérant");
    expect(on.say).toBeUndefined();
  });

  it("plan off: matchPlanFrom null", () => {
    expect(matchPlanFrom(shown(), (f) => f !== "plan")).toBeNull();
    expect(matchPlanFrom(shown(), () => true)?.champion).toBe("Garen");
  });

  it("pourcentage off at the loading screen removes the head row; profils off its rows", () => {
    let s = one(one(PREGAME_START, select(fullChampSelect())).state, { type: "loading" }).state;
    s = one(s, { type: "profiles", rows: PROFILES }).state;
    const noHead = one(s, { type: "settings" }, ctx({}, ["pourcentage"]));
    expect(noHead.card).toEqual({ kind: "loading", head: null, ...PROFILES });
    expect(noHead.say).toBeUndefined();
    const nothing = one(noHead.state, { type: "settings" }, ctx({}, ["pourcentage", "profils"]));
    expect(nothing.card).toBeNull();
    const back = one(nothing.state, { type: "settings" });
    expect(back.card).toEqual({ kind: "loading", head: "Départ estimé : 51 %", ...PROFILES });
    expect(back.say).toBeUndefined();
  });

  it("settings in idle or in game change nothing", () => {
    expect(one(PREGAME_START, { type: "settings" })).toEqual({ state: PREGAME_START });
    const game = one(PREGAME_START, { type: "live", champion: "Garen" }).state;
    expect(one(game, { type: "settings" })).toEqual({ state: game });
  });

  it("a card first shown by a switch is silent, and no phrase follows on the next polls (R24)", () => {
    const silent = one(PREGAME_START, select(), ctx({}, ["plan", "runes"]));
    expect(silent.card).toBeUndefined();
    expect(silent.say).toBeUndefined();
    const on = one(silent.state, { type: "settings" });
    expect(rowsOf(on.card)).toEqual(GAREN_ROWS);
    expect(on.say).toBeUndefined();
    expect(on.state.said).toEqual(["planReady"]);
    const next = play(at(pollTimes(3, 2000), select()), ctx(), on.state);
    expect(next.cards).toEqual([]);
    expect(next.says).toEqual([]);
  });
});

describe("one phrase per input", () => {
  it("a whole run says exactly the plan, the import and the first percentage", () => {
    // My side: Garen (me, top), Lee Sin, Ahri, Darius, Thresh; theirs: Sett, Wukong, Annie, Ashe, Jinx.
    const enemies = [SETT, WUKONG, ANNIE, ASHE, JINX];
    const times = pollTimes(24);
    const bans = at(times.slice(0, 12), select(draft({ phase: "BAN_PICK", me: GAREN, allies: [LEE, AHRI, 0, 0], enemies: [SETT, JINX] })));
    const final = at(times.slice(12, 16), select(draft({ phase: "FINALIZATION", me: GAREN, allies: [LEE, AHRI, DARIUS, THRESH], enemies })));
    const swapped = at(times.slice(16, 22), select(draft({ phase: "FINALIZATION", me: DARIUS, allies: [LEE, AHRI, GAREN, THRESH], enemies })));
    const yes = (t: number, result: ImportResult) => ({ at: t, input: { type: "offer", result, pick: CONQUERANT } as PregameInput });
    const steps = [
      ...bans, ...final, ...swapped,
      yes(times[18] + 640, "imported"), yes(times[19] + 210, "imported"),
      { at: times[22], input: { type: "loading" } as PregameInput },
      { at: times[22] + 7, input: { type: "loading" } as PregameInput },
      { at: times[23] + 4200, input: { type: "profiles", rows: PROFILES } as PregameInput },
      { at: times[23] + 9000, input: { type: "live", champion: "Darius" } as PregameInput },
      { at: times[23] + 9000 + 1_800_000, input: { type: "ended" } as PregameInput },
    ];
    const r = play(steps);
    expect(r.says).toEqual(["planReady", "runesImported", "firstPercent"]);
    expect(r.outs.find((o) => o.say === "planReady")?.at).toBe(times[12]);
    // The swap and the profiles went out without a word.
    const swap = r.outs.find((o) => o.at === times[16])!;
    expect(swap).toMatchObject({ hasCard: true });
    expect(swap.say).toBeUndefined();
    const profiles = r.outs.find((o) => o.input === "profiles")!;
    expect(profiles.hasCard).toBe(true);
    expect(profiles.say).toBeUndefined();
    const loadingOut = r.outs.find((o) => o.input === "loading")!;
    expect(loadingOut.card).toMatchObject({ kind: "loading", head: expect.stringMatching(/^Départ estimé : \d+ %$/) });
    expect(r.outs.find((o) => o.input === "live")).toMatchObject({ hasCard: true, card: null });
  });

  it("the loading right after the select's first card: one phrase each, the plan's first", () => {
    const t = pollTimes(1)[0];
    const r = play([{ at: t, input: select(fullChampSelect()) }, { at: t + 3, input: { type: "loading" } }]);
    expect(r.outs.map((o) => o.say)).toEqual(["planReady", "firstPercent"]);
  });

  it("said lists the run's phrases and a new run clears it", () => {
    const s = play([...at(pollTimes(2), select()), { at: 2600, input: { type: "offer", result: "failed", pick: CONQUERANT } }]).state;
    expect(s.said).toEqual(["planReady", "runesFailed"]);
    expect(one(one(s, { type: "gone" }).state, select()).state.said).toEqual(["planReady"]);
  });
});

describe("the reminder of the points to work on (plan 24)", () => {
  /** The lessons store's answer: `kinds` for Garen only, compared as the store keys it. */
  const garen = (kinds: readonly LessonKind[]) => (c: string): readonly LessonKind[] => (buildKey(c) === "garen" ? kinds : []);
  const withLessons = (kinds: readonly LessonKind[] = ["cs", "vision"], over: Partial<PregameCtx> = {}, off: readonly CoachFunction[] = []) =>
    ctx({ lessons: garen(kinds), ...over }, off);
  const REMINDED = [
    "Face à Darius : 46 % sur 52 parties",
    "Départ : Lame de Doran ou Bouclier de Doran",
    "Objectif : 7 sbires/min",
    "À retenir : sbires · vision",
    "Runes : Conquérant · Poigne de l'immortel",
    "« oui » importe Conquérant",
  ];
  const hasReminder = (c: CardView | null | undefined) => rowsOf(c).some((r) => r.startsWith("À retenir"));

  it("starts with no champion", () => {
    expect(PREGAME_START.champion).toBeNull();
  });

  it("a lesson for Garen rides on the plan card", () => {
    const r = play(at(pollTimes(8), select()), withLessons());
    expect(r.cards).toEqual([{ kind: "plan", rows: REMINDED, offer: 5 }]);
    expect(r.says).toEqual(["planReady"]);
    expect(r.state.champion).toBe("Garen");
  });

  it("the store is asked with the locked champion's key", () => {
    const lessons = vi.fn(garen(["vision"]));
    one(PREGAME_START, select(), ctx({ lessons }));
    expect(lessons).toHaveBeenCalledWith("Garen");
    expect(lessons.mock.calls.every(([c]) => c === "Garen")).toBe(true);
  });

  it("the empty table: the reminder alone at finalization, shown silently (R25: planReady says there is a plan)", () => {
    const c = withLessons(["cs", "vision"], { builds: EMPTY_BUILDS });
    const bans = select({ ...fullChampSelect(), timer: { ...fullChampSelect().timer, phase: "BAN_PICK" } });
    const times = pollTimes(9);
    const r = play([...at(times.slice(0, 5), bans), ...at(times.slice(5), select(fullChampSelect()))], c);
    expect(r.outs.slice(0, 5).every((o) => !o.hasCard && o.say === undefined)).toBe(true);
    expect(r.cards).toEqual([{ kind: "plan", rows: ["À retenir : sbires · vision"], offer: null }]);
    expect(r.outs[5].hasCard).toBe(true);
    expect(r.says).toEqual([]);
    expect(r.state.said).toEqual([]);
    expect(offerOpen(r.state)).toBe(false);
  });

  it("a card of the reminder and the opponent's name, then a trade to a champion with a plan: planReady once, with the plan", () => {
    const enemies = [SETT, WUKONG, ANNIE, ASHE, JINX];
    const annie = (c: string): readonly LessonKind[] => (buildKey(c) === "annie" ? ["vision"] : []);
    const before = select(draft({ phase: "FINALIZATION", me: ANNIE, allies: [LEE, AHRI, GAREN, THRESH], enemies: [SETT, WUKONG, DARIUS, ASHE, JINX] }));
    const after = select(draft({ phase: "FINALIZATION", me: GAREN, allies: [LEE, AHRI, ANNIE, THRESH], enemies }));
    const times = pollTimes(7);
    const r = play([...at(times.slice(0, 3), before), ...at(times.slice(3), after)], ctx({ lessons: annie }));
    // the opponent's name alone is no plan (B-M11): with the reminder, the card shows, silently
    expect(rowsOf(r.cards[0])).toEqual(["Face à Darius (probable)", "À retenir : vision"]);
    expect(r.outs.slice(0, 3).every((o) => o.say === undefined)).toBe(true);
    expect(r.outs[3].say).toBe("planReady");
    expect(r.says).toEqual(["planReady"]);
    expect(rowsOf(r.state.card).some((row) => row.startsWith("Départ"))).toBe(true);
  });

  /** A blind pick: no position assigned, so with the empty table there is no plan at all. */
  const blind = (phase: "BAN_PICK" | "FINALIZATION") => {
    const raw = fullChampSelect();
    return select({ ...raw, timer: { ...raw.timer, phase }, myTeam: raw.myTeam.map((c: any) => ({ ...c, assignedPosition: "" })) });
  };

  it("a blind pick on the empty table: no plan, the reminder alone at finalization and silent, nothing during bans", () => {
    const c = withLessons(["vision"], { builds: EMPTY_BUILDS });
    const times = pollTimes(6);
    const r = play([...at(times.slice(0, 3), blind("BAN_PICK")), ...at(times.slice(3), blind("FINALIZATION"))], c);
    expect(r.state.plan).toBeNull();
    expect(r.outs.slice(0, 3).every((o) => !o.hasCard && o.say === undefined)).toBe(true);
    expect(r.cards).toEqual([{ kind: "plan", rows: ["À retenir : vision"], offer: null }]);
    expect(r.says).toEqual([]);
    expect(r.state.ready).toBe(true);
  });

  it("a blind pick on the empty table: a reminder a switch brings at finalization is shown silently, standing for no plan (R24, R25)", () => {
    const s = one(PREGAME_START, blind("FINALIZATION"), ctx({ builds: EMPTY_BUILDS })).state;
    expect(s.card).toBeNull();
    expect(s.ready).toBe(false);
    const r = one(s, { type: "settings" }, withLessons(["vision"], { builds: EMPTY_BUILDS }));
    expect(r.card).toEqual({ kind: "plan", rows: ["À retenir : vision"], offer: null });
    expect(r.say).toBeUndefined();
    expect(r.state.said).toEqual([]);
  });

  it("the empty table and no reminder: no card, as before", () => {
    const r = play(at(pollTimes(4), select(fullChampSelect())), ctx({ builds: EMPTY_BUILDS }));
    expect(r.cards).toEqual([]);
    expect(r.says).toEqual([]);
  });

  it("a swap to Darius takes Garen's reminder away silently", () => {
    const enemies = [SETT, WUKONG, ANNIE, ASHE, JINX];
    const before = select(draft({ phase: "FINALIZATION", me: GAREN, allies: [LEE, AHRI, DARIUS, THRESH], enemies }));
    const after = select(draft({ phase: "FINALIZATION", me: DARIUS, allies: [LEE, AHRI, GAREN, THRESH], enemies }));
    const times = pollTimes(7);
    const r = play([...at(times.slice(0, 3), before), ...at(times.slice(3), after)], withLessons());
    expect(hasReminder(r.cards[0])).toBe(true);
    expect(r.cards).toHaveLength(2);
    expect(r.outs[3].hasCard).toBe(true);
    expect(r.outs[3].say).toBeUndefined();
    expect(hasReminder(r.state.card)).toBe(false);
    expect(r.says).toEqual(["planReady"]);
    expect(r.state.champion).toBe("Darius");
  });

  it("settings with lessons now [] removes the row, no phrase; lessons back add it, no phrase", () => {
    const shown = one(PREGAME_START, select(), withLessons()).state;
    const gone = one(shown, { type: "settings" }, ctx());
    expect(rowsOf(gone.card)).toEqual(GAREN_ROWS);
    expect(gone.say).toBeUndefined();
    const back = one(gone.state, { type: "settings" }, withLessons());
    expect(rowsOf(back.card)).toEqual(REMINDED);
    expect(back.say).toBeUndefined();
    expect(back.state.said).toEqual(["planReady"]);
  });

  it("a reminder a switch brings first at finalization, with no plan row: shown silently (R24, R25)", () => {
    const c0 = ctx({ builds: EMPTY_BUILDS });
    const s = one(PREGAME_START, select(fullChampSelect()), c0).state;
    expect(s.card).toBeNull();
    const r = one(s, { type: "settings" }, withLessons(["vision"], { builds: EMPTY_BUILDS }));
    expect(r.card).toEqual({ kind: "plan", rows: ["À retenir : vision"], offer: null });
    expect(r.say).toBeUndefined();
    expect(r.state.said).toEqual([]);
  });

  it("plan off: the reminder still shows, then the rune rows", () => {
    const r = one(PREGAME_START, select(), withLessons(["cs", "vision"], {}, ["plan"]));
    expect(r.card).toEqual({ kind: "plan", rows: ["À retenir : sbires · vision", "Runes : Conquérant · Poigne de l'immortel", "« oui » importe Conquérant"], offer: 2 });
    expect(offerOpen(r.state)).toBe(true);
  });

  it("no lists: no reminder", () => {
    const lessons = vi.fn(garen(["cs"]));
    const r = play(at(pollTimes(3), select(fullChampSelect())), ctx({ lists: null, lessons }));
    expect(r.cards).toEqual([]);
    expect(r.says).toEqual([]);
    expect(r.state.champion).toBeNull();
    expect(lessons).not.toHaveBeenCalled();
  });

  it("offerOpen is true with six plan rows and a reminder", () => {
    const s = one(PREGAME_START, select(), withLessons(["deaths", "cs", "vision"])).state;
    expect(rowsOf(s.card)).toHaveLength(6);
    expect(rowsOf(s.card)[3]).toBe("À retenir : morts tôt · sbires · vision");
    expect(rowsOf(s.card).at(-1)).toBe("« oui » importe Conquérant");
    expect(offerOpen(s)).toBe(true);
    expect(offeredPick(s)).toEqual(CONQUERANT);
  });

  it("the reminder for another champion is never shown", () => {
    const enemies = [SETT, WUKONG, ANNIE, ASHE, JINX];
    const darius = select(draft({ phase: "FINALIZATION", me: DARIUS, allies: [LEE, AHRI, GAREN, THRESH], enemies }));
    const r = play(at(pollTimes(4), darius), withLessons());
    expect(r.cards).toHaveLength(1);
    expect(hasReminder(r.cards[0])).toBe(false);
  });

  it("no lock: no champion and no reminder; a new run clears the champion", () => {
    const shown = one(PREGAME_START, select(), withLessons()).state;
    const gone = one(shown, { type: "gone" }).state;
    expect(gone.champion).toBeNull();
    const unlocked = draft({ phase: "FINALIZATION", me: 0, allies: [LEE, AHRI, DARIUS, THRESH], enemies: [SETT] });
    const r = one(gone, select(unlocked), withLessons());
    expect(r.state.champion).toBeNull();
    expect("card" in r).toBe(false);
  });
});

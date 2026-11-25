import { expect, it } from "vitest";
import { translate } from "../i18n.js";
import type { MessageKey } from "../i18n.js";
import { clock, COACH_JP, COACH_PHRASES, LINE_MAX } from "../coach/lines.js";
import { CHIP_MAX } from "../coach/view.js";

/** Pre-game card row and profile row limits (plan 23: the card is 0.36 of the display, the profile column is narrower). */
const CARD_ROW_MAX = 60;
const PROFILE_ROW_MAX = 56;

const KEYS = ["coach.msg.dragonSoul","coach.msg.baron","coach.msg.elder","coach.msg.inhibAlly","coach.msg.inhibEnemy","coach.msg.itemAffordable","coach.msg.goldAhead","coach.msg.goldBehind","coach.msg.csAhead","coach.msg.csBehind","coach.opponent","coach.msg.threatMagic","coach.msg.threatPhysical","coach.choice.magic.front","coach.choice.magic.mage","coach.choice.magic.carry","coach.choice.physical.front","coach.choice.physical.mage","coach.choice.physical.carry","coach.msg.check","coach.msg.checkPlan","coach.hidden","coach.shown","coach.enabled","coach.notice.fullscreen","coach.notice.tls","tray.coach","tray.coach.on","tray.coach.fn.objectifs","tray.coach.fn.duel","tray.coach.fn.objets","tray.coach.fn.bilans","tray.coach.personal","tray.coach.position","tray.coach.position.up","tray.coach.position.down","tray.coach.position.left","tray.coach.position.right","tray.coach.position.reset","dialog.coach.personal.message","dialog.coach.personal.detail","dialog.coach.personal.keepOff","dialog.coach.personal.enable","coach.chip","coach.msg.swingUp","coach.msg.swingDown","coach.msg.swingUpBare","coach.msg.swingDownBare","coach.msg.death","coach.msg.outnumber","coach.cause.elder.ours","coach.cause.elder.theirs","coach.cause.baron.ours","coach.cause.baron.theirs","coach.cause.soul.ours","coach.cause.soul.theirs","coach.cause.atakhan.ours","coach.cause.atakhan.theirs","coach.cause.inhib.ours","coach.cause.inhib.theirs","coach.cause.ace.ours","coach.cause.ace.theirs","coach.cause.fight.ours","coach.cause.fight.theirs","coach.cause.dragon.ours","coach.cause.dragon.theirs","coach.cause.herald.ours","coach.cause.herald.theirs","coach.cause.grubs.ours","coach.cause.grubs.theirs","coach.cause.turret.ours","coach.cause.turret.theirs","tray.coach.fn.pourcentage","tray.coach.fn.surnombre",
  "coach.plan.matchup","coach.plan.matchupLikely","coach.plan.opponent","coach.plan.opponentLikely","coach.plan.two","coach.plan.three","coach.plan.starts","coach.plan.curve","coach.plan.strong","coach.plan.weak","coach.length.early","coach.length.mid","coach.length.late","coach.plan.cs","coach.plan.runes","coach.plan.runesOffer","coach.plan.runesImported","coach.plan.runesNoSlot","coach.plan.runesFailed","coach.loading.first","coach.profile.row","coach.profile.favs","coach.profile.unranked","coach.rank","coach.tier.IRON","coach.tier.BRONZE","coach.tier.SILVER","coach.tier.GOLD","coach.tier.PLATINUM","coach.tier.EMERALD","coach.tier.DIAMOND","coach.tier.MASTER","coach.tier.GRANDMASTER","coach.tier.CHALLENGER","coach.notice.lcu","coach.notice.riotKey","coach.riotKey.saved","coach.riotKey.notFound","coach.riotKey.saveFailed","coach.riotKey.deleted","tray.coach.fn.plan","tray.coach.fn.runes","tray.coach.fn.profils","tray.coach.riotKey","tray.coach.riotKey.paste","tray.coach.riotKey.delete",
  "coach.lessons","coach.lesson.deaths","coach.lesson.cs","coach.lesson.vision","coach.lesson.kp","coach.lesson.short.deaths","coach.lesson.short.cs","coach.lesson.short.vision","coach.lesson.short.kp","coach.report.items","coach.report.offPlan","coach.report.itemAt","coach.report.itemNot","coach.report.vision","coach.report.kp","coach.report.damage","coach.report.tip","coach.report.tipCause","tray.coach.fn.apresPartie"] as MessageKey[];
const LANGS = ["fr", "en"] as const;
const causes = KEYS.filter((k) => k.startsWith("coach.cause."));
const CARD_PREFIXES = ["coach.plan.", "coach.length.", "coach.loading.", "coach.profile.", "coach.lesson.", "coach.lessons", "coach.report."];
/** Post-game report row limits (plan 24): a plan row, and a win-curve tip row with its cause. */
const REPORT_ROW_MAX = 60;
const TIP_ROW_MAX = 44;
const LESSON_ROW_MAX = 60;
const cardKeys = KEYS.filter((k) => CARD_PREFIXES.some((p) => k.startsWith(p)));
const lines = KEYS.filter((k) => k.startsWith("coach.msg.") || k.startsWith("coach.choice.") || k.startsWith("coach.cause."));
const ORDER = /\b(rentre|recule|attaque|vas?|prends|fais|achète|fonce|back|recall|go|attack|take|buy|push)\b/i;

/** The longest text among the keys with this prefix, in one language, by code points. */
const longestWith = (lang: "fr" | "en", prefix: string): string =>
  KEYS.filter((k) => k.startsWith(prefix)).map((k) => translate(lang, k)).sort((a, b) => [...b].length - [...a].length)[0]!;

it("every coach key exists in fr and en", () => {
  for (const lang of LANGS) for (const k of KEYS) {
    const v = translate(lang, k);
    expect(v, `${lang} ${k}`).not.toBe(k);
    expect(v.length).toBeGreaterThan(0);
  }
});

it("no coach text is an order", () => {
  for (const lang of LANGS) {
    const params = { p: 99, d: 99, before: 99, after: 99, us: 5, them: 0, s: 99, cause: translate(lang, causes[0]!) };
    for (const k of lines) expect(translate(lang, k, params), `${lang} ${k}`).not.toMatch(ORDER);
    const cardParams = { champion: "Darius", rate: 46, games: 52, a: "Mercure", b: "Cœur gelé", c: "Zhonya", choices: "Mercure", keystone: "Conquérant", n: "10,5", strong: "avant 25 min", weak: "après 35 min", p: 99, rank: "Or IV", row: "Darius · Or IV · 46 %", names: "Nunu", tier: "Or", division: "IV", points: "vision 0,4/min", items: "Trinité 14 min", item: "Trinité", minute: 14, from: 62, to: 55, target: "10,5", cause: translate(lang, causes[0]!) };
    for (const k of cardKeys) expect(translate(lang, k, cardParams), `${lang} ${k}`).not.toMatch(ORDER);
  }
});

it("every coach.choice offers two items", () => {
  for (const k of KEYS.filter((k) => k.startsWith("coach.choice."))) {
    expect(translate("fr", k)).toContain(" ou ");
    expect(translate("en", k)).toContain(" or ");
  }
});

it("every coach.msg line fits", () => {
  for (const lang of LANGS) {
    const longest = KEYS.filter((k) => k.startsWith("coach.choice.")).map((k) => translate(lang, k)).sort((a, b) => [...b].length - [...a].length)[0]!;
    const longestCause = causes.map((k) => translate(lang, k)).sort((a, b) => [...b].length - [...a].length)[0]!;
    const params = { clock: "1:00", gold: 2000, n: 30, champion: "Nunu & Willump", item: "x".repeat(30), choices: longest, rate: "10.5", target: "10", p: 99, d: 99, before: 99, after: 99, us: 5, them: 0, s: 99, cause: longestCause };
    for (const k of KEYS.filter((k) => k.startsWith("coach.msg.") || k.startsWith("coach.cause."))) {
      expect([...translate(lang, k, params)].length, `${lang} ${k}`).toBeLessThanOrEqual(LINE_MAX);
    }
  }
});

it("every card text fits", () => {
  for (const lang of LANGS) {
    const longestLength = longestWith(lang, "coach.length.");
    const params = { champion: "Nunu & Willump", rate: 100, games: 9999, choices: "x".repeat(30), keystone: "x".repeat(24), n: "10,5", strong: longestLength, weak: longestLength, p: 99 };
    // coach.plan.two and .three are joiners: the card builder drops the last choice when a row would exceed the limit (ruling R19), so they are checked on their own below
    for (const k of KEYS.filter((k) => (k.startsWith("coach.plan.") && k !== "coach.plan.two" && k !== "coach.plan.three") || k === "coach.loading.first")) {
      expect([...translate(lang, k, params)].length, `${lang} ${k}`).toBeLessThanOrEqual(CARD_ROW_MAX);
    }
    // two 20-character names fit one row
    const two = translate(lang, "coach.plan.two", { a: "Gueule de Malmortius", b: "Coques en acier fine" });
    expect([...two].length, `${lang} coach.plan.two`).toBeLessThanOrEqual(CARD_ROW_MAX);
    // three 14-character names fit one row
    const three = translate(lang, "coach.plan.three", { a: "Sablier Zhonya", b: "Voile banshees", c: "Cœur gelé neuf" });
    expect([...three].length, `${lang} coach.plan.three`).toBeLessThanOrEqual(CARD_ROW_MAX);
    // fact measured under R19: three 20-character names overflow the row, so the card builder drops the third choice (it never clips a name)
    const threeLong = translate(lang, "coach.plan.three", { a: "Gueule de Malmortius", b: "Coques en acier fine", c: "Sablier de Zhonya" });
    expect([...threeLong].length, `${lang} coach.plan.three, long names`).toBeGreaterThan(CARD_ROW_MAX);
  }
});

it("every profile row fits", () => {
  for (const lang of LANGS) {
    const rank = `${longestWith(lang, "coach.tier.")} IV`;
    const row = translate(lang, "coach.profile.row", { champion: "Nunu & Willump", rank, rate: 100, games: 9999 });
    expect([...row].length, `${lang} row`).toBeLessThanOrEqual(PROFILE_ROW_MAX);
  }
});

it("the plan's sentences keep the spec's shape", () => {
  expect(translate("fr", "coach.plan.matchup", { champion: "Darius", rate: 46, games: 52 })).toBe("Face à Darius : 46 % sur 52 parties");
  expect(translate("en", "coach.plan.matchup", { champion: "Darius", rate: 46, games: 52 })).toBe("Against Darius: 46% over 52 games");
  expect(translate("fr", "coach.rank", { tier: "Or", division: "IV" })).toBe("Or IV");
});

it("the win percentage chip fits its own limit", () => {
  expect([...translate("fr", "coach.chip", { p: 99 })].length).toBeLessThanOrEqual(CHIP_MAX);
  expect([...translate("en", "coach.chip", { p: 99 })].length).toBeLessThanOrEqual(CHIP_MAX);
});

it("the win percentage lines match the spec's examples", () => {
  expect(translate("fr", "coach.msg.swingUp", { p: 62, d: 6, cause: "Baron pris" })).toBe("62 % ▲ 6 · Baron pris");
  expect(translate("fr", "coach.msg.death", { n: 3, before: 62, after: 55 })).toBe("Mort n° 3 · 62 → 55 %");
  expect(translate("fr", "coach.msg.outnumber", { us: 5, them: 3, s: 28 })).toBe("5 contre 3 pendant 28 s");
});

it("clock formats seconds as m:ss", () => {
  expect(clock(59)).toBe("0:59");
  expect(clock(60)).toBe("1:00");
  expect(clock(-3)).toBe("0:00");
  expect(clock(605)).toBe("10:05");
});

it("every report text fits", () => {
  for (const lang of LANGS) {
    const longestCause = causes.map((k) => translate(lang, k)).sort((a, b) => [...b].length - [...a].length)[0]!;
    // a plan row and an off-plan row, each with a 40-character item at minute 99
    const itemAt = translate(lang, "coach.report.itemAt", { item: "x".repeat(40), minute: 99 });
    expect(itemAt, `${lang} itemAt exists`).not.toBe("coach.report.itemAt");
    for (const k of ["coach.report.items", "coach.report.offPlan"] as MessageKey[]) {
      expect([...translate(lang, k, { items: itemAt })].length, `${lang} ${k}`).toBeLessThanOrEqual(REPORT_ROW_MAX);
    }
    // a win-curve tip with its cause, at the widest numbers
    expect([...translate(lang, "coach.report.tipCause", { minute: 99, from: 99, to: 1, cause: longestCause })].length, `${lang} tipCause`).toBeLessThanOrEqual(TIP_ROW_MAX);
    expect([...translate(lang, "coach.report.tip", { minute: 99, from: 99, to: 1 })].length, `${lang} tip`).toBeLessThanOrEqual(TIP_ROW_MAX);
  }
});

it("every lesson fits the « à retenir » row", () => {
  for (const lang of LANGS) {
    const params = { n: 9, rate: "10,5", target: "10,5", p: 100 };
    for (const k of KEYS.filter((k) => k.startsWith("coach.lesson.") && !k.startsWith("coach.lesson.short."))) {
      const point = translate(lang, k as MessageKey, params);
      expect(point, `${lang} ${k} exists`).not.toBe(k);
      expect([...translate(lang, "coach.lessons", { points: point })].length, `${lang} ${k}`).toBeLessThanOrEqual(LESSON_ROW_MAX);
    }
    // the four short labels on one row, joined by " · "
    const shorts = ["deaths", "cs", "vision", "kp"].map((s) => translate(lang, `coach.lesson.short.${s}` as MessageKey));
    expect([...translate(lang, "coach.lessons", { points: shorts.join(" · ") })].length, `${lang} shorts`).toBeLessThanOrEqual(LESSON_ROW_MAX);
  }
});

it("the « à retenir » row keeps the spec's shape", () => {
  expect(translate("fr", "coach.lessons", { points: "vision 0,4/min" })).toBe("À retenir : vision 0,4/min");
  expect(translate("en", "coach.lessons", { points: "vision 0.4/min" })).toBe("To work on: vision 0.4/min");
  expect(translate("fr", "coach.lesson.cs", { rate: "6,2", target: "7,5" })).toBe("sbires 6,2/min (objectif 7,5)");
  expect(translate("en", "coach.lesson.cs", { rate: "6.2", target: "7.5" })).toBe("CS 6.2/min (target 7.5)");
});

it("the spoken phrases are nineteen, Japanese, and distinct", () => {
  expect(Object.keys(COACH_JP)).toHaveLength(19);
  expect(new Set(Object.values(COACH_JP)).size).toBe(Object.values(COACH_JP).length);
  expect(COACH_JP.reportReady).toBe("告。試合の分析があります。");
  expect(COACH_PHRASES).toContain("告。試合の分析があります。");
  expect(COACH_PHRASES).toHaveLength(19);
  expect(new Set(COACH_PHRASES).size).toBe(COACH_PHRASES.length);
  expect(COACH_JP.baron).toBe("告。一分後、バロン。");
  expect(COACH_PHRASES).toEqual(expect.arrayContaining(["告。勝率上昇。", "告。勝率低下。", "告。戦闘不能。", "告。数的優位。"]));
  expect(COACH_PHRASES).toEqual(expect.arrayContaining(["告。作戦があります。", "告。予測勝率。", "了。ルーンを設定しました。", "告。ルーンを設定できません。"]));
});

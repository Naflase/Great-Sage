import { expect, it } from "vitest";
import { translate } from "../i18n.js";
import type { MessageKey } from "../i18n.js";
import { clock, COACH_JP, COACH_PHRASES, LINE_MAX } from "../coach/lines.js";
import { CHIP_MAX } from "../coach/view.js";

const KEYS = ["coach.msg.dragonSoul","coach.msg.baron","coach.msg.elder","coach.msg.inhibAlly","coach.msg.inhibEnemy","coach.msg.itemAffordable","coach.msg.goldAhead","coach.msg.goldBehind","coach.msg.csAhead","coach.msg.csBehind","coach.opponent","coach.msg.threatMagic","coach.msg.threatPhysical","coach.choice.magic.front","coach.choice.magic.mage","coach.choice.magic.carry","coach.choice.physical.front","coach.choice.physical.mage","coach.choice.physical.carry","coach.msg.check","coach.msg.checkPlan","coach.hidden","coach.shown","coach.enabled","coach.notice.fullscreen","coach.notice.tls","tray.coach","tray.coach.on","tray.coach.fn.objectifs","tray.coach.fn.duel","tray.coach.fn.objets","tray.coach.fn.bilans","tray.coach.personal","tray.coach.position","tray.coach.position.up","tray.coach.position.down","tray.coach.position.left","tray.coach.position.right","tray.coach.position.reset","dialog.coach.personal.message","dialog.coach.personal.detail","dialog.coach.personal.keepOff","dialog.coach.personal.enable","coach.chip","coach.msg.swingUp","coach.msg.swingDown","coach.msg.swingUpBare","coach.msg.swingDownBare","coach.msg.death","coach.msg.outnumber","coach.cause.elder.ours","coach.cause.elder.theirs","coach.cause.baron.ours","coach.cause.baron.theirs","coach.cause.soul.ours","coach.cause.soul.theirs","coach.cause.atakhan.ours","coach.cause.atakhan.theirs","coach.cause.inhib.ours","coach.cause.inhib.theirs","coach.cause.ace.ours","coach.cause.ace.theirs","coach.cause.fight.ours","coach.cause.fight.theirs","coach.cause.dragon.ours","coach.cause.dragon.theirs","coach.cause.herald.ours","coach.cause.herald.theirs","coach.cause.grubs.ours","coach.cause.grubs.theirs","coach.cause.turret.ours","coach.cause.turret.theirs","tray.coach.fn.pourcentage","tray.coach.fn.surnombre"] as MessageKey[];
const LANGS = ["fr", "en"] as const;
const causes = KEYS.filter((k) => k.startsWith("coach.cause."));
const lines = KEYS.filter((k) => k.startsWith("coach.msg.") || k.startsWith("coach.choice.") || k.startsWith("coach.cause."));
const ORDER = /\b(rentre|recule|attaque|vas?|prends|fais|achète|fonce|back|recall|go|attack|take|buy|push)\b/i;

it("every coach key exists in fr and en", () => {
  for (const lang of LANGS) for (const k of KEYS) {
    const v = translate(lang, k);
    expect(v, `${lang} ${k}`).not.toBe(k);
    expect(v.length).toBeGreaterThan(0);
  }
});

it("no coach text is an order", () => {
  for (const lang of LANGS) for (const k of lines) {
    const params = { p: 99, d: 99, before: 99, after: 99, us: 5, them: 0, s: 99, cause: translate(lang, causes[0]!) };
    expect(translate(lang, k, params), `${lang} ${k}`).not.toMatch(ORDER);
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

it("the spoken phrases are fourteen, Japanese, and distinct", () => {
  expect(Object.keys(COACH_JP)).toHaveLength(14);
  expect(new Set(COACH_PHRASES).size).toBe(COACH_PHRASES.length);
  expect(COACH_PHRASES).toHaveLength(14);
  expect(COACH_JP.baron).toBe("告。一分後、バロン。");
  expect(COACH_PHRASES).toEqual(expect.arrayContaining(["告。勝率上昇。", "告。勝率低下。", "告。戦闘不能。", "告。数的優位。"]));
});

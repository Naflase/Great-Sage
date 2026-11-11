import { expect, it } from "vitest";
import { translate } from "../i18n.js";
import type { MessageKey } from "../i18n.js";
import { clock, COACH_JP, COACH_PHRASES, LINE_MAX } from "../coach/lines.js";

const KEYS = ["coach.msg.dragonSoul","coach.msg.baron","coach.msg.elder","coach.msg.inhibAlly","coach.msg.inhibEnemy","coach.msg.itemAffordable","coach.msg.goldAhead","coach.msg.goldBehind","coach.msg.csAhead","coach.msg.csBehind","coach.msg.level6Ahead","coach.msg.level6Behind","coach.opponent","coach.msg.threatMagic","coach.msg.threatPhysical","coach.choice.magic.front","coach.choice.magic.mage","coach.choice.magic.carry","coach.choice.physical.front","coach.choice.physical.mage","coach.choice.physical.carry","coach.msg.check","coach.msg.checkPlan","coach.hidden","coach.shown","coach.enabled","coach.notice.fullscreen","coach.notice.tls","tray.coach","tray.coach.on","tray.coach.fn.objectifs","tray.coach.fn.duel","tray.coach.fn.objets","tray.coach.fn.bilans","tray.coach.personal","tray.coach.position","tray.coach.position.up","tray.coach.position.down","tray.coach.position.left","tray.coach.position.right","tray.coach.position.reset","dialog.coach.personal.message","dialog.coach.personal.detail","dialog.coach.personal.keepOff","dialog.coach.personal.enable"] as MessageKey[];
const LANGS = ["fr", "en"] as const;
const lines = KEYS.filter((k) => k.startsWith("coach.msg.") || k.startsWith("coach.choice."));
const ORDER = /\b(rentre|recule|attaque|vas?|prends|fais|achète|fonce|back|recall|go|attack|take|buy|push)\b/i;

it("every coach key exists in fr and en", () => {
  for (const lang of LANGS) for (const k of KEYS) {
    const v = translate(lang, k);
    expect(v, `${lang} ${k}`).not.toBe(k);
    expect(v.length).toBeGreaterThan(0);
  }
});

it("no coach text is an order", () => {
  for (const lang of LANGS) for (const k of lines) expect(translate(lang, k), `${lang} ${k}`).not.toMatch(ORDER);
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
    const params = { clock: "1:00", gold: 2000, n: 30, champion: "Nunu & Willump", item: "x".repeat(30), choices: longest, rate: "10.5", target: "10" };
    for (const k of KEYS.filter((k) => k.startsWith("coach.msg."))) {
      expect([...translate(lang, k, params)].length, `${lang} ${k}`).toBeLessThanOrEqual(LINE_MAX);
    }
  }
});

it("clock formats seconds as m:ss", () => {
  expect(clock(59)).toBe("0:59");
  expect(clock(60)).toBe("1:00");
  expect(clock(-3)).toBe("0:00");
  expect(clock(605)).toBe("10:05");
});

it("the spoken phrases are ten, Japanese, and distinct", () => {
  expect(Object.keys(COACH_JP)).toHaveLength(10);
  expect(new Set(COACH_PHRASES).size).toBe(COACH_PHRASES.length);
  expect(COACH_PHRASES).toHaveLength(10);
  expect(COACH_JP.baron).toBe("告。一分後、バロン。");
});

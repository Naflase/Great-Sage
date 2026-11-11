// Message n° 1: the objectives that weigh (soul point, Baron, Elder, inhibitors), one minute ahead.
// An ordinary dragon, the Herald and the grubs trigger nothing: the game announces them.
import type { Line } from "../lines.js";
import { t } from "../i18n.js";
import { COACH_JP, clock } from "./lines.js";
import type { MessageDef, Pending } from "./messages.js";
import { objectiveState, SOUL_POINT } from "./objectives.js";

export const REMINDER_S = 60; export const REMINDER_MIN_S = 45;

export const objectivesMessage: MessageDef<{ told: string[] }> = {
  id: 1,
  init: () => ({ told: [] }),
  step(state, ctx) {
    const { snapshot: s } = ctx;
    const o = objectiveState(s);
    const mine = s.players[s.me].team;
    const due: Array<{ kind: string; spawn: number; text: (left: string) => Line }> = [];
    const soulPoint = o.dragons.ORDER === SOUL_POINT || o.dragons.CHAOS === SOUL_POINT;
    if (o.soul === null && soulPoint && o.dragonAt !== null) {
      due.push({ kind: "dragon", spawn: o.dragonAt, text: (c) => ({ jp: COACH_JP.dragonSoul, fr: t("coach.msg.dragonSoul", { clock: c }) }) });
    }
    due.push({ kind: "baron", spawn: o.baronAt, text: (c) => ({ jp: COACH_JP.baron, fr: t("coach.msg.baron", { clock: c }) }) });
    if (o.elderAt !== null) due.push({ kind: "elder", spawn: o.elderAt, text: (c) => ({ jp: COACH_JP.elder, fr: t("coach.msg.elder", { clock: c }) }) });
    for (const i of o.inhibs) {
      due.push({
        kind: `inhib:${i.side}:${i.lane}`, spawn: i.respawnAt,
        text: (c) => ({ jp: COACH_JP.inhib, fr: t(i.side === mine ? "coach.msg.inhibAlly" : "coach.msg.inhibEnemy", { clock: c }) }),
      });
    }
    const told = [...state.told];
    const pending: Pending[] = [];
    for (const d of due) {
      const left = d.spawn - s.time;
      const key = `${d.kind}@${d.spawn}`;
      if (left > REMINDER_S || left < REMINDER_MIN_S || told.includes(key)) continue;
      told.push(key);
      pending.push({
        key, until: d.spawn - REMINDER_MIN_S,
        valid: (c) => d.spawn - c.snapshot.time >= REMINDER_MIN_S,
        line: (c) => d.text(clock(d.spawn - c.snapshot.time)),
      });
    }
    return { state: { told }, pending };
  },
};

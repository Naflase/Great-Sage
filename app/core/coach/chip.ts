// The permanent chip: the live win percentage and its trend over the last minute. A pure step, no clock:
// the game time of each event is its clock. A chip goes out only when its text or trend changes.
import { t } from "../i18n.js";
import type { CoachEvent } from "./session.js";
import type { ChipView } from "./view.js";
import { percentOf, type WinModel } from "./winModel.js";

export const TREND_WINDOW_S = 60;
export const TREND_POINTS = 2;
export const CHIP_HISTORY_S = 120;

export interface ChipState { samples: ReadonlyArray<{ at: number; pct: number }>; shown: ChipView | null }
export const CHIP_START: ChipState = { samples: [], shown: null };

const chipOf = (pct: number, trend: ChipView["trend"]): ChipView => ({ text: t("coach.chip", { p: pct }), trend });

export function stepChip(s: ChipState, e: CoachEvent, model: WinModel): { state: ChipState; chip?: ChipView | null } {
  if (e.type === "end") return { state: CHIP_START, chip: null };
  const time = e.snapshot.time;
  const pct = percentOf(model, e.snapshot);
  if (e.type === "start") {
    const chip = chipOf(pct, "flat");
    return { state: { samples: [{ at: time, pct }], shown: chip }, chip };
  }
  const all = [...s.samples, { at: time, pct }];
  let ref = all[0];
  for (const x of all) if (x.at <= time - TREND_WINDOW_S) ref = x;
  const delta = pct - ref.pct;
  const trend = delta >= TREND_POINTS ? "up" : delta <= -TREND_POINTS ? "down" : "flat";
  const samples = all.filter((x) => x === ref || x.at >= time - CHIP_HISTORY_S);
  const chip = chipOf(pct, trend);
  if (s.shown && s.shown.text === chip.text && s.shown.trend === chip.trend) return { state: { samples, shown: s.shown } };
  return { state: { samples, shown: chip }, chip };
}

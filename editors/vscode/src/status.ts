import type { Choice } from "./consent.js";

export const STATUS_OBSERVE = "◇ Grand Sage · observe";
export const STATUS_PAUSE = "◇ Grand Sage · en pause";
export const STATUS_ASK = "◇ Grand Sage · à autoriser";

export function statusOf(s: { paused: boolean; choice: Choice | undefined; reachable: boolean }): {
  text: string; tooltip: string;
} {
  if (s.paused) return { text: STATUS_PAUSE, tooltip: "Observation en pause — cliquer pour reprendre" };
  if (s.choice === "non") {
    return { text: STATUS_PAUSE, tooltip: "Observation refusée pour ce projet — cliquer pour redemander" };
  }
  if (s.choice === undefined) return { text: STATUS_ASK, tooltip: "Projet pas encore autorisé — cliquer pour autoriser" };
  return {
    text: STATUS_OBSERVE,
    tooltip: "Grand Sage observe ce projet — cliquer pour mettre en pause"
      + (s.reachable ? "" : " (Grand Sage injoignable)"),
  };
}

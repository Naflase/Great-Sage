import { cleanShort } from "../untrusted.js";
import { LINE_MAX } from "./lines.js";

export interface LineView { text: string; ms: number }
export interface ChipView { text: string; trend: "up" | "down" | "flat" }

export const CHIP_MAX = 8;
const MS_MIN = 500;
const MS_MAX = 10000;
const TRENDS: readonly string[] = ["up", "down", "flat"];

const record = (raw: unknown): Record<string, unknown> | null =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;

/** A line to show in the coach window, or null when the payload is not one. */
export function lineOf(raw: unknown): LineView | null {
  const r = record(raw);
  if (!r) return null;
  const text = cleanShort(r.text, LINE_MAX);
  const ms = r.ms;
  if (!text || typeof ms !== "number" || !Number.isFinite(ms) || ms < MS_MIN || ms > MS_MAX) return null;
  return { text, ms };
}

/** The permanent chip value (« 62 % » + trend), or null when the payload is not one. */
export function chipOf(raw: unknown): ChipView | null {
  const r = record(raw);
  if (!r) return null;
  const text = cleanShort(r.text, CHIP_MAX);
  if (!text || typeof r.trend !== "string" || !TRENDS.includes(r.trend)) return null;
  return { text, trend: r.trend as ChipView["trend"] };
}

import { describe, expect, it } from "vitest";
import { MOMENT_MERGE_MS, MomentGate } from "../moments.js";

describe("MomentGate", () => {
  it("opening once at launch", () => {
    const gate = new MomentGate({ startLocked: false });
    expect(gate.open(0)).toEqual({ kind: "ouverture", at: 0 });
    expect(gate.open(5)).toBeNull();
  });

  it("resume then unlock within 60 s is one return", () => {
    const gate = new MomentGate({ startLocked: false });
    gate.open(0);
    expect(gate.wake(100_000)).toEqual({ kind: "retour", at: 100_000 });
    expect(gate.wake(130_000)).toBeNull();
    expect(gate.wake(190_001)).toEqual({ kind: "retour", at: 190_001 });
  });

  it("a wake within 60 s of the opening is merged into it", () => {
    const gate = new MomentGate({ startLocked: false });
    gate.open(0);
    expect(gate.wake(30_000)).toBeNull();
  });

  it("locked at start: the opening waits and becomes the first unlock", () => {
    const gate = new MomentGate({ startLocked: true });
    expect(gate.open(0)).toBeNull();
    expect(gate.open(1)).toBeNull();
    expect(gate.wake(5_000)).toEqual({ kind: "ouverture", at: 5_000 });
    expect(gate.wake(20_000)).toBeNull();
    expect(gate.open(100_000)).toBeNull();
  });

  it("no wake before the opening", () => {
    for (const startLocked of [false, true]) {
      const gate = new MomentGate({ startLocked });
      expect(gate.wake(1)).toBeNull();
      expect(gate.open(2)).toEqual(startLocked ? null : { kind: "ouverture", at: 2 });
    }
  });

  it("emits at the exact merge boundary without extending it for merged wakes", () => {
    expect(MOMENT_MERGE_MS).toBe(60_000);
    const gate = new MomentGate({ startLocked: false });
    gate.open(0);
    expect(gate.wake(59_999)).toBeNull();
    expect(gate.wake(60_000)).toEqual({ kind: "retour", at: 60_000 });
  });
});

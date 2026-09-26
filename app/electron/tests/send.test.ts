import { describe, expect, it } from "vitest";
import { sendTo } from "../send.js";

function fakeWindow(destroyed: boolean) {
  const sent: unknown[][] = [];
  return {
    sent,
    win: {
      isDestroyed: () => destroyed,
      webContents: { isDestroyed: () => destroyed, send: (...args: unknown[]) => {
        if (destroyed) throw new TypeError("Object has been destroyed");
        sent.push(args);
      } },
    },
  };
}

describe("sendTo", () => {
  it("sends to a live window", () => {
    const w = fakeWindow(false);
    sendTo(w.win, "view", { phase: "veille" });
    expect(w.sent).toEqual([["view", { phase: "veille" }]]);
  });

  it("does nothing once the window is gone (quitting closes it before the voice service stops)", () => {
    const w = fakeWindow(true);
    expect(() => sendTo(w.win, "view", {})).not.toThrow();
    expect(() => sendTo(null, "view", {})).not.toThrow();
  });
});

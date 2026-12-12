import { describe, expect, it } from "vitest";
import { menuItems, statusOf, STATUS_ASK, STATUS_BUSY, STATUS_IDLE, STATUS_OFF, STATUS_PAUSE, STATUS_READY, STATUS_REFUSED } from "../src/status.js";
import type { Choice } from "../src/consent.js";

describe("statusOf", () => {
  it.each<[boolean, Choice | undefined, boolean, boolean, boolean, () => string]>([
    // paused, choice, reachable, busy, folder
    [true, "oui", true, false, true, STATUS_PAUSE],
    [true, "non", false, true, true, STATUS_PAUSE],
    [false, undefined, true, false, false, STATUS_IDLE],
    [false, "non", true, false, true, STATUS_REFUSED],
    [false, undefined, false, false, true, STATUS_ASK],
    [false, "oui", true, true, true, STATUS_BUSY],
    [false, "oui", false, false, true, STATUS_OFF],
    [false, "oui", true, false, true, STATUS_READY],
  ])("paused=%s choice=%s reachable=%s busy=%s folder=%s", (paused, choice, reachable, busy, folder, text) => {
    const s = statusOf({ paused, choice, reachable, busy, folder });
    expect(s.text).toBe(text());
    expect(s.tooltip.length).toBeGreaterThan(20);
  });

  it("says what a click does, and that the Sage is off", () => {
    expect(statusOf({ paused: false, choice: "oui", reachable: true }).tooltip).toContain("explain, allow or refuse, pause");
    expect(statusOf({ paused: false, choice: "oui", reachable: false })).toMatchObject({ text: "◇ Great Sage · not running", tooltip: expect.stringContaining("open the Great Sage app") });
  });
});

describe("menuItems", () => {
  const base = { paused: false, folder: true, choice: "oui" as Choice | undefined, editor: true, roadmap: false, memory: false };
  const ids = (over: Partial<typeof base> = {}) => menuItems({ ...base, ...over }).map((i) => i.id);
  it("offers only what works now", () => {
    expect(ids()).toEqual(["expliquer", "refuser", "pause"]);
    expect(ids({ roadmap: true, memory: true })).toEqual(["expliquer", "feuille", "memoire", "refuser", "pause"]);
    expect(ids({ choice: undefined })).toEqual(["expliquer", "autoriser", "refuser", "pause"]);
    expect(ids({ choice: "non", roadmap: true })).toEqual(["expliquer", "autoriser", "pause"]);
    expect(ids({ paused: true, roadmap: true })).toEqual(["reprendre", "refuser"]);
    expect(ids({ folder: false, choice: undefined, editor: false })).toEqual(["pause"]);
  });
});

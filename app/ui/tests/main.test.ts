// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { View } from "../../core/types.js";

const HTML = readFileSync(join(import.meta.dirname, "../index.html"), "utf8");
const base: View = { phase: "veille", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null,
  warning: null, voiceOnline: true, micOnline: true, celebration: null, growth: null };
const calls: Array<[string, unknown[]]> = [];
let pushView: (v: View) => void = () => {};

describe("screen bridge (review fixes)", () => {
  beforeAll(async () => {
    document.body.innerHTML = HTML.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
    (window as any).sage = {
      onView: (cb: (v: View) => void) => { pushView = cb; },
      onPlay: () => {},
      speechEnded: (...a: unknown[]) => calls.push(["speechEnded", a]),
      click: (...a: unknown[]) => calls.push(["click", a]),
      setInteractive: (...a: unknown[]) => calls.push(["setInteractive", a]),
    };
    await import("../main.js");
  });

  it("only the confirmation box takes the mouse, and the click names the confirmation", () => {
    pushView({ ...base, phase: "confirmation", mode: "execution",
      confirm: { id: "c7", kind: "action", detail: "Edit a.ts", reason: "modification de fichier" } });
    expect(calls.filter(([n]) => n === "setInteractive")).toEqual([]); // the rest of the screen stays click-through
    const box = document.getElementById("confirm")!;
    box.dispatchEvent(new Event("mouseenter"));
    expect(calls.at(-1)).toEqual(["setInteractive", [true]]);
    document.getElementById("yes")!.click();
    expect(calls.at(-1)).toEqual(["click", ["c7", true, false]]);
    document.getElementById("all")!.click();
    expect(calls.at(-1)).toEqual(["click", ["c7", true, true]]);
    box.dispatchEvent(new Event("mouseleave"));
    expect(calls.at(-1)).toEqual(["setInteractive", [false]]);
  });

  it("gives the mouse back when the confirmation disappears", () => {
    document.getElementById("confirm")!.dispatchEvent(new Event("mouseenter"));
    pushView({ ...base, phase: "travail", mode: "execution" });
    expect(calls.at(-1)).toEqual(["setInteractive", [false]]);
  });
});

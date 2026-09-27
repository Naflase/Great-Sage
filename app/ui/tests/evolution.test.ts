// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { render } from "../render.js";
import type { View } from "../../core/types.js";

const body = readFileSync(join(import.meta.dirname, "../index.html"), "utf8").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const css = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");
const base: View = { phase: "annonce", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
  voiceOnline: true, micOnline: true, celebration: null, growth: null };
const evo = () => document.getElementById("evo")!;
const step = (s: string): View => ({ ...base, celebration: { kind: "evolution", step: s as never } });

describe("evolution screen", () => {
  beforeEach(() => { document.body.innerHTML = body; });

  it("shows the layer of each step", () => {
    render(document, step("notice"));
    expect(evo().dataset.step).toBe("notice");
    expect(evo().querySelector(".notice .kj")!.textContent).toBe("告");
    render(document, { ...base, phase: "confirmation", confirm: { id: "evolution", kind: "evolution", detail: "", reason: "" } });
    expect(evo().dataset.step).toBe("world");
    expect(evo().querySelector("#evo-yes")).not.toBeNull();
    render(document, step("failed"));
    expect(evo().querySelector(".panels")!.getAttribute("data-stage")).toBe("failed");
    render(document, step("attempt"));
    expect(evo().querySelector(".panels")!.getAttribute("data-stage")).toBe("retrying");
    render(document, step("emb"));
    expect(evo().querySelector(".emb .title")!.textContent).toBe("智慧之王");
    render(document, base);
    expect(evo().dataset.step).toBe("");
  });

  it("tiles end all red, in both waves; the veins end in gold", () => {
    render(document, { ...step("tiles"), animations: "reduit" });   // still: the final state at once
    const tiles = [...evo().querySelectorAll(".fxl .tl")];
    expect(tiles).toHaveLength(81);
    expect(tiles.every((t) => t.classList.contains("f"))).toBe(true);
    render(document, { ...step("tiles2"), animations: "reduit" });
    expect(evo().querySelectorAll(".fxl .tl")).toHaveLength(144);
    render(document, { ...step("veins"), animations: "reduit" });
    expect(evo().querySelector(".fxl .sunF")).not.toBeNull();
  });

  it("one set of ids: the retry counter and the evolution panels do not collide", () => {
    render(document, step("attempt"));
    expect(document.querySelectorAll("#retry-count")).toHaveLength(0);
    expect(document.querySelectorAll("#retry .retry-count")).toHaveLength(1);
  });

  it("is comfortable: no white flash, slow infinite animations only, reduced motion handled", () => {
    const section = css.slice(css.indexOf("/* ---- evolution ---- */"), css.indexOf("/* ---- end evolution ---- */"));
    expect(section.length).toBeGreaterThan(200);
    expect(section).not.toMatch(/background:\s*#fff\b/);
    expect(section).not.toMatch(/brightness\((?:[2-9]|1\.[1-9])/);
    for (const m of section.matchAll(/animation:[^;]*?([\d.]+)s[^;]*infinite/g)) expect(Number(m[1]), m[0]).toBeGreaterThanOrEqual(3);
    expect(section).toMatch(/prefers-reduced-motion/);
  });
});

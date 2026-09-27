// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { render } from "../render.js";
import type { View } from "../../core/types.js";

const body = readFileSync(join(import.meta.dirname, "../index.html"), "utf8").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
const css = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");
const base: View = { phase: "travail", mode: "execution", command: "répare", tools: [], confirm: null, outcome: null, subtitle: null, warning: null,
  voiceOnline: true, micOnline: true, celebration: null, growth: null };
const retry = () => document.getElementById("retry")!;

describe("retry panels", () => {
  beforeEach(() => { document.body.innerHTML = body; });

  it("shows the failure, then the new attempt with its number", () => {
    render(document, { ...base, retry: { stage: "failed", attempt: 2, max: 3 } });
    expect(retry().dataset.stage).toBe("failed");
    expect(retry().querySelector(".failed .kl")!.textContent).toBe("失");
    expect(retry().querySelector(".failed .kr")!.textContent).toBe("敗");
    expect([...retry().querySelectorAll(".failed .big")].map((e) => e.textContent)).toEqual(["FAILURE", "FAILURE"]);
    render(document, { ...base, retry: { stage: "retrying", attempt: 2, max: 3 } });
    expect(retry().dataset.stage).toBe("retrying");
    expect(retry().querySelector(".attempt .kl")!.textContent).toBe("再度");
    expect(document.querySelector("#retry .retry-count")!.textContent).toBe("2/3");
  });

  it("is hidden without a retry, and still when animations are reduced", () => {
    render(document, base);
    expect(retry().dataset.stage).toBe("");
    render(document, { ...base, animations: "reduit", retry: { stage: "failed", attempt: 2, max: 3 } });
    expect(retry().dataset.still).toBe("on");
  });

  it("has no cracks on the failure", () => {
    render(document, { ...base, retry: { stage: "failed", attempt: 2, max: 3 } });
    expect(retry().querySelector(".failed")).not.toBeNull();
    expect(retry().querySelector(".failed svg")).toBeNull();
  });

  it("is comfortable for the eyes: no bright flash, no endless fast animation", () => {
    const section = css.slice(css.indexOf("/* ---- retry panels ---- */"), css.indexOf("/* ---- end retry panels ---- */"));
    expect(section.length).toBeGreaterThan(100);
    expect(section).not.toMatch(/brightness\((?:[2-9]|1\.[1-9])/);
    expect(section).not.toMatch(/background:\s*#fff\b/);
    for (const m of section.matchAll(/animation:[^;]*?([\d.]+)s[^;]*infinite/g)) expect(Number(m[1]), m[0]).toBeGreaterThanOrEqual(10);
    expect(section).toMatch(/prefers-reduced-motion/);
  });

  const rule = (sel: string) => { const m = css.match(new RegExp(`(^|\\n)${sel.replace(/[#[\]"=]/g, (c) => "\\" + c)}\\s*\\{([^}]*)\\}`)); return m ? m[2] : ""; };

  it("I-2: the French subtitle and the warning stay above the panels", () => {
    const z = (sel: string) => Number(/z-index:\s*(\d+)/.exec(css.slice(css.indexOf(sel + " {")))?.[1] ?? 0);
    const retryZ = Number(/z-index:\s*(\d+)/.exec(rule("#retry"))?.[1]);
    expect(z("#subtitle")).toBeGreaterThan(retryZ);
    expect(z("#warning")).toBeGreaterThan(retryZ);
  });

  it("I-3: the panels fade in, the blue → red and red → blue swaps happen behind the dark shutter, reduced motion fades", () => {
    const section = css.slice(css.indexOf("/* ---- retry panels ---- */"), css.indexOf("/* ---- end retry panels ---- */"));
    expect(section).toMatch(/\.panels\[data-stage="failed"\]\s*\{[^}]*retry-fadein/);
    expect(section).toMatch(/\.panels\[data-stage="failed"\] \.shut\s*\{[^}]*retry-shutter/);
    expect(section).toMatch(/\.panels\[data-stage="retrying"\] \.attempt\s*\{[^}]*retry-show/);
    expect(section).not.toMatch(/\.panels\[data-still="on"\]\[data-stage="retrying"\]\s*\{\s*display:\s*none/);
    expect(section).toMatch(/\.panels\[data-still="on"\]\s*\{[^}]*retry-fadein/);
  });

  it("M-3 → I: once faded out, the panel is hidden so its slow spins stop drawing", () => {
    expect(css).toMatch(/@keyframes retry-out\s*\{[^}]*visibility:\s*hidden/);
  });
});

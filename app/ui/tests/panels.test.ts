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
    expect(document.getElementById("retry-count")!.textContent).toBe("2/3");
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
});

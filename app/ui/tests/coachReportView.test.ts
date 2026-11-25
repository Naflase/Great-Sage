// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { reportViewOf, type ReportView } from "../../core/coach/report.js";
import { reportHandler, showReport } from "../coachReportView.js";

const html = readFileSync(join(import.meta.dirname, "../coachReport.html"), "utf8");
const body = html.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");

const view = (over: Partial<ReportView> = {}): ReportView => ({
  kind: "report",
  curve: {
    points: [{ minute: 0, pct: 50 }, { minute: 10, pct: 70 }, { minute: 20, pct: 30 }],
    tips: [{ minute: 10, row: "10 min : 50 % -> 70 %" }, { minute: 20, row: "20 min : 70 % -> 30 %" }],
  },
  rows: ["un", "deux", "trois"],
  ...over,
});

describe("coach report view", () => {
  beforeEach(() => { document.body.innerHTML = body; });
  const report = () => document.getElementById("report")!;
  const curve = () => document.getElementById("curve")!;
  const rows = () => Array.from(document.querySelectorAll("#rows > div")).map((c) => c.textContent);

  it("a row is text, never HTML", () => {
    showReport(document.body, view({ rows: ["<img src=x onerror=alert(1)>"] }));
    expect(document.querySelector("img")).toBeNull();
    expect(rows()).toEqual(["<img src=x onerror=alert(1)>"]);
    showReport(document.body, view({ curve: { points: [{ minute: 0, pct: 1 }, { minute: 1, pct: 2 }], tips: [{ minute: 1, row: "<b>x</b>" }] } }));
    expect(document.querySelector("b")).toBeNull();
    expect(document.getElementById("tips")!.textContent).toBe("<b>x</b>");
  });

  it("three rows paint three #rows > div, in order", () => {
    showReport(document.body, view());
    expect(rows()).toEqual(["un", "deux", "trois"]);
    expect(report().hidden).toBe(false);
  });

  it("a curve of three points paints one polyline of three pairs, y = 100 - pct, and one circle per tip", () => {
    showReport(document.body, view());
    const lines = document.querySelectorAll("#curve svg polyline");
    expect(lines).toHaveLength(1);
    expect(lines[0].getAttribute("points")).toBe("0,50 50,30 100,70");
    const circles = Array.from(document.querySelectorAll("#curve svg circle"));
    expect(circles).toHaveLength(2);
    expect(circles.map((c) => [c.getAttribute("cx"), c.getAttribute("cy")])).toEqual([["50", "30"], ["100", "70"]]);
    expect(document.querySelector("#curve svg")!.getAttribute("viewBox")).toBe("0 0 100 100");
    expect(document.querySelector("#curve svg")!.getAttribute("preserveAspectRatio")).toBe("none");
    expect(curve().hidden).toBe(false);
  });

  it("the x of a point is (minute - first) / (last - first) x 100, a curve starting late included", () => {
    showReport(document.body, view({ curve: { points: [{ minute: 5, pct: 10 }, { minute: 10, pct: 20 }, { minute: 25, pct: 90 }], tips: [] } }));
    expect(document.querySelector("#curve polyline")!.getAttribute("points")).toBe("0,90 25,80 100,10");
  });

  it("the tip rows sit under the curve, as text", () => {
    showReport(document.body, view());
    expect(Array.from(document.querySelectorAll("#tips > div")).map((c) => c.textContent)).toEqual(["10 min : 50 % -> 70 %", "20 min : 70 % -> 30 %"]);
  });

  it("curve: null hides #curve and paints no svg, the rows stay", () => {
    showReport(document.body, view());
    showReport(document.body, view({ curve: null }));
    expect(curve().hidden).toBe(true);
    expect(document.querySelector("svg")).toBeNull();
    expect(document.querySelectorAll("circle")).toHaveLength(0);
    expect(rows()).toEqual(["un", "deux", "trois"]);
  });

  it("a second report replaces the first, never adds to it", () => {
    showReport(document.body, view());
    showReport(document.body, view({ rows: ["quatre"] }));
    expect(rows()).toEqual(["quatre"]);
    expect(document.querySelectorAll("#curve polyline")).toHaveLength(1);
    expect(document.querySelectorAll("#curve circle")).toHaveLength(2);
  });

  it("null clears everything", () => {
    showReport(document.body, view());
    showReport(document.body, null);
    expect(rows()).toEqual([]);
    expect(document.querySelector("svg")).toBeNull();
    expect(document.getElementById("tips")!.children).toHaveLength(0);
    expect(curve().hidden).toBe(true);
    expect(report().hidden).toBe(true);
  });

  it("a view reportViewOf refuses paints nothing (the page's own check)", () => {
    showReport(document.body, view());
    const bad = { kind: "report", curve: null, rows: [] };
    expect(reportViewOf(bad)).toBeNull();
    showReport(document.body, reportViewOf(bad));
    expect(rows()).toEqual([]);
    expect(report().hidden).toBe(true);
    expect(document.querySelector("svg")).toBeNull();
  });

  it("the page's handler checks every payload with reportViewOf before painting: a forged one clears the report", () => {
    const on = reportHandler(document.body);
    on(JSON.parse(JSON.stringify(view())));   // as it comes through the preload
    expect(rows()).toEqual(["un", "deux", "trois"]);
    expect(document.querySelectorAll("#curve polyline")).toHaveLength(1);
    for (const forged of [
      { ...view(), rows: ["a", "b", "c", "d", "e", "f"] },   // six rows
      { ...view(), curve: { points: [{ minute: 0, pct: 50 }, { minute: 0, pct: 60 }], tips: [] } },   // the same minute twice
      { ...view(), kind: "card" }, "<b>report</b>", null,
    ]) {
      on(view());
      on(forged);
      expect(rows()).toEqual([]);
      expect(report().hidden).toBe(true);
      expect(document.querySelector("svg")).toBeNull();
    }
    on({ ...view(), rows: ["x".repeat(200), "a\u202eb"] });   // cleaned, then painted
    expect(rows().map((r) => [...r!].length)).toEqual([60, 2]);
    expect(rows()[1]).toBe("ab");
  });

  it("the page loads nothing remote, carries coachCard.html's policy and its script", () => {
    const policy = (page: string) => /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(page)?.[1];
    const card = readFileSync(join(import.meta.dirname, "../coachCard.html"), "utf8");
    expect(policy(card)).toBeTruthy();
    expect(policy(html)).toBe(policy(card));
    expect(html).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
    expect(html).toContain('<script src="coachReport.js"></script>');
  });

  it("the curve's dots are not clipped at the box's edges", () => {
    expect(html).toMatch(/#plot svg \{[^}]*overflow: visible/);
  });

  it("rows never wrap and are clipped with an ellipsis; sizes are in vw / vh", () => {
    expect(html).toMatch(/white-space: nowrap/);
    expect(html).toMatch(/overflow: hidden/);
    expect(html).toMatch(/text-overflow: ellipsis/);
    expect(html).not.toMatch(/\d(px|rem|em)\b/);
  });
});

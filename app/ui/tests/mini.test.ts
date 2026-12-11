// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { miniMarkup } from "../mini.js";

const parse = (html: string) => {
  const box = document.createElement("div");
  box.innerHTML = html;
  return box;
};

describe("miniMarkup", () => {
  it("Great Sage: turquoise and blue gyroscope rings, green hexagon, three-colour rays", () => {
    const html = miniMarkup("sage");
    for (const c of ["#6ff5e8", "#6aa8ff", "#6dffa0"]) expect(html).toContain(c);
    expect(parse(html).querySelectorAll("div.gyro")).toHaveLength(2);
    expect(parse(html).querySelectorAll("div.ripple")).toHaveLength(2);
  });

  it("Raphael: golden diamond and 12-sided ring", () => {
    const html = miniMarkup("raphael");
    expect(html).toContain("#ffc94a");
    expect((html.match(/<polygon/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it("uses the Night palette for the Great Sage without changing its layered geometry", () => {
    const html = miniMarkup("sage", "nuit");
    expect(html).toContain("#6f7c8a");
    expect(html).not.toContain("#6ff5e8");
    expect(parse(html).querySelectorAll("div.gyro")).toHaveLength(2);
  });

  it("moves only by CSS transforms of whole layers: nothing animates inside an SVG (no repaint at rest)", () => {
    for (const theme of ["sage", "raphael"] as const) {
      const html = miniMarkup(theme);
      expect(html).not.toContain("<animate");
      const box = parse(html);
      expect(box.querySelectorAll("svg .spin, svg .breathe, svg .gyro, svg .ripple")).toHaveLength(0);
      expect(box.querySelectorAll("div.spin").length).toBeGreaterThanOrEqual(2);
      expect(box.querySelectorAll("div.breathe")).toHaveLength(1);
    }
  });

  it("is the same every time", () => {
    expect(miniMarkup("sage")).toBe(miniMarkup("sage"));
  });
});

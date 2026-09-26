import { describe, expect, it } from "vitest";
import { miniSvg } from "../mini.js";

describe("miniSvg", () => {
  it("Great Sage: turquoise and blue gyroscope rings, green hexagon, three-colour rays", () => {
    const svg = miniSvg("sage");
    expect(svg.startsWith("<svg")).toBe(true);
    for (const c of ["#6ff5e8", "#6aa8ff", "#6dffa0"]) expect(svg).toContain(c);
    expect(svg).toContain('attributeName="ry"'); // gyroscope
    expect(svg).toContain('class="ripple"');
  });

  it("Raphael: golden diamond and 12-sided ring", () => {
    const svg = miniSvg("raphael");
    expect(svg).toContain("#ffc94a");
    expect((svg.match(/<polygon/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it("is the same every time, and still when motion is reduced", () => {
    expect(miniSvg("sage")).toBe(miniSvg("sage"));
    expect(miniSvg("sage", true)).not.toContain("<animate");
  });
});

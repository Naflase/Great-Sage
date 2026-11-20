// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showChip, showLine } from "../coachView.js";

const html = readFileSync(join(import.meta.dirname, "../coach.html"), "utf8");
const body = html.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");

describe("coach view", () => {
  beforeEach(() => { document.body.innerHTML = body; vi.useFakeTimers(); });
  afterEach(() => vi.useRealTimers());
  const root = () => document.body;
  const ligne = () => document.getElementById("ligne")!;
  const pastille = () => document.getElementById("pastille") as HTMLElement;

  it("a line shows then clears after its ms", () => {
    showLine(root(), { text: "Dragon", ms: 4000 });
    expect(ligne().textContent).toBe("Dragon");
    vi.advanceTimersByTime(3999);
    expect(ligne().textContent).toBe("Dragon");
    vi.advanceTimersByTime(1);
    expect(ligne().textContent).toBe("");
  });

  it("a second line replaces the first, never two", () => {
    showLine(root(), { text: "un", ms: 4000 });
    vi.advanceTimersByTime(3000);
    showLine(root(), { text: "deux", ms: 4000 });
    expect(ligne().textContent).toBe("deux");
    vi.advanceTimersByTime(1500);
    expect(ligne().textContent).toBe("deux");
    vi.advanceTimersByTime(2500);
    expect(ligne().textContent).toBe("");
  });

  it("null clears the line", () => {
    showLine(root(), { text: "un", ms: 4000 });
    showLine(root(), null);
    expect(ligne().textContent).toBe("");
  });

  it("markup is shown as text", () => {
    showLine(root(), { text: "<img src=x onerror=alert(1)>", ms: 4000 });
    expect(root().querySelector("img")).toBeNull();
    expect(ligne().textContent).toBe("<img src=x onerror=alert(1)>");
  });

  it("the chip is hidden until a value arrives, and hidden again on null", () => {
    expect(pastille().hidden).toBe(true);
    showChip(root(), { text: "62 %", trend: "flat" });
    expect(pastille().hidden).toBe(false);
    showChip(root(), null);
    expect(pastille().hidden).toBe(true);
  });

  it("trend up adds an up arrow, down a down arrow, flat nothing", () => {
    showChip(root(), { text: "62 %", trend: "up" });
    expect(pastille().textContent).toBe("62 % ▲");
    showChip(root(), { text: "62 %", trend: "down" });
    expect(pastille().textContent).toBe("62 % ▼");
    showChip(root(), { text: "62 %", trend: "flat" });
    expect(pastille().textContent).toBe("62 %");
  });

  it("the page has a strict CSP and paints nothing while empty", () => {
    expect(html).toContain("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'");
    expect(pastille().hidden).toBe(true);
    expect(ligne().textContent).toBe("");
  });

  it("pins the validated look: chip clear of the FPS label, quiet line, small radius", () => {
    expect(html).toContain("--fps-gap: 28vw");
    expect(html).toMatch(/#pastille \{[^}]*rgba\(127, 226, 214, \.5\)/);
    expect(html).toMatch(/#ligne \{[^}]*color: #e8f3f0[^}]*font-weight: 400[^}]*rgba\(127, 226, 214, \.3\)/);
    expect(html).toContain("border-radius: 6vh");
    expect(html).toContain("rgba(6, 12, 14, .82)");
    expect(html).not.toContain("99vh");
  });

  it("the chip keeps plan 21's slot", () => {
    expect(html).toContain("--fps-gap: 28vw");
    expect(html).toContain("width: 15.6vw; height: 31vh");
    expect(html).toContain("white-space: nowrap");
    showChip(root(), { text: "99 %", trend: "up" });
    expect(pastille().textContent).toBe("99 % ▲");
    expect(pastille().childNodes).toHaveLength(1);
    expect(pastille().firstChild?.nodeType).toBe(Node.TEXT_NODE);
  });
});

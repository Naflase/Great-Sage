import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(import.meta.dirname, "../sage.css"), "utf8");
const speaking = css.match(/#sage\[data-speaking="on"\]\s+\.core\s+\.halo\s*\{([^}]*)\}/);
const toMs = (v: string) => (v.endsWith("ms") ? parseFloat(v) : parseFloat(v) * 1000);

describe("speech halo", () => {
  it("breathes slowly (period >= 2 s, finite frequency <= 0.5 Hz), no delay", () => {
    expect(speaking).not.toBeNull();
    const decl = speaking![1].match(/animation:\s*([^;]+);/)![1];
    const name = decl.split(/\s+/)[0];
    const time = decl.match(/(\d*\.?\d+m?s)/)![1];
    expect(toMs(time)).toBeGreaterThanOrEqual(2000);
    expect(decl).not.toMatch(/\b\d*\.?\d+m?s\b.*\b\d*\.?\d+m?s\b/); // a second time would be a delay
    const kf = css.match(new RegExp(`@keyframes ${name}\\s*\\{([\\s\\S]*?)\\}\\s*\\}`))![1];
    expect(kf).not.toMatch(/\b(width|height|left|top|filter|box-shadow|background)\b/);
    expect(kf).toMatch(/opacity|transform/);
  });

  it("stops under prefers-reduced-motion and under data-still", () => {
    const media = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.halo[^}]*animation:\s*none/);
    expect(media).not.toBeNull();
    expect(css).toMatch(/#sage\[data-still="on"\]\s+\.core\s+\.halo[^{]*\{[^}]*animation:\s*none/);
  });
});

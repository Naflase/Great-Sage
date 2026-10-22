import { describe, expect, it } from "vitest";
import { blockAround, boundLines, canExplain, fingerprint, looksGenerated, MASKED_LINE, sourceCandidate, symbolKey, windowAround } from "../learnExtract.js";

const indices = (result: ReturnType<typeof windowAround>) => [
  ...(result.signature === null ? [] : [result.signature]),
  ...Array.from({ length: Math.max(0, result.span.end - result.span.start + 1) }, (_, i) => result.span.start + i),
];

describe("windowAround", () => {
  it("keeps short symbols and adds nearby context", () => {
    expect(windowAround(20, { start: 0, end: 19 }, null)).toEqual({ span: { start: 0, end: 19 }, avant: 0, apres: 0, signature: null });
    const result = windowAround(100, { start: 40, end: 45 }, null);
    expect(indices(result)).toEqual([38, 39, 40, 41, 42, 43, 44, 45, 46, 47]);
    expect(windowAround(6, { start: 0, end: 5 }, null).span).toEqual({ start: 0, end: 5 });
    expect(indices(windowAround(0, { start: 0, end: 0 }, null))).toEqual([]);
  });
  it("a 5000-line function yields a 25-line window", () => {
    const result = windowAround(5000, { start: 0, end: 4999 }, 2500);
    expect(result.signature).toBe(0);
    expect(indices(result)).toHaveLength(25);
    expect(new Set(indices(result)).size).toBe(25);
    expect(result.avant + result.apres + 25).toBe(5000);
    expect(indices(result).map(i => i + 1)).toContain(2501);
  });
  it("keeps the signature disjoint at both ends and counts only folded symbol lines", () => {
    for (const focus of [0, 100, 4999, null]) {
      const result = windowAround(5100, { start: 100, end: 5099 }, focus);
      expect(indices(result)).toHaveLength(25);
      expect(indices(result)[0]).toBe(100);
      expect(new Set(indices(result)).size).toBe(25);
      expect(result.avant + result.apres).toBe(4975);
    }
  });
});

describe("blockAround", () => {
  it("blockAround finds the indented block", () => {
    expect(blockAround(["function f() {", "  if (ok) {", "    run();", "    next();", "  }", "}"], 2)).toEqual({ start: 1, end: 4 });
  });
  it("bounds unindented files around the cursor", () => {
    const span = blockAround(Array(5000).fill("run();"), 2500);
    expect(span.end - span.start + 1).toBe(25);
    expect(span.start).toBeLessThanOrEqual(2500);
    expect(span.end).toBeGreaterThanOrEqual(2500);
    expect(blockAround([], 0)).toEqual({ start: 0, end: -1 });
  });
});

describe("boundLines", () => {
  it("bounds each line, the line count and the total including separators", () => {
    expect(boundLines(["x".repeat(10000)])[0]).toHaveLength(200);
    expect(boundLines(Array(25).fill("x".repeat(199))).join("\n").length).toBeLessThanOrEqual(4000);
    expect(boundLines(Array(100).fill("x"))).toHaveLength(25);
  });
  it("a secret-looking line is masked", () => {
    expect(MASKED_LINE).toBe("[masked]");
    expect(boundLines(['const k = "sk-abcdefghijklmnop"', "API_KEY=AKIA1234567890ABCD", "x".repeat(210) + " sk-abcdefghijklmnop", "sk-abc\u202edefghijklmnop"])).toEqual(Array(4).fill(MASKED_LINE));
  });
  it("strips controls and bidi without changing indentation", () => {
    expect(boundLines(["\t  a\u0000\u001b\u202eb\u2066\u007f"])).toEqual(["\t  ab"]);
  });
});

describe("generated sources", () => {
  it("a minified file is refused and the source proposed", () => {
    expect(looksGenerated("dist/app.min.js", [], 0)).toBe(true);
    expect(sourceCandidate("dist/app.min.js")).toBe("dist/app.js");
    // A second proposal maps the generated folder to src; existence is checked by the editor.
    expect(sourceCandidate("dist/app.js")).toBe("src/app.js");
    expect(sourceCandidate("a.min.js")).toBe("a.js");
    expect(sourceCandidate("src/app.ts")).toBeNull();
  });
  it("detects paths, long read lines, header averages and markers", () => {
    for (const path of ["build/a.js", "out/a.js", "node_modules/a.js", "a.bundle.js", "a.js.map"]) expect(looksGenerated(path, [], 0)).toBe(true);
    expect(looksGenerated("src/a.ts", [], 600)).toBe(true);
    expect(looksGenerated("src/a.ts", Array(50).fill("x".repeat(161)), 161)).toBe(true);
    for (const marker of ["// @generated", "// DO NOT EDIT", "// ne pas modifier"]) expect(looksGenerated("src/a.ts", [marker], 0)).toBe(true);
    expect(looksGenerated("src/server.ts", ["const x = 1;"], 12)).toBe(false);
    expect(looksGenerated("src/a.ts", [...Array(50).fill("x"), "x".repeat(10000)], 1)).toBe(false);
    expect(looksGenerated("src/a.ts", [...Array(5).fill("x"), "// @generated"], 15)).toBe(false);
  });
});

it("normalizes only line endings and trailing spaces for the fingerprint", () => {
  expect(fingerprint("a  \r\nb\t")).toBe(fingerprint("a\nb"));
  expect(fingerprint("a\nb")).not.toBe(fingerprint("a\nc"));
  expect(fingerprint("a")).toMatch(/^[a-f0-9]{16}$/);
});

it("two anonymous callbacks get distinct stable keys", () => {
  expect(symbolKey("src/a.ts", ["A", "run"], null, 0)).toBe("src/a.ts#A/run/anonyme@0");
  expect(symbolKey("src/a.ts", ["A", "run"], null, 1)).toBe("src/a.ts#A/run/anonyme@1");
  expect(symbolKey("src/a.ts", [], "run", 0)).toBe("src/a.ts#run");
  expect(symbolKey("src/a.ts", [], null, 0)).toBe(symbolKey("src/a.ts", [], null, 0));
});

it("rejects sensitive and unsafe paths", () => {
  for (const path of [".env", "config/.env.local", "keys/id_rsa", "../x.ts", "/x.ts", "a\\b.ts"]) expect(canExplain(path)).toBe(false);
  expect(canExplain("src/server.ts")).toBe(true);
});

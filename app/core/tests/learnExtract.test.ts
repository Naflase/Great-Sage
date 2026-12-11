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
    expect(boundLines(['const k = "sk-abcdefghijklmnop"', "API_KEY=" + "AKIA1234567890ABCD", "x".repeat(210) + " sk-abcdefghijklmnop", "sk-abc\u202edefghijklmnop"])).toEqual(Array(4).fill(MASKED_LINE));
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
  for (const path of [".env", "config/.env.local", "keys/id_rsa", "../x.ts", "/x.ts", "..\\x.ts"]) expect(canExplain(path)).toBe(false);
  expect(canExplain("src/server.ts")).toBe(true);
});

describe("fix round 1", () => {
  it("I1 masks common code secrets, PEM blocks included", () => {
    const secrets = ["DB_PASSWORD=s3cr3tValue", "GITHUB_TOKEN=" + "abc123def456", 'const SECRET_KEY = "x9y8z7w6"', 'const dbPassword = "Passw0rd!"', 'const pwd = "hunter22"',
      'stripe = "sk_' + 'live_51HabcdefGHIJ"', "Authorization: Bearer 3f9a1c2b7d8e4f60a1b2c3d4", 'headers.Authorization = "Bearer abcDEFghiJKLmnoPQRstu12"', 'password: "correcthorsebattery"'];
    expect(boundLines(secrets)).toEqual(Array(secrets.length).fill(MASKED_LINE));
    expect(boundLines(["a", "-----BEGIN RSA PRIVATE " + "KEY-----", "MIIEpAIBAAKCAQEA7dCz", "abc", "-----END RSA PRIVATE " + "KEY-----", "b"])).toEqual(["a", MASKED_LINE, MASKED_LINE, MASKED_LINE, MASKED_LINE, "b"]);
  });
  it("I1 keeps harmless code and stays fast", () => {
    const fine = ["const tokenCount = 3", "passwordField.focus()", "const token = getToken()"];
    expect(boundLines(fine)).toEqual(fine);
    const t = performance.now();
    boundLines(["password".repeat(6000), "bearer" + " ".repeat(50000), "token" + " ".repeat(50000) + "x"]);
    expect(performance.now() - t).toBeLessThan(300);
  });
  it("I2 strips invisible format characters", () => {
    expect(boundLines(["s\u{E0073}k-abcdefghijklmnop"])).toEqual([MASKED_LINE]);
    expect(boundLines(["a\u{E0069}b\uFE0F\u{E0100}\u180E\u2061\u034Fc"])).toEqual(["abc"]);
  });
  it("I3 bounds blockAround for a long indented function", () => {
    const lines = ["function f() {", ...Array.from({ length: 300 }, (_, i) => "  x" + i), "}"];
    const span = blockAround(lines, 150);
    expect(span.end - span.start + 1).toBeLessThanOrEqual(25);
    expect(span.start).toBeLessThanOrEqual(150);
    expect(span.end).toBeGreaterThanOrEqual(150);
  });
  it("I4 fingerprint is linear on trailing spaces", () => {
    const t = performance.now();
    fingerprint(" ".repeat(200000) + "x");
    expect(performance.now() - t).toBeLessThan(100);
    expect(fingerprint("a \t\r\nb  \rc ")).toBe(fingerprint("a\nb\nc"));
  });
  it("M4 header line lengths count as longest line", () => {
    expect(looksGenerated("src/a.ts", [...Array(49).fill("x"), "y".repeat(5000)], 10)).toBe(true);
  });
  it("M5 sourceCandidate is case-insensitive", () => {
    expect(sourceCandidate("DIST/app.js")).toBe("src/app.js");
  });
  it("M1 never leaves a lone surrogate", () => {
    const out = boundLines(["x".repeat(199) + "\u{1F600}"])[0];
    expect(out).toBe("x".repeat(199));
  });
  it("M2 windowAround survives non-integer inputs", () => {
    for (const r of [windowAround(10, { start: NaN, end: 5 }, null), windowAround(100, { start: 10, end: 60 }, 2.5), windowAround(100, { start: 0.5, end: Infinity }, NaN), windowAround(NaN, { start: 0, end: 1 }, null)]) {
      expect(Number.isInteger(r.span.start) && Number.isInteger(r.span.end)).toBe(true);
      expect(Number.isInteger(r.avant) && Number.isInteger(r.apres)).toBe(true);
    }
  });
  it("M7 rejects more sensitive paths", () => {
    for (const path of [".ENV", "home/.ssh/config", "credentials.json"]) expect(canExplain(path)).toBe(false);
  });
});

describe("fix round 2", () => {
  it("masks secret names with free suffixes, comments and URL credentials", () => {
    const secrets = ["AWS_SECRET_ACCESS_KEY=" + "wJalrXUtnFEMI/K7MDENG", "STRIPE_KEY=rk_" + "live_abc123def456", "// STRIPE_KEY=rk_" + "live_abc123def456", "# AWS_SECRET_ACCESS_KEY=" + "wJalrXUtnFEMI/K7MDENG",
      '"private_key_id": "a1b2c3d4"', "db_pass: abc123xyz", 'pass: "hunter22"', "postgres://admin:S3cretPass@host/db", "https://user:pass@host", "DATABASE_URL=postgres://u:p4ss@h/db",
      "Authorization: Basic dXNlcjpwYXNzd29yZDEyMw=="];
    expect(boundLines(secrets)).toEqual(Array(secrets.length).fill(MASKED_LINE));
  });
  it("keeps harmless look-alikes", () => {
    const fine = ['passenger = "abcdefgh1"', "const compass = 'northeast'", 'tokenType = "Bearer"', 'label: "Password"', "https://example.com/a:b", "const tokenCount = 3", "const token = getToken()", "passwordField.focus()"];
    expect(boundLines(fine)).toEqual(fine);
  });
  it("processes thousands of long lines quickly", () => {
    const line = "Ab1".repeat(700);
    const t = performance.now();
    boundLines(Array(2000).fill(line));
    expect(performance.now() - t).toBeLessThan(1000);
  });
});

describe("fix round 3", () => {
  it("masks other assignment operators and camelCase pass", () => {
    const secrets = ['AWS_SECRET_ACCESS_KEY := "' + 'wJalrXUtnFEMIK7MDENG"', 'PASSWORD := "' + 'Zx81kLmQ2pWv93"', 'secret => "' + 'wJalrXUtnFEMIK7MDENG"', '$secret => "' + 'wJalrXUtnFEMIK7MDENG"', '"password" => "' + 'Zx81kLmQ2pWv93"', 'dbPass = "' + 'Zx81kLmQ2pWv93"', "GITHUB_KEY := " + "abcdef123456"];
    expect(boundLines(secrets)).toEqual(Array(secrets.length).fill(MASKED_LINE));
  });
  it("keeps bypass and hint-like names visible", () => {
    const fine = ["bypass = true", 'bypass = "abcdefgh1"', 'passwordHint: "Enter your password"', 'passwordPlaceholder = "Type your password"', 'tokenError: "Invalid token value"', 'passportNo = "abcdefgh1"'];
    expect(boundLines(fine)).toEqual(fine);
  });
});

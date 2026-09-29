import { execFile } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { makeImprover } from "../improve.js";

// Isolate git output: these cases exercise the diff limit without running sandboxed checks.
vi.mock("node:child_process", () => ({ execFile: vi.fn() }));

describe("improvement diff limit", () => {
  it.each([59_999, 60_000, 60_001])("reports truncation only above the limit (%i)", async (length) => {
    vi.mocked(execFile).mockImplementation((...args: any[]) => {
      const callback = args.at(-1);
      callback(null, args[1].includes("--stat") ? "" : "x".repeat(length - 1), "");
      return {} as ReturnType<typeof execFile>;
    });
    const diff = await makeImprover({ repo: "/tmp/repo", base: "/tmp/copies" }).diff("/tmp/copy");
    expect(diff.startsWith("\n" + "x".repeat(Math.min(length, 60_000) - 1))).toBe(true);
    if (length > 60_000) expect(diff).toBe("\n" + "x".repeat(59_999) + "\n\nDifférence coupée à 60 000 caractères.");
    else expect(diff).toHaveLength(length);
  });
});

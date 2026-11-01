import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { on: vi.fn(), focus: vi.fn() }, BrowserWindow: class {} }));

import { isQuiet } from "../quietMode.js";

describe("isQuiet", () => {
  it("is on only for a fake run with SAGE_E2E_QUIET", () => {
    expect(isQuiet({ SAGE_FAKE: "1", SAGE_E2E_QUIET: "1" })).toBe(true);
    expect(isQuiet({ SAGE_FAKE: "1" })).toBe(false);
    expect(isQuiet({ SAGE_E2E_QUIET: "1" })).toBe(false);
    expect(isQuiet({})).toBe(false);
  });
});

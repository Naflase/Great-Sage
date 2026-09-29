import { existsSync } from "node:fs";
import { _electron as electron } from "playwright";
import { describe, expect, it, vi } from "vitest";
import { withResources } from "./resources.js";

vi.mock("playwright", () => ({ _electron: { launch: vi.fn() } }));

describe("e2e resource cleanup", () => {
  it("closes Electron and removes temporary directories when an assertion fails", async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    vi.mocked(electron.launch).mockResolvedValue({ close } as never);
    let dir = "";
    await expect(withResources(async (resources) => {
      dir = resources.tempDir("sage-cleanup-");
      await resources.launch({});
      throw new Error("assertion failed");
    })).rejects.toThrow("assertion failed");
    expect(close).toHaveBeenCalledOnce();
    expect(existsSync(dir)).toBe(false);
  });

  it("removes temporary directories even when launch or close fails", async () => {
    for (const launchFails of [true, false]) {
      const close = vi.fn().mockRejectedValue(new Error("close failed"));
      if (launchFails) vi.mocked(electron.launch).mockRejectedValue(new Error("launch failed"));
      else vi.mocked(electron.launch).mockResolvedValue({ close } as never);
      let dir = "";
      await expect(withResources(async (resources) => {
        dir = resources.tempDir("sage-cleanup-");
        await resources.launch({});
      })).rejects.toThrow(launchFails ? "launch failed" : "close failed");
      expect(existsSync(dir)).toBe(false);
    }
  });
});

import { describe, expect, it } from "vitest";
import { withTimeout } from "../timeout.js";

describe("withTimeout", () => {
  it("returns null after the delay and aborts the controller", async () => {
    let seen: AbortController | undefined;
    const t0 = Date.now();
    const r = await withTimeout((c) => { seen = c; return new Promise<string>(() => {}); }, 30);
    expect(r).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(seen?.signal.aborted).toBe(true);
  });

  it("returns the value in time and still aborts the controller", async () => {
    let seen: AbortController | undefined;
    const r = await withTimeout(async (c) => { seen = c; return "ok"; }, 1000);
    expect(r).toBe("ok");
    expect(seen?.signal.aborted).toBe(true);
  });

  it("returns null when the work throws, the controller aborted", async () => {
    let seen: AbortController | undefined;
    const r = await withTimeout(async (c) => { seen = c; throw new Error("offline"); }, 1000);
    expect(r).toBeNull();
    expect(seen?.signal.aborted).toBe(true);
  });
});

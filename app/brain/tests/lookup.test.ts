import { describe, expect, it } from "vitest";
import { lookupSite } from "../lookup.js";
import { fakeQuery, resultError, resultSuccess } from "./fake-sdk.js";

describe("lookupSite", () => {
  it("returns the https address Claude found, without tools and isolated", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess({ url: "https://www.netflix.com" }); });
    expect(await lookupSite("Netflix", q)).toBe("https://www.netflix.com");
    expect(q.calls[0].options?.tools).toEqual([]);
    expect(q.calls[0].options?.settingSources).toEqual([]);
    expect(q.calls[0].prompt).toContain("« Netflix »");
  });

  it.each([
    ["no address", async function* () { yield resultSuccess({ url: null }); }],
    ["not https", async function* () { yield resultSuccess({ url: "http://netflix.com" }); }],
    ["other scheme", async function* () { yield resultSuccess({ url: "javascript:alert(1)" }); }],
    ["error", async function* () { yield resultError("error_max_turns"); }],
    ["crash", async function* () { throw new Error("offline"); }],
  ])("returns null on %s", async (_l, script) => {
    expect(await lookupSite("Netflix", fakeQuery(script as never))).toBeNull();
  });
});


describe("review fix I2", () => {
  it("gives up after the timeout instead of hanging", async () => {
    const q = fakeQuery(async function* (o) {
      await new Promise((r) => o.abortController?.signal.addEventListener("abort", r));
      throw new Error("aborted");
    });
    const t0 = Date.now();
    expect(await lookupSite("Netflix", q, undefined, 50)).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});

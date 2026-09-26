import { describe, expect, it } from "vitest";
import { type ConfirmRequest, withTimeout } from "../confirm.js";
import { describeTool } from "../describe.js";

const P = "/Users/me/projet";
const REQ: ConfirmRequest = { id: "c1", kind: "action", tool: "Bash", detail: "Bash git push", reason: "opération git irréversible" };

describe("describeTool", () => {
  it.each([
    ["Read", { file_path: `${P}/src/app.ts` }, "Read src/app.ts"],
    ["Edit", { file_path: "/etc/hosts" }, "Edit /etc/hosts"],
    ["Bash", { command: "npm   test\n --watch=false" }, "Bash npm test --watch=false"],
    ["Grep", { pattern: "TODO|FIXME" }, 'Grep "TODO|FIXME"'],
    ["Glob", { pattern: "**/*.ts" }, "Glob **/*.ts"],
    ["Task", {}, "Task"],
  ])("%s", (tool, input, expected) => {
    expect(describeTool(tool, input as Record<string, unknown>, P)).toBe(expected);
  });

  it("clips very long details to 80 characters", () => {
    const d = describeTool("Bash", { command: "echo " + "x".repeat(200) }, P);
    expect(d.length).toBe(80);
    expect(d.endsWith("…")).toBe(true);
  });
});

describe("withTimeout", () => {
  const signal = () => new AbortController().signal;

  it("passes a yes through", async () => {
    expect(await withTimeout(async () => true, 1000)(REQ, signal())).toBe(true);
  });

  it("passes a no through", async () => {
    expect(await withTimeout(async () => false, 1000)(REQ, signal())).toBe(false);
  });

  it("resolves false after the timeout", async () => {
    const never = () => new Promise<boolean>(() => {});
    const t0 = Date.now();
    expect(await withTimeout(never, 30)(REQ, signal())).toBe(false);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("treats a failing confirmer as a refusal", async () => {
    expect(await withTimeout(async () => { throw new Error("ui crashed"); }, 1000)(REQ, signal())).toBe(false);
  });

  it("resolves false when aborted", async () => {
    const ac = new AbortController();
    const pending = withTimeout(() => new Promise<boolean>(() => {}), 10_000)(REQ, ac.signal);
    ac.abort();
    expect(await pending).toBe(false);
  });

  it("only an explicit true counts as yes", async () => {
    const sloppy = (async () => "oui") as unknown as () => Promise<boolean>;
    expect(await withTimeout(sloppy, 1000)(REQ, signal())).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import type { Exec } from "../frontApp.js";
import { readWatching, videoOf, watchingScript } from "../watching.js";

const oui = { state: () => "oui" as const, ask: async () => "oui" as const };
const BRAVE = 'ASN:0x0-0x2f02f-"Brave_Browser": ASN:0x0-0x1-"Finder":';
const exec = (list: string, out: (script: string) => string, seen: string[] = []): Exec => async (cmd, args) => {
  if (cmd === "/usr/bin/lsappinfo") return list;
  seen.push(args.join("\n"));
  return out(args.join("\n"));
};

describe("the video open in a browser", () => {
  it("cleans the title", () => {
    expect(videoOf("(3) Rust en 100 s - YouTube\n")).toEqual({ titre: "Rust en 100 s", site: "YouTube" });
    expect(videoOf("A - B - YouTube")).toEqual({ titre: "A - B", site: "YouTube" });
    for (const none of ["", "YouTube", "(2) YouTube", "Twitch"]) expect(videoOf(none), none).toBeNull();
  });
  it("asks only a browser that runs, never starting another", async () => {
    const seen: string[] = [];
    expect(await readWatching(exec(BRAVE, () => "1\nRust en 100 s - YouTube\n", seen), oui)).toEqual({ kind: "video", titre: "Rust en 100 s", site: "YouTube" });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain('"Brave Browser"');
  });
  it("prefers the tab on screen to one behind", async () => {
    const r = await readWatching(exec(`${BRAVE} ASN:0x0-0x3-"Safari":`, (s) => (s.includes('"Safari"') ? "0\nOld - YouTube" : "1\nNew - YouTube")), oui);
    expect(r).toMatchObject({ titre: "New" });
  });
  it("no video, no permission, a failure", async () => {
    expect(await readWatching(exec(BRAVE, () => "\n"), oui)).toEqual({ kind: "rien" });
    expect(await readWatching(exec(BRAVE, () => { throw Object.assign(new Error("x"), { stderr: "(-1743)" }); }), oui)).toEqual({ kind: "refus" });
    expect(await readWatching(async () => { throw new Error("x"); }, oui)).toEqual({ kind: "rien" });
    let calls = 0;
    expect(await readWatching(async () => { calls++; return ""; }, { state: () => "non", ask: async () => "oui" })).toEqual({ kind: "refus" });
    expect(calls).toBe(0);
  });
  it("gives back a title only, never an address", () => {
    for (const line of watchingScript("Arc").filter((l) => /return "[01]"/.test(l))) expect(line).toMatch(/linefeed & \(title of /);
  });
});

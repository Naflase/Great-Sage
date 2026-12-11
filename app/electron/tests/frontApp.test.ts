import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RULES, type Category } from "../../core/activity.js";
import {
  ContextWatcher, EXEC_TIMEOUT_MS, FRONT_POLL_MS, SELF_NAMES, parseFront, titleArgs,
  type Exec, type TitleAccess,
} from "../frontApp.js";

const ASN = "ASN:0x0-0x996996:";
const info = (name: string, bundle = `/Applications/${name}.app`): string =>
  `"${name}" ${ASN} (in front) \n    bundleID="x.y"\n    bundle path="${bundle}"\n    pid = 1 type="Foreground"\n`;

interface Call { cmd: string; args: string[]; timeoutMs: number }

/** A fake runner: each tick shows the next app of `apps` (the last one stays); osascript answers `title`. */
function fakeExec(apps: string[], title: () => Promise<string> | string = () => "") {
  const calls: Call[] = [];
  let i = -1;
  const exec: Exec = async (cmd, args, timeoutMs) => {
    calls.push({ cmd, args, timeoutMs });
    if (cmd === "/usr/bin/lsappinfo" && args[0] === "front") {
      i = Math.min(i + 1, apps.length - 1);
      return `${ASN}\n`;
    }
    if (cmd === "/usr/bin/lsappinfo") return info(apps[i]);
    return title();
  };
  return { exec, calls };
}

const access = (state: "oui" | "non" | null, answer: "oui" | "non" = "oui"): TitleAccess & { asked: number } => {
  const a = { asked: 0, state: () => state, ask: async () => { a.asked++; state = answer; return answer; } };
  return a;
};

function watcher(exec: Exec, o: { titles?: TitleAccess; mayAsk?: boolean; intervalMs?: number } = {}) {
  const seen: Category[] = [];
  const w = new ContextWatcher({
    exec, rules: () => DEFAULT_RULES, titles: o.titles ?? access("non"), onCategory: (c) => seen.push(c),
    selfNames: SELF_NAMES, mayAsk: () => o.mayAsk ?? false, intervalMs: o.intervalMs,
  });
  return { w, seen };
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("parseFront", () => {
  it("parses lsappinfo output, quotes and bundle path", () => {
    expect(parseFront(`"Warp" ASN:0x0-0x996996: (in front) \n    bundle path="/Applications/Warp.app"\n`))
      .toEqual({ name: "Warp", bundlePath: "/Applications/Warp.app" });
    expect(parseFront(info("Brave Browser"))).toEqual({ name: "Brave Browser", bundlePath: "/Applications/Brave Browser.app" });
    expect(parseFront(`"Say "hi"" ${ASN}\n`)).toEqual({ name: `Say "hi"`, bundlePath: null });
  });

  it("unexpected text gives nulls", () => {
    expect(parseFront("")).toEqual({ name: null, bundlePath: null });
    expect(parseFront("garbage\nmore garbage")).toEqual({ name: null, bundlePath: null });
    expect(parseFront(undefined as unknown as string)).toEqual({ name: null, bundlePath: null });
  });
});

describe("titleArgs", () => {
  it("never relaunches a browser that quit: every script is guarded by is running", () => {
    for (const [kind, app] of [["safari", "Safari"], ["chromium", "Google Chrome"], ["chromium", "Brave Browser"], ["chromium", "Arc"], ["chromium", "Microsoft Edge"]] as const) {
      const args = titleArgs(kind, app);
      expect(args).toHaveLength(6);
      expect(args[1]).toBe(`if application "${app}" is running then`);
      expect(args[3].startsWith(`tell application "${app}" to return `)).toBe(true);
      expect(args[5]).toBe("end if");
    }
  });

  it("gives one fixed script per browser and nothing else", () => {
    expect(titleArgs("safari", "Safari")).toEqual([
      "-e", 'if application "Safari" is running then',
      "-e", 'tell application "Safari" to return name of current tab of front window',
      "-e", "end if",
    ]);
    expect(titleArgs("chromium", "Brave Browser")).toEqual([
      "-e", 'if application "Brave Browser" is running then',
      "-e", 'tell application "Brave Browser" to return title of active tab of front window',
      "-e", "end if",
    ]);
    expect(titleArgs("chromium", "Safari")).toEqual([]);
    expect(titleArgs("safari", "Arc")).toEqual([]);
  });
});

describe("ContextWatcher", () => {
  it("reports a category only when it changes", async () => {
    const { exec } = fakeExec(["IINA", "IINA", "Cursor"]);
    const { w, seen } = watcher(exec);
    for (let n = 0; n < 3; n++) await w.tick();
    expect(seen).toEqual(["video", "code"]);
  });

  it("trims the real trailing newline of lsappinfo front", async () => {
    const calls: Call[] = [];
    const exec: Exec = async (cmd, args, timeoutMs) => {
      calls.push({ cmd, args, timeoutMs });
      return args[0] === "front" ? "ASN:0x0-0x581581:\n" : info("IINA");
    };
    const { w, seen } = watcher(exec);
    await w.tick();
    expect(calls[1]).toEqual({ cmd: "/usr/bin/lsappinfo", args: ["info", "ASN:0x0-0x581581:"], timeoutMs: EXEC_TIMEOUT_MS });
    expect(seen).toEqual(["video"]);
  });

  it("the Sage's own window keeps the previous category", async () => {
    const { exec } = fakeExec(["IINA", "Grand Sage", "Electron"]);
    const { w, seen } = watcher(exec);
    for (let n = 0; n < 3; n++) await w.tick();
    expect(seen).toEqual(["video"]);
  });

  it("counts a Steam game as jeu from its bundle path", async () => {
    const exec: Exec = async (_c, args) => args[0] === "front" ? `${ASN}\n` : info("Hades", "/Users/x/Library/Application Support/Steam/steamapps/common/Hades/Hades.app");
    const { w, seen } = watcher(exec);
    await w.tick();
    expect(seen).toEqual(["jeu"]);
  });

  it("reads the tab title only after a yes, with a fixed script", async () => {
    const { exec, calls } = fakeExec(["Safari"], () => "x - YouTube\n");
    const { w, seen } = watcher(exec, { titles: access("oui") });
    await w.tick();
    const osa = calls.filter((c) => c.cmd === "/usr/bin/osascript");
    expect(osa).toHaveLength(1);
    expect(osa[0].args).toEqual(titleArgs("safari", "Safari"));
    expect(osa[0].timeoutMs).toBe(EXEC_TIMEOUT_MS);
    expect(seen).toEqual(["video"]);
  });

  it("never puts the name lsappinfo returned into the script", async () => {
    const hostile = 'Safari" to do shell script "id';
    const calls: Call[] = [];
    const exec: Exec = async (cmd, args) => {
      calls.push({ cmd, args, timeoutMs: 0 });
      return args[0] === "front" ? `${ASN}\n` : cmd === "/usr/bin/lsappinfo" ? info(hostile) : "";
    };
    const { w, seen } = watcher(exec, { titles: access("oui") });
    await w.tick();
    expect(calls.some((c) => c.cmd === "/usr/bin/osascript")).toBe(false);
    expect(calls.every((c) => !c.args.join(" ").includes("shell script"))).toBe(true);
    expect(seen).toEqual(["autre"]);
  });

  it("a browser whose title is not allowed counts as autre", async () => {
    const { exec, calls } = fakeExec(["Google Chrome"], () => "YouTube");
    const { w, seen } = watcher(exec, { titles: access("non") });
    await w.tick();
    expect(calls.some((c) => c.cmd === "/usr/bin/osascript")).toBe(false);
    expect(seen).toEqual(["autre"]);
  });

  it("asks once, only when allowed, and never when refused", async () => {
    const off = fakeExec(["Arc"], () => "YouTube");
    const never = access(null);
    const a = watcher(off.exec, { titles: never, mayAsk: false });
    for (let n = 0; n < 3; n++) await a.w.tick();
    expect(never.asked).toBe(0);
    expect(a.seen).toEqual(["autre"]);

    const refused = access("non");
    const r = watcher(fakeExec(["Arc"]).exec, { titles: refused, mayAsk: true });
    for (let n = 0; n < 3; n++) await r.w.tick();
    expect(refused.asked).toBe(0);

    const on = fakeExec(["Arc"], () => "YouTube");
    const once = access(null, "oui");
    const b = watcher(on.exec, { titles: once, mayAsk: true });
    for (let n = 0; n < 3; n++) await b.w.tick();
    expect(once.asked).toBe(1);
    expect(b.seen).toEqual(["video"]);

    const no = access(null, "non");
    const c = watcher(fakeExec(["Arc"], () => "YouTube").exec, { titles: { state: () => null, ask: no.ask }, mayAsk: true });
    for (let n = 0; n < 3; n++) await c.w.tick();
    expect(no.asked).toBe(1);
    expect(c.seen).toEqual(["autre"]);
  });

  it("a refused or slow title read counts as autre and is not retried", async () => {
    const denied = fakeExec(["Safari"], () => Promise.reject(Object.assign(new Error("execution error: Not authorized to send Apple events to Safari. (-1743)"), { code: 1 })));
    const d = watcher(denied.exec, { titles: access("oui") });
    for (let n = 0; n < 3; n++) await d.w.tick();
    expect(denied.calls.filter((c) => c.cmd === "/usr/bin/osascript")).toHaveLength(1);
    expect(d.seen).toEqual(["autre"]);

    const viaStderr = fakeExec(["Safari"], () => Promise.reject(Object.assign(new Error("Command failed"), { stderr: "123:130: execution error: (-1743)" })));
    const s = watcher(viaStderr.exec, { titles: access("oui") });
    for (let n = 0; n < 2; n++) await s.w.tick();
    expect(viaStderr.calls.filter((c) => c.cmd === "/usr/bin/osascript")).toHaveLength(1);

    const slow = fakeExec(["Safari"], () => Promise.reject(Object.assign(new Error("timeout"), { killed: true, signal: "SIGTERM" })));
    const t = watcher(slow.exec, { titles: access("oui") });
    await t.w.tick();
    expect(t.seen).toEqual(["autre"]);
  });

  it("pauses polling while title permission is open and does not ask again after refusal", async () => {
    vi.useFakeTimers();
    try {
      let answer!: (value: "oui" | "non") => void;
      let asked = 0;
      const { exec, calls } = fakeExec(["Safari"], () => "YouTube");
      const titles: TitleAccess = {
        state: () => null,
        ask: () => { asked++; return new Promise((resolve) => { answer = resolve; }); },
      };
      const { w, seen } = watcher(exec, { titles, mayAsk: true });
      const frontPolls = () => calls.filter((call) => call.cmd === "/usr/bin/lsappinfo" && call.args[0] === "front").length;
      w.start();
      await vi.advanceTimersByTimeAsync(FRONT_POLL_MS);
      expect(asked).toBe(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(frontPolls()).toBe(1);

      answer("non");
      await vi.advanceTimersByTimeAsync(FRONT_POLL_MS);
      expect(frontPolls()).toBe(2);
      expect(asked).toBe(1);
      expect(calls.some((call) => call.cmd === "/usr/bin/osascript")).toBe(false);
      expect(seen).toEqual(["autre"]);
      w.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("never logs nor returns the name or the title", async () => {
    const spies = [
      ...(["log", "info", "warn", "error", "debug", "trace"] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {})),
      vi.spyOn(process.stdout, "write").mockImplementation(() => true),
      vi.spyOn(process.stderr, "write").mockImplementation(() => true),
    ];
    const secretTitle = "<script>oui</script>\u0007" + "x".repeat(10_000);
    const flaky: Exec = async (cmd, args) => {
      if (args[0] === "front") return `${ASN}\n`;
      if (cmd === "/usr/bin/lsappinfo") return info("Safari");
      return secretTitle;
    };
    const throwing: Exec = async () => { throw new Error("boom Safari secret"); };
    const received: unknown[] = [];
    for (const exec of [flaky, throwing]) {
      const w = new ContextWatcher({
        exec, rules: () => DEFAULT_RULES, titles: access("oui"), onCategory: (c) => received.push(c),
        selfNames: SELF_NAMES, mayAsk: () => true,
      });
      const r = await w.tick();
      expect(r).toBeUndefined();
    }
    const bad = new ContextWatcher({
      exec: flaky, rules: () => { throw new Error("rules"); }, titles: access("oui"),
      onCategory: () => { throw new Error("listener"); }, selfNames: SELF_NAMES, mayAsk: () => true,
    });
    await expect(bad.tick()).resolves.toBeUndefined();
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    expect(received.every((c) => c === "video" || c === "jeu" || c === "code" || c === "autre")).toBe(true);
    expect(received).toEqual(["autre", "autre"]);
  });

  it("a malformed ASN is never passed on", async () => {
    for (const front of ["; rm -rf /", "ASN:0x0-0x1:; id", "ASN:0x0-0x1:\nASN:0x0-0x2:", "", "-h"]) {
      const calls: Call[] = [];
      const exec: Exec = async (cmd, args, timeoutMs) => { calls.push({ cmd, args, timeoutMs }); return front; };
      const { w, seen } = watcher(exec);
      await w.tick();
      expect(calls).toEqual([{ cmd: "/usr/bin/lsappinfo", args: ["front"], timeoutMs: EXEC_TIMEOUT_MS }]);
      expect(seen).toEqual(["autre"]);
    }
  });

  it("polls every 2 s, never faster, and one read at a time", async () => {
    vi.useFakeTimers();
    let fronts = 0;
    const exec: Exec = (_cmd, args) => {
      if (args[0] === "front") fronts++;
      return new Promise((res) => setTimeout(() => res(args[0] === "front" ? `${ASN}\n` : info("IINA")), 3_000));
    };
    const { w, seen } = watcher(exec, { intervalMs: 10 });
    w.start();
    w.start();
    expect(FRONT_POLL_MS).toBe(2000);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(fronts).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(fronts).toBe(1);
    void w.tick(); // a manual poll while one is running joins it
    await vi.advanceTimersByTimeAsync(5_000); // the first read (two 3 s calls) still runs at 4 s and 6 s
    expect(fronts).toBe(1);
    await vi.advanceTimersByTimeAsync(2_999); // it ends at 8 s; the next one waits a full 2 s
    expect(fronts).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fronts).toBe(2);
    expect(seen).toEqual(["video"]);
    w.stop();
    const before = fronts;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fronts).toBe(before);
  });

  it("stop then start during a running poll keeps one timer chain, 2 s apart", async () => {
    vi.useFakeTimers();
    const starts: number[] = [];
    const exec: Exec = (_cmd, args) => {
      if (args[0] === "front") starts.push(Date.now());
      const out = args[0] === "front" ? `${ASN}\n` : info("IINA");
      return starts.length === 1 ? new Promise((res) => setTimeout(() => res(out), 500)) : Promise.resolve(out); // only the first poll is slow
    };
    const { w } = watcher(exec);
    w.start();
    await vi.advanceTimersByTimeAsync(2_100); // the first poll runs from 2 s to 3 s
    w.stop();
    w.start();
    await vi.advanceTimersByTimeAsync(20_000);
    const gaps = starts.slice(1).map((t, i) => t - starts[i]);
    expect(gaps.length).toBeGreaterThan(3);
    for (const g of gaps) expect(g).toBeGreaterThanOrEqual(2_000);
    w.stop();
    const before = starts.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(starts.length).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a poll running when stop() is called never reports", async () => {
    let release: ((v: string) => void) | null = null;
    let held = false;
    const exec: Exec = (_cmd, args) => {
      if (args[0] === "front") return Promise.resolve(`${ASN}\n`);
      if (held) return Promise.resolve(info("IINA"));
      held = true;
      return new Promise((res) => { release = res; });
    };
    const { w, seen } = watcher(exec);
    const poll = w.tick();
    await Promise.resolve(); await Promise.resolve();
    w.stop();
    release!(info("IINA"));
    await poll;
    expect(seen).toEqual([]);
    await w.tick(); // a later poll reports again
    expect(seen).toEqual(["video"]);
  });
});

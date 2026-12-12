import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startVoiceService } from "../voiceProcess.js";

// The real spawn, unless a test puts a scripted child here (a process that SIGKILL does not end cannot be made for real).
const scripted = vi.hoisted(() => ({ child: null as unknown }));
vi.mock("node:child_process", async (original) => {
  const real = await original<typeof import("node:child_process")>();
  return { ...real, spawn: (...a: Parameters<typeof real.spawn>) => scripted.child ?? real.spawn(...a) };
});

const node = process.execPath;

describe("startVoiceService", () => {
  it("stops a running service with SIGTERM", async () => {
    const svc = startVoiceService({ command: node, args: ["-e", "setInterval(() => {}, 1000)"], cwd: process.cwd() });
    const t0 = Date.now();
    await svc.stop();
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it("kills a service that ignores SIGTERM", async () => {
    const svc = startVoiceService({
      command: node, args: ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], cwd: process.cwd(),
      stopTimeoutMs: 200,
    });
    await new Promise((r) => setTimeout(r, 200)); // let it install the handler
    await svc.stop();
    expect(await svc.exited).toBeNull(); // killed by a signal
  });

  it("forwards stderr to the log and reports the exit code", async () => {
    const lines: string[] = [];
    const svc = startVoiceService({ command: node, args: ["-e", "console.error('[voice] prêt'); process.exit(3)"], cwd: process.cwd(),
      log: (l) => lines.push(l) });
    expect(await svc.exited).toBe(3);
    expect(lines.join("")).toContain("[voice] prêt");
    await svc.stop(); // already exited: returns at once
  });

  it("adds configured environment variables without dropping the parent environment", async () => {
    const lines: string[] = [];
    const svc = startVoiceService({
      command: node,
      args: ["-e", "console.error(JSON.stringify([process.env.SAGE_RVC_DIR, process.env.PATH]));"],
      cwd: process.cwd(),
      env: { SAGE_RVC_DIR: "/user-data/voices/rvc" },
      log: (line) => lines.push(line),
    });
    expect(await svc.exited).toBe(0);
    const [directory, path] = JSON.parse(lines.join("").trim());
    expect(directory).toBe("/user-data/voices/rvc");
    expect(path).toBe(process.env.PATH);
  });

  it("the service can see that the app is gone: a pipe on its stdin, closed by the system when the app dies", async () => {
    const lines: string[] = [];
    const svc = startVoiceService({
      command: node, cwd: process.cwd(), log: (l) => lines.push(l),
      args: ["-e", "console.error(process.env.SAGE_STOP_WITH_PARENT, require('fs').fstatSync(0).isCharacterDevice());"
        + "process.stdin.on('end', () => process.exit(7)); process.stdin.resume();"],
    });
    await vi.waitFor(() => expect(lines.join("")).toBe("1 false\n"));
    const early = await Promise.race([svc.exited, new Promise((r) => setTimeout(() => r("running"), 200))]);
    expect(early).toBe("running"); // open and silent for as long as the app lives
    await svc.stop();
  });

  it("on Windows, stop() closes stdin: SIGTERM would end Python without a chance to stop VOICEVOX", async () => {
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { value: "win32" });
    try {
      const svc = startVoiceService({ command: node, cwd: process.cwd(),
        args: ["-e", "process.stdin.on('end', () => process.exit(7)); process.stdin.resume();"] });
      await svc.stop();
      expect(await svc.exited).toBe(7);
    } finally {
      Object.defineProperty(process, "platform", platform);
    }
  });

  it("a missing interpreter does not throw", async () => {
    const lines: string[] = [];
    const svc = startVoiceService({ command: "/nonexistent/python", args: [], cwd: process.cwd(), log: (l) => lines.push(l) });
    expect(await svc.exited).toBeNull();
    expect(lines.join("")).toMatch(/ENOENT/);
    await svc.stop();
  });
});

describe("stop() is bounded and leaves no timer", () => {
  class Child extends EventEmitter {
    stderr = null;
    signals: string[] = [];
    /** The signal that ends it; undefined: nothing does. */
    constructor(private readonly diesOn?: string) { super(); }
    kill(signal: string): boolean {
      this.signals.push(signal);
      if (signal === this.diesOn) queueMicrotask(() => this.emit("exit", null));
      return true;
    }
  }
  const start = (child: Child, log?: (l: string) => void) => {
    scripted.child = child;
    return startVoiceService({ command: "x", args: [], cwd: "/", log });
  };
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); scripted.child = null; });

  it("an exit after SIGTERM clears the timer and sends no SIGKILL", async () => {
    const child = new Child("SIGTERM");
    await start(child).stop();
    expect(child.signals).toEqual(["SIGTERM"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an exit after SIGKILL clears both timers", async () => {
    const child = new Child("SIGKILL");
    const stopped = start(child).stop();
    await vi.advanceTimersByTimeAsync(7999);
    expect(child.signals).toEqual(["SIGTERM"]);
    await vi.advanceTimersByTimeAsync(1);
    await stopped;
    expect(child.signals).toEqual(["SIGTERM", "SIGKILL"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a process that never confirms its exit: stop() ends 2 s after SIGKILL and says so in the log", async () => {
    const lines: string[] = [];
    let ended = false;
    void start(new Child(), (l) => lines.push(l)).stop().then(() => { ended = true; });
    await vi.advanceTimersByTimeAsync(9999);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toBe(true);
    expect(lines).toEqual(["[voice] le service ne confirme pas son arrêt après SIGKILL\n"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("already dead: returns at once, no signal and no timer", async () => {
    const child = new Child();
    const svc = start(child);
    child.emit("exit", 0);
    await svc.stop();
    expect(child.signals).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

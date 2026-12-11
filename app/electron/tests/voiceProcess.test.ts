import { describe, expect, it } from "vitest";
import { startVoiceService } from "../voiceProcess.js";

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

  it("a missing interpreter does not throw", async () => {
    const lines: string[] = [];
    const svc = startVoiceService({ command: "/nonexistent/python", args: [], cwd: process.cwd(), log: (l) => lines.push(l) });
    expect(await svc.exited).toBeNull();
    expect(lines.join("")).toMatch(/ENOENT/);
    await svc.stop();
  });
});

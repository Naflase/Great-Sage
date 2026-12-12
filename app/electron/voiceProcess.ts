import { spawn } from "node:child_process";

export interface VoiceService {
  stop(): Promise<void>;
  /** Exit code, or null when killed by a signal or when it could not start. */
  readonly exited: Promise<number | null>;
}

export interface VoiceServiceOptions {
  command: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  stopTimeoutMs?: number;
  log?: (line: string) => void;
}

/**
 * Runs `python -m voice` as a child process; stop() sends SIGTERM (the service cleans up VOICEVOX), then SIGKILL, and
 * always ends: it waits at most 2 s for the exit after SIGKILL, so quitting the app never hangs on it.
 * Its stdin is a pipe nobody writes to: it closes when the app dies in any way, and the service then ends with its engine.
 */
export function startVoiceService(o: VoiceServiceOptions): VoiceService {
  const child = spawn(o.command, o.args, {
    cwd: o.cwd, env: { ...process.env, ...o.env, SAGE_STOP_WITH_PARENT: "1" }, stdio: ["pipe", "ignore", "pipe"],
  });
  child.stdin?.on("error", () => {}); // the service is already gone
  let done = false;
  const exited = new Promise<number | null>((resolve) => {
    child.once("exit", (code) => {
      done = true;
      resolve(code);
    });
    child.once("error", (err) => {
      done = true;
      o.log?.(`[voice] impossible de lancer le service : ${err.message}\n`);
      resolve(null);
    });
  });
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => o.log?.(chunk));

  const waitForExit = async (ms: number): Promise<boolean> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const exitedInTime = await Promise.race([
      exited.then(() => true),
      new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), ms); }),
    ]);
    if (timer) clearTimeout(timer);
    return exitedInTime;
  };

  return {
    exited,
    async stop() {
      if (done) return;
      if (process.platform === "win32") child.stdin?.end(); // SIGTERM would end it at once there, leaving VOICEVOX running
      else child.kill("SIGTERM");
      if (await waitForExit(o.stopTimeoutMs ?? 8000)) return;

      child.kill("SIGKILL");
      if (!(await waitForExit(2000))) {
        o.log?.("[voice] le service ne confirme pas son arrêt après SIGKILL\n");
      }
    },
  };
}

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

/** Runs `python -m voice` as a child process; stop() sends SIGTERM (the service cleans up VOICEVOX), then SIGKILL. */
export function startVoiceService(o: VoiceServiceOptions): VoiceService {
  const child = spawn(o.command, o.args, { cwd: o.cwd, env: { ...process.env, ...o.env }, stdio: ["ignore", "ignore", "pipe"] });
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

  return {
    exited,
    async stop() {
      if (done) return;
      child.kill("SIGTERM");
      const timer = setTimeout(() => child.kill("SIGKILL"), o.stopTimeoutMs ?? 8000);
      await exited;
      clearTimeout(timer);
    },
  };
}

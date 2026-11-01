import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type ProviderStatus = 'connecte' | 'installe' | 'absent';

export interface ProviderReport {
  claude: ProviderStatus;
  codex: ProviderStatus;
}

export interface DetectDeps {
  which(cmd: string): Promise<string | null>;
  run(cmd: string, args: string[]): Promise<{ code: number; stdout: string }>;
  exists(path: string): boolean;
}

export function searchPath(inherited: string | undefined, home: string): string {
  return [...new Set([
    ...(inherited ?? '').split(':').filter(Boolean),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    join(home, '.local/bin'),
  ])].join(':');
}

function isLoggedIn(stdout: string): boolean {
  try {
    const value: unknown = JSON.parse(stdout);
    return typeof value === 'object' && value !== null &&
      'loggedIn' in value && (value as { loggedIn?: unknown }).loggedIn === true;
  } catch {
    return false;
  }
}

async function safeRun(d: DetectDeps, cmd: string, args: string[]): Promise<{ code: number; stdout: string }> {
  try {
    return await d.run(cmd, args);
  } catch {
    return { code: 1, stdout: '' };
  }
}

export async function detectProviders(d: DetectDeps): Promise<ProviderReport> {
  let claudePath: string | null = null;
  let codexPath: string | null = null;
  try { claudePath = await d.which('claude'); } catch { /* treat lookup failure as unavailable */ }
  try { codexPath = await d.which('codex'); } catch { /* treat lookup failure as unavailable */ }

  const claudeConfigExists = (() => {
    try { return d.exists(join(homedir(), '.claude')); } catch { return false; }
  })();

  const [claudeStatus, codexStatus] = await Promise.all([
    claudePath
      ? safeRun(d, 'claude', ['auth', 'status']).then(({ code, stdout }): ProviderStatus => code === 0 && isLoggedIn(stdout) ? 'connecte' : 'installe')
      : Promise.resolve<ProviderStatus>(claudeConfigExists ? 'installe' : 'absent'),
    codexPath
      ? safeRun(d, 'codex', ['login', 'status']).then(({ code }): ProviderStatus => code === 0 ? 'connecte' : 'installe')
      : Promise.resolve<ProviderStatus>('absent'),
  ]);

  return { claude: claudeStatus, codex: codexStatus };
}

export function recommend(report: ProviderReport): 'claude' | 'codex' {
  if (report.claude === 'connecte') return 'claude';
  if (report.codex === 'connecte') return 'codex';
  return 'claude';
}

export function realDetectDeps(): DetectDeps {
  const env = { ...process.env, PATH: searchPath(process.env.PATH, homedir()) };
  return {
    which: (cmd) => new Promise((resolve) => {
      execFile('which', [cmd], { timeout: 3000, env }, (error, stdout) => {
        resolve(!error && stdout.trim() ? stdout.trim() : null);
      });
    }),
    run: (cmd, args) => new Promise((resolve) => {
      // Resolve commands with the same PATH via which before execution so Finder-launched apps find them.
      execFile('which', [cmd], { timeout: 3000, env }, (lookupError, lookupStdout) => {
        const executable = !lookupError && lookupStdout.trim() ? lookupStdout.trim() : cmd;
        execFile(executable, args, { timeout: 3000, env }, (error, stdout) => {
        const code = error && typeof error.code === 'number' ? error.code : error ? 1 : 0;
        resolve({ code, stdout: stdout ?? '' });
        });
      });
    }),
    exists: (path) => existsSync(path),
  };
}

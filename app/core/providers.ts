import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { bundledClaude, findClaude } from './claudeBinary.js';

export type ProviderStatus = 'connecte' | 'installe' | 'absent';

export interface ProviderReport {
  claude: ProviderStatus;
  codex: ProviderStatus;
}

export interface DetectDeps {
  which(cmd: string): Promise<string | null>;
  run(cmd: string, args: string[]): Promise<{ code: number; stdout: string }>;
  exists(path: string): boolean;
  /** the Agent SDK's own Claude Code binary ships with this build (personal build); absent means "yes" */
  claudeBundled?(): boolean;
}

export function searchPath(inherited: string | undefined, home: string, platform = process.platform): string {
  const separator = platform === 'win32' ? ';' : ':';
  const paths = (inherited ?? '').split(separator).filter(Boolean);
  if (platform === 'win32') {
    return [...new Set([...paths, win32.join(home, '.local', 'bin')])].join(separator);
  }
  const joinPath = posix.join;
  return [...new Set([
    ...paths,
    '/opt/homebrew/bin',
    '/usr/local/bin',
    joinPath(home, '.local/bin'),
  ])].join(separator);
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

  // ~/.claude without the CLI still runs tasks through the SDK's bundled binary; the public build has none: absent.
  const claudeConfigExists = (() => {
    try { return (d.claudeBundled?.() ?? true) && d.exists(join(homedir(), '.claude')); } catch { return false; }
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
  if (report.claude === 'absent' && report.codex === 'installe') return 'codex'; // no Claude Code at all (public build)
  return 'claude';
}

const STATUSES: readonly ProviderStatus[] = ['connecte', 'installe', 'absent'];

/**
 * Fake mode (e2e): never the host's commands. Claude signed in, Codex found; SAGE_FAKE_PROVIDERS
 * (`{"claude":"…","codex":"…"}`) overrides each one, and anything unknown or malformed is ignored.
 */
export function fakeProviderReport(raw: string | undefined): ProviderReport {
  const report: ProviderReport = { claude: 'connecte', codex: 'installe' };
  if (!raw) return report;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return report; }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return report;
  for (const id of ['claude', 'codex'] as const) {
    const v = (value as Record<string, unknown>)[id];
    if (STATUSES.includes(v as ProviderStatus)) report[id] = v as ProviderStatus;
  }
  return report;
}

export function realDetectDeps(o: { home?: string; path?: string; bundled?: () => boolean } = {}): DetectDeps {
  const home = o.home ?? homedir();
  const env = { ...process.env, PATH: searchPath(o.path ?? process.env.PATH, home) };
  // claude: the same lookup as the brain (core/claudeBinary.ts), so a CLI off PATH (~/.claude/local) is found and run.
  const locate = (cmd: string): Promise<string | null> => cmd === 'claude'
    ? Promise.resolve(findClaude({ home, path: env.PATH }))
    : new Promise((resolve) => {
      execFile(process.platform === 'win32' ? 'where.exe' : 'which', [process.platform === 'win32' ? `${cmd}.exe` : cmd], { timeout: 3000, env }, (error, stdout) => {
        resolve(!error && stdout.trim() ? stdout.trim() : null);
      });
    });
  return {
    which: locate,
    // Resolve commands with the same PATH before execution so Finder-launched apps find them.
    run: (cmd, args) => locate(cmd).then((found) => new Promise((resolve) => {
      execFile(found ?? cmd, args, { timeout: 3000, env }, (error, stdout) => {
        const code = error && typeof error.code === 'number' ? error.code : error ? 1 : 0;
        resolve({ code, stdout: stdout ?? '' });
      });
    })),
    exists: (path) => existsSync(path),
    claudeBundled: o.bundled ?? (() => bundledClaude() !== null),
  };
}

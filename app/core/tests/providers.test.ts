import { describe, expect, it, vi } from 'vitest';
import { detectProviders, recommend, type DetectDeps, type ProviderReport } from '../providers.js';

function deps(overrides: Partial<DetectDeps> = {}): DetectDeps {
  return {
    which: vi.fn(async (cmd: string) => `/usr/bin/${cmd}`),
    run: vi.fn(async () => ({ code: 0, stdout: '' })),
    exists: vi.fn(() => false),
    ...overrides,
  };
}

describe('detectProviders', () => {
  it('marks missing CLIs absent and recommends Claude when neither is connected', async () => {
    const d = deps({ which: vi.fn(async () => null) });
    const report = await detectProviders(d);
    expect(report).toEqual({ claude: 'absent', codex: 'absent' });
    expect(recommend(report)).toBe('claude');
  });

  it('marks installed Codex as installed when login status exits nonzero', async () => {
    const report = await detectProviders(deps({ run: vi.fn(async () => ({ code: 1, stdout: '' })) }));
    expect(report.codex).toBe('installe');
  });

  it('marks Codex connected when login status exits zero', async () => {
    const report = await detectProviders(deps({ run: vi.fn(async () => ({ code: 0, stdout: '' })) }));
    expect(report.codex).toBe('connecte');
  });

  it('marks Claude installed when found but not logged in', async () => {
    const d = deps({ run: vi.fn(async () => ({ code: 0, stdout: '{"loggedIn":false}' })) });
    const report = await detectProviders(d);
    expect(report.claude).toBe('installe');
  });

  it('marks Claude connected only when status JSON says loggedIn true', async () => {
    const d = deps({ run: vi.fn(async () => ({ code: 0, stdout: '{"loggedIn":true,"email":"private@example.com","orgId":"secret"}' })) });
    const report = await detectProviders(d);
    expect(report.claude).toBe('connecte');
    expect(JSON.stringify(report)).not.toContain('private@example.com');
    expect(d.run).toHaveBeenCalledWith('claude', ['auth', 'status']);
  });

  it('uses ~/.claude as installed fallback and does not call status when absent', async () => {
    const d = deps({ which: vi.fn(async (cmd) => cmd === 'claude' ? null : '/usr/bin/codex'), exists: vi.fn(() => true) });
    const report = await detectProviders(d);
    expect(report.claude).toBe('installe');
    expect(d.run).not.toHaveBeenCalledWith('claude', ['auth', 'status']);
  });

  it('treats malformed Claude status JSON as installed', async () => {
    const report = await detectProviders(deps({ run: vi.fn(async (cmd) => ({ code: 0, stdout: cmd === 'claude' ? '{' : '' })) }));
    expect(report.claude).toBe('installe');
  });

  it('treats status command failures as installed without throwing', async () => {
    const d = deps({ run: vi.fn(async () => { throw new Error('timeout'); }) });
    await expect(detectProviders(d)).resolves.toEqual({ claude: 'installe', codex: 'installe' });
  });
});

describe('recommend', () => {
  it.each([
    [{ claude: 'connecte', codex: 'connecte' }, 'claude'],
    [{ claude: 'installe', codex: 'connecte' }, 'codex'],
    [{ claude: 'absent', codex: 'absent' }, 'claude'],
  ] as [ProviderReport, 'claude' | 'codex'][])('recommends %s', (report, expected) => {
    expect(recommend(report)).toBe(expected);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectProviders, fakeProviderReport, recommend, realDetectDeps, searchPath, type DetectDeps, type ProviderReport } from '../providers.js';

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

  it('marks Claude installed when status exits nonzero', async () => {
    const d = deps({ run: vi.fn(async (cmd) => ({ code: cmd === 'claude' ? 1 : 0, stdout: '{"loggedIn":true}' })) });
    expect((await detectProviders(d)).claude).toBe('installe');
  });

  it.each([{}, { loggedIn: 'true' }])('requires loggedIn to be boolean true (%o)', async (status) => {
    const d = deps({ run: vi.fn(async (cmd) => ({ code: 0, stdout: cmd === 'claude' ? JSON.stringify(status) : '' })) });
    expect((await detectProviders(d)).claude).toBe('installe');
  });

  it('recommends connected Codex and reports missing Claude as absent', async () => {
    const d = deps({ which: vi.fn(async (cmd) => cmd === 'claude' ? null : '/usr/bin/codex') });
    const report = await detectProviders(d);
    expect(report).toEqual({ claude: 'absent', codex: 'connecte' });
    expect(recommend(report)).toBe('codex');
  });

  it('maps a killed status child with null exit code to installed', async () => {
    // A timed-out child has error.killed set and error.code === null; realDetectDeps maps it to code 1.
    const d = deps({ run: vi.fn(async () => ({ code: 1, stdout: '' })) });
    expect((await detectProviders(d)).claude).toBe('installe');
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

  it('without the bundled binary (public build), ~/.claude alone is not Claude Code: absent', async () => {
    const d = deps({ which: vi.fn(async (cmd) => cmd === 'claude' ? null : '/usr/bin/codex'), exists: vi.fn(() => true), claudeBundled: () => false });
    expect((await detectProviders(d)).claude).toBe('absent');
  });

  it('with the bundled binary (personal build), ~/.claude still reads as installed', async () => {
    const d = deps({ which: vi.fn(async () => null), exists: vi.fn(() => true), claudeBundled: () => true });
    expect((await detectProviders(d)).claude).toBe('installe');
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

describe('searchPath', () => {
  it('appends preferred locations in order and deduplicates', () => {
    expect(searchPath('/bin:/opt/homebrew/bin:/custom', '/Users/test', 'darwin')).toBe(
      '/bin:/opt/homebrew/bin:/custom:/usr/local/bin:/Users/test/.local/bin',
    );
  });

  it.each([undefined, ''])('handles an empty inherited PATH (%s)', (inherited) => {
    expect(searchPath(inherited, '/Users/test', 'darwin')).toBe(
      '/opt/homebrew/bin:/usr/local/bin:/Users/test/.local/bin',
    );
  });

  it('uses Windows PATH separators and home paths', () => {
    expect(searchPath('C:\\Windows\\System32;C:\\Tools', 'C:\\Users\\test', 'win32')).toBe(
      'C:\\Windows\\System32;C:\\Tools;C:\\Users\\test\\.local\\bin',
    );
  });
});

describe('realDetectDeps', () => {
  it.skipIf(process.platform === 'win32')('finds claude where the installers put it, even off PATH, and runs that one', async () => {
    const home = mkdtempSync(join(tmpdir(), 'sage-claude-home-'));
    try {
      const bin = join(home, '.local', 'bin');
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, 'claude'), '#!/bin/sh\necho \'{"loggedIn":true}\'\n', { mode: 0o755 });
      const d = realDetectDeps({ home, path: '/usr/bin:/bin', bundled: () => false });
      expect(await d.which('claude')).toBe(join(bin, 'claude'));
      expect(await d.run('claude', ['auth', 'status'])).toEqual({ code: 0, stdout: '{"loggedIn":true}\n' });
      expect(d.claudeBundled?.()).toBe(false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('checks existing and missing filesystem paths', () => {
    const d = realDetectDeps();
    expect(d.exists(tmpdir())).toBe(true);
    expect(d.exists(`${tmpdir()}/sage-fournisseur-does-not-exist-${Date.now()}`)).toBe(false);
  });
});

describe('recommend', () => {
  it.each([
    [{ claude: 'connecte', codex: 'connecte' }, 'claude'],
    [{ claude: 'installe', codex: 'connecte' }, 'codex'],
    [{ claude: 'absent', codex: 'absent' }, 'claude'],
    [{ claude: 'absent', codex: 'installe' }, 'codex'],
    [{ claude: 'installe', codex: 'installe' }, 'claude'],
  ] as [ProviderReport, 'claude' | 'codex'][])('recommends %s', (report, expected) => {
    expect(recommend(report)).toBe(expected);
  });
});

describe('fakeProviderReport', () => {
  it('fixed report in fake mode', () => {
    expect(fakeProviderReport(undefined)).toEqual({ claude: 'connecte', codex: 'installe' });
    expect(fakeProviderReport('')).toEqual({ claude: 'connecte', codex: 'installe' });
  });

  it('SAGE_FAKE_PROVIDERS overrides each provider', () => {
    expect(fakeProviderReport('{"claude":"absent","codex":"connecte"}')).toEqual({ claude: 'absent', codex: 'connecte' });
    expect(fakeProviderReport('{"codex":"absent"}')).toEqual({ claude: 'connecte', codex: 'absent' });
  });

  it('ignores unknown values, keys and broken JSON', () => {
    expect(fakeProviderReport('{"claude":"pirate","codex":3,"local":"connecte"}')).toEqual({ claude: 'connecte', codex: 'installe' });
    expect(fakeProviderReport('{nope')).toEqual({ claude: 'connecte', codex: 'installe' });
    expect(fakeProviderReport('["absent"]')).toEqual({ claude: 'connecte', codex: 'installe' });
    expect(fakeProviderReport('null')).toEqual({ claude: 'connecte', codex: 'installe' });
  });
});

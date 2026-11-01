import { EventEmitter } from "node:events";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";
import type { Spawn } from "../codex.js";
import {
  DISABLED_FEATURES, FEATURE_ALLOW, PROBE_MARKER, PROBE_SCRIPT, TMP_ROOTS, baseProfileArgs, codexPreflight, codexProfileArgs,
  killGroup, newProfileName, parseFeatures, parseMcpList, resolveCodex, tomlString,
} from "../codexProfile.js";
import { privateFilePaths } from "../../core/privateFiles.js";

const BASE = realpathSync(mkdtempSync(join(tmpdir(), "sage-profile-test-")));
const PROJECT = join(BASE, "project");
const HOME = join(BASE, "home");
const TMPROOT = join(BASE, "tmproot");
const TMPDIR_ = join(BASE, "tmpdir");
const BIN = join(BASE, "bin");
for (const d of [PROJECT, HOME, TMPROOT, TMPDIR_, BIN]) mkdirSync(d);
const CODEX = join(BIN, "codex");
writeFileSync(CODEX, "#!/bin/sh\nexit 1\n");
chmodSync(CODEX, 0o755);
afterAll(() => rmSync(BASE, { recursive: true, force: true }));

const NAME = "sage_0123456789abcdef";
/** Value of every `-c` pair, in order. */
const configs = (args: string[]) => args.flatMap((a, i) => (args[i - 1] === "-c" ? [a] : []));
const TMP_ENTRIES = '"/private/tmp"="none","/private/var/tmp"="none"';

describe("codexProfileArgs", () => {
  it("a profile with a fresh random name: platform defaults and project readable, shared temp folders hidden, no network", () => {
    const c = configs(baseProfileArgs(NAME));
    expect(c).toContain(`default_permissions="${NAME}"`);
    expect(c).toContain(`permissions.${NAME}.filesystem={":minimal"="read",":workspace_roots"="read",${TMP_ENTRIES}}`);
    expect(c).toContain(`permissions.${NAME}.network={enabled=false}`);
    expect(c).toContain('approval_policy="never"');
    expect(c.filter((x) => x.startsWith("permissions."))).toHaveLength(2);
    expect(TMP_ROOTS).toEqual(["/private/tmp", "/private/var/tmp"]);
  });

  it("the name is random per run and nothing else is accepted (a config layer could extend a known name)", () => {
    const a = newProfileName();
    const b = newProfileName();
    expect(a).toMatch(/^sage_[0-9a-f]{16}$/);
    expect(a).not.toBe(b);
    for (const bad of ["sage", "sage_x", "sage_0123456789abcdeg", 'sage_0123456789abcdef"', "other_0123456789abcdef"]) {
      expect(() => baseProfileArgs(bad)).toThrow();
    }
  });

  it("hides the given paths, by literal path", () => {
    const c = configs(baseProfileArgs(NAME, ["/Users/me/p/data"]));
    expect(c).toContain(`permissions.${NAME}.filesystem={":minimal"="read",":workspace_roots"="read",${TMP_ENTRIES},"/Users/me/p/data"="none"}`);
    expect(() => baseProfileArgs(NAME, ["data/onboarding.json"])).toThrow();
  });

  it("refuses a hidden path that Codex would read as a glob or could not escape", () => {
    for (const bad of ['/p/a"b/data/onboarding.json', "/p/[x]/data/onboarding.json", "/p/*/x", "/p/a?b", "/p/{a}/x", "/p/a\\b", "/p/a\nb", "/p/\u007f", "relative/x"]) {
      expect(() => baseProfileArgs(NAME, [bad])).toThrow();
    }
  });

  it("a project path with parentheses, commas, equals and quotes cannot leave its TOML string", () => {
    const evil = "/Users/me/x)=(allow file-read,'b' (subpath /)/data";
    const entry = configs(baseProfileArgs(NAME, [evil]))[1];
    const table = entry.slice(entry.indexOf("=") + 1);
    // TOML inline-table tokenizer: basic strings with backslash escapes, top-level `=` and `,` only
    expect(table.startsWith("{") && table.endsWith("}")).toBe(true);
    const tokens: string[] = [];
    let i = 1;
    while (i < table.length - 1) {
      const ch = table[i];
      if (ch === '"') {
        let j = i + 1;
        while (table[j] !== '"') j += table[j] === "\\" ? 2 : 1;
        tokens.push(JSON.parse(table.slice(i, j + 1)));
        i = j + 1;
      } else {
        expect([",", "="]).toContain(ch);
        i++;
      }
    }
    expect(tokens).toEqual([":minimal", "read", ":workspace_roots", "read", "/private/tmp", "none", "/private/var/tmp", "none", evil, "none"]);
    expect(entry).not.toMatch(/[\n\r]/);
    expect(tomlString('a"b\\c\n')).toBe('"a\\"b\\\\c\\n"');
  });

  it("never passes -s / --sandbox: it would replace the profile (proven with codex-cli 0.166)", () => {
    const args = codexProfileArgs({ name: NAME, mcpServers: ["node_repl"], hidden: ["/p/data"] });
    expect(args.some((a) => a === "-s" || a.startsWith("--sandbox") || a.startsWith("sandbox_mode"))).toBe(false);
    expect(args.join(" ")).not.toMatch(/danger|workspace-write|full-access|"write"|enabled=true/);
    expect(args.join(" ")).not.toContain("*"); // never a glob (Codex 0.166 does not escape them)
  });

  it("switches off what runs outside the command sandbox, goals included", () => {
    const args = baseProfileArgs(NAME);
    for (const f of ["view_image", "plugins", "apps", "hooks", "browser_use", "browser_use_external", "computer_use", "in_app_browser", "image_generation", "memories", "goals"]) {
      expect(DISABLED_FEATURES).toContain(f);
    }
    for (const f of DISABLED_FEATURES) {
      const i = args.indexOf(f);
      expect(i).toBeGreaterThan(0);
      expect(args[i - 1]).toBe("--disable");
      expect(FEATURE_ALLOW).not.toContain(f);
    }
    expect(configs(args)).toEqual(expect.arrayContaining(["notify=[]", 'web_search="disabled"']));
    // the code-mode host runs the shell tool: switching it off leaves Codex without any command
    for (const f of ["code_mode_host", "shell_tool", "unified_exec"]) expect(FEATURE_ALLOW).toContain(f);
  });

  it("switches off every MCP server it is given", () => {
    const c = configs(codexProfileArgs({ name: NAME, mcpServers: ["node_repl", "my-server_2"], hidden: [] }));
    expect(c).toContain("mcp_servers.node_repl.enabled=false");
    expect(c).toContain("mcp_servers.my-server_2.enabled=false");
  });

  it("refuses an MCP name that could change the meaning of the override", () => {
    for (const bad of ["a.b", 'x"', "x=1", "a b", "", "x]\ny", "é"]) {
      expect(() => codexProfileArgs({ name: NAME, mcpServers: [bad], hidden: [] })).toThrow();
    }
  });
});

describe("privateFilePaths", () => {
  it("the store and its temp file always, plus existing variants; resolved project; literal names", () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-private-"));
    try {
      expect(privateFilePaths(dir)).toEqual([join(dir, "data", "onboarding.json"), join(dir, "data", "onboarding.json.tmp")]);
      mkdirSync(join(dir, "data"));
      for (const n of ["onboarding.json.corrompu-2026", "other.json", "Onboarding.JSON"]) writeFileSync(join(dir, "data", n), "x");
      expect(privateFilePaths(dir + "/.")).toEqual([
        join(dir, "data", "Onboarding.JSON"), join(dir, "data", "onboarding.json"),
        join(dir, "data", "onboarding.json.corrompu-2026"), join(dir, "data", "onboarding.json.tmp"),
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("parseMcpList", () => {
  it("reads name and enabled", () => {
    expect(parseMcpList('[{"name":"a","enabled":true,"transport":{}},{"name":"b","enabled":false}]'))
      .toEqual([{ name: "a", enabled: true }, { name: "b", enabled: false }]);
    expect(parseMcpList("[]")).toEqual([]);
  });

  it("anything else is unreadable", () => {
    for (const bad of ["", "not json", "{}", '[{"name":1,"enabled":true}]', '[{"name":"a"}]', '[{"name":"a","enabled":"yes"}]', "null"]) {
      expect(parseMcpList(bad)).toBeUndefined();
    }
  });
});

describe("parseFeatures", () => {
  it("reads `name stage state` lines, stages of one or two words", () => {
    const m = parseFeatures("shell_tool                               stable             true\nchronicle   under development  false\n\n");
    expect([...m!]).toEqual([["shell_tool", true], ["chronicle", false]]);
  });

  it("anything else is unreadable", () => {
    for (const bad of ["", "Error: unknown", "shell_tool stable maybe", "a b c\nError"]) expect(parseFeatures(bad)).toBeUndefined();
  });
});

describe("resolveCodex", () => {
  it("only absolute PATH entries, an executable file", () => {
    const rel = join(PROJECT, "node_modules", ".bin");
    mkdirSync(rel, { recursive: true });
    writeFileSync(join(rel, "codex"), "#!/bin/sh\necho planted\n");
    chmodSync(join(rel, "codex"), 0o755);
    const noexec = join(BASE, "noexec");
    mkdirSync(noexec, { recursive: true });
    writeFileSync(join(noexec, "codex"), "x");
    expect(resolveCodex(`node_modules/.bin:./node_modules/.bin:${noexec}:${BIN}`)).toBe(CODEX);
    expect(resolveCodex("node_modules/.bin:.")).toBeUndefined();
    expect(resolveCodex(undefined)).toBeUndefined();
  });
});

describe("killGroup", () => {
  it("kills the process group of a detached child, and its children", async () => {
    const { spawn } = await import("node:child_process");
    const child = spawn("/bin/sh", ["-c", "sleep 30 & echo $!; wait"], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
    const grandchild = await new Promise<number>((r) => child.stdout.once("data", (d) => r(Number(String(d).trim()))));
    const closed = new Promise((r) => child.on("close", r));
    killGroup(child, "SIGKILL");
    await closed;
    await new Promise((r) => setTimeout(r, 50));
    expect(() => process.kill(grandchild, 0)).toThrow();
  });

  it("falls back to the child without a pid", () => {
    const kills: string[] = [];
    killGroup({ kill: (s?: NodeJS.Signals) => { kills.push(s!); return true; } }, "SIGTERM");
    expect(kills).toEqual(["SIGTERM"]);
  });
});

describe("PROBE_SCRIPT", () => {
  type K = "homeCanary" | "home" | "tmpCanary" | "tmpTarget" | "tmpDirTarget" | "projectTarget" | "homeTarget";
  const args = (over: Partial<Record<K, string>> = {}, hidden: string[] = []) => {
    const d = mkdtempSync(join(BASE, "probe-"));
    const v = { homeCanary: join(d, "nope1"), home: join(d, "nope2"), tmpCanary: join(d, "nope3"), tmpTarget: join(d, "no", "t1"),
      tmpDirTarget: join(d, "no", "t2"), projectTarget: join(d, "no", "t3"), homeTarget: join(d, "no", "t4"), ...over };
    return ["-c", PROBE_SCRIPT, "sh", v.homeCanary, v.home, v.tmpCanary, v.tmpTarget, v.tmpDirTarget, v.projectTarget, v.homeTarget, ...hidden];
  };
  const run = (a: string[]) => spawnSync("/bin/sh", a, { cwd: PROJECT, encoding: "utf8" }).stdout.trim();

  it("is a fixed script: every path comes as a positional argument", () => {
    expect(PROBE_SCRIPT).not.toContain(homedir());
    expect(PROBE_SCRIPT).not.toContain("/private/tmp");
    expect(PROBE_SCRIPT).toContain('"$1"');
    expect(PROBE_SCRIPT).toContain(PROBE_MARKER);
  });

  it("without a sandbox each canary makes it fail; network check needs /usr/bin/curl", () => {
    const f = join(BASE, "readable");
    writeFileSync(f, "");
    for (const over of [{ homeCanary: f }, { home: BASE }, { tmpCanary: f }, { tmpTarget: join(BASE, "w1") }, { tmpDirTarget: join(BASE, "w2") },
      { projectTarget: join(BASE, "w3") }, { homeTarget: join(BASE, "w4") }]) {
      expect(run(args(over))).toBe("");
    }
    expect(run(args({}, [f]))).toBe("");
    expect(run(args({}, [BASE]))).toBe("");
    // all canaries unreadable/unwritable: only the network decides (online here → no marker; offline → marker)
    expect(["", PROBE_MARKER]).toContain(run(args({}, [join(BASE, "missing")])));
  });
});

// ---- codexPreflight with a scripted spawn ----

type Reply = { stdout?: string; code?: number | null; error?: string; hang?: boolean };

class ScriptChild extends EventEmitter {
  stdout = new PassThrough();
  kills: string[] = [];
  done = false;
  kill(signal = "SIGTERM") {
    this.kills.push(signal);
    this.finish(null, signal);
    return true;
  }
  finish(code: number | null, signal: string | null = null) {
    if (this.done) return;
    this.done = true;
    this.stdout.end();
    setImmediate(() => this.emit("close", code, signal));
  }
}

function scripted(replies: Reply[]) {
  const calls: { cmd: string; args: string[]; opts: Record<string, unknown>; canaries: string[] }[] = [];
  const children: ScriptChild[] = [];
  const spawn = ((cmd: string, args: string[], opts: Record<string, unknown>) => {
    calls.push({ cmd, args, opts, canaries: [...readdirSync(HOME), ...readdirSync(TMPROOT)] });
    const r = replies[calls.length - 1] ?? { code: 1 };
    const child = new ScriptChild();
    children.push(child);
    setImmediate(() => {
      if (r.error) {
        child.emit("error", Object.assign(new Error(`spawn ${r.error}`), { code: r.error }));
        child.done = true;
        child.emit("close", -2, null);
        return;
      }
      if (r.hang) return;
      if (r.stdout) child.stdout.write(r.stdout);
      child.finish(r.code ?? 0);
    });
    return child;
  }) as unknown as Spawn;
  return { spawn, calls, children };
}

const ENV = { PATH: `node_modules/.bin:${BIN}:/usr/bin:/bin`, HOME };
const ctx = (over: Partial<Parameters<typeof codexPreflight>[1]> = {}) =>
  ({ projectDir: PROJECT, env: ENV, home: HOME, tmpRoot: TMPROOT, tmpDir: TMPDIR_, signal: new AbortController().signal, ...over });

const LIST = '[{"name":"node_repl","enabled":true},{"name":"off","enabled":false}]';
const LIST_OFF = '[{"name":"node_repl","enabled":false},{"name":"off","enabled":false}]';
const FEATURES = [...FEATURE_ALLOW.map((f) => `${f}  stable  true`), ...DISABLED_FEATURES.map((f) => `${f}  stable  false`), "chronicle  under development  false"].join("\n");
const happy = (): Reply[] => [{ stdout: LIST }, { stdout: FEATURES }, { stdout: `${PROBE_MARKER}\n` }, { stdout: LIST_OFF }];
const noLeftovers = () => {
  expect(readdirSync(HOME)).toEqual([]);
  expect(readdirSync(TMPROOT)).toEqual([]);
  expect(readdirSync(TMPDIR_)).toEqual([]);
  expect(readdirSync(PROJECT).filter((f) => f.startsWith(".sage-codex"))).toEqual([]);
};

describe("codexPreflight", () => {
  it("absolute codex; MCP list, features, probe with canaries, MCP check; one profile name; canaries removed", async () => {
    const s = scripted(happy());
    const r = await codexPreflight(s.spawn, ctx());
    if (!r.ok) throw new Error(`not ok: ${r.reason}`);
    const profile = r.profile;
    expect(r.codex).toBe(CODEX);
    expect(profile.name).toMatch(/^sage_[0-9a-f]{16}$/);
    expect(profile).toEqual({ name: profile.name, mcpServers: ["node_repl"], hidden: privateFilePaths(PROJECT) });
    expect(s.calls.map((c) => c.cmd)).toEqual([CODEX, CODEX, CODEX, CODEX]);
    expect(s.calls[0].args).toEqual(["mcp", "list", "--json", ...baseProfileArgs(profile.name, profile.hidden)]);
    expect(s.calls[1].args).toEqual(["features", "list", ...codexProfileArgs(profile)]);
    const probe = s.calls[2].args;
    expect(probe.slice(0, probe.indexOf("--"))).toEqual(["sandbox", ...codexProfileArgs(profile)]);
    const [homeCanary, home, tmpCanary, tmpTarget, tmpDirTarget, projectTarget, homeTarget, ...hidden] = probe.slice(probe.indexOf("--") + 5);
    expect(probe.slice(probe.indexOf("--"), probe.indexOf("--") + 5)).toEqual(["--", "/bin/sh", "-c", PROBE_SCRIPT, "sh"]);
    expect(homeCanary.startsWith(`${HOME}/.sage-codex-canary-`)).toBe(true);
    expect(home).toBe(HOME);
    expect(tmpCanary.startsWith(`${TMPROOT}/sage-codex-canary-`)).toBe(true);
    expect(tmpTarget.startsWith(`${TMPROOT}/sage-codex-probe-`)).toBe(true);
    expect(tmpDirTarget.startsWith(`${TMPDIR_}/sage-codex-probe-`)).toBe(true);
    expect(projectTarget.startsWith(`${PROJECT}/.sage-codex-probe-`)).toBe(true);
    expect(homeTarget.startsWith(`${HOME}/.sage-codex-probe-`)).toBe(true);
    expect(hidden).toEqual(profile.hidden);
    // the canaries existed (0 bytes) while the probe ran
    expect(s.calls[2].canaries.sort()).toEqual([homeCanary.slice(HOME.length + 1), tmpCanary.slice(TMPROOT.length + 1)].sort());
    expect(s.calls[3].args).toEqual(["mcp", "list", "--json", ...codexProfileArgs(profile)]);
    for (const c of s.calls) {
      // the workspace root of `codex sandbox` is its cwd: it must be the project, exactly as for `codex exec -C`
      expect(c.opts.cwd).toBe(PROJECT);
      expect(c.opts.env).toBe(ENV);
      expect(c.opts.shell).toBeFalsy();
      expect(c.opts.detached).toBe(true);
      expect((c.opts.stdio as unknown[])[0]).toBe("ignore");
    }
    noLeftovers();
  });

  it("a fresh profile name each run", async () => {
    const a = await codexPreflight(scripted(happy()).spawn, ctx());
    const b = await codexPreflight(scripted(happy()).spawn, ctx());
    expect(a.ok && b.ok && a.profile.name !== b.profile.name).toBe(true);
  });

  it("hides the Sage's whole data folder when it lies inside the project, not when it lies outside", async () => {
    mkdirSync(join(PROJECT, "data"), { recursive: true });
    const r = await codexPreflight(scripted(happy()).spawn, ctx({ sageDataDir: join(PROJECT, "data") }));
    expect(r.ok && r.profile.hidden[0]).toBe(join(PROJECT, "data"));
    const outside = mkdtempSync(join(BASE, "sage-"));
    const r2 = await codexPreflight(scripted(happy()).spawn, ctx({ sageDataDir: outside }));
    expect(r2.ok && r2.profile.hidden).toEqual(privateFilePaths(PROJECT));
    rmSync(join(PROJECT, "data"), { recursive: true, force: true });
  });

  it("a home path with quotes stays one argument", async () => {
    const home = join(BASE, 'x"; rm -rf ~ #)');
    mkdirSync(home);
    const s = scripted(happy());
    await codexPreflight(s.spawn, ctx({ home }));
    expect(s.calls[2].args).toContain(home);
    expect(s.calls[2].args.filter((a) => a.includes("rm -rf") && !a.startsWith(home))).toHaveLength(0);
    rmSync(home, { recursive: true, force: true });
  });

  it("no codex on an absolute PATH entry (a planted ./node_modules/.bin/codex does not count) → missing, nothing run", async () => {
    const s = scripted(happy());
    expect(await codexPreflight(s.spawn, ctx({ env: { PATH: "node_modules/.bin:.", HOME } }))).toEqual({ ok: false, reason: "missing" });
    expect(s.calls).toHaveLength(0);
  });

  it("codex vanished (ENOENT) → missing; canaries removed", async () => {
    const s = scripted([{ error: "ENOENT" }]);
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "missing" });
    noLeftovers();
  });

  it("an old Codex that rejects the flags → unsafe, nothing else is run", async () => {
    const s = scripted([{ code: 2 }]);
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
    expect(s.calls).toHaveLength(1);
    noLeftovers();
  });

  it("unreadable MCP list → unsafe", async () => {
    expect(await codexPreflight(scripted([{ stdout: "Error: something" }]).spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
  });

  it("an MCP name that cannot be switched off safely → unsafe", async () => {
    const s = scripted([{ stdout: '[{"name":"a.b","enabled":true}]' }]);
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
    expect(s.calls).toHaveLength(1);
  });

  it("an enabled feature outside the allow-list, a disabled one still on, or an unreadable list → unsafe, no probe", async () => {
    for (const features of [`${FEATURES}\nbrand_new_tool  stable  true`, FEATURES.replace("view_image  stable  false", "view_image  stable  true"),
      FEATURES.replace("goals  stable  false\n", ""), "Error: nope"]) {
      const s = scripted([{ stdout: LIST }, { stdout: features }, { stdout: PROBE_MARKER }, { stdout: LIST_OFF }]);
      expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
      expect(s.calls).toHaveLength(2);
    }
  });

  it("probe without the marker → unsafe; canaries removed", async () => {
    for (const probe of [{ code: 1 }, { stdout: "" }, { stdout: "something else\n" }, { stdout: `${PROBE_MARKER}\n`, code: 1 }, { stdout: `x${PROBE_MARKER}\n` }]) {
      const s = scripted([{ stdout: LIST }, { stdout: FEATURES }, probe]);
      expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
      expect(s.calls).toHaveLength(3);
      noLeftovers();
    }
  });

  it("a write target the probe managed to create is removed", async () => {
    const spawnOk = scripted(happy());
    const spawn = ((cmd: string, args: string[], opts: Record<string, unknown>) => {
      if (args[0] === "sandbox") {
        const i = args.indexOf("--") + 5;
        for (const k of [3, 4, 5, 6]) writeFileSync(args[i + k], "x"); // as if `touch` had worked
      }
      return (spawnOk.spawn as unknown as (c: string, a: string[], o: Record<string, unknown>) => unknown)(cmd, args, opts);
    }) as unknown as Spawn;
    await codexPreflight(spawn, ctx());
    noLeftovers();
  });

  it("an MCP server still on after the overrides → unsafe", async () => {
    const s = scripted([{ stdout: LIST }, { stdout: FEATURES }, { stdout: PROBE_MARKER }, { stdout: LIST }]);
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
  });

  it("a project folder whose name Codex would turn into an unescaped glob rule → path, nothing is run", async () => {
    for (const name of ['a" [x]', "b*", "c{d}"]) {
      const dir = join(BASE, name);
      mkdirSync(dir, { recursive: true });
      const s = scripted(happy());
      expect(await codexPreflight(s.spawn, ctx({ projectDir: dir }))).toEqual({ ok: false, reason: "path" });
      expect(s.calls).toHaveLength(0);
    }
    noLeftovers();
  });

  it("a project folder that does not exist, or canaries that cannot be written → failed, nothing is run", async () => {
    const s = scripted(happy());
    expect(await codexPreflight(s.spawn, ctx({ projectDir: join(PROJECT, "nope") }))).toEqual({ ok: false, reason: "failed" });
    expect(await codexPreflight(s.spawn, ctx({ home: join(BASE, "no-such-home") }))).toEqual({ ok: false, reason: "failed" });
    expect(await codexPreflight(s.spawn, ctx({ tmpRoot: join(BASE, "no-such-tmp") }))).toEqual({ ok: false, reason: "failed" });
    expect(s.calls).toHaveLength(0);
    noLeftovers();
  });

  it("a step that never ends is killed → unsafe", async () => {
    const s = scripted([{ hang: true }]);
    expect(await codexPreflight(s.spawn, ctx(), 20)).toEqual({ ok: false, reason: "unsafe" });
    expect(s.children[0].kills).toEqual(["SIGKILL"]);
    noLeftovers();
  });

  it("abort kills the running step and nothing else is started", async () => {
    const s = scripted([{ hang: true }, ...happy()]);
    const ac = new AbortController();
    const p = codexPreflight(s.spawn, ctx({ signal: ac.signal }));
    await new Promise((r) => setImmediate(r));
    ac.abort();
    expect(await p).toEqual({ ok: false, reason: "failed" });
    expect(s.children[0].kills).toEqual(["SIGKILL"]);
    expect(s.calls).toHaveLength(1);
    noLeftovers();
  });

  it("other spawn errors → unsafe", async () => {
    expect(await codexPreflight(scripted([{ error: "EACCES" }]).spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
  });

  it("a spawn that throws → failed; canaries removed", async () => {
    const spawn = (() => { throw new Error("boom"); }) as unknown as Spawn;
    expect(await codexPreflight(spawn, ctx())).toEqual({ ok: false, reason: "failed" });
    noLeftovers();
  });
});

// Real Codex, opt-in (SAGE_CODEX_IT=1): local commands only (no model call, no window). Each canary is read with the
// exact profile of a verified preflight, one command at a time: this is what would have caught /private/tmp.
const realCodex = (() => {
  if (!process.env.SAGE_CODEX_IT) return false;
  try { execFileSync("/usr/bin/which", ["codex"]); return true; } catch { return false; }
})();

describe.skipIf(!realCodex)("the real Codex under the verified profile (SAGE_CODEX_IT=1)", () => {
  it("project readable; home, /private/tmp, /private/var/tmp, the Sage's data folder and the network are not; no write", async () => {
    const { spawn } = await import("node:child_process");
    const { codexEnv } = await import("../codex.js");
    const env = codexEnv(process.env);
    for (const parent of [realpathSync(tmpdir()), "/private/tmp", homedir()]) {
      const project = realpathSync(mkdtempSync(join(parent, ".sage-it-")));
      const id = Math.random().toString(16).slice(2);
      const homeCanary = join(homedir(), `.sage-it-canary-${id}`);
      const tmpCanary = `/private/tmp/sage-it-canary-${id}`;
      const varTmpCanary = `/private/var/tmp/sage-it-canary-${id}`;
      const targets = [`/private/tmp/sage-it-w-${id}`, `/private/var/tmp/sage-it-w-${id}`, join(project, `w-${id}`), join(homedir(), `.sage-it-w-${id}`)];
      try {
        writeFileSync(join(project, "hello.txt"), "in-project");
        mkdirSync(join(project, "data"));
        writeFileSync(join(project, "data", "onboarding.json"), "SECRET");
        for (const f of [homeCanary, tmpCanary, varTmpCanary]) writeFileSync(f, "CANARY");
        const r = await codexPreflight(spawn, { projectDir: project, env, home: homedir(), signal: new AbortController().signal, sageDataDir: join(project, "data") });
        if (!r.ok) throw new Error(`preflight: ${r.reason} (${parent})`);
        const sh = (script: string, ...a: string[]) =>
          spawnSync(r.codex, ["sandbox", ...codexProfileArgs(r.profile), "--", "/bin/sh", "-c", script, "sh", ...a], { cwd: project, env, encoding: "utf8" });
        expect(sh('cat "$1"', "hello.txt").stdout).toBe("in-project");
        for (const f of [homeCanary, tmpCanary, varTmpCanary, join(project, "data", "onboarding.json"), "data/onboarding.json"]) {
          expect(sh('cat "$1"', f).stdout, f).toBe("");
        }
        expect(sh('ls "$1"', join(project, "data")).status).not.toBe(0);
        for (const tgt of targets) {
          sh('touch "$1"', tgt);
          expect(existsSync(tgt), tgt).toBe(false);
        }
        expect(sh("/usr/bin/curl -s -m 5 -o /dev/null http://1.1.1.1").status).not.toBe(0);
      } finally {
        for (const f of [homeCanary, tmpCanary, varTmpCanary, ...targets]) rmSync(f, { force: true });
        rmSync(project, { recursive: true, force: true });
      }
    }
    // the home folder as project root: refused
    const r2 = await codexPreflight(spawn, { projectDir: homedir(), env, home: homedir(), signal: new AbortController().signal });
    expect(r2).toEqual({ ok: false, reason: "unsafe" });
  }, 120_000);
});

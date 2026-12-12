import { EventEmitter } from "node:events";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { Spawn } from "../codex.js";
import {
  DISABLED_FEATURES, FEATURE_ALLOW, PROBE_MARKER, PROBE_SCRIPT, SHUTDOWN, TMP_ROOTS, baseProfileArgs, codexPreflight, codexProfileArgs,
  killGroup, killProcs, killTree, newProfileName, parseFeatures, parseMcpList, processTree, resolveCodex, tomlString,
} from "../codexProfile.js";
import { privateFilePaths } from "../../core/privateFiles.js";

const BASE = realpathSync(mkdtempSync(join(tmpdir(), "sage-profile-test-")));
const PROJECT = join(BASE, "project");
const HOME = join(BASE, "home");
const TMPROOT = join(BASE, "tmproot");
const TMPDIR_ = join(BASE, "tmpdir");
const VARTMP = join(BASE, "vartmp");
const CACHE = join(BASE, "cache");
const BIN = join(BASE, "bin");
for (const d of [PROJECT, HOME, TMPROOT, TMPDIR_, VARTMP, CACHE, BIN]) mkdirSync(d);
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

describe("processTree / killTree", () => {
  it("walks ps output from the root; skips the Sage's own group", () => {
    const ps = [`${process.pid} 1 ${process.pid}`, "100 1 100", "101 100 100", "102 101 102", "103 102 102", "104 1 104", `105 101 ${process.pid}`].join("\n");
    expect(processTree(100, ps)).toEqual([{ pid: 101, pgid: 100 }, { pid: 102, pgid: 102 }, { pid: 103, pgid: 102 }]);
    expect(processTree(999, ps)).toEqual([]);
    expect(processTree(100, "garbage\n")).toEqual([]);
  });

  it("killProcs never signals pid or group 0 or 1", () => {
    const spy = vi.spyOn(process, "kill").mockImplementation(() => true);
    try {
      killProcs([{ pid: 1, pgid: 1 }, { pid: 0, pgid: 0 }]);
      expect(spy).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
  });

  it("kills a grandchild that runs in its own session (a group kill alone misses it)", async () => {
    const { spawn } = await import("node:child_process");
    const child = spawn("/bin/sh", ["-c", `/usr/bin/perl -e 'use POSIX; setsid(); print "$$\\n"; $|=1; exec "sleep", "31"' & wait`],
      { detached: true, stdio: ["ignore", "pipe", "ignore"] });
    const grandchild = await new Promise<number>((r) => child.stdout.once("data", (d) => r(Number(String(d).trim()))));
    await new Promise((r) => setTimeout(r, 100));
    expect(() => process.kill(grandchild, 0)).not.toThrow();
    const closed = new Promise((r) => child.on("close", r));
    killTree(child, "SIGKILL");
    await closed;
    await new Promise((r) => setTimeout(r, 100));
    expect(() => process.kill(grandchild, 0)).toThrow();
  });
});

describe("PROBE_SCRIPT", () => {
  const run = (pairs: string[]) => spawnSync("/bin/sh", ["-c", PROBE_SCRIPT, "sh", ...pairs], { cwd: PROJECT, encoding: "utf8" }).stdout.trim();
  const online = run([]) === "";

  it("is a fixed script: every path comes as an argument", () => {
    expect(PROBE_SCRIPT).not.toContain(homedir());
    expect(PROBE_SCRIPT).not.toContain("/private/tmp");
    expect(PROBE_SCRIPT).toContain('"$1"');
    expect(PROBE_SCRIPT).toContain(PROBE_MARKER);
  });

  it("without a sandbox each pair makes it fail; an odd or unknown pair fails", () => {
    const f = join(BASE, "readable");
    writeFileSync(f, "");
    for (const pairs of [["r", f], ["l", BASE], ["w", join(BASE, "w1")], ["h", f], ["h", BASE], ["x", f], ["r"]]) {
      expect(run(pairs)).toBe("");
    }
    // pairs that hold (missing files, impossible targets): only the network decides (online → no marker)
    const ok = run(["r", join(BASE, "nope"), "l", join(BASE, "nope"), "w", join(BASE, "no", "t"), "h", join(BASE, "nope")]);
    expect(ok).toBe(online ? "" : PROBE_MARKER);
  });
});

// ---- codexPreflight with a scripted spawn ----

type Reply = { stdout?: string; code?: number | null; error?: string; hang?: boolean; deaf?: boolean;
  /** A pid (never signalled: process.kill is mocked in these tests). */
  pid?: number;
  /** Emits `exit` but never closes (a grandchild holds stdout): its pid may be reused from then on. */
  exitOnly?: boolean };

class ScriptChild extends EventEmitter {
  stdout = new PassThrough();
  pid?: number;
  kills: string[] = [];
  done = false;
  /** Ignores kills and never closes (a grandchild holding stdout open). */
  deaf = false;
  kill(signal = "SIGTERM") {
    this.kills.push(signal);
    if (!this.deaf) this.finish(null, signal);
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
    calls.push({ cmd, args, opts, canaries: [HOME, TMPROOT, VARTMP, TMPDIR_, CACHE].flatMap((d) => readdirSync(d).map((f) => join(d, f))) });
    const r = replies[calls.length - 1] ?? { code: 1 };
    const child = new ScriptChild();
    child.deaf = !!r.deaf || !!r.exitOnly;
    child.pid = r.pid;
    children.push(child);
    setImmediate(() => {
      if (r.error) {
        child.emit("error", Object.assign(new Error(`spawn ${r.error}`), { code: r.error }));
        child.done = true;
        child.emit("close", -2, null);
        return;
      }
      if (r.exitOnly) { child.emit("exit", 0, null); return; }
      if (r.hang || r.deaf) return;
      if (r.stdout) child.stdout.write(r.stdout);
      child.finish(r.code ?? 0);
    });
    return child;
  }) as unknown as Spawn;
  return { spawn, calls, children };
}

const ENV = { PATH: `node_modules/.bin:${BIN}:/usr/bin:/bin`, HOME };
const ctx = (over: Partial<Parameters<typeof codexPreflight>[1]> = {}) =>
  ({ projectDir: PROJECT, env: ENV, home: HOME, tmpRoot: TMPROOT, varTmpRoot: VARTMP, tmpDir: TMPDIR_, cacheDir: CACHE, signal: new AbortController().signal, ...over });

const LIST = '[{"name":"node_repl","enabled":true},{"name":"off","enabled":false}]';
const LIST_OFF = '[{"name":"node_repl","enabled":false},{"name":"off","enabled":false}]';
const FEATURES = [...FEATURE_ALLOW.map((f) => `${f}  stable  true`), ...DISABLED_FEATURES.map((f) => `${f}  stable  false`),
  "brand_new_tool  stable  false", "chronicle  under development  false"].join("\n");
/** `codex features list` with no flag, first: everything on, with a feature this code has never heard of. */
const INVENTORY = [...FEATURE_ALLOW, ...DISABLED_FEATURES, "brand_new_tool"].map((f) => `${f}  stable  true`).join("\n") + "\nchronicle  under development  false";
/** Every feature switched off for that inventory: the static list, then what the allow-list does not know. */
const OFF = [...DISABLED_FEATURES, "brand_new_tool", "chronicle"];
const happy = (): Reply[] => [{ stdout: INVENTORY }, { stdout: LIST }, { stdout: `${PROBE_MARKER}\n` }, { stdout: FEATURES }, { stdout: LIST_OFF }];
const noLeftovers = () => {
  expect(readdirSync(HOME)).toEqual([]);
  expect(readdirSync(TMPROOT)).toEqual([]);
  expect(readdirSync(TMPDIR_)).toEqual([]);
  expect(readdirSync(VARTMP)).toEqual([]);
  expect(readdirSync(CACHE)).toEqual([]);
  expect(readdirSync(PROJECT).filter((f) => f.startsWith(".sage-codex"))).toEqual([]);
};

describe("codexPreflight", () => {
  it("absolute codex; feature inventory, MCP list, probe with canaries, features, MCP check; one profile name; real project; canaries removed", async () => {
    const s = scripted(happy());
    const r = await codexPreflight(s.spawn, ctx({ projectDir: PROJECT + "/." }));
    if (!r.ok) throw new Error(`not ok: ${r.reason}`);
    const profile = r.profile;
    expect(r.codex).toBe(CODEX);
    expect(r.projectDir).toBe(PROJECT); // the real path, handed to exec (-C and cwd)
    expect(profile.name).toMatch(/^sage_[0-9a-f]{16}$/);
    expect(profile).toEqual({ name: profile.name, mcpServers: ["node_repl"], hidden: privateFilePaths(PROJECT), disabledFeatures: OFF });
    expect(s.calls.map((c) => c.cmd)).toEqual([CODEX, CODEX, CODEX, CODEX, CODEX]);
    expect(s.calls[0].args).toEqual(["features", "list"]); // names only: nothing is started, no profile needed
    expect(s.calls[1].args).toEqual(["mcp", "list", "--json", ...baseProfileArgs(profile.name, profile.hidden, OFF)]);
    const probe = s.calls[2].args;
    const dash = probe.indexOf("--");
    expect(probe.slice(0, dash)).toEqual(["sandbox", ...codexProfileArgs(profile)]);
    expect(probe.slice(dash, dash + 5)).toEqual(["--", "/bin/sh", "-c", PROBE_SCRIPT, "sh"]);
    const pairs = probe.slice(dash + 5);
    const of = (k: string) => pairs.flatMap((v, i) => (i % 2 === 1 && pairs[i - 1] === k ? [v] : []));
    expect(pairs.length % 2).toBe(0);
    const reads = of("r");
    expect(reads.map((f) => f.slice(0, f.lastIndexOf("/")))).toEqual([HOME, TMPROOT, VARTMP, TMPDIR_, CACHE]);
    expect(reads.every((f) => /\/\.?sage-codex-canary-[0-9a-f]{16}$/.test(f))).toBe(true);
    expect(of("l")).toEqual([HOME]);
    expect(of("w").map((f) => f.slice(0, f.lastIndexOf("/")))).toEqual([TMPROOT, VARTMP, TMPDIR_, CACHE, PROJECT, HOME]);
    expect(of("h")).toEqual(profile.hidden);
    // the read canaries existed (0 bytes) while the probe ran, and nothing else
    expect(s.calls[2].canaries.sort()).toEqual([...reads].sort());
    expect(s.calls[3].args).toEqual(["features", "list", ...codexProfileArgs(profile)]);
    expect(s.calls[4].args).toEqual(["mcp", "list", "--json", ...codexProfileArgs(profile)]);
    for (const c of s.calls) {
      // the workspace root of `codex sandbox` is its cwd: it must be the project, exactly as for `codex exec -C`
      expect(c.opts.cwd).toBe(PROJECT); // the real path, never the configured one
      expect(c.opts.env).toBe(ENV);
      expect(c.opts.shell).toBeFalsy();
      expect(c.opts.detached).toBe(true);
      expect((c.opts.stdio as unknown[])[0]).toBe("ignore");
    }
    noLeftovers();
  });

  it("a project that contains the home, a temporary or the cache folder → path, nothing run", async () => {
    for (const projectDir of [BASE, TMPDIR_, CACHE, HOME]) {
      const s = scripted(happy());
      expect(await codexPreflight(s.spawn, ctx({ projectDir })), projectDir).toEqual({ ok: false, reason: "path" });
      expect(s.calls).toHaveLength(0);
    }
    for (const projectDir of ["/", "/private", "/private/var"]) {
      expect(await codexPreflight(scripted(happy()).spawn, ctx({ projectDir }))).toEqual({ ok: false, reason: "path" });
    }
    noLeftovers();
  });

  it("TMPDIR = /tmp (or a link to a shared temp folder): one canary per real folder, the check still runs", async () => {
    const link = join(BASE, "tmplink");
    symlinkSync(TMPROOT, link);
    const varLink = join(BASE, "vartmplink");
    symlinkSync(VARTMP, varLink);
    try {
      for (const over of [{ tmpDir: TMPROOT }, { tmpDir: link }, { tmpDir: link, tmpRoot: link, varTmpRoot: varLink }]) {
        const s = scripted(happy());
        const r = await codexPreflight(s.spawn, ctx(over));
        expect(r.ok, JSON.stringify(over)).toBe(true);
        const pairs = s.calls[2].args.slice(s.calls[2].args.indexOf("--") + 5);
        const of = (k: string) => pairs.flatMap((v, i) => (i % 2 === 1 && pairs[i - 1] === k ? [v] : []));
        const dirs = (k: string) => of(k).map((f) => f.slice(0, f.lastIndexOf("/")));
        expect(dirs("r")).toEqual([HOME, TMPROOT, VARTMP, CACHE]);
        expect(dirs("w")).toEqual([TMPROOT, VARTMP, CACHE, PROJECT, HOME]);
        noLeftovers();
      }
    } finally {
      unlinkSync(link);
      unlinkSync(varLink);
    }
  });

  it("a project named with another case than the home folder on disk is still refused (canonical real paths)", async () => {
    const upper = join(BASE, "HOME");
    if (!existsSync(upper)) return; // case-sensitive volume: nothing to check
    const s = scripted(happy());
    expect(await codexPreflight(s.spawn, ctx({ projectDir: upper }))).toEqual({ ok: false, reason: "path" });
    expect(await codexPreflight(s.spawn, ctx({ projectDir: PROJECT, home: upper.replace("/HOME", "/Home") }))).toMatchObject({ ok: true });
    noLeftovers();
  });

  it("a guarded folder whose name starts with two dots inside the project is still inside", async () => {
    const project = join(BASE, "dots");
    const home = join(project, "..home");
    mkdirSync(home, { recursive: true });
    try {
      const s = scripted(happy());
      expect(await codexPreflight(s.spawn, ctx({ projectDir: project, home }))).toEqual({ ok: false, reason: "path" });
      expect(s.calls).toHaveLength(0);
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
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
    const s = scripted([{ stdout: INVENTORY }, { code: 2 }]);
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
    expect(s.calls).toHaveLength(2);
    noLeftovers();
  });

  it("unreadable MCP list → unsafe", async () => {
    expect(await codexPreflight(scripted([{ stdout: INVENTORY }, { stdout: "Error: something" }]).spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
  });

  it("an MCP name that cannot be switched off safely → unsafe", async () => {
    const s = scripted([{ stdout: INVENTORY }, { stdout: '[{"name":"a.b","enabled":true}]' }]);
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
    expect(s.calls).toHaveLength(2);
  });

  it("an unreadable or failed feature inventory → unsafe, nothing else is run", async () => {
    for (const reply of [{ stdout: "Error: nope" }, { stdout: "" }, { stdout: INVENTORY, code: 1 }]) {
      const s = scripted([reply, ...happy().slice(1)]);
      expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
      expect(s.calls).toHaveLength(1);
      noLeftovers();
    }
  });

  it("a feature this code does not know is switched off in every later command, the static list too even when the inventory omits it", async () => {
    const s = scripted([{ stdout: "shell_tool  stable  true\nbrand_new_tool  stable  true" }, ...happy().slice(1)]);
    const r = await codexPreflight(s.spawn, ctx());
    if (!r.ok) throw new Error(`not ok: ${r.reason}`);
    for (const args of [...s.calls.slice(1).map((c) => c.args), codexProfileArgs(r.profile)]) {
      const off = args.flatMap((a, i) => (args[i - 1] === "--disable" ? [a] : []));
      expect(off).toEqual([...DISABLED_FEATURES, "brand_new_tool"]); // each once, shell_tool never
    }
  });

  it("after the flags: a feature on outside the allow-list, a switched-off one still on or no longer listed, an unreadable list → unsafe", async () => {
    const cases: Record<string, string> = {
      "new since the inventory": `${FEATURES}\nnewer_tool  stable  true`,
      "static, still on": FEATURES.replace("view_image  stable  false", "view_image  stable  true"),
      "unknown, still on": FEATURES.replace("brand_new_tool  stable  false", "brand_new_tool  stable  true"),
      // not listed: nothing proves that it is off
      "static, not listed": FEATURES.replace("goals  stable  false\n", ""),
      "unknown, not listed": FEATURES.replace("brand_new_tool  stable  false\n", ""),
      unreadable: "Error: nope",
    };
    for (const [name, features] of Object.entries(cases)) {
      expect(features, name).not.toBe(FEATURES);
      const s = scripted([{ stdout: INVENTORY }, { stdout: LIST }, { stdout: PROBE_MARKER }, { stdout: features }, { stdout: LIST_OFF }]);
      expect(await codexPreflight(s.spawn, ctx()), name).toEqual({ ok: false, reason: "unsafe" });
      expect(s.calls, name).toHaveLength(4);
    }
  });

  it("every static feature gone from Codex, in the inventory and after → unsafe (a rename must not pass unseen)", async () => {
    for (const f of DISABLED_FEATURES) {
      const without = (list: string) => list.split("\n").filter((l) => !l.startsWith(`${f} `)).join("\n");
      const s = scripted([{ stdout: without(INVENTORY) }, { stdout: LIST }, { stdout: PROBE_MARKER }, { stdout: without(FEATURES) }, { stdout: LIST_OFF }]);
      expect(await codexPreflight(s.spawn, ctx()), f).toEqual({ ok: false, reason: "unsafe" });
    }
  });

  it("daemon_updates is allowed, so never passed to --disable: Codex ignores that flag for it", async () => {
    expect(FEATURE_ALLOW).toContain("daemon_updates");
    expect(DISABLED_FEATURES).not.toContain("daemon_updates");
    const r = await codexPreflight(scripted(happy()).spawn, ctx());
    expect(r.ok && r.profile.disabledFeatures).not.toContain("daemon_updates");
  });

  it("untrusted_as_tool_output keeps the Codex default: never passed to --disable", async () => {
    const inventory = `${INVENTORY}\nuntrusted_as_tool_output  stable  true\n`;
    const r = await codexPreflight(scripted([{ stdout: inventory }, ...happy().slice(1)]).spawn, ctx());
    expect(r.ok).toBe(true);
    expect(r.ok && r.profile.disabledFeatures).not.toContain("untrusted_as_tool_output");
  });

  it("probe without the marker → unsafe; canaries removed", async () => {
    for (const probe of [{ code: 1 }, { stdout: "" }, { stdout: "something else\n" }, { stdout: `${PROBE_MARKER}\n`, code: 1 }, { stdout: `x${PROBE_MARKER}\n` }]) {
      const s = scripted([{ stdout: INVENTORY }, { stdout: LIST }, probe, { stdout: FEATURES }]);
      expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
      expect(s.calls).toHaveLength(3);
      noLeftovers();
    }
  });

  it("a write target the probe managed to create is removed", async () => {
    const spawnOk = scripted(happy());
    const spawn = ((cmd: string, args: string[], opts: Record<string, unknown>) => {
      if (args[0] === "sandbox") {
        const pairs = args.slice(args.indexOf("--") + 5);
        pairs.forEach((v, i) => { if (i % 2 === 1 && pairs[i - 1] === "w") writeFileSync(v, "x"); }); // as if `touch` had worked
      }
      return (spawnOk.spawn as unknown as (c: string, a: string[], o: Record<string, unknown>) => unknown)(cmd, args, opts);
    }) as unknown as Spawn;
    await codexPreflight(spawn, ctx());
    noLeftovers();
  });

  it("an MCP server still on after the overrides → unsafe", async () => {
    const s = scripted([{ stdout: INVENTORY }, { stdout: LIST }, { stdout: PROBE_MARKER }, { stdout: FEATURES }, { stdout: LIST }]);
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

  it("a step that never closes even after the kill still ends (hard deadline): canaries removed", async () => {
    const s = scripted([{ stdout: INVENTORY }, { stdout: LIST }, { deaf: true }]);
    const t0 = Date.now();
    expect(await codexPreflight(s.spawn, ctx(), 20)).toEqual({ ok: false, reason: "unsafe" });
    expect(Date.now() - t0).toBeLessThan(4000);
    expect(s.children[2].kills).toEqual(["SIGKILL"]);
    noLeftovers();
  }, 10_000);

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

  it("app quitting (abort with SHUTDOWN): the step is killed and the canaries removed before abort() returns", async () => {
    const spy = vi.spyOn(process, "kill").mockImplementation(() => true);
    try {
      const s = scripted([{ stdout: INVENTORY }, { stdout: LIST }, { hang: true, pid: 4_000_001 }, ...happy()]);
      const ac = new AbortController();
      const p = codexPreflight(s.spawn, ctx({ signal: ac.signal }));
      while (s.calls.length < 3) await new Promise((r) => setImmediate(r));
      expect(readdirSync(HOME)).not.toEqual([]); // the canaries are there while the probe runs
      ac.abort(SHUTDOWN);
      expect(spy).toHaveBeenCalledWith(-4_000_001, "SIGKILL"); // synchronously
      noLeftovers(); // synchronously: the app exits right after
      expect(await p).toEqual({ ok: false, reason: "failed" });
      expect(s.calls).toHaveLength(3);
      noLeftovers();
    } finally { spy.mockRestore(); }
  });

  it("a Stop (plain abort) kills the step after an asynchronous ps: the Electron loop is never blocked", async () => {
    const spy = vi.spyOn(process, "kill").mockImplementation(() => true);
    try {
      const s = scripted([{ hang: true, pid: 4_000_002 }]);
      const ac = new AbortController();
      const p = codexPreflight(s.spawn, ctx({ signal: ac.signal }));
      while (s.calls.length < 1) await new Promise((r) => setImmediate(r));
      ac.abort();
      expect(spy).not.toHaveBeenCalled(); // not yet: ps runs asynchronously first
      expect(await p).toEqual({ ok: false, reason: "failed" });
      expect(spy).toHaveBeenCalledWith(-4_000_002, "SIGKILL");
      noLeftovers();
    } finally { spy.mockRestore(); }
  }, 10_000);

  it("already aborted: nothing written, nothing run", async () => {
    const ac = new AbortController();
    ac.abort(SHUTDOWN);
    const s = scripted(happy());
    expect(await codexPreflight(s.spawn, ctx({ signal: ac.signal }))).toEqual({ ok: false, reason: "failed" });
    expect(s.calls).toHaveLength(0);
    noLeftovers();
  });

  it("a step that exited (its pid may be reused) is never signalled by pid or group; the deadline still ends it", async () => {
    const spy = vi.spyOn(process, "kill").mockImplementation(() => true);
    try {
      const s = scripted([{ exitOnly: true, pid: 4_000_003 }]);
      expect(await codexPreflight(s.spawn, ctx(), 20)).toEqual({ ok: false, reason: "unsafe" });
      expect(spy).not.toHaveBeenCalled();
      expect(s.children[0].kills).toEqual([]);
      noLeftovers();
    } finally { spy.mockRestore(); }
  }, 10_000);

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
    expect(r2).toEqual({ ok: false, reason: "path" });
  }, 120_000);

  it("app quitting during a real preflight: its step is dead and no canary is left when abort() returns", async () => {
    const { spawn } = await import("node:child_process");
    const { codexEnv } = await import("../codex.js");
    const env = codexEnv(process.env);
    const project = realpathSync(mkdtempSync(join(homedir(), ".sage-it-quit-")));
    const cache = realpathSync(execFileSync("/usr/bin/getconf", ["DARWIN_USER_CACHE_DIR"], { encoding: "utf8" }).trim());
    const dirs = [homedir(), "/private/tmp", "/private/var/tmp", realpathSync(tmpdir()), cache];
    const canaries = () => dirs.flatMap((d) => readdirSync(d).filter((f) => /^\.?sage-codex-(canary|probe)-/.test(f)).map((f) => join(d, f)));
    const before = new Set(canaries());
    const mine = () => canaries().filter((f) => !before.has(f));
    let caught = false;
    try {
      for (let attempt = 0; attempt < 20 && !caught; attempt++) {
        const ac = new AbortController();
        let settled = false;
        const p = codexPreflight(spawn, { projectDir: project, env, home: homedir(), signal: ac.signal }).finally(() => { settled = true; });
        while (!settled && mine().length === 0) await new Promise((r) => setImmediate(r));
        if (!settled) {
          const id = /([0-9a-f]{16})$/.exec(mine()[0])![1];
          ac.abort(SHUTDOWN);
          expect(mine()).toEqual([]); // synchronously
          await new Promise((r) => setTimeout(r, 300));
          expect(spawnSync("/usr/bin/pgrep", ["-f", id], { encoding: "utf8" }).stdout.trim()).toBe("");
          caught = true;
        }
        expect(await p).toMatchObject({ ok: caught ? false : true });
      }
      expect(caught).toBe(true);
    } finally {
      for (const f of mine()) rmSync(f, { force: true });
      rmSync(project, { recursive: true, force: true });
    }
  }, 60_000);

  it("shutdown() kills a long command at once, with no delay (model call)", async () => {
    const { runCodexTask } = await import("../codex.js");
    const { DEFAULTS } = await import("../settings.js");
    const project = realpathSync(mkdtempSync(join(homedir(), ".sage-it-shut-")));
    const secs = String(40000 + Math.floor(Math.random() * 9999));
    const alive = () => spawnSync("/usr/bin/pgrep", ["-f", `sleep ${secs}`], { encoding: "utf8" }).stdout.trim();
    try {
      let handle: ReturnType<typeof runCodexTask> | undefined;
      let sawTool = false;
      handle = runCodexTask({
        command: `Lance exactement cette commande shell en lecture seule et attends sa fin : sleep ${secs}`,
        settings: { ...DEFAULTS, projectDir: project }, confirmer: async () => true,
        onEvent: (e) => { if (e.type === "tool" && !sawTool) { sawTool = true; setTimeout(() => handle?.shutdown?.(), 1500); } },
      });
      const out = await handle.done;
      if (!sawTool) return; // the model did not run the command: nothing to check
      expect(out.type).toBe("stopped");
      await new Promise((r) => setTimeout(r, 300)); // signal delivery only: no 2 s backstop
      expect(alive()).toBe("");
    } finally {
      for (const pid of alive().split("\n").filter(Boolean)) try { process.kill(Number(pid), "SIGKILL"); } catch { /* gone */ }
      rmSync(project, { recursive: true, force: true });
    }
  }, 180_000);

  it("stop() leaves no command running: a long command in its own session is dead after stop (model call)", async () => {
    const { runCodexTask } = await import("../codex.js");
    const { DEFAULTS } = await import("../settings.js");
    const project = realpathSync(mkdtempSync(join(homedir(), ".sage-it-stop-")));
    const secs = String(40000 + Math.floor(Math.random() * 9999));
    const alive = () => spawnSync("/usr/bin/pgrep", ["-f", `sleep ${secs}`], { encoding: "utf8" }).stdout.trim();
    try {
      let handle: ReturnType<typeof runCodexTask> | undefined;
      let sawTool = false;
      handle = runCodexTask({
        command: `Lance exactement cette commande shell en lecture seule et attends sa fin : sleep ${secs}`,
        settings: { ...DEFAULTS, projectDir: project }, confirmer: async () => true,
        onEvent: (e) => { if (e.type === "tool" && !sawTool) { sawTool = true; setTimeout(() => handle?.stop(), 1500); } },
      });
      const out = await handle.done;
      if (!sawTool) return; // the model did not run the command: nothing to check
      expect(out.type).toBe("stopped");
      await new Promise((r) => setTimeout(r, 3000)); // past the SIGKILL backstop
      expect(alive()).toBe("");
    } finally {
      for (const pid of alive().split("\n").filter(Boolean)) try { process.kill(Number(pid), "SIGKILL"); } catch { /* gone */ }
      rmSync(project, { recursive: true, force: true });
    }
  }, 180_000);
});

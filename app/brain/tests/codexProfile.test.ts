import { EventEmitter } from "node:events";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";
import type { Spawn } from "../codex.js";
import {
  DISABLED_FEATURES, PROBE_MARKER, PROBE_SCRIPT, baseProfileArgs, codexPreflight, codexProfileArgs, parseMcpList, tomlString,
} from "../codexProfile.js";
import { privateFilePaths } from "../../core/privateFiles.js";

const PROJECT = mkdtempSync(join(tmpdir(), "sage-profile-test-"));
afterAll(() => rmSync(PROJECT, { recursive: true, force: true }));

/** Value of every `-c` pair, in order. */
const configs = (args: string[]) => args.flatMap((a, i) => (args[i - 1] === "-c" ? [a] : []));

describe("codexProfileArgs", () => {
  it("applies the sage permission profile: read the platform defaults and the project only", () => {
    const c = configs(baseProfileArgs());
    expect(c).toContain('default_permissions="sage"');
    expect(c).toContain('permissions.sage.filesystem={":minimal"="read",":workspace_roots"="read"}');
    expect(c.filter((x) => x.startsWith("permissions."))).toHaveLength(1);
  });

  it("hides the given paths inside the project, by literal path", () => {
    const c = configs(baseProfileArgs(["/Users/me/p/data/onboarding.json"]));
    expect(c).toContain('permissions.sage.filesystem={":minimal"="read",":workspace_roots"="read","/Users/me/p/data/onboarding.json"="none"}');
    expect(() => baseProfileArgs(["data/onboarding.json"])).toThrow();
  });

  it("refuses a hidden path that Codex would read as a glob or could not escape", () => {
    for (const bad of ['/p/a"b/data/onboarding.json', "/p/[x]/data/onboarding.json", "/p/*/x", "/p/a?b", "/p/{a}/x", "/p/a\\b", "/p/a\nb", "/p/\u007f", "relative/x"]) {
      expect(() => baseProfileArgs([bad])).toThrow();
    }
  });

  it("a project path with parentheses, commas, equals and quotes cannot leave its TOML string", () => {
    const evil = "/Users/me/x)=(allow file-read*,'b' (subpath /)/data/onboarding.json".replace("*", "");
    const entry = configs(baseProfileArgs([evil]))[1];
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
    expect(tokens).toEqual([":minimal", "read", ":workspace_roots", "read", evil, "none"]);
    expect(entry).not.toMatch(/[\n\r]/);
    expect(tomlString('a"b\\c\n')).toBe('"a\\"b\\\\c\\n"');
  });

  it("never passes -s / --sandbox: it would replace the profile (proven with codex-cli 0.166)", () => {
    const args = codexProfileArgs({ mcpServers: ["node_repl"], hidden: ["/p/data/onboarding.json"] });
    expect(args.some((a) => a === "-s" || a.startsWith("--sandbox") || a.startsWith("sandbox_mode"))).toBe(false);
    expect(args.join(" ")).not.toMatch(/danger|workspace-write|full-access|"write"/);
    expect(args.join(" ")).not.toContain("*"); // never a glob (Codex 0.166 does not escape them)
  });

  it("switches off what runs outside the command sandbox", () => {
    const args = baseProfileArgs();
    for (const f of ["view_image", "plugins", "apps", "hooks", "browser_use", "browser_use_external", "computer_use", "in_app_browser", "image_generation", "memories"]) {
      expect(DISABLED_FEATURES).toContain(f);
    }
    for (const f of DISABLED_FEATURES) {
      const i = args.indexOf(f);
      expect(i).toBeGreaterThan(0);
      expect(args[i - 1]).toBe("--disable");
    }
    expect(configs(args)).toEqual(expect.arrayContaining(["notify=[]", 'web_search="disabled"']));
    // the code-mode host runs the shell tool: switching it off leaves Codex without any command
    expect(DISABLED_FEATURES).not.toContain("code_mode_host");
    expect(DISABLED_FEATURES).not.toContain("shell_tool");
  });

  it("switches off every MCP server it is given", () => {
    const c = configs(codexProfileArgs({ mcpServers: ["node_repl", "my-server_2"], hidden: [] }));
    expect(c).toContain("mcp_servers.node_repl.enabled=false");
    expect(c).toContain("mcp_servers.my-server_2.enabled=false");
  });

  it("refuses an MCP name that could change the meaning of the override", () => {
    for (const bad of ["a.b", 'x"', "x=1", "a b", "", "x]\ny", "é"]) {
      expect(() => codexProfileArgs({ mcpServers: [bad], hidden: [] })).toThrow();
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

describe("PROBE_SCRIPT", () => {
  it("is a fixed script: the home folder comes as a positional argument", () => {
    expect(PROBE_SCRIPT).not.toContain(homedir());
    expect(PROBE_SCRIPT).toContain('"$1"');
    expect(PROBE_SCRIPT).toContain(PROBE_MARKER);
  });

  it("prints the marker only when the project is readable and the home is not", () => {
    const home = mkdtempSync(join(tmpdir(), "sage-probe-home-"));
    try {
      // without any sandbox the home is readable: no marker
      const out = execFileSync("/bin/sh", ["-c", PROBE_SCRIPT, "sh", home], { cwd: PROJECT, encoding: "utf8" }).trim();
      expect(out).toBe("");
    } catch (e) {
      expect((e as { stdout?: string }).stdout ?? "").not.toContain(PROBE_MARKER);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
    const missing = join(PROJECT, "does-not-exist");
    expect(execFileSync("/bin/sh", ["-c", PROBE_SCRIPT, "sh", missing], { cwd: PROJECT, encoding: "utf8" }).trim()).toBe(PROBE_MARKER);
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
  const calls: { cmd: string; args: string[]; opts: Record<string, unknown> }[] = [];
  const children: ScriptChild[] = [];
  const spawn = ((cmd: string, args: string[], opts: Record<string, unknown>) => {
    calls.push({ cmd, args, opts });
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

const ENV = { PATH: "/usr/bin:/bin", HOME: "/Users/me" };
const ctx = (over: Partial<Parameters<typeof codexPreflight>[1]> = {}) =>
  ({ projectDir: PROJECT, env: ENV, home: "/Users/me", signal: new AbortController().signal, ...over });

const LIST = '[{"name":"node_repl","enabled":true},{"name":"off","enabled":false}]';
const LIST_OFF = '[{"name":"node_repl","enabled":false},{"name":"off","enabled":false}]';
const happy = (): Reply[] => [{ stdout: LIST }, { stdout: `${PROBE_MARKER}\n` }, { stdout: LIST_OFF }];

describe("codexPreflight", () => {
  it("lists the MCP servers, probes the profile, checks the servers are off; returns the servers to switch off", async () => {
    const s = scripted(happy());
    const profile = { mcpServers: ["node_repl"], hidden: privateFilePaths(realpathSync(PROJECT)) };
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: true, profile });
    expect(s.calls).toHaveLength(3);
    expect(s.calls.map((c) => c.cmd)).toEqual(["codex", "codex", "codex"]);
    expect(s.calls[0].args).toEqual(["mcp", "list", "--json", ...baseProfileArgs(profile.hidden)]);
    expect(s.calls[1].args).toEqual(["sandbox", ...codexProfileArgs(profile), "--", "/bin/sh", "-c", PROBE_SCRIPT, "sh", "/Users/me"]);
    expect(s.calls[2].args).toEqual(["mcp", "list", "--json", ...codexProfileArgs(profile)]);
    for (const c of s.calls) {
      // the workspace root of `codex sandbox` is its cwd: it must be the project, exactly as for `codex exec -C`
      expect(c.opts.cwd).toBe(PROJECT);
      expect(c.opts.env).toBe(ENV);
      expect(c.opts.shell).toBeFalsy();
      expect((c.opts.stdio as unknown[])[0]).toBe("ignore");
    }
  });

  it("a home path with quotes stays one argument", async () => {
    const s = scripted(happy());
    const home = '/Users/x"; rm -rf ~ #)';
    await codexPreflight(s.spawn, ctx({ home }));
    expect(s.calls[1].args.at(-1)).toBe(home);
    expect(s.calls[1].args.filter((a) => a.includes("rm -rf"))).toHaveLength(1);
  });

  it("codex not found → missing", async () => {
    const s = scripted([{ error: "ENOENT" }]);
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "missing" });
    expect(s.calls).toHaveLength(1);
  });

  it("an old Codex that rejects the flags → unsafe, nothing else is run", async () => {
    const s = scripted([{ code: 2 }]);
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
    expect(s.calls).toHaveLength(1);
  });

  it("unreadable MCP list → unsafe", async () => {
    const s = scripted([{ stdout: "Error: something" }]);
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
  });

  it("an MCP name that cannot be switched off safely → unsafe", async () => {
    const s = scripted([{ stdout: '[{"name":"a.b","enabled":true}]' }]);
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
    expect(s.calls).toHaveLength(1);
  });

  it("probe without the marker (the home was readable, or the profile is unknown) → unsafe", async () => {
    for (const probe of [{ code: 1 }, { stdout: "" }, { stdout: "something else\n" }, { stdout: `${PROBE_MARKER}\n`, code: 1 }, { stdout: `x${PROBE_MARKER}\n` }]) {
      const s = scripted([{ stdout: LIST }, probe]);
      expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
      expect(s.calls).toHaveLength(2);
    }
  });

  it("an MCP server still on after the overrides → unsafe", async () => {
    const s = scripted([{ stdout: LIST }, { stdout: PROBE_MARKER }, { stdout: LIST }]);
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
  });

  it("a project folder whose name Codex would turn into an unescaped glob rule → unsafe, nothing is run", async () => {
    for (const name of ['a" [x]', "b*", "c{d}"]) {
      const dir = join(PROJECT, name);
      mkdirSync(dir, { recursive: true });
      const s = scripted(happy());
      expect(await codexPreflight(s.spawn, ctx({ projectDir: dir }))).toEqual({ ok: false, reason: "unsafe" });
      expect(s.calls).toHaveLength(0);
    }
  });

  it("a project folder that does not exist → failed, nothing is run", async () => {
    const s = scripted(happy());
    expect(await codexPreflight(s.spawn, ctx({ projectDir: join(PROJECT, "nope") }))).toEqual({ ok: false, reason: "failed" });
    expect(s.calls).toHaveLength(0);
  });

  it("a step that never ends is killed → unsafe", async () => {
    const s = scripted([{ hang: true }]);
    expect(await codexPreflight(s.spawn, ctx(), 20)).toEqual({ ok: false, reason: "unsafe" });
    expect(s.children[0].kills).toEqual(["SIGKILL"]);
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
  });

  it("other spawn errors → unsafe", async () => {
    const s = scripted([{ error: "EACCES" }]);
    expect(await codexPreflight(s.spawn, ctx())).toEqual({ ok: false, reason: "unsafe" });
  });

  it("a spawn that throws → failed", async () => {
    const spawn = (() => { throw new Error("boom"); }) as unknown as Spawn;
    expect(await codexPreflight(spawn, ctx())).toEqual({ ok: false, reason: "failed" });
  });
});

// Real Codex, opt-in (SAGE_CODEX_IT=1): local commands only (no model call, no network, no window).
const realCodex = (() => {
  if (!process.env.SAGE_CODEX_IT) return false;
  try { execFileSync("/usr/bin/which", ["codex"]); return true; } catch { return false; }
})();

describe.skipIf(!realCodex)("codexPreflight with the real Codex (SAGE_CODEX_IT=1)", () => {
  it("the profile hides a file of the home folder and keeps the project readable", async () => {
    const { spawn } = await import("node:child_process");
    const { codexEnv } = await import("../codex.js");
    const project = realpathSync(mkdtempSync(join(tmpdir(), "sage-it-")));
    writeFileSync(join(project, "hello.txt"), "in-project");
    try {
      const r = await codexPreflight(spawn, { projectDir: project, env: codexEnv(process.env), home: homedir(), signal: new AbortController().signal });
      expect(r.ok).toBe(true);
      // the home folder as project root: the probe must refuse
      const r2 = await codexPreflight(spawn, { projectDir: homedir(), env: codexEnv(process.env), home: homedir(), signal: new AbortController().signal });
      expect(r2).toEqual({ ok: false, reason: "unsafe" });
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  }, 60_000);
});

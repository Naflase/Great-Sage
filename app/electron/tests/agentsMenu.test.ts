import { chmodSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { setLanguage } from "../../core/i18n.js";
import { AGENT_KEYS, makeAgentsPort, makePickGuard, type AgentsMenuDeps } from "../agentsMenu.js";
import { defaultAgentFiles } from "../agentInstaller.js";

const RT = "/Applications/Grand Sage.app/Contents/MacOS/Grand Sage";
const SC = "/Applications/Grand Sage.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs";
const tick = () => new Promise((r) => setTimeout(r, 0));
function deps(answer: boolean, over: Partial<AgentsMenuDeps> = {}) {
  setLanguage("fr");
  const h = mkdtempSync(join(tmpdir(), "sage-agmenu-"));
  mkdirSync(join(h, ".claude")); mkdirSync(join(h, "support"));
  const files = defaultAgentFiles(h, join(h, "support"));
  writeFileSync(files.claude, "{}\n");
  const shown: Array<[string, string]> = [];
  const asked: Array<[string, string]> = [];
  let saved = { agentsPause: false, surveillance: [] as string[] };
  const d: AgentsMenuDeps = { files, runtime: RT, script: SC, confirm: async (o) => { asked.push([o.message, o.detail]); shown.push([o.message, o.detail]); return answer; },
    inform: (m, x) => { shown.push([m, x]); }, settings: () => saved, saveAgents: (v) => { saved = { agentsPause: v.pause ?? saved.agentsPause, surveillance: v.surveillance ?? saved.surveillance }; },
    currentProject: () => "/Users/u/proj", refresh: () => {}, ...over };
  return { d, files, shown, asked, home: h, saved: () => saved };
}

describe("agents menu", () => {
  it("connects Claude Code only after the diff is accepted", async () => {
    const no = deps(false);
    makeAgentsPort(no.d).act("agentClaude");
    await tick();
    expect(readFileSync(no.files.claude, "utf8")).toBe("{}\n");
    expect(no.shown[0][1]).toContain("grand-sage-beat");
    const yes = deps(true);
    const port = makeAgentsPort(yes.d);
    port.act("agentClaude");
    await tick();
    expect(readFileSync(yes.files.claude, "utf8")).toContain("grand-sage-beat");
    expect(port.status().claude).toBe(true);
    expect(port.status().codex).toBeNull(); // no ~/.codex: not installed
    expect(yes.asked[0][0]).toContain("agents-backups"); // says where the backup is kept
  });
  it("toggles the pause and the watched project; shows the generic command", async () => {
    const x = deps(true);
    const port = makeAgentsPort(x.d);
    port.act("agentsPause");
    port.act("surveillance");
    expect(x.saved()).toEqual({ agentsPause: true, surveillance: ["/Users/u/proj"] });
    expect(port.status().surveillance).toEqual({ projet: "/Users/u/proj", actif: true });
    port.act("agentGenerique");
    await tick();
    expect(x.shown.at(-1)![1]).toContain("--agent generique");
  });
  it("shows the Codex trust note in the connect confirmation", async () => {
    const x = deps(false);
    mkdirSync(join(x.home, ".codex"));
    makeAgentsPort(x.d).act("agentCodex");
    await tick();
    expect(x.asked[0][0]).toContain("Codex mémorise");
  });
  it("the question names the agent it is about (the dialog shows it as a badge)", async () => {
    for (const [key, dir, agent] of [["agentClaude", ".claude", "Claude Code"], ["agentCodex", ".codex", "Codex"]] as const) {
      const asked: unknown[] = [];
      const x = deps(false, { confirm: async (o) => { asked.push(o.agent); return false; } });
      mkdirSync(join(x.home, dir), { recursive: true });
      makeAgentsPort(x.d).act(key);
      await tick();
      expect(asked).toEqual([agent]);
    }
  });
  it("refuses a non-ASCII app path: no dialog to confirm, nothing written, entries to paste by hand", async () => {
    const x = deps(true, { runtime: "/Applications/Grand Sagé.app/Contents/MacOS/Grand Sage" });
    makeAgentsPort(x.d).act("agentClaude");
    await tick();
    expect(x.asked).toEqual([]);
    expect(readFileSync(x.files.claude, "utf8")).toBe("{}\n");
    expect(x.shown[0][0]).toContain("caractères non pris en charge");
    expect(x.shown[0][1]).toContain("grand-sage-beat");
  });
  it("a refused file (link) offers no Connect: status is not true, refusal and entries shown, nothing written", async () => {
    const x = deps(true);
    const target = join(x.home, "dot.json");
    writeFileSync(target, "{}\n");
    const link = join(x.home, ".codex");
    mkdirSync(link);
    symlinkSync(target, x.files.codex);
    const port = makeAgentsPort(x.d);
    expect(port.status().codex).toBe("manuel"); // to wire by hand, not « absent »
    port.act("agentCodex");
    await tick();
    expect(x.asked).toEqual([]);
    expect(readFileSync(target, "utf8")).toBe("{}\n");
    expect(x.shown[0][0]).toContain("lien symbolique");
  });
  it("shows the generic error for a raw I/O failure (read-only folder), nothing changed", async () => {
    const x = deps(true);
    chmodSync(join(x.home, ".claude"), 0o500);
    try {
      makeAgentsPort(x.d).act("agentClaude");
      await tick();
    } finally { chmodSync(join(x.home, ".claude"), 0o700); }
    expect(readFileSync(x.files.claude, "utf8")).toBe("{}\n");
    expect(x.shown.at(-1)![0]).toContain("Impossible de modifier la configuration");
  });
});

describe("agents menu (final fix batch)", () => {
  const RT2 = "/Applications/Grand Sage 2.app/Contents/MacOS/Grand Sage";
  const SC2 = "/Applications/Grand Sage 2.app/Contents/Resources/app/dist/bin/grand-sage-beat.cjs";
  it("our entries pointing to another app path: « à rafraîchir », and the action refreshes them (connect), never disconnects", async () => {
    const old = deps(true, { runtime: RT2, script: SC2 });
    makeAgentsPort(old.d).act("agentClaude");
    await tick();
    expect(readFileSync(old.files.claude, "utf8")).toContain("Grand Sage 2.app");
    const x = deps(true, { files: old.files });
    const port = makeAgentsPort(x.d);
    expect(port.status().claude).toBe("rafraichir");
    port.act("agentClaude");
    await tick();
    const text = readFileSync(old.files.claude, "utf8");
    expect(text).toContain(SC);
    expect(text).not.toContain("Grand Sage 2.app");
    expect(port.status().claude).toBe(true);
    expect(x.asked[0][0]).not.toContain("agents-backups"); // the file already held our hooks: no copy is made, none is claimed
  });
  it("claims « A copy is kept » only when a copy will be made", async () => {
    const x = deps(false);
    chmodSync(join(x.home, "support"), 0o777); // a support folder others can write to: no backup
    try {
      makeAgentsPort(x.d).act("agentClaude");
      await tick();
    } finally { chmodSync(join(x.home, "support"), 0o700); }
    expect(x.asked[0][0]).not.toContain("agents-backups");
    expect(x.asked[0][0]).not.toContain("copie");
    const foreign = deps(false);
    mkdirSync(join(foreign.home, "support", "agents-backups"), { mode: 0o700 });
    writeFileSync(join(foreign.home, "support", "agents-backups", "claude.grand-sage-backup"), "{}\n", { mode: 0o600 }); // not ours
    makeAgentsPort(foreign.d).act("agentClaude");
    await tick();
    expect(foreign.asked[0][0]).not.toContain("copie");
  });
  it("the generic agent's details name the docs without a relative path that means nothing in the installed app", () => {
    const x = deps(true);
    makeAgentsPort(x.d).act("agentGenerique");
    expect(x.shown[0][1]).toContain("docs/agents.md dans le dépôt");
  });
});

describe("agents menu errors", () => {
  it("says a failed save instead of swallowing it, without any path", () => {
    const x = deps(true, { saveAgents: () => { throw new Error("EACCES /Users/u/secret"); } });
    const port = makeAgentsPort(x.d);
    port.act("agentsPause");
    port.act("surveillance");
    expect(x.shown.map((s) => s[0])).toEqual([expect.stringContaining("Impossible de modifier"), expect.stringContaining("Impossible de modifier")]);
    expect(JSON.stringify(x.shown)).not.toContain("/Users/u/secret");
  });
  it("says the 50 projects limit", () => {
    const x = deps(true);
    x.d.settings = () => ({ agentsPause: false, surveillance: Array.from({ length: 50 }, (_, i) => `/Users/u/p${i}`) });
    makeAgentsPort(x.d).act("surveillance");
    expect(x.shown[0][0]).toContain("50");
    expect(x.saved().surveillance).toEqual([]);
  });
  it("generic agent with an unsupported app path shows the refusal and the quoted line", () => {
    const x = deps(true, { runtime: "/Applications/Grand Sagé.app/Contents/MacOS/Grand Sage" });
    makeAgentsPort(x.d).act("agentGenerique");
    expect(x.shown[0][0]).toContain("caractères non pris en charge");
    expect(x.shown[0][1]).toContain("--agent generique");
    expect(x.shown[0][1]).toContain("'/Applications/Grand Sagé.app");
  });
});

describe("menu-pick guard", () => {
  const frame = {};
  const wc = { mainFrame: frame };
  const win = { isDestroyed: () => false, webContents: wc };
  const ok = { sender: wc, senderFrame: frame };
  it("returns a plain key from the main frame, agent or not", () => {
    const g = makePickGuard(win);
    expect(g(ok, "croissance")).toBe("croissance");
    expect(g(ok, "agentClaude")).toBe("agentClaude");
  });
  it("drops a foreign sender or frame before looking at the key, whatever the key", () => {
    const g = makePickGuard(win);
    for (const key of ["agentClaude", "croissance"]) {
      expect(g({ sender: {}, senderFrame: frame }, key)).toBeNull();
      expect(g({ sender: wc, senderFrame: {} }, key)).toBeNull();
      expect(g({ sender: wc, senderFrame: null }, key)).toBeNull();
    }
    expect(makePickGuard({ isDestroyed: () => true, webContents: wc })(ok, "croissance")).toBeNull();
  });
  it("drops arrays, objects with a rigged toString, numbers, null and long strings without converting them", () => {
    const g = makePickGuard(win);
    let converted = 0;
    const rigged = { toString: () => { converted++; return "agentsPause"; }, valueOf: () => { converted++; return "agentsPause"; } };
    for (const key of [["agentsPause"], rigged, 7, null, undefined, "a".repeat(41)]) expect(g(ok, key)).toBeNull();
    expect(converted).toBe(0);
  });
  it("rate-limits agent picks only", () => {
    let now = 0;
    const g = makePickGuard(win, () => now, 3, 1000);
    expect([1, 2, 3, 4].map(() => g(ok, "agentsPause"))).toEqual(["agentsPause", "agentsPause", "agentsPause", null]);
    expect(g(ok, "croissance")).toBe("croissance");
    now = 1500;
    expect(g(ok, "agentsPause")).toBe("agentsPause");
    expect(AGENT_KEYS.has("agentClaude/../x")).toBe(false);
  });
});

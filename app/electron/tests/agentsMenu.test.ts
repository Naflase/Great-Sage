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
    expect(port.status().codex).toBeNull();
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

describe("menu-pick guard", () => {
  const frame = {};
  const wc = { mainFrame: frame };
  const win = { isDestroyed: () => false, webContents: wc };
  it("lets non-agent keys through untouched", () => {
    expect(makePickGuard(win)({ sender: {}, senderFrame: null }, "croissance")).toBe(true);
  });
  it("refuses an agent key from another sender or frame, and unknown kinds never reach an agent key", () => {
    const g = makePickGuard(win);
    expect(g({ sender: {}, senderFrame: frame }, "agentClaude")).toBe(false);
    expect(g({ sender: wc, senderFrame: {} }, "agentClaude")).toBe(false);
    expect(g({ sender: wc, senderFrame: null }, "agentClaude")).toBe(false);
    expect(g({ sender: wc, senderFrame: frame }, "agentClaude")).toBe(true);
    expect(AGENT_KEYS.has("../../etc/passwd")).toBe(false);
    expect(AGENT_KEYS.has("agentClaude/../x")).toBe(false);
  });
  it("rate-limits agent picks", () => {
    let now = 0;
    const g = makePickGuard(win, () => now, 3, 1000);
    const ev = { sender: wc, senderFrame: frame };
    expect([1, 2, 3, 4].map(() => g(ev, "agentsPause"))).toEqual([true, true, true, false]);
    now = 1500;
    expect(g(ev, "agentsPause")).toBe(true);
  });
});

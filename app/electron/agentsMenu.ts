import { addOurHooks, commandLine, MARK, type HookFileKind } from "../core/agentHooks.js";
import { agentLabel, type AgentMenuKey, type AgentState, type AgentsPort, type AgentsStatus } from "../core/agents.js";
import { t } from "../core/i18n.js";
import type { AgentQuestion } from "./agentConfirm.js";
import { agentStatus, applyPlan, backupPath, backupWillBeMade, planConnect, planDisconnect, type AgentFiles, type AgentStatus, type PlanError } from "./agentInstaller.js";

export interface AgentsMenuDeps {
  files: AgentFiles; runtime: string; script: string;
  confirm(o: AgentQuestion): Promise<boolean>;
  inform(message: string, detail: string): void;
  settings(): { agentsPause: boolean; surveillance: string[] };
  saveAgents(v: { pause?: boolean; surveillance?: string[] }): void;
  currentProject(): string | null;
  /** Wired by T14 (file watcher). */
  onSurveillance?(list: string[]): void;
  refresh(): void;
}

/** Allow-list: a tool id only ever becomes a file name or a command argument through this table. */
const AGENT: Record<HookFileKind, string> = { claude: "claude-code", codex: "codex" };
const KIND_OF: Partial<Record<AgentMenuKey, HookFileKind>> = { agentClaude: "claude", agentCodex: "codex" };
export const AGENT_KEYS: ReadonlySet<string> = new Set<AgentMenuKey>(["agentClaude", "agentCodex", "agentGenerique", "agentsPause", "surveillance"]);

const MAX_WATCHED = 50;
const shq = (s: string): string => `'${s.replace(/'/g, "'\\''")}'`;

/**
 * The plans (and so the paths) never leave this closure, in the main process: the screen only ever sends a menu key
 * (an allow-listed AgentMenuKey, anything else changes nothing) and a plan is used once, by the dialog that showed it.
 */
export function makeAgentsPort(d: AgentsMenuDeps): AgentsPort {
  let busy = false; // one dialog at a time
  const name = t("app.name");
  /** The entries to paste by hand; built even when the app path is refused (then quoted, never written by us). */
  const lineFor = (agent: string): string => commandLine(d.runtime, d.script, agent)
    ?? `ELECTRON_RUN_AS_NODE=1 NODE_NO_WARNINGS=1 ${shq(d.runtime)} ${shq(d.script)} --agent ${agent} ${MARK}`;
  const snippet = (kind: HookFileKind): string => {
    const command = lineFor(AGENT[kind]);
    const r = addOurHooks(kind, null, command);
    return r.ok ? r.text : "";
  };
  /** The line Connect writes now, per kind (unsupported app path: absent, then nothing is « to refresh »). */
  const commands = (): Partial<Record<HookFileKind, string>> => Object.fromEntries((["claude", "codex"] as const)
    .flatMap((k) => { const c = commandLine(d.runtime, d.script, AGENT[k]); return c ? [[k, c]] : []; }));
  const refuse = (kind: HookFileKind, reason: PlanError | "change" | "chemin", paste: boolean): void => {
    const detail = [d.files[kind], paste && reason !== "absent" ? snippet(kind) : ""].filter(Boolean).join("\n\n");
    d.inform(t(`ui.agents.refusal.${reason}`, { name }), detail);
  };
  const toggleHooks = async (kind: HookFileKind): Promise<void> => {
    const agent = agentLabel(AGENT[kind]);
    const status = agentStatus(d.files, commands())[kind];
    if (status === null) return refuse(kind, "absent", false);
    if (typeof status === "object") return refuse(kind, status.error, true); // never offers a Connect that would be refused
    const connected = status === true; // "rafraichir": ours point to another app path, Connect refreshes them
    const command = commandLine(d.runtime, d.script, AGENT[kind]);
    if (!connected && !command) return refuse(kind, "chemin", true); // non-ASCII or unsafe app path: write nothing
    const plan = connected ? planDisconnect(kind, d.files) : planConnect(kind, d.files, command!);
    if (plan === null) return;
    if ("error" in plan) return refuse(kind, plan.error, !connected);
    const message = connected
      ? t("agents.dialog.disconnectMessage", { name, file: plan.file })
      : [plan.before === null
        ? t("agents.dialog.createMessage", { name, file: plan.file })
        : backupWillBeMade(plan, d.files) // said only when true: no copy for a file holding our hooks, a foreign backup, an open support folder
          ? t("agents.dialog.connectMessage", { name, file: plan.file, backup: backupPath(d.files, kind) })
          : t("agents.dialog.connectMessageNoCopy", { name, file: plan.file }),
      kind === "codex" ? t("ui.agents.codexTrust") : ""].filter(Boolean).join("\n\n");
    const ok = await d.confirm({ agent, title: t(connected ? "agents.dialog.disconnectTitle" : "agents.dialog.connectTitle", { agent }),
      message, detail: plan.diff, ok: t("agents.dialog.ok") });
    if (!ok) return;
    try {
      applyPlan(plan, d.files);
    } catch (e) {
      if ((e as Error).message === "change") return refuse(kind, "change", false);
      return d.inform(t("ui.agents.erreur"), connected ? d.files[kind] : [d.files[kind], snippet(kind)].join("\n\n")); // EACCES, ENOSPC...
    }
    d.inform(connected ? t("agents.done.disconnect", { agent }) : t(`agents.done.${kind}`), "");
  };
  const run = (job: () => Promise<void>): void => {
    if (busy) return;
    busy = true;
    job().catch(() => {}).finally(() => { busy = false; d.refresh(); });
  };
  const bool = (v: AgentStatus): AgentState => (typeof v === "object" && v !== null ? "manuel" : v);
  return {
    status(): AgentsStatus {
      const s = agentStatus(d.files, commands());
      const projet = d.currentProject();
      return { claude: bool(s.claude), codex: bool(s.codex), pause: d.settings().agentsPause,
        surveillance: projet ? { projet, actif: d.settings().surveillance.includes(projet) } : null };
    },
    act(key: AgentMenuKey): void {
      const kind = KIND_OF[key];
      if (kind) return run(() => toggleHooks(kind));
      if (key === "agentGenerique") {
        const refused = commandLine(d.runtime, d.script, "generique") === null; // unsupported app path: the quoted line is shown by hand
        const detail = t("agents.generic.detail", { command: lineFor("generique") });
        return d.inform(refused ? t("ui.agents.refusal.chemin", { name }) : t("agents.generic.title"), detail);
      }
      // A failed save is said (generic message, never a path or content), not swallowed.
      const save = (v: { pause?: boolean; surveillance?: string[] }): boolean => {
        try { d.saveAgents(v); return true; } catch { d.inform(t("ui.agents.erreur"), ""); return false; }
      };
      if (key === "agentsPause") { if (save({ pause: !d.settings().agentsPause })) d.refresh(); return; }
      if (key !== "surveillance") return;
      const projet = d.currentProject();
      if (!projet) return;
      const list = d.settings().surveillance;
      const next = list.includes(projet) ? list.filter((p) => p !== projet) : [...list, projet];
      if (next.length > MAX_WATCHED) return d.inform(t("ui.agents.limite", { max: MAX_WATCHED }), "");
      if (!save({ surveillance: next })) return;
      d.onSurveillance?.(next);
      d.refresh();
    },
  };
}

interface PickEvent { sender: unknown; senderFrame: unknown }
interface PickWindow { isDestroyed(): boolean; webContents: { mainFrame: unknown } }

/**
 * Guard for the menu-pick channel. Order matters: the sender must be the main window's own main frame (as onboardingIpc)
 * before the key is looked at; a key that is not a short string is dropped with no conversion (no String(), no toString);
 * agent keys are also rate-limited to `max` per `windowMs`. Returns the validated key, or null: no effect at all.
 */
export function makePickGuard(win: PickWindow, now: () => number = Date.now, max = 20, windowMs = 10_000): (event: PickEvent, key: unknown) => string | null {
  const at: number[] = [];
  return (event, key) => {
    if (win.isDestroyed() || event.sender !== win.webContents || event.senderFrame == null || event.senderFrame !== win.webContents.mainFrame) return null;
    if (typeof key !== "string" || key.length > 40) return null;
    if (!AGENT_KEYS.has(key)) return key;
    const t0 = now();
    while (at.length && t0 - at[0] >= windowMs) at.shift();
    if (at.length >= max) return null;
    at.push(t0);
    return key;
  };
}

import { join } from "node:path";
import { addOurHooks, commandLine, MARK, type HookFileKind } from "../core/agentHooks.js";
import { agentLabel, type AgentMenuKey, type AgentsPort, type AgentsStatus } from "../core/agents.js";
import { t } from "../core/i18n.js";
import { agentStatus, applyPlan, backupPath, planConnect, planDisconnect, type AgentFiles, type PlanError } from "./agentInstaller.js";

export interface AgentsMenuDeps {
  files: AgentFiles; runtime: string; script: string;
  confirm(o: { title: string; message: string; detail: string; ok: string }): Promise<boolean>;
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

const shq = (s: string): string => `'${s.replace(/'/g, "'\\''")}'`;

/**
 * The plans (and so the paths) never leave this closure, in the main process: the screen only ever sends a menu key
 * (an allow-listed AgentMenuKey, anything else changes nothing) and a plan is used once, by the dialog that showed it.
 */
export function makeAgentsPort(d: AgentsMenuDeps): AgentsPort {
  let busy = false; // one dialog at a time
  const name = t("app.name");
  /** The entries to paste by hand; built even when the app path is refused (then quoted, never written by us). */
  const snippet = (kind: HookFileKind): string => {
    const command = commandLine(d.runtime, d.script, AGENT[kind])
      ?? `ELECTRON_RUN_AS_NODE=1 NODE_NO_WARNINGS=1 ${shq(d.runtime)} ${shq(d.script)} --agent ${AGENT[kind]} ${MARK}`;
    const r = addOurHooks(kind, null, command);
    return r.ok ? r.text : "";
  };
  const refuse = (kind: HookFileKind, reason: PlanError | "change" | "chemin", paste: boolean): void => {
    const detail = [d.files[kind], paste && reason !== "absent" ? snippet(kind) : ""].filter(Boolean).join("\n\n");
    d.inform(t(`ui.agents.refusal.${reason}`, { name }), detail);
  };
  const toggleHooks = async (kind: HookFileKind): Promise<void> => {
    const agent = agentLabel(AGENT[kind]);
    const status = agentStatus(d.files)[kind];
    if (status === null) return refuse(kind, "absent", false);
    if (typeof status === "object") return refuse(kind, status.error, true); // never offers a Connect that would be refused
    const connected = status;
    const command = commandLine(d.runtime, d.script, AGENT[kind]);
    if (!connected && !command) return refuse(kind, "chemin", true); // non-ASCII or unsafe app path: write nothing
    const plan = connected ? planDisconnect(kind, d.files) : planConnect(kind, d.files, command!);
    if (plan === null) return;
    if ("error" in plan) return refuse(kind, plan.error, !connected);
    const message = connected
      ? t("agents.dialog.disconnectMessage", { name, file: plan.file })
      : [plan.before === null
        ? t("agents.dialog.createMessage", { name, file: plan.file })
        : t("agents.dialog.connectMessage", { name, file: plan.file, backup: backupPath(d.files, kind) }),
      kind === "codex" ? t("ui.agents.codexTrust") : ""].filter(Boolean).join("\n\n");
    const ok = await d.confirm({ title: t(connected ? "agents.dialog.disconnectTitle" : "agents.dialog.connectTitle", { agent }),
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
  const bool = (v: boolean | null | { error: PlanError }): boolean | null => (typeof v === "object" && v !== null ? null : v);
  return {
    status(): AgentsStatus {
      const s = agentStatus(d.files);
      const projet = d.currentProject();
      return { claude: bool(s.claude), codex: bool(s.codex), pause: d.settings().agentsPause,
        surveillance: projet ? { projet, actif: d.settings().surveillance.includes(projet) } : null };
    },
    act(key: AgentMenuKey): void {
      const kind = KIND_OF[key];
      if (kind) return run(() => toggleHooks(kind));
      if (key === "agentGenerique") {
        const command = commandLine(d.runtime, d.script, "generique") ?? "";
        return d.inform(t("agents.generic.title"), t("agents.generic.detail", { command, doc: join("docs", "agents.md") }));
      }
      if (key === "agentsPause") { d.saveAgents({ pause: !d.settings().agentsPause }); return d.refresh(); }
      if (key !== "surveillance") return;
      const projet = d.currentProject();
      if (!projet) return;
      const list = d.settings().surveillance;
      const next = list.includes(projet) ? list.filter((p) => p !== projet) : [...list, projet];
      d.saveAgents({ surveillance: next });
      d.onSurveillance?.(next);
      d.refresh();
    },
  };
}

interface PickEvent { sender: unknown; senderFrame: unknown }
interface PickWindow { isDestroyed(): boolean; webContents: { mainFrame: unknown } }

/**
 * Guard for the menu-pick channel, applied to the agent keys only: the sender must be the main window's own main frame
 * (as onboardingIpc), and at most `max` agent picks per `windowMs`. Other keys pass untouched (existing behaviour).
 */
export function makePickGuard(win: PickWindow, now: () => number = Date.now, max = 20, windowMs = 10_000): (event: PickEvent, key: unknown) => boolean {
  const at: number[] = [];
  return (event, key) => {
    if (typeof key !== "string" || !AGENT_KEYS.has(key)) return true;
    if (win.isDestroyed() || event.sender !== win.webContents || event.senderFrame == null || event.senderFrame !== win.webContents.mainFrame) return false;
    const t0 = now();
    while (at.length && t0 - at[0] >= windowMs) at.shift();
    if (at.length >= max) return false;
    at.push(t0);
    return true;
  };
}

import { agentName } from "./agentBeat.js";

export type HookFileKind = "claude" | "codex";
export const MARK = "--marque grand-sage";
export const HOOK_TIMEOUT_S = 5;
export const MATCHER: Record<HookFileKind, string> = { claude: "Edit|Write|MultiEdit|NotebookEdit", codex: "apply_patch" };
const SAFE_PATH = /^\/[\w ./+@-]+$/;
const EVENTS = ["PostToolUse", "Stop"] as const;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** The shell line both agents run; single-quoted absolute paths checked first, so nothing in them can break out. */
export function commandLine(runtime: string, script: string, agent: string): string | null {
  if (!SAFE_PATH.test(runtime) || !SAFE_PATH.test(script) || agentName(agent) === null) return null;
  return `ELECTRON_RUN_AS_NODE=1 NODE_NO_WARNINGS=1 '${runtime}' '${script}' --agent ${agent} ${MARK}`;
}

export const isOurs = (command: unknown): boolean => typeof command === "string" && command.includes("grand-sage-beat") && command.endsWith(MARK);

type Parsed = { ok: true; root: Json; hooks: Json } | { ok: false; reason: "json" | "forme" };
function parse(text: string | null): Parsed {
  if (text === null || text.trim() === "") return { ok: true, root: {}, hooks: {} };
  let root: unknown;
  try { root = JSON.parse(text); } catch { return { ok: false, reason: "json" }; }
  if (!isObj(root)) return { ok: false, reason: "forme" };
  const hooks = Object.hasOwn(root, "hooks") ? root.hooks : {};
  if (!isObj(hooks)) return { ok: false, reason: "forme" };
  for (const ev of EVENTS) if (Object.hasOwn(hooks, ev) && !Array.isArray(hooks[ev])) return { ok: false, reason: "forme" };
  return { ok: true, root, hooks };
}

export function hasOurHooks(text: string | null): boolean {
  const p = parse(text);
  return p.ok && EVENTS.some((ev) => Array.isArray(p.hooks[ev]) && (p.hooks[ev] as unknown[])
    .some((g) => isObj(g) && Array.isArray(g.hooks) && g.hooks.some((h) => isObj(h) && isOurs(h.command))));
}

export type HookEdit = { ok: true; text: string; changed: boolean } | { ok: false; reason: "json" | "forme" };
const write = (root: Json): string => JSON.stringify(root, null, 2) + "\n";

export function addOurHooks(kind: HookFileKind, text: string | null, command: string): HookEdit {
  const p = parse(text);
  if (!p.ok) return p;
  if (hasOurHooks(text)) return { ok: true, text: text!, changed: false };
  const entry = { type: "command", command, timeout: HOOK_TIMEOUT_S };
  const list = (ev: string): unknown[] => (Array.isArray(p.hooks[ev]) ? (p.hooks[ev] as unknown[]) : []);
  const hooks: Json = { ...p.hooks, PostToolUse: [...list("PostToolUse"), { matcher: MATCHER[kind], hooks: [entry] }], Stop: [...list("Stop"), { hooks: [entry] }] };
  return { ok: true, text: write({ ...p.root, hooks }), changed: true };
}

export function removeOurHooks(text: string): HookEdit {
  const p = parse(text);
  if (!p.ok) return p;
  const hooks: Json = { ...p.hooks };
  let changed = false;
  for (const ev of EVENTS) {
    if (!Array.isArray(hooks[ev])) continue;
    const groups = (hooks[ev] as unknown[]).flatMap((g) => {
      if (!isObj(g) || !Array.isArray(g.hooks)) return [g];
      const left = g.hooks.filter((h) => !(isObj(h) && isOurs(h.command)));
      if (left.length === g.hooks.length) return [g];
      changed = true;
      return left.length ? [{ ...g, hooks: left }] : [];
    });
    if (groups.length) hooks[ev] = groups; else delete hooks[ev];
  }
  if (!changed) return { ok: true, text, changed: false };
  const root: Json = { ...p.root };
  if (Object.keys(hooks).length) root.hooks = hooks; else delete root.hooks;
  return { ok: true, text: write(root), changed: true };
}

/** Line diff (LCS) with `context` lines around changes, « - » removed, « + » added, « … » for skipped lines. */
export function lineDiff(before: string, after: string, context = 2): string {
  const a = before.split("\n");
  const b = after.split("\n");
  if (a.length * b.length > 1_000_000) return b.map((l) => `+ ${l}`).join("\n");
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const ops: Array<[" " | "-" | "+", string]> = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { ops.push([" ", a[i]]); i++; j++; }
    // a tie goes to the removal: « - old » is shown before « + new » (checked by the « diffs lines with context » test)
    else if (i < a.length && (j === b.length || lcs[i + 1][j] >= lcs[i][j + 1])) { ops.push(["-", a[i]]); i++; }
    else { ops.push(["+", b[j]]); j++; }
  }
  const near = ops.map((_, k) => ops.slice(Math.max(0, k - context), k + context + 1).some(([t]) => t !== " "));
  const out: string[] = [];
  ops.forEach(([t, l], k) => { if (near[k]) out.push(`${t} ${l}`); else if (out.at(-1) !== "…") out.push("…"); });
  return out.join("\n");
}

import { agentName } from "./agentBeat.js";

export type HookFileKind = "claude" | "codex";
export const MARK = "--marque grand-sage";
export const HOOK_TIMEOUT_S = 5;
export const MATCHER: Record<HookFileKind, string> = { claude: "Edit|Write|MultiEdit|NotebookEdit", codex: "apply_patch" };
const SAFE_PATH = /^\/[\w ./+@-]+$/;
/** The exact shape `commandLine` produces, anchored at both ends (no `m` flag): a lookalike user hook is never ours. */
const OUR_LINE = /^ELECTRON_RUN_AS_NODE=1 NODE_NO_WARNINGS=1 '\/[\w ./+@-]+' '\/(?:[\w ./+@-]*\/)?grand-sage-beat\.cjs' --agent [a-z][a-z0-9-]{0,19} --marque grand-sage$/;
const EVENTS = ["PostToolUse", "Stop"] as const;
/** Limits on the settings file we agree to rewrite; above them we refuse instead of risking a crash or a lossy rewrite. */
const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_DEPTH = 64;
const MAX_DIFF_CELLS = 1_000_000;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** The shell line both agents run; single-quoted absolute paths checked first, so nothing in them can break out. */
export function commandLine(runtime: string, script: string, agent: string): string | null {
  if (!SAFE_PATH.test(runtime) || !SAFE_PATH.test(script) || agentName(agent) === null) return null;
  const line = `ELECTRON_RUN_AS_NODE=1 NODE_NO_WARNINGS=1 '${runtime}' '${script}' --agent ${agent} ${MARK}`;
  return isOurs(line) ? line : null;
}

export const isOurs = (command: unknown): boolean => typeof command === "string" && OUR_LINE.test(command);

export type HookRefusal = "json" | "forme" | "taille" | "profondeur" | "perte" | "diff";

/**
 * One pass over the raw text: nesting depth, duplicate keys and numbers JSON.parse would change
 * (unsafe integers in any spelling, 1.0e16 included, overflow to Infinity, -0). Never throws, iterative (no recursion on hostile nesting).
 */
function scan(text: string): { deep: boolean; lossy: boolean } {
  const stack: Array<Set<string> | null> = [];
  let expectKey = false;
  let lossy = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      const top = stack.at(-1);
      if (top instanceof Set && expectKey) {
        let key: string;
        try { key = JSON.parse(text.slice(i, j + 1)) as string; } catch { key = text.slice(i, j + 1); }
        if (top.has(key)) lossy = true; else top.add(key);
        expectKey = false;
      }
      i = j;
    } else if (c === "{" || c === "[") {
      stack.push(c === "{" ? new Set() : null);
      if (stack.length > MAX_DEPTH) return { deep: true, lossy };
      expectKey = c === "{";
    } else if (c === "}" || c === "]") {
      stack.pop();
      expectKey = false;
    } else if (c === ",") {
      expectKey = stack.at(-1) instanceof Set;
    } else if (c === "-" || (c >= "0" && c <= "9")) {
      let j = i;
      while (j < text.length && /[-+0-9.eE]/.test(text[j])) j++;
      const tok = text.slice(i, j);
      const n = Number(tok);
      if (!Number.isFinite(n) || Object.is(n, -0) || (Number.isInteger(n) && !Number.isSafeInteger(n))) lossy = true;
      i = j - 1;
    }
  }
  return { deep: false, lossy };
}

type Parsed = { ok: true; root: Json; hooks: Json } | { ok: false; reason: HookRefusal };
function parse(text: string | null): Parsed {
  if (text === null || text.trim() === "") return { ok: true, root: {}, hooks: {} };
  if (text.length > MAX_TEXT_BYTES || new TextEncoder().encode(text).length > MAX_TEXT_BYTES) return { ok: false, reason: "taille" };
  const shape = scan(text);
  if (shape.deep) return { ok: false, reason: "profondeur" };
  let root: unknown;
  try { root = JSON.parse(text); } catch { return { ok: false, reason: "json" }; }
  if (shape.lossy) return { ok: false, reason: "perte" };
  if (!isObj(root)) return { ok: false, reason: "forme" };
  const hooks = Object.hasOwn(root, "hooks") ? root.hooks : {};
  if (!isObj(hooks)) return { ok: false, reason: "forme" };
  for (const ev of EVENTS) if (Object.hasOwn(hooks, ev) && !Array.isArray(hooks[ev])) return { ok: false, reason: "forme" };
  return { ok: true, root, hooks };
}

/** Every hook entry of ours under one event, with the matcher of its group. */
function ourEntries(hooks: Json, ev: string): Array<{ matcher: unknown; command: string; type: unknown; timeout: unknown }> {
  const groups = hooks[ev];
  if (!Array.isArray(groups)) return [];
  return groups.flatMap((g) => (isObj(g) && Array.isArray(g.hooks)
    ? g.hooks.filter((h): h is Json => isObj(h) && isOurs(h.command)).map((h) => ({ matcher: g.matcher, command: h.command as string, type: h.type, timeout: h.timeout }))
    : []));
}

export function hasOurHooks(text: string | null): boolean {
  const p = parse(text);
  return p.ok && EVENTS.some((ev) => ourEntries(p.hooks, ev).length > 0);
}

export type HookEdit = { ok: true; text: string; changed: boolean } | { ok: false; reason: HookRefusal };
const write = (root: Json): string => JSON.stringify(root, null, 2) + "\n";

/** Removes our entries; an event array is dropped only when our removal emptied it (a user's `[]` stays). */
function strip(source: Json): { hooks: Json; changed: boolean } {
  const hooks: Json = { ...source };
  let changed = false;
  for (const ev of EVENTS) {
    if (!Array.isArray(hooks[ev])) continue;
    let evChanged = false;
    const groups = (hooks[ev] as unknown[]).flatMap((g) => {
      if (!isObj(g) || !Array.isArray(g.hooks)) return [g];
      const left = g.hooks.filter((h) => !(isObj(h) && isOurs(h.command)));
      if (left.length === g.hooks.length) return [g];
      evChanged = true;
      return left.length ? [{ ...g, hooks: left }] : [];
    });
    if (!evChanged) continue;
    changed = true;
    if (groups.length) hooks[ev] = groups; else delete hooks[ev];
  }
  return { hooks, changed };
}

/** The new text, refused when its diff against the old one could not be shown exactly. */
function edited(before: string | null, root: Json): HookEdit {
  const text = write(root);
  return diffOps((before ?? "").split("\n"), text.split("\n")) === null ? { ok: false, reason: "diff" } : { ok: true, text, changed: true };
}

/**
 * Unchanged only when both events already hold exactly `command` once (PostToolUse under the kind's matcher)
 * and nothing else of ours; otherwise our entries are removed first and added back, which refreshes an old path
 * and restores a missing event. The caller diffs `text ?? ""` against the returned text.
 */
export function addOurHooks(kind: HookFileKind, text: string | null, command: string): HookEdit {
  const p = parse(text);
  if (!p.ok) return p;
  const post = ourEntries(p.hooks, "PostToolUse");
  const stop = ourEntries(p.hooks, "Stop");
  const same = (e: { command: string; type: unknown; timeout: unknown }): boolean => e.command === command && e.type === "command" && e.timeout === HOOK_TIMEOUT_S;
  if (text !== null && post.length === 1 && stop.length === 1 && same(post[0]) && post[0].matcher === MATCHER[kind] && same(stop[0])) {
    return { ok: true, text, changed: false };
  }
  const base = strip(p.hooks).hooks;
  const entry = { type: "command", command, timeout: HOOK_TIMEOUT_S };
  const list = (ev: string): unknown[] => (Array.isArray(base[ev]) ? (base[ev] as unknown[]) : []);
  // The user's key order is kept, an event our strip emptied included (fromEntries defines keys: an own "__proto__" stays data).
  const hooks: Json = Object.fromEntries(Object.keys(p.hooks).filter((k) => Object.hasOwn(base, k) || (EVENTS as readonly string[]).includes(k)).map((k) => [k, base[k]]));
  hooks.PostToolUse = [...list("PostToolUse"), { matcher: MATCHER[kind], hooks: [entry] }];
  hooks.Stop = [...list("Stop"), { hooks: [entry] }];
  return edited(text, { ...p.root, hooks });
}

export function removeOurHooks(text: string): HookEdit {
  const p = parse(text);
  if (!p.ok) return p;
  const { hooks, changed } = strip(p.hooks);
  if (!changed) return { ok: true, text, changed: false };
  const root: Json = { ...p.root };
  if (Object.keys(hooks).length) root.hooks = hooks; else delete root.hooks;
  return edited(text, root);
}

type Op = [" " | "-" | "+", string];

/** Exact line diff: common prefix and suffix first, then LCS on the middle; null when the middle is too large. */
function diffOps(a: string[], b: string[]): Op[] | null {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const ma = a.slice(pre, a.length - suf);
  const mb = b.slice(pre, b.length - suf);
  const w = mb.length + 1;
  if ((ma.length + 1) * w > MAX_DIFF_CELLS) return null;
  const lcs = new Uint32Array((ma.length + 1) * w);
  for (let i = ma.length - 1; i >= 0; i--) for (let j = mb.length - 1; j >= 0; j--) {
    lcs[i * w + j] = ma[i] === mb[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
  }
  const ops: Op[] = a.slice(0, pre).map((l): Op => [" ", l]);
  let i = 0;
  let j = 0;
  while (i < ma.length || j < mb.length) {
    if (i < ma.length && j < mb.length && ma[i] === mb[j]) { ops.push([" ", ma[i]]); i++; j++; }
    // a tie goes to the removal: « - old » is shown before « + new » (checked by the « diffs lines with context » test)
    else if (i < ma.length && (j === mb.length || lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) { ops.push(["-", ma[i]]); i++; }
    else { ops.push(["+", mb[j]]); j++; }
  }
  for (const l of a.slice(a.length - suf)) ops.push([" ", l]);
  return ops;
}

/**
 * Line diff with `context` lines around changes, « - » removed, « + » added, « … » for skipped lines.
 * Always exact: throws a RangeError rather than show an approximate diff (addOurHooks / removeOurHooks refuse with
 * reason "diff" before producing such a text).
 */
export function lineDiff(before: string, after: string, context = 2): string {
  const ops = diffOps(before.split("\n"), after.split("\n"));
  if (ops === null) throw new RangeError("diff too large to show exactly");
  const changed = ops.map(([t]) => t !== " ");
  const near = ops.map((_, k) => changed.slice(Math.max(0, k - context), k + context + 1).includes(true));
  const out: string[] = [];
  ops.forEach(([t, l], k) => { if (near[k]) out.push(`${t} ${l}`); else if (out.at(-1) !== "…") out.push("…"); });
  return out.join("\n");
}

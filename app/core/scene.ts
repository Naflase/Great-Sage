/** Pure model of the work scene: what Claude touched, placed by depth and folder (spec §2). */
export type SceneStatus = "read" | "edit" | "denied";

export interface SceneItem {
  id: number;
  kind: "file" | "web";
  key: string;
  label: string;
  /** 1–3: depth of the file; 4: beyond the last orbit (the web). */
  ring: 1 | 2 | 3 | 4;
  /** Radians in [0, 2π[, stable for a given path. */
  angle: number;
  status: SceneStatus;
  /** Repeated touches relight the label without moving the node. */
  revision?: number;
  /** Panel line of the last event that touched it. */
  detail: string;
  /** Panel lines of its recent events: a refusal may concern an earlier one (parallel calls). */
  details: string[];
}

export interface SceneEffect {
  id: number;
  kind: "wave" | "pulse" | "spark";
}

export interface Scene {
  items: SceneItem[];
  effects: SceneEffect[];
  seq: number;
}

export const EMPTY_SCENE: Scene = { items: [], effects: [], seq: 0 };
export const MAX_SCENE_ITEMS = 60;
export const MAX_SCENE_EFFECTS = 8;
const SECTORS = 12;

const READ = new Set(["Read"]);
const EDIT = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const SEARCH = new Set(["Grep", "Glob"]);
const WEB = new Set(["WebFetch", "WebSearch"]);

/** FNV-1a, 32 bits: a stable place for a path on every run. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const outside = (path: string) => path.startsWith("/") || path.startsWith("~") || /^[A-Za-z]:[\\/]/.test(path);

export function ringOf(path: string): 1 | 2 | 3 {
  path = path.replaceAll("\\", "/");
  if (outside(path)) return 3;
  const depth = path.split("/").filter(Boolean).length - 1;
  return depth <= 0 ? 1 : depth === 1 ? 2 : 3;
}

/** Sector from the folder (a folder forms a constellation), fine offset from the name. */
export function angleOf(path: string): number {
  path = path.replaceAll("\\", "/");
  const cut = path.lastIndexOf("/");
  const dir = cut < 0 ? "" : path.slice(0, cut);
  const name = path.slice(cut + 1);
  const sector = (2 * Math.PI) / SECTORS;
  return (hash(dir) % SECTORS) * sector + (0.1 + 0.8 * ((hash(name) % 1000) / 1000)) * sector;
}

export function labelOf(path: string, max = 32): string {
  return path.length <= max ? path : `…${path.slice(-(max - 1))}`;
}

function effect(s: Scene, kind: SceneEffect["kind"]): Scene {
  const id = s.seq + 1;
  return { ...s, seq: id, effects: [...s.effects, { id, kind }].slice(-MAX_SCENE_EFFECTS) };
}

export function sceneAdd(s: Scene, e: { tool: string; detail: string; target?: string }): Scene {
  const placed = e.target && (READ.has(e.tool) || EDIT.has(e.tool) || WEB.has(e.tool));
  if (!placed) return effect(s, SEARCH.has(e.tool) ? "wave" : e.tool === "Bash" ? "pulse" : "spark");
  const target = e.target!;
  const web = WEB.has(e.tool);
  const key = `${web ? "w" : "f"}:${target}`;
  const existing = s.items.find((i) => i.key === key);
  const status: SceneStatus = EDIT.has(e.tool) ? "edit" : existing?.status === "edit" ? "edit" : "read";
  const id = existing?.id ?? s.seq + 1;
  const item: SceneItem = existing
    ? { ...existing, revision: (existing.revision ?? 0) + 1, status, detail: e.detail, details: [...existing.details, e.detail].slice(-4) }
    : { id, kind: web ? "web" : "file", key, label: e.tool === "WebSearch" && target.length > 32 ? `${target.slice(0, 31)}…` : labelOf(target), ring: web ? 4 : ringOf(target),
      angle: angleOf(target), status, detail: e.detail, details: [e.detail] };
  const items = [...s.items.filter((i) => i.key !== key), item].slice(-MAX_SCENE_ITEMS);
  return { ...s, items, seq: existing ? s.seq : id };
}

export function sceneDeny(s: Scene, detail: string): Scene {
  for (let k = s.items.length - 1; k >= 0; k--) {
    if (s.items[k].details.includes(detail) && s.items[k].status !== "denied") {
      return { ...s, items: s.items.map((i, n) => (n === k ? { ...i, status: "denied" } : i)) };
    }
  }
  return s;
}

// Turns a raw recording into a committable fixture: players become Joueur1..N#TEST, personal
// and enemy-private fields are deleted, and the output is searched for any original name.
import { gzipSync } from "node:zlib";
import type { RecordedLine } from "../../electron/coach/recorder.js";

export class AnonymiseError extends Error {}

export const FIXTURE_MAX_BYTES = 400 * 1024;
const TAG = "TEST";
const DROPPED_KEYS = new Set(["rawDescription", "fullRunes", "abilities", "runes", "summonerSpells", "skinName", "rawSkinName", "skinID"]);
const EVENT_NAME_KEYS = ["KillerName", "VictimName", "Recipient", "Acer"];
const MIN_NAME = 3;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function parse(body: string): Obj | null {
  try {
    const v: unknown = JSON.parse(body);
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

function strip(v: unknown): void {
  if (Array.isArray(v)) v.forEach(strip);
  else if (isObj(v)) {
    for (const k of Object.keys(v)) {
      if (DROPPED_KEYS.has(k)) delete v[k];
      else strip(v[k]);
    }
  }
}

function strings(v: unknown, out: string[]): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) { out.push(k); strings(x, out); }
  return out;
}

export function anonymise(lines: readonly RecordedLine[], opts: { everyMs?: number; fromMs?: number; toMs?: number } = {}): RecordedLine[] {
  const from = opts.fromMs ?? 0;
  const to = opts.toMs ?? Infinity;
  const every = opts.everyMs ?? 0;
  const kept: RecordedLine[] = [];
  const docs: Obj[] = [];
  let lastT = -Infinity;
  for (const l of lines) {
    if (l.kind === "header") { kept.push({ ...l, anonymised: true }); continue; }
    if (l.t < from || l.t > to) continue;
    if (l.kind === "gap") { kept.push(l); continue; }
    if (l.t - lastT < every) continue;
    const doc = parse(l.body);
    if (!doc) continue;
    lastT = l.t;
    docs.push(doc);
    kept.push({ ...l, body: "" });
  }

  // Every original name -> its placeholder, numbered by first appearance in allPlayers.
  const names = new Map<string, string>();
  const originals = new Set<string>();
  let n = 0;
  const learn = (p: Obj): void => {
    const game = typeof p.riotIdGameName === "string" ? p.riotIdGameName : typeof p.summonerName === "string" ? p.summonerName : null;
    const known = [p.summonerName, p.riotIdGameName, p.riotId].filter((x): x is string => typeof x === "string" && x !== "");
    known.forEach((x) => originals.add(x));
    if (typeof p.riotIdGameName === "string") originals.add(p.riotIdGameName);
    if (typeof p.riotId === "string") p.riotId.split("#").forEach((x) => originals.add(x));
    if (game === null && known.length === 0) return;
    const existing = known.map((x) => names.get(x)).find((x) => x !== undefined);
    const alias = existing ?? `Joueur${++n}`;
    for (const x of known) if (!names.has(x)) names.set(x, alias);
    if (typeof p.riotId === "string") names.set(p.riotId, `${alias}${p.riotId.includes("#") ? `#${TAG}` : ""}`);
  };
  for (const d of docs) {
    if (Array.isArray(d.allPlayers)) d.allPlayers.filter(isObj).forEach(learn);
    if (isObj(d.activePlayer)) learn(d.activePlayer);
  }
  const rename = (v: unknown): unknown => (typeof v === "string" ? names.get(v) ?? v : v);
  const player = (p: Obj): void => {
    for (const k of ["summonerName", "riotId", "riotIdGameName"]) if (k in p) p[k] = rename(p[k]);
    if ("riotIdTagLine" in p) p.riotIdTagLine = TAG;
  };

  const out: RecordedLine[] = [];
  let i = 0;
  for (const l of kept) {
    if (l.kind !== "sample") { out.push(l); continue; }
    const d = docs[i++]!;
    if (isObj(d.activePlayer)) player(d.activePlayer);
    if (Array.isArray(d.allPlayers)) d.allPlayers.filter(isObj).forEach(player);
    const events = isObj(d.events) && Array.isArray(d.events.Events) ? d.events.Events.filter(isObj) : [];
    for (const e of events) {
      for (const k of EVENT_NAME_KEYS) if (k in e) e[k] = rename(e[k]);
      if (Array.isArray(e.Assisters)) e.Assisters = e.Assisters.map(rename);
    }
    strip(d);
    out.push({ ...l, body: JSON.stringify(d) });
  }

  const haystack = out.flatMap((l) => (l.kind === "sample" ? strings(JSON.parse(l.body), []) : [])).join("\n").toLowerCase();
  for (const name of originals) {
    if ([...name].length >= MIN_NAME && haystack.includes(name.toLowerCase())) throw new AnonymiseError("an original player name survives in the output");
  }
  return out;
}

export function fixtureProblems(lines: readonly RecordedLine[]): string[] {
  const problems: string[] = [];
  const head = lines[0];
  if (!head || head.kind !== "header") problems.push("no header first");
  else if (!head.anonymised && !head.synthetic) problems.push("header is neither anonymised nor synthetic");
  const ok = /^Joueur\d{1,2}$/;
  lines.forEach((l, idx) => {
    if (l.kind !== "sample") return;
    const doc = parse(l.body);
    if (!doc) { problems.push(`sample ${idx} is not JSON`); return; }
    const found = strings(doc, []);
    if (DROPPED_KEYS.size > 0 && found.some((s) => DROPPED_KEYS.has(s))) problems.push(`sample ${idx} carries a dropped key`);
    const all = Array.isArray(doc.allPlayers) ? doc.allPlayers.filter(isObj) : [];
    for (const p of all) {
      for (const k of ["summonerName", "riotIdGameName"]) {
        if (typeof p[k] === "string" && !ok.test(p[k])) problems.push(`sample ${idx} has a player name that is not a placeholder`);
      }
    }
  });
  const size = gzipSync(lines.map((l) => JSON.stringify(l)).join("\n")).length;
  if (size > FIXTURE_MAX_BYTES) problems.push(`file is ${size} bytes, over ${FIXTURE_MAX_BYTES}`);
  return [...new Set(problems)];
}

// Turns a raw League client recording into a committable fixture: puuids, ids, names and tags become
// placeholders (the same original always the same placeholder), rune page names are replaced, the
// client's long static lists are cut, and the output is searched for any original string.
// The LCU's own wording of the facts is still « to confirm (T19) »: only the keys listed below are
// known identity carriers, and the search at the end is what catches an identity in any other field.
import { encodeLcuRecording, type LcuRecordedLine } from "../../electron/coach/lcuRecorder.js";
import { AnonymiseError, FIXTURE_MAX_BYTES } from "./anonymise.js";
import type { LcuRead } from "./lcuData.js";

export const STATIC_KEEP = 40;

const PUUID_KEYS: ReadonlySet<string> = new Set(["puuid", "obfuscatedPuuid"]);
// to confirm (plan 24 T14): the end-of-game stats carry gameId, reportGameId, riotIdGameName, riotId and riotIdTagLine.
const ID_KEYS: ReadonlySet<string> = new Set(["summonerId", "accountId", "obfuscatedSummonerId", "gameId", "reportGameId"]);
const NAME_KEYS: ReadonlySet<string> = new Set([
  "gameName", "summonerName", "displayName", "internalName", "summonerInternalName", "playerAlias", "riotIdGameName", "riotId",
]);
// to confirm (T19): chatDetails (the champion-select chat room: its id, password and token) is dropped whole,
// and so is any key that looks like a credential, at any depth.
const DROPPED_KEY = "chatDetails";
const CREDENTIAL_KEY = /password|token|jwt|secret/i;
const isDropped = (k: string): boolean => k === DROPPED_KEY || CREDENTIAL_KEY.test(k);
// A numeric id of at least this many digits is also searched, as a whole token, in the output.
const NUMBER_MIN_DIGITS = 6;   // to confirm (T19): the shortest id of a real recording worth searching for
const TAG_KEYS: ReadonlySet<string> = new Set(["tagLine", "riotIdTagLine"]);
const TAG = "TEST";
const CUT_READS: ReadonlySet<LcuRead> = new Set<LcuRead>(["champions", "items", "perks", "styles"]);
const OWN_PAGE = "Grand Sage";
const REGION_KEYS: ReadonlySet<string> = new Set(["region", "webRegion"]);
const MIN_ORIGINAL = 3;
const PUUID_PLACEHOLDER = /^p\d{43}$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function parse(body: string): { value: unknown } | null {
  try { return { value: JSON.parse(body) as unknown }; } catch { return null; }
}

/** Every string of a value, keys included, in the order met. */
function strings(v: unknown, out: string[]): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) { out.push(k); strings(x, out); }
  return out;
}

export function anonymiseLcu(lines: readonly LcuRecordedLine[]): LcuRecordedLine[] {
  const puuids = new Map<string, string>();
  const ids = new Map<string, number>();
  const names = new Map<string, string>();
  const pages = new Map<string, string>();
  const originals = new Set<string>();   // strings that must not survive
  const tagOriginals = new Set<string>();
  const numbers = new Set<string>();     // numeric ids of six digits or more
  const issued = new Set<string>();      // every placeholder this run gave out
  const pageOriginals = new Set<string>();

  const same = <T>(map: Map<string, T>, key: string, make: (n: number) => T): T => {
    let v = map.get(key);
    if (v === undefined) { v = make(map.size + 1); map.set(key, v); }
    return v;
  };

  const issue = (p: string): string => { issued.add(p); return p; };

  function replace(key: string, v: unknown): unknown {
    if (typeof v === "string" && v !== "") {
      if (PUUID_KEYS.has(key)) { originals.add(v); return issue(same(puuids, v, (n) => `p${String(n).padStart(43, "0")}`)); }
      if (NAME_KEYS.has(key)) { originals.add(v); return issue(same(names, v.toLowerCase(), (n) => `Joueur${n}`)); }
      if (TAG_KEYS.has(key)) { tagOriginals.add(v); return issue(TAG); }
      if (ID_KEYS.has(key)) { originals.add(v); return String(same(ids, v, (n) => n)); }
    } else if (typeof v === "number" && v !== 0 && ID_KEYS.has(key)) {
      if (Number.isSafeInteger(v) && String(Math.abs(v)).length >= NUMBER_MIN_DIGITS) numbers.add(String(Math.abs(v)));
      return same(ids, String(v), (n) => n);
    }
    return v;
  }

  function walk(v: unknown): void {
    if (Array.isArray(v)) v.forEach(walk);
    else if (isObj(v)) {
      for (const k of Object.keys(v)) {
        if (isDropped(k)) { delete v[k]; continue; }
        const x = v[k];
        if (typeof x === "object" && x !== null) walk(x);
        else v[k] = replace(k, x);
      }
    }
  }

  const out: LcuRecordedLine[] = [];
  for (const l of lines) {
    if (l.kind === "header") { out.push({ ...l, anonymised: true }); continue; }
    if (l.kind === "gap") { out.push(l); continue; }
    const doc = parse(l.body);
    if (!doc) continue;
    let value = doc.value;
    if (CUT_READS.has(l.read) && Array.isArray(value)) value = value.slice(0, STATIC_KEEP);
    if (l.read === "pages" && Array.isArray(value)) {
      for (const p of value) {
        if (!isObj(p) || typeof p.name !== "string" || p.name === OWN_PAGE) continue;
        pageOriginals.add(p.name);
        p.name = issue(same(pages, p.name, (n) => `Page ${n}`));
      }
    }
    walk(value);
    out.push({ ...l, body: JSON.stringify(value) });
  }

  const found: string[] = [];
  const texts: string[] = [];
  const regions = new Set<string>();
  const staticNames = new Set<string>();
  const regionValues = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(regionValues);
    else if (isObj(x)) for (const [k, y] of Object.entries(x)) { if (REGION_KEYS.has(k) && typeof y === "string") regions.add(y); else regionValues(y); }
  };
  for (const l of out) {
    if (l.kind !== "sample") continue;
    const v = JSON.parse(l.body) as unknown;
    strings(v, found);
    texts.push(l.body);
    if (l.read === "region") regionValues(v);
    if (CUT_READS.has(l.read) && Array.isArray(v)) {
      for (const e of v) if (isObj(e) && typeof e.name === "string") staticNames.add(e.name.toLowerCase());
    }
  }
  // The client's own preset page names are also the names of its styles: not a leak.
  for (const p of pageOriginals) if (!staticNames.has(p.toLowerCase())) originals.add(p);
  // A tag equal to the region the client reports is not an identity.
  for (const t of tagOriginals) if (!regions.has(t)) originals.add(t);

  const haystack = found.join("\n").toLowerCase();
  for (const name of originals) {
    if ([...name].length < MIN_ORIGINAL || issued.has(name)) continue;
    if (haystack.includes(name.toLowerCase())) throw new AnonymiseError("an original identity survives in the output");
  }
  for (const n of numbers) {
    const token = new RegExp(`(?<!\\d)${n}(?!\\d)`);
    if (texts.some((t) => token.test(t))) throw new AnonymiseError("an original numeric id survives in the output");
  }
  return out;
}

/** Problems that forbid committing a file; [] when it may be committed. */
export function lcuFixtureProblems(lines: readonly LcuRecordedLine[]): string[] {
  const problems: string[] = [];
  const head = lines[0];
  if (!head || head.kind !== "header") problems.push("no header first");
  else if (!head.anonymised && !head.synthetic) problems.push("header is neither anonymised nor synthetic");
  const puuidOf = (v: unknown, idx: number): void => {
    if (Array.isArray(v)) v.forEach((x) => puuidOf(x, idx));
    else if (isObj(v)) {
      for (const [k, x] of Object.entries(v)) {
        if (isDropped(k)) problems.push(`sample ${idx} still holds the credential key ${k === DROPPED_KEY ? k : "(password, token, jwt or secret)"}`);
        if (PUUID_KEYS.has(k) && typeof x === "string" && x !== "" && !PUUID_PLACEHOLDER.test(x)) problems.push(`sample ${idx} has a puuid that is not a placeholder`);
        else puuidOf(x, idx);
      }
    }
  };
  lines.forEach((l, idx) => {
    if (l.kind !== "sample") return;
    const doc = parse(l.body);
    if (!doc) { problems.push(`sample ${idx} is not JSON`); return; }
    puuidOf(doc.value, idx);
  });
  const size = encodeLcuRecording(lines).length;
  if (size > FIXTURE_MAX_BYTES) problems.push(`file is ${size} bytes, over ${FIXTURE_MAX_BYTES}`);
  return [...new Set(problems)];
}

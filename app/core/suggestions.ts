/** What the Sage proposes (spec 3c): nothing is applied without « oui ». */
export type Famille = "reglage" | "projet" | "code";
export type Etat = "nouvelle" | "acceptee" | "refusee" | "faite" | "echouee";
export type Action =
  | { type: "variante"; texte: string }
  | { type: "silence"; ms: number }
  | { type: "confirmation"; niveau?: "toujours" | "risque" | "auto" }
  | { type: "cause"; commande: string }
  /** The next step a report offered (Anticipation / Prédiction): « oui » starts it in the same conversation. */
  | { type: "suite"; commande: string }
  /** A site opened often: « oui » adds it as a shortcut. */
  | { type: "raccourci"; nom: string; url: string }
  /** A backlog line proposed from a cause or a logged error. */
  | { type: "ligne"; texte: string }
  | { type: "code"; source: "backlog" | "log"; ligne: string };

export interface Suggestion {
  id: string;
  cle: string;
  famille: Famille;
  titre: string;
  detail: string;
  etat: Etat;
  date: string;
  maj: string;
  /** When it was proposed by voice (at most once). */
  proposee?: string;
  action: Action;
}

export interface Observations {
  variantes: Record<string, string[]>;
  coupures: string[];
  confirmations: Array<{ date: string; ok: boolean }>;
  /** Hosts opened, with the dates (optional: older files do not have it). */
  sites?: Record<string, string[]>;
}

export const SITE_WINDOW_DAYS = 14;
export const SITES_MAX = 200;

export interface SuggestionsData {
  version: 1;
  items: Suggestion[];
  observations: Observations;
  voix: { derniere: string | null; derniereCode: string | null };
}

export const EMPTY_SUGGESTIONS: SuggestionsData = {
  version: 1, items: [], observations: { variantes: {}, coupures: [], confirmations: [] }, voix: { derniere: null, derniereCode: null },
};
export const MAX_SUGGESTIONS = 100;
export const REFUSAL_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 14;

const age = (iso: string | null | undefined, now: Date) => (iso ? now.getTime() - new Date(iso).getTime() : Infinity);

/** A failed suggestion is not offered again right away: it would fail the same way. */
export const FAILED_DAYS = 7;

export function addSuggestion(d: SuggestionsData, s: Omit<Suggestion, "id" | "etat" | "date" | "maj">, now: Date): SuggestionsData {
  const same = d.items.filter((x) => x.cle === s.cle);
  const blocked = same.some((x) => x.etat === "nouvelle" || x.etat === "acceptee" || x.etat === "faite"
    || (x.etat === "refusee" && age(x.maj, now) < REFUSAL_DAYS * DAY)
    || (x.etat === "echouee" && age(x.maj, now) < FAILED_DAYS * DAY));
  if (blocked) return d;
  const iso = now.toISOString();
  const item: Suggestion = { ...s, id: `${now.getTime().toString(36)}-${d.items.length}`, etat: "nouvelle", date: iso, maj: iso };
  let items = [...d.items, item];
  while (items.length > MAX_SUGGESTIONS) {
    const i = items.findIndex((x) => x.etat !== "nouvelle" && x.etat !== "acceptee");
    items.splice(i >= 0 ? i : 0, 1);
  }
  return { ...d, items };
}

export function setEtat(d: SuggestionsData, id: string, etat: Etat, now: Date): SuggestionsData {
  return { ...d, items: d.items.map((x) => (x.id === id ? { ...x, etat, maj: now.toISOString() } : x)) };
}

/** Voice: at most one a day, one a week for the "code" family; each suggestion is proposed once. */
export function nextToPropose(d: SuggestionsData, now: Date): Suggestion | null {
  if (age(d.voix.derniere, now) < DAY) return null;
  const codeOk = age(d.voix.derniereCode, now) >= 7 * DAY;
  return d.items.find((x) => x.etat === "nouvelle" && !x.proposee && (x.famille !== "code" || codeOk)) ?? null;
}

export function markProposed(d: SuggestionsData, id: string, now: Date): SuggestionsData {
  const iso = now.toISOString();
  const code = d.items.find((x) => x.id === id)?.famille === "code";
  return {
    ...d, items: d.items.map((x) => (x.id === id ? { ...x, proposee: iso } : x)),
    voix: { derniere: iso, derniereCode: code ? iso : d.voix.derniereCode },
  };
}

export function observe(d: SuggestionsData, o: { variante?: string; coupure?: true; confirmation?: boolean; site?: string }, now: Date): SuggestionsData {
  const keep = (dates: string[]) => dates.filter((x) => age(x, now) <= KEEP_DAYS * DAY);
  const iso = now.toISOString();
  const variantes = Object.fromEntries(Object.entries(d.observations.variantes)
    .map(([k, v]) => [k, keep(v)] as const).filter(([, v]) => v.length));
  if (o.variante) variantes[o.variante] = [...(variantes[o.variante] ?? []), iso];
  const coupures = [...keep(d.observations.coupures), ...(o.coupure ? [iso] : [])];
  const confirmations = [...d.observations.confirmations.filter((c) => age(c.date, now) <= KEEP_DAYS * DAY),
    ...(o.confirmation === undefined ? [] : [{ date: iso, ok: o.confirmation }])];
  const sites = Object.fromEntries(Object.entries(d.observations.sites ?? {})
    .map(([k, v]) => [k, v.filter((x) => age(x, now) <= SITE_WINDOW_DAYS * DAY)] as const).filter(([, v]) => v.length));
  if (o.site) sites[o.site] = [...(sites[o.site] ?? []), iso];
  const hosts = Object.keys(sites);
  if (hosts.length > SITES_MAX) {
    const last = (h: string) => sites[h][sites[h].length - 1];
    hosts.sort((a, b) => last(a).localeCompare(last(b)));
    for (const h of hosts.slice(0, hosts.length - SITES_MAX)) delete sites[h];
  }
  return { ...d, observations: { variantes, coupures, confirmations, sites } };
}

/** A new code suggestion whose backlog line was ticked or removed is done: nobody should work on it any more. */
export function syncBacklog(d: SuggestionsData, backlog: string | null, now: Date): SuggestionsData {
  if (backlog === null) return d;
  const open = new Set([...backlog.matchAll(/^- \[ \] (.+)$/gm)].map((m) => m[1].trim()));
  let next = d;
  for (const x of d.items) {
    if (x.etat === "nouvelle" && x.action.type === "code" && x.action.source === "backlog" && !open.has(x.action.ligne)) {
      next = setEtat(next, x.id, "faite", now);
    }
  }
  return next;
}

/** Asked explicitly (« améliore-toi »): an open suggestion is reused, otherwise one is created even after a refusal or a failure. */
export function requestSuggestion(d: SuggestionsData, s: Omit<Suggestion, "id" | "etat" | "date" | "maj">, now: Date): { data: SuggestionsData; id: string } {
  const open = d.items.find((x) => x.cle === s.cle && x.etat === "nouvelle");
  if (open) return { data: d, id: open.id };
  const iso = now.toISOString();
  const item: Suggestion = { ...s, id: `${now.getTime().toString(36)}-${d.items.length}`, etat: "nouvelle", date: iso, maj: iso };
  return { data: { ...d, items: [...d.items, item].slice(-MAX_SUGGESTIONS) }, id: item.id };
}

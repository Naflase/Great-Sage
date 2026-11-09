import { t, formatCount } from "./i18n.js";
import { norm } from "./quick.js";
import { SITE_WINDOW_DAYS, type Observations } from "./suggestions.js";
import type { Detected } from "./detectors.js";
import { cleanShort } from "./untrusted.js";

export const SITE_VISITS = 5;
export const CHAIN_MAX = 5;
const LINE_MAX = 160;
const DAY = 24 * 60 * 60 * 1000;

// Names that never reach a public host: mDNS, home routers, company networks, and the names RFC 2606 / 6761 / 8375 keep.
const PRIVATE_SUFFIXES = ["local", "lan", "home", "internal", "intranet", "corp", "home.arpa", "test", "invalid", "example", "localhost"];

/**
 * Host of an https URL on a public name, lowercase, without « www. »; null for http, an IP literal (v4 or v6), a
 * single-label name (`xn--` included), localhost, a private-use suffix (.local, .lan, .home.arpa…) or an invalid URL.
 */
export function siteOf(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  if (host.includes(":") || /^\d+(\.\d+){3}$/.test(host)) return null; // [v6] keeps its brackets; v4 comes out normalized
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return null; // two labels at least
  if (PRIVATE_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))) return null;
  return host;
}

// ponytail: only the common two-level public suffixes; an unlisted one (ltd.uk, edu.au…) names the shortcut after its
// suffix's first label. Upgrade path: the Public Suffix List (publicsuffix.org), if a wrong name is ever reported.
const TWO_LEVEL_SUFFIXES = new Set(["co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.jp", "co.nz", "com.br",
  "com.mx", "co.za", "com.tr", "co.kr", "com.cn"]);

/** The registrable label, capitalized: developer.mozilla.org → Mozilla, news.bbc.co.uk → Bbc. */
const siteName = (host: string) => {
  const parts = host.split(".");
  const n = parts.length > 2 && TWO_LEVEL_SUFFIXES.has(parts.slice(-2).join(".")) ? 3 : 2;
  const base = parts[Math.max(0, parts.length - n)];
  return base.charAt(0).toUpperCase() + base.slice(1);
};

export function detectSites(o: Observations, now: Date, shortcuts: Record<string, string>): Detected[] {
  const known = new Set(Object.values(shortcuts).map((v) => siteOf(v)).filter((h): h is string => h !== null));
  const found: Detected[] = [];
  for (const [host, dates] of Object.entries(o.sites ?? {})) {
    const n = dates.filter((d) => now.getTime() - new Date(d).getTime() <= SITE_WINDOW_DAYS * DAY).length;
    if (n < SITE_VISITS || known.has(host) || siteOf(`https://${host}`) !== host) continue;
    const nom = siteName(host);
    found.push({ cle: `raccourci:${host}`, famille: "reglage",
      titre: t("autonomy.shortcutTitle", { nom }), detail: t("autonomy.shortcutDetail", { host, count: formatCount(n) }),
      action: { type: "raccourci", nom, url: `https://${host}` } });
  }
  return found;
}

const oneLine = (s: string): string | null => cleanShort(s.replace(/\s+/g, " ").replace(/[\[\]]/g, ""), LINE_MAX);

/** A backlog line as it may be written to docs/ameliorations.md (one line, no brackets, bounded); null when nothing would survive. */
export const backlogText = (texte: string): string | null => oneLine(texte);

const SITES_PER_PHRASE = 3;

/** Hosts of the https links in the user's phrase (at most 3). */
export function sitesIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/https:\/\/[^\s<>"'«»]+/gi)) {
    const host = siteOf(m[0].replace(/[.,;:!?)]+$/, ""));
    if (host) out.add(host);
    if (out.size >= SITES_PER_PHRASE) break;
  }
  return [...out];
}

/**
 * The site an https WebFetch read: the event's target is the page's host, its detail « WebFetch <url> » says the scheme
 * (an http page is not an https site). Null for any other tool.
 */
export const toolSite = (e: { tool: string; detail: string; target?: string }): string | null =>
  e.tool === "WebFetch" && e.target && /^WebFetch https:\/\//i.test(e.detail) ? siteOf(`https://${e.target}`) : null;

/**
 * Only the Sage's own logged errors become backlog lines. A `cause` is the user's own repeated task command, about their
 * project: it is neither an improvement of the Sage nor text for its (public) repository.
 */
export function backlogLines(found: Detected[]): Detected[] {
  const out: Detected[] = [];
  for (const d of found) {
    const raw = d.action.type === "code" && d.action.source === "log" ? d.action.ligne : null;
    const texte = raw === null ? null : oneLine(raw);
    if (!texte) continue;
    out.push({ cle: `ligne:${d.cle}`, famille: "code", titre: t("autonomy.lineTitle", { texte }),
      detail: t("autonomy.lineDetail"), action: { type: "ligne", texte } });
  }
  return out;
}

export function nextInChain(backlog: string | null, done: readonly string[], chained: number): string | null {
  if (chained >= CHAIN_MAX) return null;
  const seen = new Set(done.map((x) => norm(x)));
  for (const m of (backlog ?? "").matchAll(/^- \[ \] (.+)$/gm)) {
    const ligne = m[1].trim();
    if (!seen.has(norm(ligne))) return ligne;
  }
  return null;
}

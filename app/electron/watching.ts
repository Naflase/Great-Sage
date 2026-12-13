// « je regarde quoi ? »: the title of the video open in a browser, read once, only when the user asks for it.
// Privacy boundary: the fixed scripts give back the title of a video tab and nothing else (never an address, never another
// tab). It goes to the Sage's own screen: not to Claude, not to Codex, not to a log, not to the journal.
import { EXEC_TIMEOUT_MS, type Exec, type TitleAccess } from "./frontApp.js";
import { cleanTitle } from "../core/untrusted.js";
import type { Watching } from "../core/watching.js";

const LSAPPINFO = "/usr/bin/lsappinfo";
const OSASCRIPT = "/usr/bin/osascript";
/** Our own names only: nothing read from the system is ever put into a script. */
const APPS = { Safari: ["name", "current tab"], "Google Chrome": ["title", "active tab"], "Brave Browser": ["title", "active tab"],
  Arc: ["title", "active tab"], "Microsoft Edge": ["title", "active tab"] } as const;
type App = keyof typeof APPS;

/** Pages that play a video: how the address starts, and what it must hold when that is not enough. */
const PAGES: readonly (readonly [string, string?])[] = [["https://www.youtube.com/watch"], ["https://www.youtube.com/shorts/"], ["https://www.youtube.com/live/"],
  ["https://m.youtube.com/watch"], ["https://music.youtube.com/watch"], ["https://www.twitch.tv/"], ["https://www.netflix.com/watch"],
  ["https://www.primevideo.com/", "/detail/"], ["https://www.disneyplus.com/", "/play/"], ["https://www.crunchyroll.com/", "/watch/"]];
const PLAYS = PAGES.map(([start, holds]) => `(u starts with "${start}"${holds ? ` and u contains "${holds}"` : ""})`).join(" or ");

/** First line « 1 » (the tab on screen in its window) or « 0 » (a tab behind), then the title; nothing when no tab plays a video. */
export function watchingScript(app: App): string[] {
  const [title, active] = APPS[app];
  return [
    "on plays(u)", "if u is missing value then return false", `return ${PLAYS}`, "end plays",
    `if application "${app}" is running then`, `tell application "${app}"`,
    "repeat with w in windows", "try", `set t to ${active} of w`,
    `if my plays(URL of t) then return "1" & linefeed & (${title} of t)`, "end try", "end repeat",
    "repeat with w in windows", "try", "set urls to URL of tabs of w",
    "repeat with i from 1 to count of urls",
    `if my plays(item i of urls) then return "0" & linefeed & (${title} of tab i of w)`,
    "end repeat", "end try", "end repeat", "end tell", "end if", 'return ""',
  ];
}

const SITES = /\s[-–|]\s(YouTube(?: Music)?|Twitch|Netflix|Prime Video|Disney\+|Crunchyroll)$/i;

/** « (3) Title - YouTube » → Title, YouTube. */
export function videoOf(raw: unknown): { titre: string; site: string | null } | null {
  const title = cleanTitle(raw)?.replace(/^\(\d+\+?\)\s*/, "");
  if (!title) return null;
  const site = SITES.exec(title);
  const titre = (site ? title.slice(0, site.index) : title).trim();
  // a home page signs with its name alone: no video
  return titre && !SITES.test(` - ${titre}`) ? { titre, site: site?.[1] ?? null } : null;
}

const refused = (e: unknown): boolean => {
  const x = (e ?? {}) as { code?: unknown; stderr?: unknown; message?: unknown };
  return [x.code, x.stderr, x.message].some((v) => String(v ?? "").includes("-1743"));
};

/** Never rejects. Only browsers already running are asked: none is ever started. */
export async function readWatching(exec: Exec, titles: TitleAccess): Promise<Watching> {
  try {
    if ((titles.state() ?? await titles.ask()) !== "oui") return { kind: "refus" };
    const running = await exec(LSAPPINFO, ["visibleProcessList"], EXEC_TIMEOUT_MS);
    const apps = (Object.keys(APPS) as App[]).filter((a) => running.includes(`-"${a.replace(/ /g, "_")}":`));
    let denied = false;
    const found = (await Promise.all(apps.map(async (app) => {
      try {
        const out = await exec(OSASCRIPT, watchingScript(app).flatMap((l) => ["-e", l]), EXEC_TIMEOUT_MS * 2);
        const video = videoOf(out.slice(2));
        return video && /^[01]\n/.test(out) ? { ...video, shown: out[0] === "1" } : null;
      } catch (e) {
        denied ||= refused(e);
        return null;
      }
    }))).filter((v) => v !== null);
    const best = found.find((v) => v.shown) ?? found[0];
    if (best) return { kind: "video", titre: best.titre, site: best.site };
    return { kind: denied ? "refus" : "rien" };
  } catch {
    return { kind: "rien" };
  }
}

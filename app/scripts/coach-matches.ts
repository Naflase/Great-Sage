// Maintainer script, run by hand: `cd app && RIOT_API_KEY=RGAPI-… npm run coach:matches -- [--platform euw1] [--tier EMERALD] [--games 2000]`.
// Fetches public ranked solo games with a Riot developer key and saves each one, identity-free, under data/coach/matchs/
// (ignored by git), the build rows of each game under data/coach/builds/, plus the item prices of their patch. Never run by the app, never shipped. The logic lives in
// scripts/coach/riotFetch.ts and store.ts, which the tests drive with fakes; this file only wires the real clock, network and disk.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveRoot } from "../core/sageRoot.js";
import {
  completeIds, createFetchHttp, createLimiter, createRiot, fetchItemPrices, gather, KEY_SHAPE, KeyRefused, MATCHES_HELP, matchesArgs, riotUrls, summaryLines,
} from "./coach/riotFetch.js";
import { buildsDir, dataDir, ensureDir, readManifest, saveBuildRows, savedBuildIds, saveManifest, saveMatch, savePrices, savedIds } from "./coach/store.js";

const args = matchesArgs(process.argv.slice(2));
if (args.kind === "help") { console.log(MATCHES_HELP); process.exit(0); }
if (args.kind === "error") { console.error(`${args.message}\n\n${MATCHES_HELP}`); process.exit(1); }

const key = process.env.RIOT_API_KEY ?? "";
if (!KEY_SHAPE.test(key)) {
  console.error("RIOT_API_KEY is missing or does not look like a Riot developer key (RGAPI- followed by a UUID).");
  process.exit(1);
}

const root = resolveRoot(dirname(fileURLToPath(import.meta.url)));
const dir = dataDir(root), builds = buildsDir(root);
ensureDir(dir);
ensureDir(builds);
const manifest = readManifest(dir);
if (manifest !== null && (manifest.platform !== args.platform || manifest.tier !== args.tier)) {
  console.error(`The folder already holds ${manifest.platform} ${manifest.tier} games; move or delete it before fetching ${args.platform} ${args.tier}.`);
  process.exit(1);
}
if (manifest !== null) console.log(`continuing patch ${manifest.patch}`);

let stopping = false;
process.on("SIGINT", () => {
  if (stopping) process.exit(130);
  stopping = true;
  console.log("stopping after the current call; what is saved is kept (Ctrl-C again to quit now)");
});

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const riot = createRiot({ key, http: createFetchHttp(), limiter: createLimiter({ now: Date.now, sleep }), sleep, log: (l) => console.log(l) });
const have = completeIds(savedIds(dir), savedBuildIds(builds));   // a game saved before the build rows existed is fetched again for them
let patch = manifest?.patch ?? null;
const writeManifest = (p: string): void =>
  saveManifest(dir, { v: 1, platform: args.platform, tier: args.tier, patch: p, count: savedIds(dir).size, fetchedAt: new Date().toISOString() });

let code = 0;
try {
  const t = await gather({
    riot, urls: riotUrls(args.platform), tier: args.tier, games: args.games, already: have.size, have: (id) => have.has(id),
    patch, stop: () => stopping, log: (l) => console.log(l),
    saveBuild: (id, rows) => saveBuildRows(builds, id, rows),
    save: (m) => {
      saveMatch(dir, m);
      if (patch === null) { patch = m.patch; writeManifest(patch); }   // a first game fixes the folder's patch, even if the run is killed
    },
  });
  patch = t.patch ?? patch;
  for (const line of summaryLines(t)) console.log(line);
  if (t.ended === "stale" || t.ended === "errors") code = 1;   // the run did not end by itself: say so to the shell
} catch (err) {
  code = 1;
  console.error(err instanceof KeyRefused ? `${err.message}: it is wrong, expired or revoked. Games already saved are kept.` : `stopped: ${err instanceof Error ? err.message : "unknown error"}`);
}
if (patch !== null) {
  writeManifest(patch);
  try {
    savePrices(dir, await fetchItemPrices(createFetchHttp(), patch));   // Data Dragon, without the key
    console.log(`saved the item prices of patch ${patch}`);
  } catch (err) {
    code = 1;
    console.error(`could not save the item prices of patch ${patch}: ${err instanceof Error ? err.message : "unknown error"}`);
  }
  console.log(`${savedIds(dir).size} games in the folder`);
}
process.exit(code);

// Maintainer script, run by hand: `cd app && npm run coach:builds`.
// Aggregates the build rows saved by coach:matches (data/coach/builds/) into the pre-game builds table, prints what
// it holds, and writes core/coach/builds.ts only when there is at least one entry; otherwise it writes nothing and
// exits 1. Never run by the app. It sends nothing anywhere, reads no key and no environment but the data folder's root.
import { existsSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { aggregateBuilds, buildsModule } from "../core/coach/buildData.js";
import { resolveRoot } from "../core/sageRoot.js";
import { buildsDir, dataDir, readBuildRows, readCompleted, readManifest, savedIds } from "./coach/store.js";

const HELP = `usage: npm run coach:builds -- [--out FILE]
  Aggregates the build rows of data/coach/builds/ (saved by coach:matches, one file per game) with the manifest and
  the item prices of data/coach/matchs/, prints the number of games, entries and matchups, and writes the table to
  core/coach/builds.ts only when it holds at least one entry (otherwise it writes nothing and exits 1).
  --out FILE  write the table there instead of core/coach/builds.ts
  --help      print this and exit
  It reads local files only and sends nothing anywhere.`;

const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) { console.log(HELP); process.exit(0); }
let out = fileURLToPath(new URL("../core/coach/builds.ts", import.meta.url));
for (let i = 0; i < argv.length; i += 2) {
  if (argv[i] !== "--out" || argv[i + 1] === undefined || argv.length !== 2) {
    console.error(`${argv[i] === "--out" ? "--out needs a file" : `unknown option at position ${i + 1}`}\n\n${HELP}`);   // never echo an argument
    process.exit(1);
  }
  out = resolve(argv[i + 1]);
}

const root = resolveRoot(dirname(fileURLToPath(import.meta.url)));
const matchs = dataDir(root), builds = buildsDir(root);
const manifest = readManifest(matchs);
if (manifest === null) { console.error(`No manifest.json in ${matchs}: run \`npm run coach:matches\` first.`); process.exit(1); }
const completed = readCompleted(matchs, manifest.patch);
if (completed === null) { console.error(`No list of completed items for patch ${manifest.patch} in ${matchs}: run \`npm run coach:matches\` again.`); process.exit(1); }
if (!existsSync(builds)) { console.error(`No build rows in ${builds}: run \`npm run coach:matches\` first.`); process.exit(1); }

const read = readBuildRows(builds, savedIds(matchs));   // only the games whose match file is still there: the rows of an old patch must not be aggregated
const games = read.rows.length / 10;   // a game has ten rows
const file = aggregateBuilds(read.rows, completed, {
  patch: manifest.patch, platform: manifest.platform, tier: manifest.tier, games, builtAt: new Date().toISOString(),
});
const entries = Object.keys(file.entries).length, matchups = Object.keys(file.matchups).length;
console.log(`${games} games, ${entries} entries, ${matchups} matchups (patch ${manifest.patch}, ${manifest.platform} ${manifest.tier})`
  + `${read.unreadable > 0 ? `; ${read.unreadable} unreadable files left out` : ""}`);
if (read.leftOut > 0) console.log(`${read.leftOut} build files left out: their game is not in ${matchs} (rows of another set?)`);
if (entries === 0) {
  console.error("No champion has enough games in one position for an entry. Nothing written.");
  process.exit(1);
}
let text: string;
try {
  text = buildsModule(file);
} catch (err) {
  console.error(`${err instanceof Error ? err.message : "the table is not valid"}. Nothing written.`);
  process.exit(1);
}
writeFileSync(`${out}.tmp`, text);
renameSync(`${out}.tmp`, out);
console.log(`wrote ${out}`);

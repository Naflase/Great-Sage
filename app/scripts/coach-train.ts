// Maintainer script, run by hand: `cd app && npm run coach:train -- [--agree-without-consumables]`.
// Trains the win model on data/coach/matchs/ (see coach:matches), prints the held-out calibration, and writes
// core/coach/winWeights.ts only when the model ships; otherwise it writes nothing and exits 1. Never run by the app.
import { renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveRoot } from "../core/sageRoot.js";
import { dataDir, readManifest, readMatches, readPrices } from "./coach/store.js";
import { calibrationTable, trainArgs, trainModel, TRAIN_HELP } from "./coach/trainRun.js";

const args = trainArgs(process.argv.slice(2));
if (args.kind === "help") { console.log(TRAIN_HELP); process.exit(0); }
if (args.kind === "error") { console.error(`${args.message}\n\n${TRAIN_HELP}`); process.exit(1); }

const dir = dataDir(resolveRoot(dirname(fileURLToPath(import.meta.url))));
const manifest = readManifest(dir);
if (manifest === null) { console.error(`No manifest.json in ${dir}: run \`npm run coach:matches\` first.`); process.exit(1); }
const priced = readPrices(dir, manifest.patch);
if (priced === null) { console.error(`No item prices for patch ${manifest.patch} in ${dir}: run \`npm run coach:matches\` again.`); process.exit(1); }

const read = readMatches(dir);
const matches = read.matches.filter((m) => m.patch === manifest.patch);
console.log(`${matches.length} games of patch ${manifest.patch} (${manifest.platform} ${manifest.tier})`
  + `${read.unreadable > 0 ? `, ${read.unreadable} unreadable files` : ""}${read.matches.length > matches.length ? `, ${read.matches.length - matches.length} of another patch left out` : ""}`);

const report = trainModel({
  matches, prices: priced.prices, consumables: priced.consumables, agreeWithoutConsumables: args.agreeWithoutConsumables,
  meta: { platform: manifest.platform, tier: manifest.tier, patch: manifest.patch }, now: () => new Date(),
});
console.log(`inventory check${args.agreeWithoutConsumables ? " (consumables priced 0)" : ""}: dropped ${report.dropped} of ${matches.length} games`);
console.log(`${report.games} games used, ${report.heldGames} held out; ${report.trainRows} training rows, ${report.heldRows} held-out rows`);
if (report.calibration !== null) for (const line of calibrationTable(report.calibration)) console.log(line);

if (report.module === null) {
  console.error(`${report.problem ?? "the model does not ship"}\nNothing written.`);
  process.exit(1);
}
const file = fileURLToPath(new URL("../core/coach/winWeights.ts", import.meta.url));
writeFileSync(`${file}.tmp`, report.module);
renameSync(`${file}.tmp`, file);
console.log(`wrote ${file}`);

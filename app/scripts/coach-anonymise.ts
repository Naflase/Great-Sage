// `cd app && npm run coach:anonymise -- <in.jsonl.gz> <out.jsonl.gz> [--every ms] [--from ms] [--to ms]`
// Writes nothing when the anonymiser throws or the result is not committable.
import { anonymise, fixtureProblems } from "../core/coach/anonymise.js";
import { readRecording, writeRecording } from "../electron/coach/recorder.js";

const args = process.argv.slice(2);
const flag = (name: string): number | undefined => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = Number(args[i + 1]);
  if (!Number.isFinite(v)) { console.error(`${name} needs a number of milliseconds`); process.exit(1); }
  return v;
};
const files = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
const [input, output] = files;
if (!input || !output) { console.error("usage: coach:anonymise -- <in> <out> [--every ms] [--from ms] [--to ms]"); process.exit(1); }

const out = anonymise(readRecording(input), { everyMs: flag("--every"), fromMs: flag("--from"), toMs: flag("--to") });
const problems = fixtureProblems(out);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
writeRecording(output, out);
console.log(`wrote ${output}`);

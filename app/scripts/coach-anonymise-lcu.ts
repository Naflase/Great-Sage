// `cd app && npm run coach:anonymise-lcu -- <in.jsonl.gz> <out.jsonl.gz>`
// Writes nothing when the anonymiser throws or the result is not committable. Name the output
// lcu-<name>.jsonl.gz and put it in app/core/tests/fixtures/coach/.
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { AnonymiseError } from "../core/coach/anonymise.js";
import { anonymiseLcu, lcuFixtureProblems } from "../core/coach/lcuAnonymise.js";
import { readLcuRecording, writeLcuRecording } from "../electron/coach/lcuRecorder.js";

const [input, output] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!input || !output) { console.error("usage: coach:anonymise-lcu -- <in> <out>"); process.exit(1); }
if (resolve(input) === resolve(output)) { console.error("the output must not be the input"); process.exit(1); }

let out;
try {
  out = anonymiseLcu(readLcuRecording(input));
} catch (e) {
  console.error(e instanceof AnonymiseError ? `refused: ${e.message}` : "could not read the recording");
  process.exit(1);
}
const problems = lcuFixtureProblems(out);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
if (!/(^|\/)lcu-[^/]+\.jsonl\.gz$/.test(output)) console.warn("note: a fixture is named lcu-<name>.jsonl.gz");
mkdirSync(dirname(output), { recursive: true });   // app/core/tests/fixtures/coach/ is not in a clean checkout
writeLcuRecording(output, out);
console.log(`wrote ${output}`);

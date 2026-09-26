import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { loadBrainSettings } from "./settings.js";
import { runTask } from "./task.js";

const command = process.argv.slice(2).join(" ").trim();
if (!command) {
  console.error('Usage : npm run brain -- "analyse ce projet"');
  process.exit(2);
}

const settings = loadBrainSettings();
const rl = createInterface({ input: stdin, output: stdout });
const handle = runTask({
  command,
  settings,
  onEvent: (e) => console.log(JSON.stringify(e)),
  confirmer: async (req) => {
    const what = req.kind === "continue" ? "Continuer la tâche ?" : `${req.reason} — ${req.detail}`;
    const answer = await rl.question(`《問》 ${what} (o/n) `);
    return answer.trim().toLowerCase().startsWith("o");
  },
});
process.on("SIGINT", () => handle.stop());
const outcome = await handle.done;
rl.close();
process.exit(outcome.type === "done" ? 0 : 1);

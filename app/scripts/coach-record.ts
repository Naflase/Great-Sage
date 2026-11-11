// Manual recording of the local League API: `cd app && npm run coach:record`, Ctrl-C to stop.
// Prints only state changes. A TLS failure prints its code and the certificate seen, then exits 2.
import { join } from "node:path";
import { ROOT } from "../brain/settings.js";
import { RIOT_ROOT_CA_PEM } from "../core/coach/riotRootCa.js";
import { createLiveClient } from "../electron/coach/liveClient.js";
import { createRecorder } from "../electron/coach/recorder.js";

const client = createLiveClient({ ca: RIOT_ROOT_CA_PEM });
const recorder = createRecorder({ dir: join(ROOT, "data/coach/enregistrements"), peer: () => client.peer() });
let state = "";
const say = (s: string): void => { if (s !== state) { state = s; console.log(s); } };

function finish(code: number): never {
  const p = recorder.stop();
  client.close();
  if (p) console.log(`saved ${p}`);
  process.exit(code);
}
process.on("SIGINT", () => finish(0));

for (;;) {
  const r = await client.get();
  if (r.kind === "tls") {
    console.error(`TLS failure ${r.code}`, r.peer ?? "(no certificate seen)");
    finish(2);
  }
  recorder.offer(r, Date.now());
  say(recorder.path ? `recording to ${recorder.path}` : "waiting for a game");
  await new Promise((res) => setTimeout(res, 1000));
}

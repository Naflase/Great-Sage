import { homedir } from "node:os";
import { dirname } from "node:path";
import { TOKEN_FILE, postLocal, readTokenFile } from "../core/beatTransport.js";
import {
  DEADLINE_MS, RECENTS_FILE, agentConnected, appSettingsFile, fileRecents, gitCheckIgnored, gitProbe, readPause, readStdin, runAgentBeat,
} from "./agentBeatCli.js";

// grand-sage-beat: run by an agent hook (ELECTRON_RUN_AS_NODE=1 <Grand Sage> grand-sage-beat.cjs --agent <name>). Always exits 0, prints nothing.
// Hard cap: whatever is still pending after DEADLINE_MS (slow stdin then slow Sage), the process leaves, so a hook never holds its agent past 2 s.
setTimeout(() => process.exit(0), DEADLINE_MS).unref();
void runAgentBeat(process.argv.slice(2), {
  readStdin: (max, ms) => readStdin(max, ms), readToken: () => readTokenFile(TOKEN_FILE), post: (u, t, b) => postLocal(u, t, b, 1_500),
  probe: gitProbe, home: homedir(), now: Date.now, recents: fileRecents(RECENTS_FILE),
  ignored: (project, rel) => gitCheckIgnored(project, rel), connected: (agent) => agentConnected(homedir(), agent),
  paused: () => readPause(appSettingsFile(dirname(process.argv[1] ?? "."))),
}).finally(() => process.exit(0));

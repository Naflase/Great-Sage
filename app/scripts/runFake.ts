import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const electron = require("electron") as string;
const child = spawn(electron, ["."], {
  env: { ...process.env, SAGE_FAKE: "1" },
  stdio: "inherit",
});

child.once("error", (error) => {
  process.stderr.write(`Unable to start Electron: ${error.message}\n`);
  process.exitCode = 1;
});
child.once("exit", (code) => {
  process.exitCode = code ?? 1;
});

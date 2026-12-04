import { app } from "electron";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type FoundRoot, PICKED_ROOT_FILE, findRoot } from "../core/sageRoot.js";

// First import of main.ts: runs before brain/settings.ts computes ROOT. A folder picked at first launch (public build)
// lives in userData, which only Electron knows: it reaches ROOT through SAGE_ROOT (children such as the voice runtime
// and the agent hooks of Claude tasks inherit it too). SAGE_ROOT and a personal build's sage-root.json keep priority.

/** userData/project-root.json: the project folder picked at first launch. */
export const pickedRootFile = join(app.getPath("userData"), PICKED_ROOT_FILE);

/** Fake mode only (e2e): behave like a public app with no folder yet. */
const forcePicker = process.env.SAGE_FAKE === "1" && process.env.SAGE_ROOT_PICKER === "1";

/** null: no project folder at all; main.ts opens the folder picker before anything reads ROOT. */
export const rootFound: FoundRoot | null = forcePicker ? null
  : findRoot(dirname(fileURLToPath(import.meta.url)), process.env, { pickedFile: pickedRootFile });

if (rootFound?.source === "picked") process.env.SAGE_ROOT = rootFound.root;

// First step of `npm run build`: writes the fingerprint of the sources in dist/. Taken before the compilation, so a file
// changed during the build gives a needless update later, never a false « déjà à jour ». Unreadable sources: no stamp.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { STAMP_FILE, sourceFingerprint } from "../electron/updateCheck.js";

const APP_DIR = join(import.meta.dirname, "..");
const file = join(APP_DIR, STAMP_FILE);
rmSync(file, { force: true });
const fingerprint = sourceFingerprint(APP_DIR);
if (fingerprint) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${fingerprint}\n`);
}

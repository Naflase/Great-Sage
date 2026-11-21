// The committed fixtures of the coach live in one folder: `lcu-<name>.jsonl.gz` are League client
// recordings, every other `*.jsonl.gz` is a live-game recording (plan 21). Each family's tests read
// only their own.
import { readdirSync } from "node:fs";
import { join } from "node:path";

export const FIXTURE_DIR = join(import.meta.dirname, "fixtures/coach");

/** Full paths of the committed fixtures of one family; none when the folder does not exist yet. */
export function fixtureFiles(kind: "live" | "lcu", dir: string = FIXTURE_DIR): string[] {
  try {
    return readdirSync(dir).filter((f) => f.endsWith(".jsonl.gz") && f.startsWith("lcu-") === (kind === "lcu")).sort().map((f) => join(dir, f));
  } catch {
    return [];
  }
}

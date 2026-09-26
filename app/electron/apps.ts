import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Where macOS keeps apps: Mail, Notes, Music… live in /System/Applications. */
export const APP_DIRS = ["/Applications", "/System/Applications", "/Applications/Utilities", "/System/Applications/Utilities",
  join(homedir(), "Applications")];

/** Proper name (as on disk) of an installed app, case-insensitive, or null. */
export function findApp(name: string, list: string[] = APP_DIRS.flatMap(safeList)): string | null {
  const wanted = `${name.trim().toLowerCase()}.app`;
  if (!name.trim() || name.includes("/")) return null;
  const hit = list.find((f) => f.toLowerCase() === wanted);
  return hit ? hit.slice(0, -".app".length) : null;
}

function safeList(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

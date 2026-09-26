import { readdirSync } from "node:fs";

/** Proper name of an app installed in /Applications (case-insensitive), or null. */
export function findApp(name: string, list: string[] = safeList("/Applications")): string | null {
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

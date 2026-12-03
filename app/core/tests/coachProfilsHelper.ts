import { afterAll, beforeAll } from "vitest";
import { WITHDRAWN, type CoachFunction } from "../coach/settings.js";

/**
 * « profils » is in the shipped WITHDRAWN set (Riot: no development key in a public product). The tests of the profiles' code
 * paths, and the tests whose menus list every function, run with it allowed again; each test file has its own module copy of
 * WITHDRAWN, so nothing leaks between files. The tests of the withdrawal itself call `withProfilsWithdrawn`.
 */
export function allowProfils(): void {
  const set = WITHDRAWN as Set<CoachFunction>;
  beforeAll(() => { set.delete("profils"); });
  afterAll(() => { set.add("profils"); });
}

/** Runs `body` (awaited when it is async) with « profils » withdrawn, as shipped, and puts the file's setting back. */
export async function withProfilsWithdrawn(body: () => unknown): Promise<void> {
  const set = WITHDRAWN as Set<CoachFunction>;
  const had = set.has("profils");
  set.add("profils");
  try { await body(); } finally { if (!had) set.delete("profils"); }
}

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, type ElectronApplication } from "playwright";
import { it as base } from "vitest";
import { makeCodec, readData } from "../core/secureFile.js";

/** Data key of every fake-mode test run (encryption at rest); never a real key. */
export const TEST_DATA_KEY_HEX = "5a".repeat(32);
/** A protected data file (memoire, journal, travail, suggestions, identite, progression) as the app wrote it, decrypted with the test key. */
export const readDataFile = (path: string): string => readData(path, { codec: makeCodec(Buffer.from(TEST_DATA_KEY_HEX, "hex")) });

/** The committed settings.json: the user's own choices (display, learn mode, orb) never change what a test sees. */
const committed = (): string => execFileSync("git", ["show", "HEAD:settings.json"], { cwd: join(import.meta.dirname, "..", ".."), encoding: "utf8" });

/** Fake-mode environment where every state file lives in the test's own temp dir (main.ts would otherwise share $TMPDIR/sage-fake-*.json between tests). */
export function fakeEnv(dir: string, extra: Record<string, string> = {}): Record<string, string> {
  if (!existsSync(join(dir, "settings.json"))) writeFileSync(join(dir, "settings.json"), committed()); // main.ts copies the repository's otherwise
  const inherited = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));
  return {
    ...inherited, SAGE_FAKE: "1", SAGE_E2E_QUIET: "1", SAGE_DATA_KEY_HEX: TEST_DATA_KEY_HEX,
    SAGE_GROWTH_FILE: join(dir, "croissance.json"), SAGE_MEMORY_FILE: join(dir, "memoire.json"),
    SAGE_JOURNAL_FILE: join(dir, "journal.json"), SAGE_SUGGESTIONS_FILE: join(dir, "suggestions.json"),
    SAGE_WORK_FILE: join(dir, "travail.json"), SAGE_BEAT_TOKEN_FILE: join(dir, "battements.json"),
    SAGE_SETTINGS_FILE: join(dir, "settings.json"), SAGE_PROGRESSION_FILE: join(dir, "progression.json"),
    SAGE_RITUALS_FILE: join(dir, "rituels.json"), SAGE_LEARN_FILE: join(dir, "apprentissage.json"),
    SAGE_EXPLAIN_FILE: join(dir, "explications.json"),
    ...extra,
  };
}

/** Writes the run's settings.json (the committed one, with these app keys): { affichage: "scene" } picks the full-screen scene. */
export function writeAppSettings(dir: string, app: Record<string, unknown>): void {
  const base = JSON.parse(committed());
  writeFileSync(join(dir, "settings.json"), JSON.stringify({ ...base, app: { ...base.app, ...app } }));
}

export interface Resources {
  tempDir(prefix: string): string;
  launch: typeof electron.launch;
  close(app: ElectronApplication): Promise<void>;
}

export async function withResources(use: (resources: Resources) => Promise<void>): Promise<void> {
  const dirs: string[] = [];
  const apps = new Set<ElectronApplication>();
  let failure: { error: unknown } | undefined;
  try {
    await use({
      tempDir(prefix) {
        const dir = mkdtempSync(join(tmpdir(), prefix));
        dirs.push(dir);
        return dir;
      },
      async launch(options) {
        // Tests run in French unless a test sets app.language itself: pin the Chromium locale so the machine's own language never leaks in.
        const args = options?.args ?? [];
        const app = await electron.launch(args.some((a) => a.startsWith("--lang=")) ? options! : { ...options!, args: [...args, "--lang=fr"] });
        apps.add(app);
        return app;
      },
      async close(app) {
        try {
          await app.close();
        } finally {
          apps.delete(app);
        }
      },
    });
  } catch (error) {
    failure = { error };
  }
  let closeFailure: { error: unknown } | undefined;
  try {
    const results = await Promise.allSettled([...apps].map((app) => app.close()));
    const failed = results.find((r) => r.status === "rejected");
    if (failed?.status === "rejected") closeFailure = { error: failed.reason };
  } finally {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  }
  if (failure) throw failure.error;
  if (closeFailure) throw closeFailure.error;
}

export const it = base.extend<{ resources: Resources }>({
  resources: async ({}, use) => { await withResources(use); },
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, type ElectronApplication } from "playwright";
import { it as base } from "vitest";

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
        const app = await electron.launch(options);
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

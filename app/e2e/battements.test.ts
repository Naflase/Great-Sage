import { existsSync, readFileSync, statSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { describe, expect } from "vitest";
import { it } from "./resources.js";

const APP = join(import.meta.dirname, "..");

// node:http keeps the local protocol's headers exact (no Origin or Sec-Fetch-Site).
function post(port: number, battements: object[], jeton?: string): Promise<{ status: number; body: string }> {
  const body = JSON.stringify({ battements });
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: "127.0.0.1", port, path: "/battement", method: "POST", setHost: false,
      headers: {
        Host: `127.0.0.1:${port}`, "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body), Connection: "close",
        ...(jeton === undefined ? {} : { Authorization: `Bearer ${jeton}` }),
      },
    }, (res) => {
      let received = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => { received += chunk; });
      res.on("error", reject);
      res.on("end", () => resolve({ status: res.statusCode!, body: received }));
    });
    req.on("error", reject);
    req.setTimeout(5_000, () => req.destroy(new Error("Heartbeat request timed out")));
    req.end(body);
  });
}

// Build first; close the real app before running (single instance).
describe.skipIf(!process.env.RUN_E2E)("battements (fake mode)", () => {
  it("requires the token, refuses .env, and saves exactly two heartbeats on quit", async ({ resources }) => {
    const dir = resources.tempDir("sage-battements-");
    const tokenFile = join(dir, "battements.json");
    const workFile = join(dir, "travail.json");
    const app = await resources.launch({
      args: [APP, `--user-data-dir=${join(dir, "ud")}`],
      env: {
        ...process.env, SAGE_FAKE: "1", SAGE_BEATS: "1", SAGE_DEMO: "",
        SAGE_BEAT_TOKEN_FILE: tokenFile, SAGE_WORK_FILE: workFile,
        SAGE_GROWTH_FILE: join(dir, "croissance.json"), SAGE_MEMORY_FILE: join(dir, "m.json"),
        SAGE_JOURNAL_FILE: join(dir, "j.json"), SAGE_SUGGESTIONS_FILE: join(dir, "s.json"),
        SAGE_SETTINGS_FILE: join(dir, "settings.json"), SAGE_PROJECT_DIR: "/tmp/sage-e2e-projet",
        SAGE_OBJECTIF: "100000000",
      },
    });
    // The token can exist with port 0 briefly before the server finishes listening.
    await expect.poll(() => existsSync(tokenFile) && JSON.parse(readFileSync(tokenFile, "utf8")).port > 0,
      { timeout: 10_000, interval: 50 }).toBe(true);
    expect(statSync(tokenFile).mode & 0o777).toBe(0o600);
    const token = JSON.parse(readFileSync(tokenFile, "utf8"));
    expect(token.version).toBe(1);
    expect(token.jeton).toEqual(expect.any(String));
    expect(token.jeton.length).toBeGreaterThan(0);

    const time = Date.now() - 5 * 60_000;
    const first = { time, project: "/tmp/sage-e2e-projet", file: "src/a.ts", language: "typescript",
      branch: null, isWrite: false, editor: "vscode" };
    const second = { ...first, time: time + 5 * 60_000 };
    expect((await post(token.port, [first])).status).toBe(401);
    const accepted = await post(token.port, [first, second, { ...first, file: ".env" }], token.jeton);
    expect(accepted.status).toBe(200);
    expect(JSON.parse(accepted.body)).toEqual({ recus: 2, refuses: 1 });

    await resources.close(app); // Quit flushes the work holder before exiting.
    const saved = JSON.parse(readFileSync(workFile, "utf8"));
    expect(saved.version).toBe(1);
    expect(saved.battements).toEqual([first, second]);
    expect(saved.battements.some((beat: { file: string }) => beat.file === ".env")).toBe(false);
    expect(JSON.parse(readFileSync(tokenFile, "utf8")).port).toBe(0);
  }, 60_000);
});

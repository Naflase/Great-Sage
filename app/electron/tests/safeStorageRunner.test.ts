import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createSafeStorageRunner } from "../safeStorageRunner.js";

const directories: string[] = [];
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(`encrypted:${value}`),
  decryptString: (value: Buffer) => value.toString().replace(/^encrypted:/, ""),
};

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "sage-safe-storage-"));
  directories.push(dir);
  const path = join(dir, "credentials.json");
  return { path, run: createSafeStorageRunner(storage, path) };
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("createSafeStorageRunner", () => {
  it("persists only encrypted values and reads them back", async () => {
    const { path, run } = setup();
    const secret = "highly-sensitive-key";

    expect(await run("security", ["find-generic-password", "-s", "service", "-a", "account", "-w"])).toEqual({ code: 44, out: "" });
    expect(await run("security", ["add-generic-password", "-U", "-s", "service", "-a", "account", "-w", secret])).toEqual({ code: 0, out: "" });
    expect(readFileSync(path, "utf8")).not.toContain(secret);
    expect(await run("security", ["find-generic-password", "-s", "service", "-a", "account", "-w"])).toEqual({ code: 0, out: secret });
    expect(await run("security", ["delete-generic-password", "-s", "service", "-a", "account"])).toEqual({ code: 0, out: "" });
  });

  it("refuses access when OS-backed encryption is unavailable", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-safe-storage-"));
    directories.push(dir);
    const run = createSafeStorageRunner({ ...storage, isEncryptionAvailable: () => false }, join(dir, "credentials.json"));
    expect(await run("security", ["add-generic-password", "-s", "service", "-a", "account", "-w", "secret"])).toEqual({ code: 1, out: "" });
  });
});

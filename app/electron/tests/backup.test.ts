import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { backup, backupDue, loadBackupConfig, pack, restore, saveBackupConfig, unpack } from "../backup.js";

const KEY = randomBytes(32);
const WORK = JSON.stringify({ version: 1, battements: [{ time: Date.UTC(2026, 8, 29, 8), project: "/Users/u/projet", file: "src/a.ts",
  language: "typescript", branch: "main", isWrite: true, editor: "vscode" }], anciens: {}, dependances: {} }, null, 2) + "\n";
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function world() {
  const root = mkdtempSync(join(tmpdir(), "sage-backup-"));
  const data = join(root, "data");
  mkdirSync(data);
  writeFileSync(join(data, "memoire.json"), JSON.stringify({ faits: ["tu aimes Rust", "secret-projet-X"] }));
  writeFileSync(join(data, "journal.json"), JSON.stringify({ entries: [] }));
  writeFileSync(join(data, ".gitignore"), "*\n");
  const remote = join(root, "remote.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
  const opts = { dataDir: data, workDir: join(root, "work"), remote, key: async () => KEY };
  return { root, data, remote, opts };
}

describe("encryption", () => {
  it("round-trips the files; nothing readable is left in the blob", () => {
    const files = { "memoire.json": '{"faits":["tu aimes Rust"]}' };
    const blob = pack(files, KEY);
    expect(blob.includes(Buffer.from("Rust"))).toBe(false);
    expect(unpack(blob, KEY)).toEqual(files);
  });

  it("refuses a wrong key or a modified blob", () => {
    const blob = pack({ "a.json": "{}" }, KEY);
    expect(() => unpack(blob, randomBytes(32))).toThrow();
    blob[blob.length - 1] ^= 1;
    expect(() => unpack(blob, KEY)).toThrow();
  });
});

describe("backup to GitHub (a local bare repo here)", () => {
  it("pushes only the encrypted file, and keeps a single commit: no history of what was forgotten", async () => {
    const { data, remote, opts } = world();
    expect(await backup(opts)).toMatchObject({ ok: true });
    writeFileSync(join(data, "memoire.json"), JSON.stringify({ faits: ["tu aimes Rust"] })); // « oublie secret-projet-X »
    expect(await backup(opts)).toMatchObject({ ok: true });
    expect(git(remote, "rev-list", "--count", "main")).toBe("1");
    expect(git(remote, "ls-tree", "--name-only", "main")).toBe("memoire.gsm");
    const blob = execFileSync("git", ["show", "main:memoire.gsm"], { cwd: remote });
    expect(blob.includes(Buffer.from("Rust"))).toBe(false);
    expect(Object.keys(unpack(blob, KEY)).sort()).toEqual(["journal.json", "memoire.json"]);
    expect(unpack(blob, KEY)["memoire.json"]).not.toContain("secret-projet-X");
  });

  it("restores on another Mac, and keeps the current data aside first", async () => {
    const { data, opts } = world();
    writeFileSync(join(data, "travail.json"), WORK);
    expect(await backup(opts)).toMatchObject({ ok: true, files: ["journal.json", "memoire.json", "travail.json"] });
    const other = mkdtempSync(join(tmpdir(), "sage-other-"));
    const data2 = join(other, "data");
    mkdirSync(data2);
    writeFileSync(join(data2, "memoire.json"), '{"faits":["ancien"]}');
    const r = await restore({ ...opts, dataDir: data2, workDir: join(other, "work") });
    expect(r).toMatchObject({ ok: true, files: ["journal.json", "memoire.json", "travail.json"] });
    expect(readFileSync(join(data2, "travail.json"), "utf8")).toBe(WORK); // working time restored byte for byte
    expect(JSON.parse(readFileSync(join(data2, "memoire.json"), "utf8")).faits).toContain("tu aimes Rust");
    const aside = readdirSync(data2).find((n) => n.startsWith("avant-restauration-"))!;
    expect(readFileSync(join(data2, aside, "memoire.json"), "utf8")).toContain("ancien");
  });

  it("the onboarding file (the user's name) never travels and is never moved by a restore", async () => {
    const { data, opts } = world();
    writeFileSync(join(data, "onboarding.json"), JSON.stringify({ version: 1, done: true, name: "Zéphyrine" }));
    expect(await backup(opts)).toMatchObject({ ok: true, files: ["journal.json", "memoire.json"] });
    const r = await restore(opts);
    expect(r).toMatchObject({ ok: true, files: ["journal.json", "memoire.json"] });
    expect(readFileSync(join(data, "onboarding.json"), "utf8")).toContain("Zéphyrine");
  });

  it("the identity file never travels, whether it sits outside data/ (the real place) or was dropped inside it", async () => {
    const { root, data, opts } = world();
    const userData = join(root, "userData");
    mkdirSync(userData);
    writeFileSync(join(userData, "identite.json"), JSON.stringify({ version: 1, name: "Zéphyrine", sayName: true }));
    writeFileSync(join(root, "identite.json"), JSON.stringify({ version: 1, name: "Zéphyrine", sayName: true }));
    writeFileSync(join(data, "identite.json"), JSON.stringify({ version: 1, name: "Zéphyrine", sayName: true }));
    const r = await backup(opts);
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.files).not.toContain("identite.json");
    expect(r.ok && r.files).toEqual(["journal.json", "memoire.json"]);
    expect(readFileSync(join(userData, "identite.json"), "utf8")).toContain("Zéphyrine");
  });

  it("the heartbeat token never travels: it lives outside data/", async () => {
    const { root, opts } = world();
    writeFileSync(join(root, "battements.json"), JSON.stringify({ version: 1, port: 0, jeton: "a".repeat(64) }));
    const r = await backup(opts);
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.files).not.toContain("battements.json");
  });

  it("nothing to restore, or a wrong key: the data is left untouched", async () => {
    const { opts, data } = world();
    expect(await restore(opts)).toMatchObject({ ok: false });
    await backup(opts);
    const before = readFileSync(join(data, "memoire.json"), "utf8");
    expect(await restore({ ...opts, key: async () => randomBytes(32) })).toMatchObject({ ok: false });
    expect(readFileSync(join(data, "memoire.json"), "utf8")).toBe(before);
    expect(readdirSync(data).some((n) => n.startsWith("avant-restauration-"))).toBe(false);
  });

  it("a push failure is reported, never thrown", async () => {
    const { opts } = world();
    const r = await backup({ ...opts, remote: join(opts.workDir, "nowhere.git") });
    expect(r.ok).toBe(false);
    expect(existsSync(opts.dataDir)).toBe(true);
  });
});

describe("schedule and settings", () => {
  it("a backup is due once a day", () => {
    const now = new Date("2026-09-28T10:00:00Z");
    expect(backupDue(null, now)).toBe(true);
    expect(backupDue("2026-09-27T12:00:00Z", now)).toBe(false);
    expect(backupDue("2026-09-27T09:59:00Z", now)).toBe(true);
    expect(backupDue("pas une date", now)).toBe(true);
  });

  it("reads the backup settings; none means no backup", () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-cfg-"));
    expect(loadBackupConfig(dir)).toBeNull();
    saveBackupConfig(dir, { remote: "git@github.com:x/y.git", derniere: null });
    expect(loadBackupConfig(dir)).toEqual({ remote: "git@github.com:x/y.git", derniere: null });
    writeFileSync(join(dir, "config.json"), "{abîmé");
    expect(loadBackupConfig(dir)).toBeNull();
  });
});

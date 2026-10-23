import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PLAIN_CODEC, isEncrypted, makeCodec, setDataCodec, writeData } from "../../core/secureFile.js";
import { buildExport, exportFileName, sanitizeSettings, writeExport } from "../dataExport.js";

const NOW = new Date(2026, 9, 11, 14, 5, 0);
let root: string;
let out: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sage-export-"));
  out = join(root, "sortie");
  mkdirSync(out);
  mkdirSync(join(root, "data"));
  setDataCodec(makeCodec(randomBytes(32)));
});
afterEach(() => setDataCodec(PLAIN_CODEC));

const protectedFile = (name: string, value: unknown) => {
  const p = join(root, "data", name);
  writeData(p, JSON.stringify(value));
  return p;
};
const plainFile = (name: string, value: unknown) => {
  const p = join(root, "data", name);
  writeFileSync(p, JSON.stringify(value));
  return p;
};

function input() {
  const settingsPath = join(root, "settings.json");
  writeFileSync(settingsPath, JSON.stringify({
    voice_service: { voice: { speaker: 30 } },
    brain: { projectDir: ".", confirmation: "toujours", apiKey: "sk-secret" },
    app: { hotkey: "CommandOrControl+Shift+Space", python: "runtime/py", beatToken: "tok", elsewhere: "/Users/other/bin/x", home: "~/x",
      inside: join(root, "runtime"), raccourcis: { YouTube: "https://www.youtube.com" } },
  }));
  return {
    root, settingsPath,
    sources: [
      { name: "memoire.json", path: protectedFile("memoire.json", { lecons: ["café de 7 h"] }), protected: true },
      { name: "journal.json", path: protectedFile("journal.json", { entries: [1] }), protected: true },
      { name: "travail.json", path: protectedFile("travail.json", { anciens: {} }), protected: true },
      { name: "suggestions.json", path: protectedFile("suggestions.json", { liste: [] }), protected: true },
      { name: "identite.json", path: protectedFile("identite.json", { name: "Aki" }), protected: true },
      { name: "croissance.json", path: plainFile("croissance.json", { points: 12 }), protected: false },
      { name: "onboarding.json", path: plainFile("onboarding.json", { done: true }), protected: false },
    ],
  };
}

describe("dataExport", () => {
  it("decrypts the protected files and has the documented shape", () => {
    const i = input();
    expect(isEncrypted(readFileSync(i.sources[0].path, "utf8"))).toBe(true);
    const r = writeExport(out, i, { now: () => NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const json = JSON.parse(readFileSync(r.file, "utf8"));
    expect(json).toMatchObject({ format: "grand-sage-export", version: 1, exportedAt: NOW.toISOString(), unreadable: [] });
    expect(Object.keys(json.files).sort()).toEqual(["croissance.json", "identite.json", "journal.json", "memoire.json", "onboarding.json",
      "settings", "suggestions.json", "travail.json"]);
    expect(json.files["memoire.json"]).toEqual({ lecons: ["café de 7 h"] });
    expect(json.files["identite.json"]).toEqual({ name: "Aki" });
    expect(json.files["croissance.json"]).toEqual({ points: 12 });
    expect(r.count).toBe(8);
  });

  it("settings keep app and brain without keys, tokens or paths outside the project", () => {
    const { payload } = buildExport(input(), { now: () => NOW });
    const s = (payload.files as Record<string, any>).settings;
    expect(Object.keys(s).sort()).toEqual(["app", "brain"]);
    expect(s.brain).toEqual({ projectDir: ".", confirmation: "toujours" });
    expect(s.app.hotkey).toBe("CommandOrControl+Shift+Space");
    expect(s.app.python).toBe("runtime/py");
    expect(s.app.inside).toBe(join(root, "runtime"));
    expect(s.app.raccourcis.YouTube).toBe("https://www.youtube.com");
    const text = JSON.stringify(payload);
    for (const bad of ["sk-secret", "tok", "/Users/other", "~/x"]) expect(text, bad).not.toContain(bad);
    expect(sanitizeSettings({ a: { cle_secours: 1, remote: "git@x", x: [{ token: "t", ok: 1 }] } }, root)).toEqual({ a: { cle_secours: 1, x: [{ ok: 1 }] } });
  });

  it("includes rituels.json, decrypted, and reports it when locked", () => {
    const i = input();
    i.sources.push({ name: "rituels.json", path: protectedFile("rituels.json", { prefs: { ville: "Lyon" } }), protected: true });
    const r = writeExport(out, i, { now: () => NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(JSON.parse(readFileSync(r.file, "utf8")).files["rituels.json"]).toEqual({ prefs: { ville: "Lyon" } });
    setDataCodec(makeCodec(randomBytes(32)));
    const locked = writeExport(out, i, { now: () => NOW });
    expect(locked.ok).toBe(true);
    if (locked.ok) expect(JSON.parse(readFileSync(locked.file, "utf8")).unreadable).toContain("rituels.json");
  });

  it("a locked file goes to the unreadable list instead of failing the export", () => {
    const i = input();
    setDataCodec(makeCodec(randomBytes(32))); // another key: every protected file is refused
    const r = writeExport(out, i, { now: () => NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const json = JSON.parse(readFileSync(r.file, "utf8"));
    expect(json.unreadable.sort()).toEqual(["identite.json", "journal.json", "memoire.json", "suggestions.json", "travail.json"]);
    expect(json.files["croissance.json"]).toEqual({ points: 12 });
    expect(json.files["memoire.json"]).toBeUndefined();
    expect(JSON.stringify(json)).not.toContain("café");
  });

  it("an absent file is left out silently, a damaged plain file is reported", () => {
    const i = input();
    i.sources.push({ name: "autre.json", path: join(root, "data", "absent.json"), protected: false });
    writeFileSync(i.sources[5].path, "{not json");
    const { payload, unreadable } = buildExport(i, { now: () => NOW });
    expect(unreadable).toEqual(["croissance.json"]);
    expect((payload.files as object)).not.toHaveProperty("autre.json");
  });

  it("writes atomically with mode 0600 and the dated file name", () => {
    const r = writeExport(out, input(), { now: () => NOW });
    expect(r.ok && r.file).toBe(join(out, "grand-sage-export-2026-10-11-1405.json"));
    expect(exportFileName(new Date(2026, 0, 3, 7, 9))).toBe("grand-sage-export-2026-01-03-0709.json");
    expect(readdirSync(out)).toEqual(["grand-sage-export-2026-10-11-1405.json"]);
    expect(lstatSync(join(out, "grand-sage-export-2026-10-11-1405.json")).mode & 0o777).toBe(0o600);
  });

  it("a failed rename leaves neither the final file nor the temporary one", () => {
    const r = writeExport(out, input(), { now: () => NOW, fs: { renameSync: () => { throw new Error("boom"); } } });
    expect(r).toEqual({ ok: false, reason: "ecriture" });
    expect(readdirSync(out)).toEqual([]);
  });

  it("refuses a destination that is a symlink, a file or missing", () => {
    const link = join(root, "lien");
    symlinkSync(out, link);
    const file = join(root, "fichier");
    writeFileSync(file, "x");
    for (const d of [link, file, join(root, "absent")]) expect(writeExport(d, input(), { now: () => NOW }), d).toEqual({ ok: false, reason: "destination" });
    expect(readdirSync(out)).toEqual([]);
    expect(existsSync(join(root, "absent"))).toBe(false);
  });

  it("refuses when the target file name is a symlink", () => {
    symlinkSync(join(root, "ailleurs"), join(out, "grand-sage-export-2026-10-11-1405.json"));
    expect(writeExport(out, input(), { now: () => NOW })).toEqual({ ok: false, reason: "destination" });
    expect(existsSync(join(root, "ailleurs"))).toBe(false);
  });
});


it("includes both learning files through the protected codec, never raw reads", () => {
  const i = input();
  const names = ["apprentissage.json", "explications.json"];
  for (const name of names) i.sources.push({ name, path: protectedFile(name, { version: 1, marker: "private-learning" }), protected: true });
  const rawRead = (path: any, ...args: any[]) => {
    expect(names.some((n) => path === join(root, "data", n))).toBe(false);
    return (readFileSync as any)(path, ...args);
  };
  const { payload } = buildExport(i, { fs: { readFileSync: rawRead as typeof readFileSync } });
  for (const name of names) {
    expect(isEncrypted(readFileSync(join(root, "data", name), "utf8"))).toBe(true);
    expect((payload.files as Record<string, unknown>)[name]).toEqual({ version: 1, marker: "private-learning" });
  }
  setDataCodec(makeCodec(randomBytes(32)));
  const locked = buildExport(i);
  expect(locked.unreadable).toEqual(expect.arrayContaining(names));
  expect(JSON.stringify(locked.payload)).not.toContain("private-learning");
});

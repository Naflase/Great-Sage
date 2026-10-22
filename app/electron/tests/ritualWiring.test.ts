import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { PROTECTED_DATA_FILES, encryptedCopies } from "../../core/secureFile.js";
import { activityTimes, editorApp, fakeRitualPorts, makeOpenProject } from "../ritualWiring.js";

const DAY = 86_400_000;

describe("editorApp", () => {
  it("maps known editors and falls back to Visual Studio Code", () => {
    expect(editorApp("cursor")).toBe("Cursor");
    expect(editorApp("vscodium")).toBe("VSCodium");
    expect(editorApp("vscode-insiders")).toBe("Visual Studio Code - Insiders");
    expect(editorApp("Visual Studio Code - Insiders")).toBe("Visual Studio Code - Insiders");
    expect(editorApp("vscode")).toBe("Visual Studio Code");
    for (const x of [null, "", "Terminal; rm -rf /", "../../bin/sh", "x".repeat(500)]) expect(editorApp(x)).toBe("Visual Studio Code");
  });
});

describe("makeOpenProject", () => {
  const dir = mkdtempSync(join(tmpdir(), "sage-open-"));
  const sub = join(dir, "mon projet é");
  mkdirSync(sub);
  const setup = (known: string[]) => {
    const exec = vi.fn();
    return { exec, open: makeOpenProject({ known: () => known, exec }) };
  };

  it("opens a known folder with open -a, no shell, the editor mapped", () => {
    const t = setup([sub]);
    t.open(sub, "cursor");
    expect(t.exec.mock.calls).toEqual([["/usr/bin/open", ["-a", "Cursor", sub]]]);
  });

  it("refuses a folder that is not in the offered list, a relative one, a missing one", () => {
    const t = setup([sub, "rel/x", join(dir, "absent")]);
    t.open(join(dir, "other"), "vscode");
    t.open("rel/x", "vscode");
    t.open(join(dir, "absent"), "vscode");
    expect(t.exec).not.toHaveBeenCalled();
  });

  it("never throws and never logs the path when exec fails", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const open = makeOpenProject({ known: () => [sub], exec: () => { throw new Error("boom"); } });
    expect(() => open(sub, null)).not.toThrow();
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});

describe("activityTimes", () => {
  it("gives beat times and journal dates of the last 14 days, in milliseconds", () => {
    const now = Date.UTC(2026, 9, 22, 12);
    const t = activityTimes([{ time: now - DAY }, { time: now - 20 * DAY }], [{ date: new Date(now - 2 * DAY).toISOString() }, { date: "nope" }, { date: new Date(now - 15 * DAY).toISOString() }], now);
    expect(t.sort()).toEqual([now - 2 * DAY, now - DAY]);
  });
});

describe("fake rituals", () => {
  it("search is null, write is a fixed line, snapshot reads a TODO.md without git, settings are the defaults", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-fakeproj-"));
    writeFileSync(join(dir, "TODO.md"), "- [ ] ecrire le test\n- [x] fini\n");
    const p = fakeRitualPorts({ store: { load: () => { throw new Error("unused"); }, save: () => {} }, openProject: () => {}, activity: () => [] });
    expect(await p.search({ ville: null, sujets: [] })).toBeNull();
    expect(await p.write({ kind: "soir" } as never)).toEqual({ jp: "おはよう。", fr: "[rituel] soir" });
    const s = await p.snapshot(dir);
    expect(s?.fichier.map((x) => x.texte)).toEqual(["ecrire le test"]);
    expect(s?.git).toBeNull();
    expect(s?.commits).toEqual([]);
    expect(await p.snapshot(join(dir, "absent"))).toBeNull();
    expect(p.settings()).toEqual({ soir: true, exclus: [] });
    const custom = fakeRitualPorts({ store: p.store, openProject: () => {}, activity: () => [] }, () => ({ soir: false, exclus: ["/x"] }));
    expect(custom.settings()).toEqual({ soir: false, exclus: ["/x"] });
  });
});

describe("rituels.json is a protected file", () => {
  it("is listed as protected, and its set-aside copies are found", () => {
    expect(PROTECTED_DATA_FILES).toContain("rituels.json");
    const dir = mkdtempSync(join(tmpdir(), "sage-copies-"));
    writeFileSync(join(dir, "rituels.json"), "{}");
    writeFileSync(join(dir, "rituels.json.corrompu-2026"), "{}");
    expect(encryptedCopies([join(dir, "rituels.json")])).toContain(join(dir, "rituels.json.corrompu-2026"));
  });
});

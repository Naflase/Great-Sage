import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { defaultPickedFile, findRoot, insideAppBundle, looksLikeRoot, PICKED_ROOT_FILE, readPickedRoot, resolveRoot, pickedRootJson } from "../sageRoot.js";

const BUNDLE_BRAIN = "/Applications/Grand Sage.app/Contents/Resources/app/dist/brain";
const BUNDLE_JSON = "/Applications/Grand Sage.app/Contents/Resources/app/sage-root.json";
const PICKED = "/ud/project-root.json";
const files = (map: Record<string, string>) => (f: string) => map[f] ?? null;
const yes = () => true;
const no = () => false;

describe("findRoot", () => {
  it("takes SAGE_ROOT first, as is", () => {
    expect(findRoot(BUNDLE_BRAIN, { SAGE_ROOT: "/p/sage" }, { read: files({}), pickedFile: PICKED, isRoot: no }))
      .toEqual({ root: "/p/sage", source: "env" });
  });

  it("then the folder a personal build was made for (sage-root.json in the bundle)", () => {
    const read = files({ [BUNDLE_JSON]: '{"root":"/Users/me/sage"}', [PICKED]: '{"root":"/picked"}' });
    expect(findRoot(BUNDLE_BRAIN, {}, { read, pickedFile: PICKED, isRoot: yes })).toEqual({ root: "/Users/me/sage", source: "bundle" });
  });

  it("then the folder the user picked, stored in userData", () => {
    const read = files({ [PICKED]: '{"root":"/Users/u/Great-Sage"}' });
    expect(findRoot(BUNDLE_BRAIN, {}, { read, pickedFile: PICKED, isRoot: yes })).toEqual({ root: "/Users/u/Great-Sage", source: "picked" });
  });

  it("forgets a picked folder that no longer holds the project (moved or deleted)", () => {
    const read = files({ [PICKED]: '{"root":"/Users/u/Great-Sage"}' });
    expect(findRoot(BUNDLE_BRAIN, {}, { read, pickedFile: PICKED, isRoot: no })).toBeNull();
  });

  it("ignores a malformed or relative picked file", () => {
    for (const text of ["{oops", '{"root":3}', '{"root":""}', '{"root":"relative/dir"}', "null"]) {
      expect(findRoot(BUNDLE_BRAIN, {}, { read: files({ [PICKED]: text }), pickedFile: PICKED, isRoot: yes })).toBeNull();
    }
  });

  it("falls back to the repository layout only when running from source", () => {
    expect(findRoot("/r/app/dist/brain", {}, { read: files({}), pickedFile: PICKED, isRoot: no })).toEqual({ root: "/r", source: "repo" });
    expect(findRoot("/r/app/brain", {}, { read: files({}) })).toEqual({ root: "/r", source: "repo" });
  });

  it("finds nothing inside a public app bundle without a picked folder", () => {
    expect(findRoot(BUNDLE_BRAIN, {}, { read: files({}), pickedFile: PICKED, isRoot: yes })).toBeNull();
    expect(findRoot(BUNDLE_BRAIN, {}, { read: files({}) })).toBeNull();
  });

  it("a picked folder wins over the repository layout", () => {
    const read = files({ [PICKED]: '{"root":"/elsewhere"}' });
    expect(findRoot("/r/app/dist/brain", {}, { read, pickedFile: PICKED, isRoot: yes })).toEqual({ root: "/elsewhere", source: "picked" });
  });
});

describe("resolveRoot (always a path)", () => {
  it("reads the picked file when given", () => {
    const read = files({ [PICKED]: '{"root":"/Users/u/Great-Sage"}' });
    expect(resolveRoot(BUNDLE_BRAIN, {}, read, PICKED, yes)).toBe("/Users/u/Great-Sage");
  });
  it("without any root, keeps the old repository-layout guess", () => {
    expect(resolveRoot(BUNDLE_BRAIN, {}, files({}))).toBe("/Applications/Grand Sage.app/Contents/Resources");
  });
});

describe("insideAppBundle", () => {
  it("tells a packaged app from the sources", () => {
    expect(insideAppBundle(BUNDLE_BRAIN)).toBe(true);
    expect(insideAppBundle("/Users/u/Great-Sage/app/dist/brain")).toBe(false);
    expect(insideAppBundle("/Users/u/my.app.folder/app/brain")).toBe(false);
  });
});

describe("picked root file", () => {
  it("lives in the app's userData folder", () => {
    expect(PICKED_ROOT_FILE).toBe("project-root.json");
    expect(defaultPickedFile("/Users/u")).toBe("/Users/u/Library/Application Support/grand-sage-app/project-root.json");
  });
  it("round-trips through its JSON", () => {
    const read = files({ [PICKED]: pickedRootJson("/Users/u/Great-Sage") });
    expect(readPickedRoot(PICKED, read)).toBe("/Users/u/Great-Sage");
    expect(readPickedRoot(PICKED, files({}))).toBeNull();
  });
});

describe("looksLikeRoot", () => {
  const dirs: string[] = [];
  const tmp = () => {
    const d = mkdtempSync(join(tmpdir(), "sage-root-check-"));
    dirs.push(d);
    return d;
  };
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

  it("wants voice/ (a folder) and settings.json (a file)", () => {
    const d = tmp();
    expect(looksLikeRoot(d)).toBe(false);
    mkdirSync(join(d, "voice"));
    expect(looksLikeRoot(d)).toBe(false);
    writeFileSync(join(d, "settings.json"), "{}");
    expect(looksLikeRoot(d)).toBe(true);
  });

  it("refuses a file named voice and a folder named settings.json", () => {
    const d = tmp();
    writeFileSync(join(d, "voice"), "");
    mkdirSync(join(d, "settings.json"));
    expect(looksLikeRoot(d)).toBe(false);
  });

  it("refuses a missing folder and a relative path", () => {
    expect(looksLikeRoot(join(tmpdir(), "sage-nope-does-not-exist"))).toBe(false);
    expect(looksLikeRoot("relative")).toBe(false);
  });
});

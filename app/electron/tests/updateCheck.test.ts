import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Line, UPDATE_CHECK_FAILED, UPDATE_FAILED, updateAvailable, upToDate } from "../../core/lines.js";
import { LATEST_RELEASE_URL, RELEASE_MAX_BYTES, RELEASE_TIMEOUT_MS, STAMP_FILE, type UpdateCheck, checkUpdate, isNewer, latestRelease, makeUpdater, readStamp, releasePage,
  sourceFingerprint } from "../updateCheck.js";

let root: string, appDir: string;
const put = (path: string, text: string) => {
  mkdirSync(dirname(join(appDir, path)), { recursive: true });
  writeFileSync(join(appDir, path), text);
};
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sage-maj-"));
  appDir = join(root, "app");
  for (const f of ["brain/a.ts", "core/b.ts", "core/coach/c.ts", "electron/main.ts", "ui/index.html", "../voice/server.py", "package.json", "package-lock.json",
    "tsconfig.json", "tsconfig.build.json", "scripts/package.ts", "scripts/copyUiAssets.ts", "node_modules/.package-lock.json"]) put(f, `content of ${f}`);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("source fingerprint", () => {
  it("stays the same for the same contents, whatever the dates", () => {
    const before = sourceFingerprint(appDir);
    expect(before).toMatch(/^[0-9a-f]{64}$/);
    utimesSync(join(appDir, "core/b.ts"), 1, 1);
    expect(sourceFingerprint(appDir)).toBe(before);
  });

  it.each<[string, () => void]>([
    ["a changed file", () => put("core/coach/c.ts", "other")],
    ["a new file", () => put("ui/new.ts", "x")],
    ["a deleted file", () => rmSync(join(appDir, "brain/a.ts"))],
    ["a renamed file", () => { rmSync(join(appDir, "core/b.ts")); put("core/b2.ts", "content of core/b.ts"); }],
    ["a dependency", () => put("package-lock.json", "other")],
    ["modules installed after the build", () => put("node_modules/.package-lock.json", "other")],
    ["the build script", () => put("scripts/package.ts", "other")],
    ["the voice service", () => put("../voice/server.py", "other")],
  ])("changes with %s", (_name, change) => {
    const before = sourceFingerprint(appDir);
    change();
    expect(sourceFingerprint(appDir)).toMatch(/^[0-9a-f]{64}$/);
    expect(sourceFingerprint(appDir)).not.toBe(before);
  });

  it("ignores tests, docs, hidden files, caches and the build itself", () => {
    const before = sourceFingerprint(appDir);
    for (const f of ["core/tests/b.test.ts", "e2e/x.test.ts", "brain/README.md", "ui/.DS_Store", "../voice/__pycache__/server.pyc", "../docs/x.md", "dist/x.js"]) put(f, "x");
    expect(sourceFingerprint(appDir)).toBe(before);
  });

  it("is unknown when a source folder or file is missing", () => {
    rmSync(join(appDir, "ui"), { recursive: true });
    expect(sourceFingerprint(appDir)).toBeNull();
    expect(sourceFingerprint(join(root, "nowhere"))).toBeNull();
  });

  it("covers the real project", () => {
    expect(sourceFingerprint(join(import.meta.dirname, "..", ".."))).toMatch(/^[0-9a-f]{64}$/);
  });

  it("reads the stamp of a build; missing or damaged is unknown", () => {
    expect(readStamp(appDir)).toBeNull();
    put(STAMP_FILE, "not a hash");
    expect(readStamp(appDir)).toBeNull();
    put(STAMP_FILE, `${"a".repeat(64)}\n`);
    expect(readStamp(appDir)).toBe("a".repeat(64));
  });

  it("the build writes the stamp before it compiles, and the packaged app keeps it", () => {
    const { scripts } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
    expect(scripts.build.startsWith("tsx scripts/stampBuild.ts && tsc ")).toBe(true);
    expect(scripts.package.startsWith("npm run build && ")).toBe(true);
    expect(STAMP_FILE.startsWith("dist")).toBe(true);
  });
});

const release = (over: object = {}) => JSON.stringify({ tag_name: "v0.2.0", draft: false, prerelease: false, html_url: "https://evil.example/", ...over });
const answering = (body: string, status = 200) => vi.fn<typeof fetch>(async () => new Response(body, { status }));

describe("latest release", () => {
  it("asks GitHub's public API, with nothing personal, no redirect and a timeout", async () => {
    const f = answering(release());
    expect(await latestRelease(f)).toBe("0.2.0");
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/Naflase/Great-Sage/releases/latest");
    expect(url).toBe(LATEST_RELEASE_URL);
    expect(init).toMatchObject({ headers: { accept: "application/vnd.github+json", "user-agent": "great-sage-app" }, redirect: "error" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ["malformed JSON", "{"], ["null", "null"], ["no tag", "{}"], ["a number", release({ tag_name: 2 })],
    ["a command in the tag", release({ tag_name: "v0.1.2; rm" })], ["a path in the tag", release({ tag_name: "v0.1.2/../x" })],
    ["a line break", release({ tag_name: "v0.1.2\n" })], ["no v", release({ tag_name: "0.2.0" })], ["two numbers", release({ tag_name: "v0.2" })],
    ["a huge number", release({ tag_name: "v0.2.99999" })], ["a pre-release tag", release({ tag_name: "v0.2.0-beta.1" })],
    ["a pre-release", release({ prerelease: true })], ["a draft", release({ draft: true })],
    ["an answer over the limit", release({ body: "x".repeat(RELEASE_MAX_BYTES) })], ["an empty answer", ""],
  ])("refuses %s", async (_name, body) => {
    await expect(latestRelease(answering(body))).rejects.toThrow();
  });

  it.each([403, 404, 500])("refuses a status %i", async (status) => {
    await expect(latestRelease(answering(release(), status))).rejects.toThrow(`GitHub ${status}`);
  });

  it("gives up on a server that never answers", async () => {
    const server = createServer(() => { /* never answers */ });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const real = AbortSignal.timeout;
    const asked: number[] = [];
    AbortSignal.timeout = (ms) => { asked.push(ms); return real.call(AbortSignal, 50); };
    try {
      const { port } = server.address() as AddressInfo;
      await expect(latestRelease((_url, init) => fetch(`http://127.0.0.1:${port}/`, init))).rejects.toThrow();
      expect(asked).toEqual([RELEASE_TIMEOUT_MS]);
    } finally {
      AbortSignal.timeout = real;
      server.closeAllConnections();
      server.close();
    }
  });

  it("compares versions as numbers", () => {
    expect(isNewer("0.1.10", "0.1.9")).toBe(true);
    expect(isNewer("1.0.0", "0.9.9")).toBe(true);
    expect(isNewer("0.1.2", "0.1.2")).toBe(false);
    expect(isNewer("0.1.2", "0.2.0")).toBe(false);
    expect(() => isNewer("0.1.2", "dev")).toThrow();
  });
});

describe("checkUpdate", () => {
  const check = (over: Partial<UpdateCheck> = {}) => {
    const c = { personal: false, version: "0.1.2", isCurrent: vi.fn(() => false), latest: vi.fn(async () => "0.2.0"),
      openPage: vi.fn(async (_url: string): Promise<unknown> => undefined), ...over };
    return { c, line: checkUpdate(c) };
  };

  it("personal build: same code says so, anything else rebuilds; GitHub is never asked", async () => {
    const same = check({ personal: true, isCurrent: () => true });
    expect(await same.line).toEqual(upToDate("0.1.2"));
    expect((await same.line)?.fr).toBe("Déjà à jour (version 0.1.2).");
    const other = check({ personal: true });
    expect(await other.line).toBeNull();
    for (const { c } of [same, other]) {
      expect(c.latest).not.toHaveBeenCalled();
      expect(c.openPage).not.toHaveBeenCalled();
    }
  });

  it("public build, newer release: names it and opens its page, built from constants", async () => {
    const { c, line } = check();
    expect(await line).toEqual(updateAvailable("0.2.0"));
    expect(c.openPage).toHaveBeenCalledExactlyOnceWith("https://github.com/Naflase/Great-Sage/releases/tag/v0.2.0");
    expect(releasePage("0.2.0")).toBe("https://github.com/Naflase/Great-Sage/releases/tag/v0.2.0");
    expect(c.isCurrent).not.toHaveBeenCalled();
  });

  it("public build, a browser that does not open: the version is still named", async () => {
    expect(await check({ openPage: async () => { throw new Error("no browser"); } }).line).toEqual(updateAvailable("0.2.0"));
  });

  it.each(["0.1.2", "0.1.1"])("public build, latest %s: already up to date", async (latest) => {
    const { c, line } = check({ latest: async () => latest });
    expect(await line).toEqual(upToDate("0.1.2"));
    expect(c.openPage).not.toHaveBeenCalled();
  });

  it("public build, offline or an unknown own version: the check failed, never « à jour »", async () => {
    expect(await check({ latest: async () => { throw new Error("offline"); } }).line).toBe(UPDATE_CHECK_FAILED);
    expect(await check({ version: "dev" }).line).toBe(UPDATE_CHECK_FAILED);
  });
});

describe("makeUpdater", () => {
  const updater = (check: () => Promise<Line | null>, rebuild = vi.fn((_onFailed: () => void): void => undefined)) => {
    const u = makeUpdater({ check, rebuild, log: () => {} });
    const answers: Line[] = [], states: boolean[] = [];
    return { u, rebuild, answers, states, run: () => u.run((l) => answers.push(l), () => states.push(u.running())) };
  };

  it("an answer builds nothing and gives the state back", async () => {
    const t = updater(async () => upToDate("0.1.2"));
    await t.run();
    expect(t.rebuild).not.toHaveBeenCalled();
    expect(t.answers).toEqual([upToDate("0.1.2")]);
    expect(t.states).toEqual([true, false]);
  });

  it("asked twice, it checks and rebuilds once; a failed build gives the state back, then it can run again", async () => {
    const check = vi.fn(async () => null);
    const t = updater(check);
    await Promise.all([t.run(), t.run()]);
    await t.run(); // still building
    expect(check).toHaveBeenCalledTimes(1);
    expect(t.rebuild).toHaveBeenCalledTimes(1);
    expect(t.answers).toEqual([]);
    expect(t.u.running()).toBe(true);
    t.rebuild.mock.calls[0][0]();
    expect(t.answers).toEqual([UPDATE_FAILED]);
    expect(t.u.running()).toBe(false);
    await t.run();
    expect(t.rebuild).toHaveBeenCalledTimes(2);
  });

  it.each<[string, () => Promise<Line | null>, () => void]>([
    ["a check", async () => { throw new Error("x"); }, () => {}],
    ["a build", async () => null, () => { throw new Error("x"); }],
  ])("%s that throws is a failed update, and gives the state back", async (_name, check, rebuild) => {
    const t = updater(check, vi.fn(rebuild));
    await t.run();
    expect(t.answers).toEqual([UPDATE_FAILED]);
    expect(t.u.running()).toBe(false);
  });
});

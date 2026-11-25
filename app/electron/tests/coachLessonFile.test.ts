import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { lessonsText, NO_LESSONS, withLessons } from "../../core/coach/lessons.js";
import { LESSONS_FILE, lessonFile } from "../coach/lessonFile.js";
import { canWrite, readSmall, writeAtomic } from "../coach/smallFile.js";

// Claim under test: the lessons store reads its file once per launch, never through a symlink and never more than
// LESSONS_FILE_MAX_BYTES; writes it 0600 and atomically; a write that fails answers false and keeps the memory copy.

const DAY = "2026-11-21";
const dirs: string[] = [];
const tmp = (): string => { const d = mkdtempSync(join(tmpdir(), "sage-coach-lessons-")); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

describe("the lessons store", () => {
  it("the file's name", () => {
    expect(LESSONS_FILE).toBe("coach-lessons.json");
  });

  it("a write is read back by the next launch; the file is 0600 and holds only the format", () => {
    const path = join(tmp(), LESSONS_FILE);
    expect(lessonFile(path).read("Garen", DAY)).toEqual([]);   // missing
    expect(lessonFile(path).write("Garen", ["vision", "cs"], DAY)).toBe(true);
    expect(lessonFile(path).read("garen", "2026-11-22")).toEqual(["cs", "vision"]);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readFileSync(path, "utf8")).toBe('{"v":1,"champions":{"garen":{"day":"2026-11-21","points":["cs","vision"]}}}');
    expect(readdirSync(join(path, ".."))).toEqual([LESSONS_FILE]);   // no .tmp left
  });

  it("two writes in one launch keep both champions", () => {
    const path = join(tmp(), LESSONS_FILE);
    const s = lessonFile(path);
    expect(s.write("Garen", ["cs"], DAY)).toBe(true);
    expect(s.write("Annie", ["kp"], DAY)).toBe(true);
    const next = lessonFile(path);
    expect([next.read("Garen", DAY), next.read("Annie", DAY)]).toEqual([["cs"], ["kp"]]);
  });

  it("a symlink at the path to a file outside: read gives [], write replaces the link, the target untouched", () => {
    const outside = join(tmp(), "outside.json");
    const target = lessonsText(withLessons(NO_LESSONS, "Garen", ["cs"], DAY));
    writeFileSync(outside, target);
    const path = join(tmp(), LESSONS_FILE);
    symlinkSync(outside, path);
    const s = lessonFile(path);
    expect(s.read("Garen", DAY)).toEqual([]);
    expect(s.write("Annie", ["kp"], DAY)).toBe(true);
    expect(readFileSync(outside, "utf8")).toBe(target);
    expect(lstatSync(path).isFile()).toBe(true);
    expect(lessonFile(path).read("Annie", DAY)).toEqual(["kp"]);
    expect(lessonFile(path).read("Garen", DAY)).toEqual([]);
  });

  it("a symlink at <path>.tmp: the target untouched, the write done", () => {
    const outside = join(tmp(), "outside.txt");
    writeFileSync(outside, "keep me");
    const path = join(tmp(), LESSONS_FILE);
    symlinkSync(outside, `${path}.tmp`);
    expect(lessonFile(path).write("Garen", ["cs"], DAY)).toBe(true);
    expect(readFileSync(outside, "utf8")).toBe("keep me");
    expect(lessonFile(path).read("Garen", DAY)).toEqual(["cs"]);
    expect(existsSync(`${path}.tmp`)).toBe(false);
  });

  it("a directory at the path: write is false, read answers from memory, no .tmp left", () => {
    const dir = tmp();
    const path = join(dir, LESSONS_FILE);
    mkdirSync(path);
    const s = lessonFile(path);
    expect(s.write("Garen", ["cs"], DAY)).toBe(false);
    expect(s.read("Garen", DAY)).toEqual(["cs"]);   // the reminder still works in this launch
    expect(readdirSync(dir)).toEqual([LESSONS_FILE]);
    expect(statSync(path).isDirectory()).toBe(true);
  });

  it("a missing folder: write is false, never a throw", () => {
    const s = lessonFile(join(tmp(), "nope", LESSONS_FILE));
    expect(s.write("Garen", ["cs"], DAY)).toBe(false);
    expect(s.read("Garen", DAY)).toEqual(["cs"]);
  });

  it("a refused champion or day: false, nothing written", () => {
    const dir = tmp();
    const s = lessonFile(join(dir, LESSONS_FILE));
    expect(s.write("lee sin", ["cs"], DAY)).toBe(false);
    expect(s.write("Garen", ["cs"], "21/11/2026")).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("a file of 9000 bytes reads as empty", () => {
    const path = join(tmp(), LESSONS_FILE);
    const text = lessonsText(withLessons(NO_LESSONS, "Garen", ["cs"], DAY));
    writeFileSync(path, text.slice(0, -1) + " ".repeat(9000 - text.length) + "}");
    expect(statSync(path).size).toBe(9000);
    expect(JSON.parse(readFileSync(path, "utf8"))).toBeTruthy();   // valid JSON, refused for its size only
    expect(lessonFile(path).read("Garen", DAY)).toEqual([]);
    const small = join(tmp(), LESSONS_FILE);
    writeFileSync(small, text);
    expect(lessonFile(small).read("Garen", DAY)).toEqual(["cs"]);
  });

  it("a hostile file reads as empty, never a throw", () => {
    const path = join(tmp(), LESSONS_FILE);
    writeFileSync(path, '{"v":1,"champions":{"__proto__":{"day":"2026-11-21","points":["cs"]}}}');
    const s = lessonFile(path);
    expect(s.read("__proto__", DAY)).toEqual([]);
    expect(s.read("Garen", DAY)).toEqual([]);
  });

  it("the file is read once: deleted after the first read, read still answers", () => {
    const path = join(tmp(), LESSONS_FILE);
    lessonFile(path).write("Garen", ["cs"], DAY);
    const s = lessonFile(path);
    expect(s.read("Garen", DAY)).toEqual(["cs"]);
    rmSync(path);
    expect(s.read("Garen", DAY)).toEqual(["cs"]);
    writeFileSync(path, lessonsText(withLessons(NO_LESSONS, "Annie", ["kp"], DAY)));
    expect(s.read("Annie", DAY)).toEqual([]);   // not read again
  });

  it("the first write reads the file first: the other champions are kept", () => {
    const path = join(tmp(), LESSONS_FILE);
    writeFileSync(path, lessonsText(withLessons(NO_LESSONS, "Annie", ["kp"], DAY)));
    expect(lessonFile(path).write("Garen", ["cs"], DAY)).toBe(true);
    expect(lessonFile(path).read("Annie", DAY)).toEqual(["kp"]);
  });
});

describe("the small-file helpers", () => {
  it("writeAtomic: a leftover regular file at .tmp does not stop the write", () => {
    const path = join(tmp(), "f.json");
    writeFileSync(`${path}.tmp`, "junk", { mode: 0o644 });
    writeAtomic(path, "hello");
    expect(readFileSync(path, "utf8")).toBe("hello");
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(existsSync(`${path}.tmp`)).toBe(false);
  });

  it("writeAtomic: a failed rename throws and removes the tmp", () => {
    const dir = tmp();
    const path = join(dir, "f.json");
    mkdirSync(path);
    expect(() => writeAtomic(path, "hello")).toThrow();
    expect(readdirSync(dir)).toEqual(["f.json"]);
  });

  it("writeAtomic writes a long text whole", () => {
    const path = join(tmp(), "f.json");
    const text = "é".repeat(5000);
    writeAtomic(path, text);
    expect(readFileSync(path, "utf8")).toBe(text);
  });

  it("readSmall: at most maxBytes of a regular file, never through a symlink", () => {
    const dir = tmp();
    const path = join(dir, "f.json");
    writeFileSync(path, "x".repeat(10));
    expect(readSmall(path, 10)).toBe("x".repeat(10));
    expect(readSmall(path, 9)).toBeNull();
    symlinkSync(path, join(dir, "link.json"));
    expect(readSmall(join(dir, "link.json"), 10)).toBeNull();
    mkdirSync(join(dir, "sub"));
    expect(readSmall(join(dir, "sub"), 10)).toBeNull();
  });

  it("canWrite: true where a file can be created, false otherwise, leaving nothing behind", () => {
    const dir = tmp();
    expect(canWrite(join(dir, "f.json"))).toBe(true);
    expect(readdirSync(dir)).toEqual([]);
    expect(canWrite(join(dir, "nope", "f.json"))).toBe(false);
  });
});

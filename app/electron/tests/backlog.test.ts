import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { appendBacklog } from "../backlog.js";

const dirs: string[] = [];
const fresh = () => { const d = mkdtempSync(join(tmpdir(), "sage-backlog-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("appendBacklog", () => {
  it("appends « - [ ] texte » on its own line, even without a final newline, and leaves no temp file", () => {
    const dir = fresh();
    const file = join(dir, "ameliorations.md");
    writeFileSync(file, "# Améliorations\n- [ ] a");
    appendBacklog(file, "corriger la voix");
    expect(readFileSync(file, "utf8")).toBe("# Améliorations\n- [ ] a\n- [ ] corriger la voix\n");
    expect(readdirSync(dir)).toEqual(["ameliorations.md"]);
  });
  it("creates the file when missing and cleans the text again", () => {
    const dir = fresh();
    const file = join(dir, "ameliorations.md");
    appendBacklog(file, "  une\n[ligne]\u0007  ");
    expect(readFileSync(file, "utf8")).toBe("- [ ] une ligne\n");
  });
  it("refuses a text that would not survive the cleaning", () => {
    const dir = fresh();
    const file = join(dir, "ameliorations.md");
    expect(() => appendBacklog(file, "[]")).toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });
});

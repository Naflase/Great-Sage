import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadGrowth } from "../growthStore.js";
import { loadJournal } from "../journalStore.js";
import { loadMemory } from "../memoryStore.js";
import { loadSuggestions } from "../suggestionsStore.js";
import { loadWork } from "../workStore.js";

const locked: string[] = [];
afterEach(() => { for (const d of locked.splice(0)) chmodSync(d, 0o755); });

describe("a damaged file in a read-only data folder", () => {
  it.each([["travail.json", loadWork], ["croissance.json", loadGrowth], ["journal.json", loadJournal], ["memoire.json", loadMemory], ["suggestions.json", loadSuggestions]] as const)(
    "%s: the Sage still starts, with an empty state and a warning; the file is left as it is", (name, load) => {
      const dir = join(mkdtempSync(join(tmpdir(), "sage-ro-")), "data");
      mkdirSync(dir);
      const p = join(dir, name);
      writeFileSync(p, "{abîmé");
      chmodSync(dir, 0o555);
      locked.push(dir);
      const r = (load as (p: string) => { data: unknown; warning: string | null })(p);
      expect(r.data).toBeTruthy();
      expect(r.warning).toMatch(/impossible de le mettre de côté/);
      expect(readFileSync(p, "utf8")).toBe("{abîmé");
    });
});

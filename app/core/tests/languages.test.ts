import { describe, expect, it } from "vitest";
import { CHECK_TOOLS } from "../skillTypes.js";
import { LANGUAGES, FRAMEWORKS, familyOf, labelOf, frameworksOf, TEST_FILE, levelOf, secondsForLevel, rankOfLevel, duree, languageOfFile } from "../languages.js";
describe("language foundations", () => {
 it.each([[0,0],[17999,0],[18000,1],[71999,1],[72000,2],[162000,3],[288000,4],[1800000,10],[18000000,31],[NaN,0],[-1,0]])("levels %s seconds as %s", (s,n) => expect(levelOf(s)).toBe(n));
 it("bounds enormous finite input safely", () => { expect(levelOf(Number.MAX_VALUE)).toBe(Math.floor(Math.sqrt(Number.MAX_SAFE_INTEGER / 18000))); expect(levelOf(Infinity)).toBe(0); });
 it("round trips uncapped thresholds", () => { for(let n=1;n<=50;n++) expect(levelOf(secondsForLevel(n))).toBe(n); });
 it("evolves rank at level three", () => { expect(rankOfLevel(2)).toBe("courante"); expect(rankOfLevel(3)).toBe("extraordinaire"); expect(rankOfLevel(6)).toBe("extraordinaire"); });
 it("normalizes editor families", () => { expect(familyOf("typescriptreact")).toBe("typescript"); expect(familyOf("plaintext")).toBeNull(); expect(familyOf("zig")).toBe("zig"); expect(labelOf("zig")).toBe("Zig"); });
 it("recognizes exact packages", () => expect(frameworksOf(["react","@types/node","torch","React"])).toEqual(["pytorch","react"]));
 it.each(["app/core/tests/a.test.ts","src/__tests__/x.js","tests/test_api.py","pkg/api_test.go"])("recognizes %s", f => expect(TEST_FILE.test(f)).toBe(true));
 it.each(["src/testing-utils.ts","src/contest.ts"])("excludes %s", f => expect(TEST_FILE.test(f)).toBe(false));
 it("uses supported tools and families", () => { for(const l of Object.values(LANGUAGES)) for(const t of l.tests) expect(CHECK_TOOLS).toContain(t); for(const f of FRAMEWORKS) for(const l of f.langs) expect(Object.hasOwn(LANGUAGES,l)).toBe(true); });
 it.each([[0,"0 min"],[2700,"45 min"],[12000,"3 h 20"],[151200,"42 h"],[4442400,"1 234 h"],[37200,"10 h"]])("formats %s seconds", (s,l) => expect(duree(s)).toBe(l));
});
describe("languageOfFile", () => {
  it.each([
    ["src/a.ts", "typescript"], ["src/App.TSX", "typescript"], ["types/a.d.ts", "typescript"], ["x.py", "python"],
    ["lib/main.rs", "rust"], ["a/b/c.vue", "vue"], ["Makefile", null], [".env", null], ["dir.ts/README", null], ["notes.txt", null], ["", null],
  ])("%s → %s", (rel, id) => { expect(languageOfFile(rel)).toBe(id); });
});

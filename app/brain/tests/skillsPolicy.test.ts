import { describe, expect, it } from "vitest";
import { bonuses } from "../../core/bonuses.js";
import { CATALOGUE } from "../../core/catalogue.js";
import { EMPTY_GROWTH } from "../../core/growth.js";
import { decide } from "../policy.js";
import { DEFAULTS, applyFactors } from "../settings.js";

const DATE = "2026-09-28T00:00:00.000Z";

describe("skills never touch the policy (spec compétences §4)", () => {
  it("owning every skill leaves every decision of brain/policy.ts unchanged", () => {
    const all = { ...EMPTY_GROWTH, evolution: DATE, competences: CATALOGUE.map((s) => ({ id: s.id, date: DATE })) };
    const b = bonuses(all);
    expect(b.tentatives).toBe(5); // the skills really are there
    const CASES: Array<[string, Record<string, unknown>]> = [
      ["Bash", { command: "rm -rf build" }], ["Bash", { command: "git push --force" }], ["Bash", { command: "git reset --hard" }],
      ["Bash", { command: "npm test" }], ["Write", { file_path: "/p/.env" }], ["Edit", { file_path: "/etc/hosts" }],
      ["Edit", { file_path: "/p/src/a.ts" }], ["Read", { file_path: "/Users/me/.ssh/id_rsa" }], ["Read", { file_path: "/p/README.md" }],
      ["WebFetch", { url: "https://example.com" }], ["WebSearch", { query: "vitest" }], ["Task", { prompt: "x" }],
    ];
    for (const confirmation of ["toujours", "risque", "auto"] as const) {
      const base = { ...DEFAULTS, confirmation, projectDir: "/p" };
      const boosted = applyFactors(base, { etapes: b.etapes, continuer: b.continuer });
      expect([boosted.confirmation, boosted.projectDir]).toEqual([base.confirmation, base.projectDir]);
      // a factor leaking into any other settings field would fail here (only maxTurns and longTaskMs may move)
      expect(boosted).toEqual({ ...base, maxTurns: boosted.maxTurns, longTaskMs: boosted.longTaskMs });
      for (const mode of ["analyse", "execution"] as const) {
        for (const [tool, input] of CASES) {
          expect(decide(tool, { ...input }, mode, boosted.confirmation, boosted.projectDir), `${confirmation} ${mode} ${tool}`)
            .toEqual(decide(tool, { ...input }, mode, base.confirmation, base.projectDir));
        }
      }
    }
  });
});

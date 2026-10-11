import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { it } from "vitest";

/** Report-only inventory. Candidates include protocol/parser strings: review them before translating. */
it("reports French-looking literals outside core/locales without failing", () => {
  const root = join(import.meta.dirname, "../..");
  const literals: Array<{ file: string; line: number; text: string }> = [];
  const french = /[àâçéèêëîïôùûüÿœ]|\b(?:bonjour|français|langue|croissance|mémoire|voix|retour|toujours|demander|réussite|compétence)\b/i;
  const visitDir = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "tests" && relative(root, path) !== "core/locales") visitDir(path);
      } else if (/\.(?:ts|cts)$/.test(entry.name)) {
        const source = readFileSync(path, "utf8");
        // Skip comments and regex literals (including quotes/backticks in character classes).
        // Still heuristic: candidates include identifiers and internal model prompts.
        const tokens = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|\/(?!\s)(?:\\[\s\S]|\[(?:\\[\s\S]|[^\]\\])*\]|[^/\\\n])+\/[dgimsuvy]*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g;
        for (const match of source.matchAll(tokens)) {
          if (match[0].startsWith("/") || !french.test(match[0])) continue;
          literals.push({ file: relative(root, path), line: source.slice(0, match.index).split("\n").length,
            text: match[0].slice(1, -1) });
        }
      }
    }
  };
  for (const dir of ["brain", "core", "electron", "ui"]) visitDir(join(root, dir));
  console.info(`[i18n report-only] French-looking literals outside core/locales: ${literals.length}`);
  const core = literals.filter(({ file }) => file.startsWith("core/"));
  console.info(`[i18n report-only] core candidates: ${core.length}; excluding catalogue: ${core.filter(({ file }) => file !== "core/catalogue.ts").length}`);
  for (const { file, line, text } of core) console.info(`${file}:${line}: ${JSON.stringify(text.slice(0, 180))}`);
});

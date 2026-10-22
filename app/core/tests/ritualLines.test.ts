import { afterEach, expect, it } from "vitest";
import { setLanguage, t, type MessageKey } from "../i18n.js";
import { askLine, greetingLine, preferenceLine, projectLine, repriseLine, taskLine } from "../ritualLines.js";

afterEach(() => { setLanguage("fr"); });

it.each(["fr", "en"] as const)("builds Japanese speech and translated subtitles in %s", (language) => {
  setLanguage(language);
  const lines = [];
  for (const [kind, count] of [["bonjour", 4], ["rebonjour", 3], ["nuit", 3]] as const) {
    const variants = Array.from({ length: count }, (_, index) => greetingLine(kind, index));
    expect(new Set(variants.map((line) => line.jp)).size).toBe(count);
    expect(new Set(variants.map((line) => line.fr)).size).toBe(count);
    for (const [index, line] of variants.entries()) {
      expect(line.fr).toBe(t(`ritual.${kind}.${index + 1}` as MessageKey, { name: "" }).replace(/ +([.,!])/g, "$1").trim());
      expect(line.fr).not.toMatch(/\{name\}| ,|  /);
    }
    lines.push(...variants);
  }
  expect(greetingLine("bonjour", 0, "Aki").fr).toContain("Aki");
  expect(greetingLine("bonjour", 4)).toEqual(greetingLine("bonjour", 0));
  lines.push(repriseLine("simple", { project: "Sage", resume: "Resume" }), repriseLine("git", { count: 2, last: "Commit" }),
    repriseLine("next", { task: "Task" }), repriseLine("none"));
  for (const action of ["added", "done", "struck", "unstruck", "removed", "unknown", "list", "empty"] as const) {
    lines.push(taskLine(action, { task: "Task", count: 1, tasks: "Task" }));
  }
  for (const kind of ["meteo", "actus", "soir", "city", "topics"] as const) lines.push(askLine(kind));
  for (const kind of ["meteo", "actus", "soir"] as const) lines.push(preferenceLine("stopped", kind));
  lines.push(preferenceLine("saved"), projectLine("choose"), projectLine("noProject"));
  for (const line of lines) {
    expect(line.jp.trim()).not.toBe("");
    expect(line.fr.trim()).not.toBe("");
    expect(line.jp).toMatch(/[ぁ-んァ-ン一-龯]/);
    expect(line.fr).not.toMatch(/^ritual\.|\{\w+\}/);
  }
});

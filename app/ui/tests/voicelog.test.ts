// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_LINES, addEntry, clearLog, logText } from "../voicelogView.js";

const HTML = readFileSync(join(import.meta.dirname, "../voicelog.html"), "utf8");
const entry = (text: string, outcome = "tâche lancée") => ({ at: new Date(2026, 8, 26, 18, 42, 5).getTime(), text, understood: "éveil ✓", outcome });

describe("voice log window", () => {
  beforeEach(() => {
    document.body.innerHTML = HTML.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
  });

  it("shows time, raw text, understanding and outcome as plain text", () => {
    addEntry(document, entry('<img src=x onerror="alert(1)">', "ignoré (pas de « Grand Sage »)"));
    const row = document.querySelector("#log li")!;
    expect(row.querySelector(".time")!.textContent).toBe("18:42:05");
    expect(row.querySelector(".text")!.textContent).toBe('« <img src=x onerror="alert(1)"> »');
    expect(row.querySelector("img")).toBeNull();
    expect(row.querySelector(".understood")!.textContent).toBe("éveil ✓");
    expect(row.querySelector(".outcome")!.textContent).toBe("ignoré (pas de « Grand Sage »)");
    expect(row.classList.contains("ignored")).toBe(true);
  });

  it("keeps the latest lines only", () => {
    for (let i = 0; i < MAX_LINES + 5; i++) addEntry(document, entry(`phrase ${i}`));
    const rows = document.querySelectorAll("#log li");
    expect(rows.length).toBe(MAX_LINES);
    expect(rows[0].querySelector(".text")!.textContent).toBe("« phrase 5 »");
  });

  it("copies as text and clears", () => {
    addEntry(document, entry("Grand Sage, analyse"));
    expect(logText(document)).toBe("18:42:05  « Grand Sage, analyse »  →  éveil ✓  →  tâche lancée");
    clearLog(document);
    expect(document.querySelectorAll("#log li").length).toBe(0);
  });
});

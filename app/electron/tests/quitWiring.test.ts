import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("quitting the app", () => {
  it("shuts the running task down first, synchronously, before anything that could throw and before app.exit", () => {
    const source = readFileSync(new URL("../main.ts", import.meta.url), "utf8");
    const start = source.indexOf('app.on("will-quit"');
    expect(start).toBeGreaterThan(0);
    const handler = source.slice(start, source.indexOf("});", source.indexOf("app.exit(0)", start)));
    // Codex runs detached: only orch.dispose() (TaskHandle.shutdown) kills it; nothing asynchronous runs after app.exit
    expect(handler).toMatch(/quitting = true;\n\s*orch\.dispose\(\);/);
    expect(handler.indexOf("orch.dispose()")).toBeLessThan(handler.indexOf("app.exit(0)"));
    expect(handler).not.toMatch(/await[^\n]*orch\.dispose|then\([^\n]*orch\.dispose/);
  });
});

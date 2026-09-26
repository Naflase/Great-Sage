import { describe, expect, it } from "vitest";
import { classifyMode } from "../classify.js";
import { fakeQuery, resultError, resultSuccess } from "./fake-sdk.js";

describe("classifyMode", () => {
  it("returns execution when Claude says so", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess({ mode: "execution" }); });
    expect(await classifyMode("corrige les tests", q)).toBe("execution");
  });

  it("returns analyse when Claude says so", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess({ mode: "analyse" }); });
    expect(await classifyMode("analyse ce projet", q)).toBe("analyse");
  });

  it.each([
    ["malformed output", async function* () { yield resultSuccess({ mode: "delete-everything" }); }],
    ["error result", async function* () { yield resultError("error_max_turns"); }],
    ["no result at all", async function* () {}],
    ["query throws", async function* () { throw new Error("not logged in"); }],
  ])("falls back to the safe mode on %s", async (_label, script) => {
    expect(await classifyMode("fais quelque chose", fakeQuery(script as never))).toBe("analyse");
  });

  it("runs without tools, isolated from user settings, with the command quoted", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess({ mode: "analyse" }); });
    await classifyMode("explique le fichier config", q, "claude-opus-5");
    const { prompt, options } = q.calls[0];
    expect(options?.tools).toEqual([]);
    expect(options?.settingSources).toEqual([]);
    expect(options?.model).toBe("claude-opus-5");
    expect(options?.outputFormat?.type).toBe("json_schema");
    expect(prompt).toContain('"""explique le fichier config"""');
  });

  it("gives the previous request of the same conversation as context", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess({ mode: "execution" }); });
    await classifyMode("fais-le maintenant", q, undefined, undefined, "crée un fichier notes.md");
    expect(q.calls[0].prompt).toContain('"""crée un fichier notes.md"""');
    expect(q.calls[0].prompt).toContain('"""fais-le maintenant"""');
  });

  it("gives no previous request when the conversation is new", async () => {
    const q = fakeQuery(async function* () { yield resultSuccess({ mode: "analyse" }); });
    await classifyMode("analyse ce projet", q);
    expect(q.calls[0].prompt).not.toContain("précédente");
  });
});

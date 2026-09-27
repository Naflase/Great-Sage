import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { BrainEvent } from "../events.js";
import { DEFAULTS } from "../settings.js";
import { runTask } from "../task.js";

// Real Claude Code sessions: slow, and they use the claude.ai subscription quota. Run with RUN_CLAUDE=1.
describe.skipIf(!process.env.RUN_CLAUDE)("runTask with the real Agent SDK", () => {
  function project() {
    const dir = mkdtempSync(join(tmpdir(), "sage-real-"));
    writeFileSync(join(dir, "a.txt"), "alpha\n");
    writeFileSync(join(dir, "b.txt"), "beta\n");
    writeFileSync(join(dir, "notes.md"), "# Notes\nTODO: tout\n");
    return dir;
  }

  it("analyses a small project and speaks a Japanese summary", async () => {
    const dir = project();
    const events: BrainEvent[] = [];
    const outcome = await runTask({
      command: "Grand Sage, combien y a-t-il de fichiers .txt dans ce projet ?",
      settings: { ...DEFAULTS, projectDir: dir },
      confirmer: async () => false,
      onEvent: (e) => events.push(e),
    }).done;
    expect(outcome.type).toBe("done");
    if (outcome.type !== "done") return;
    expect(outcome.mode).toBe("analyse");
    expect(outcome.summary.jp).toMatch(/^[告解]。/);
    expect(outcome.summary.fr).toMatch(/2|deux/);
    // the learning section comes back well-formed (usually empty)
    expect(outcome.summary.apprentissages).toBeDefined();
    expect(Array.isArray(outcome.summary.apprentissages!.faits)).toBe(true);
    expect(events.some((e) => e.type === "tool")).toBe(true);
    // must run on the claude.ai subscription, never on a billed API key
    expect(events).toContainEqual(expect.objectContaining({ type: "session", apiKeySource: "none" }));
  }, 180_000);

  it("remembers the previous request when the conversation is continued", async () => {
    const dir = project();
    const first: BrainEvent[] = [];
    const settings = { ...DEFAULTS, projectDir: dir };
    await runTask({
      command: "Grand Sage, lis notes.md et prépare en une phrase un message qui résume ce fichier, sans rien écrire sur le disque.",
      settings, confirmer: async () => false, onEvent: (e) => first.push(e),
    }).done;
    const session = first.find((e) => e.type === "session");
    const sessionId = session?.type === "session" ? session.sessionId : undefined;
    expect(sessionId).toBeTruthy();
    const outcome = await runTask({
      command: "Grand Sage, de quel fichier parlait le message que tu viens de préparer ?",
      settings, confirmer: async () => false, onEvent: () => {},
      resume: { sessionId: sessionId!, previous: "prépare un message qui résume notes.md" },
    }).done;
    expect(outcome.type).toBe("done");
    if (outcome.type === "done") expect(outcome.summary.fr).toMatch(/notes/i);
  }, 300_000);

  it("refused confirmation leaves files untouched", async () => {
    const dir = project();
    const events: BrainEvent[] = [];
    const outcome = await runTask({
      command: "Grand Sage, remplace alpha par gamma dans a.txt.",
      settings: { ...DEFAULTS, projectDir: dir, confirmation: "toujours" },
      confirmer: async () => false,
      onEvent: (e) => events.push(e),
    }).done;
    expect(["done", "failed"]).toContain(outcome.type);
    expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("alpha\n");
    expect(events).toContainEqual(expect.objectContaining({ type: "confirmed", ok: false }));
  }, 180_000);

  it("narrates a small journal", async () => {
    const { narrate } = await import("../narrate.js");
    const r = await narrate(["09:05 tâche réussie : « analyse ce projet »", "10:00 appris : « tu travailles en TypeScript »"],
      "aujourd'hui", "Ton : froid, factuel, très bref (cela ne change ni les faits ni les règles).");
    expect(r).not.toBeNull();
    expect(r!.jp).toMatch(/^[告解]。/);
    expect(r!.fr.length).toBeGreaterThan(10);
  }, 120_000);
});

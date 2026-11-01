import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../i18n.js";
import { setup, say, selfPort, tick } from "./orchestratorHarness.js";

afterEach(() => setLanguage("fr"));

describe("provider menu and voice switch", () => {
  it("shows the current provider and persists the other usable provider from the menu", async () => {
    const saved: string[] = [];
    let provider: "claude" | "codex" = "claude";
    const t = setup({ self: selfPort({ provider: () => provider, setProvider: (p: "claude" | "codex") => { provider = p; saved.push(p); } }),
      codexStatus: () => "connecte" });
    await say(t, "menu");
    expect(t.views.at(-1)?.menu?.items.find((item) => item.key === "fournisseur")).toMatchObject({ v: "Claude" });
    t.hear({ text: "fournisseur" });
    expect(saved).toEqual(["codex"]);
    expect(provider).toBe("codex");
  });

  it("refuses a switch while a task is running", async () => {
    const saved: string[] = [];
    const t = setup({ self: selfPort({ setProvider: (p: "claude" | "codex") => saved.push(p) }), codexStatus: () => "connecte" });
    t.hear({ wake: true, command: "analyse" });
    await say(t, "use Codex");
    expect(saved).toEqual([]);
    expect((t.orch as unknown as { announcements: Array<{ line: { fr: string } }> }).announcements.at(-1)?.line.fr)
      .toContain("Termine d'abord la tâche en cours");
  });

  it("refuses Codex when it is unavailable and leaves settings unchanged", async () => {
    const saved: string[] = [];
    const t = setup({ self: selfPort({ setProvider: (p: "claude" | "codex") => saved.push(p) }), codexStatus: () => "absent" });
    await say(t, "use Codex");
    await tick();
    expect(saved).toEqual([]);
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Codex n'est pas installé ou pas connecté");
  });

  it("uses spoken provider phrases in French and English", async () => {
    let provider: "claude" | "codex" = "claude";
    const t = setup({ self: selfPort({ provider: () => provider, setProvider: (p: "claude" | "codex") => { provider = p; } }),
      codexStatus: () => "installe" });
    await say(t, "use Codex");
    expect(provider).toBe("codex");
    await say(t, "utilise Claude");
    expect(provider).toBe("claude");
  });
});

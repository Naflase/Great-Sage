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
    expect(t.views.at(-1)?.subtitle?.fr).toContain("codex login");
    expect(t.views.at(-1)?.subtitle?.fr).not.toContain("utilise Claude");
  });

  it("refuses Codex from the menu with the dedicated message, in English too", async () => {
    setLanguage("en");
    const saved: string[] = [];
    const t = setup({ self: selfPort({ setProvider: (p: "claude" | "codex") => saved.push(p) }), codexStatus: () => "absent" });
    await say(t, "menu");
    t.hear({ text: "provider" });
    await tick();
    expect(saved).toEqual([]);
    expect(t.views.at(-1)?.subtitle?.fr).toContain("codex login");
    expect(t.views.at(-1)?.subtitle?.fr).toContain("restart");
  });

  it("a hand-written local provider: « utilise Claude » writes claude", async () => {
    const saved: string[] = [];
    let provider: "local" | "claude" | "codex" = "local";
    const t = setup({ self: selfPort({ provider: () => provider,
      setProvider: (p: "claude" | "codex") => { provider = p; saved.push(p); } }), codexStatus: () => "connecte" });
    await say(t, "utilise Claude");
    expect(saved).toEqual(["claude"]);
    expect(provider).toBe("claude");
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

  it.each(["utilise Codex pour corriger ce bug", "use Claude to explain this"])(
    "keeps top-level task request %s as a task and leaves provider unchanged",
    async (command) => {
      let provider: "claude" | "codex" = "claude";
      const t = setup({ self: selfPort({ provider: () => provider,
        setProvider: (p: "claude" | "codex") => { provider = p; } }), codexStatus: () => "connecte" });
      await say(t, command);
      expect(provider).toBe("claude");
      expect(t.task.runs).toBe(1);
      expect(t.task.command).toBe(command);
    },
  );

  it.each(["utilise Codex pour corriger ce bug", "use Claude to explain this"])(
    "does not toggle from the main menu for task request %s",
    async (command) => {
      const saved: string[] = [];
      let provider: "claude" | "codex" = "claude";
      const t = setup({ self: selfPort({ provider: () => provider, setProvider: (p: "claude" | "codex") => {
        provider = p; saved.push(p);
      } }), codexStatus: () => "connecte" });
      t.hear({ wake: true, command: "menu" });
      await tick();
      t.hear({ text: command });
      await tick();
      expect(saved).toEqual([]);
      expect(provider).toBe("claude");
    },
  );

  it("maps a saved local provider to Claude in the menu and only writes supported providers", async () => {
    const saved: string[] = [];
    let provider: "local" | "claude" | "codex" = "local";
    const t = setup({ self: selfPort({ provider: () => provider,
      setProvider: (p: "claude" | "codex") => { provider = p; saved.push(p); } }), codexStatus: () => "connecte" });
    await say(t, "menu");
    expect(t.views.at(-1)?.menu?.items.find((item) => item.key === "fournisseur")).toMatchObject({ v: "Claude" });
    t.hear({ text: "fournisseur" });
    expect(provider).toBe("codex");
    expect(saved).toEqual(["codex"]);
    expect(saved.every((value) => value === "claude" || value === "codex")).toBe(true);
  });

  it("sets a named provider and acknowledges when it is already selected", async () => {
    const saved: string[] = [];
    let provider: "claude" | "codex" = "codex";
    const t = setup({ self: selfPort({ provider: () => provider,
      setProvider: (p: "claude" | "codex") => { provider = p; saved.push(p); } }), codexStatus: () => "connecte" });
    await say(t, "use Codex");
    expect(saved).toEqual([]);
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Codex");
  });
});

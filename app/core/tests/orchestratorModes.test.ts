import type { Affichage } from "../outputMode.js";
import { describe, expect, it, vi } from "vitest";
import type { AideCode } from "../outputMode.js";
import { askConfirm, endSpeech, finishTask, say, selfPort, setup, tick } from "./orchestratorHarness.js";

/** A settings port that remembers mute and coding help like settings.json would. */
const modeSelf = (muet = false, aide: AideCode = "direct") => {
  const s = { muet, aide };
  const port = selfPort({
    muet: () => s.muet, setMuet: vi.fn((on: boolean) => { s.muet = on; }),
    aideCode: () => s.aide, setAideCode: vi.fn((v: AideCode) => { s.aide = v; }),
  });
  return { s, port };
};

describe("mode words in the orchestrator", () => {
  it("tais-toi during a task mutes without stopping it", async () => {
    const { port } = modeSelf();
    const t = setup({ self: port });
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    t.hear({ wake: true, command: "tais-toi", mode: "mute" });
    await tick();
    expect(t.task.stopped).toBe(false);
    expect(port.setMuet).toHaveBeenCalledWith(true);
    expect(t.views.at(-1)).toMatchObject({ phase: "travail", output: "ecrit" });
    // the task goes on: its result still arrives
    await finishTask(t, "execution");
    expect(t.views.at(-1)!.phase).toBe("annonce");
  });

  it("a mode word before the task mode is known keeps the task on screen; the announcement waits for rest", async () => {
    const { port } = modeSelf();
    const t = setup({ self: port });
    await say(t, "corrige les tests");
    t.hear({ wake: true, command: "mode apprendre", mode: "learn" });
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "reflexion", command: "corrige les tests" });
    expect(t.task.stopped).toBe(false);
    await finishTask(t, "execution");
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce", subtitle: { jp: "了。" } });
  });

  it("a mode word during a confirmation neither approves nor refuses it", async () => {
    const { port } = modeSelf();
    const t = setup({ self: port });
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    let answered = false;
    void askConfirm(t, "c1").then(() => { answered = true; });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    for (const [command, mode] of [["tais-toi", "mute"], ["tu peux parler", "unmute"], ["mode apprendre", "learn"], ["mode direct", "direct"]] as const) {
      t.hear({ wake: true, command, mode });
      t.hear({ text: command, mode });
    }
    await tick();
    expect(answered).toBe(false);
    expect(t.task.stopped).toBe(false);
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c1" } });
  });

  it("a mode word during « continuer ? » neither continues nor stops the task", async () => {
    const { port } = modeSelf();
    const t = setup({ self: port });
    await say(t, "corrige les tests");
    t.task.emit({ type: "mode", mode: "execution" });
    let answered = false;
    void askConfirm(t, "c2", { kind: "continue" }).then(() => { answered = true; });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    for (const [command, mode] of [["tais-toi", "mute"], ["tu peux parler", "unmute"], ["mode apprendre", "learn"], ["mode direct", "direct"]] as const) {
      t.hear({ wake: true, command, mode });
      t.hear({ text: command, mode });
    }
    await tick();
    expect(answered).toBe(false);
    expect(t.task.stopped).toBe(false);
    expect(t.views.at(-1)).toMatchObject({ phase: "confirmation", confirm: { id: "c2", kind: "continue" } });
  });

  it("a mode word while the result is read keeps the answer on screen; the line comes after", async () => {
    const { port } = modeSelf();
    const t = setup({ self: port });
    await say(t, "corrige les tests");
    await finishTask(t, "execution");
    const answer = t.views.at(-1)!;
    expect(answer).toMatchObject({ phase: "annonce", outcome: { type: "done" } });
    t.hear({ wake: true, command: "tais-toi", mode: "mute" });
    await tick();
    expect(port.setMuet).toHaveBeenCalledWith(true);
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce", outcome: { type: "done" }, subtitle: answer.subtitle, output: "ecrit" });
    const spoken = t.spoken.length;
    t.orch.speechDone(t.plays.at(-1)!.id);
    await tick();
    // muted now: the line is written, not spoken
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce", subtitle: null });
    expect(t.notes.at(-1)!.map((n) => n.fr)).toContain("Mode muet : je t'écris au lieu de parler.");
    expect(t.spoken).toHaveLength(spoken);
  });

  it("unmute while a game is in front keeps writing and says so", async () => {
    const { s, port } = modeSelf(true);
    const t = setup({ self: port });
    t.orch.setCategory("jeu");
    t.hear({ wake: true, command: "tu peux parler", mode: "unmute" });
    await tick();
    expect(s.muet).toBe(false);
    expect(t.views.at(-1)!.output).toBe("ecrit");
    expect(t.notes.at(-1)!.map((n) => n.fr)).toContain("Je reste muet tant que le jeu est ouvert.");
    expect(t.spoken).toEqual([]);
    await endSpeech(t);
    t.orch.setCategory("autre"); // the game is over: the Sage speaks again
    expect(t.views.at(-1)!.output).toBe("voix");
    await say(t, "quelle heure est-il");
    expect(t.spoken.length).toBeGreaterThan(0);
  });

  it("learn and direct persist the coding help mode", async () => {
    const { s, port } = modeSelf();
    const changed = vi.fn();
    const t = setup({ self: port, onSettingsChanged: changed });
    t.hear({ wake: true, command: "apprends-moi", mode: "learn" });
    await tick();
    expect(port.setAideCode).toHaveBeenLastCalledWith("apprendre");
    expect(s.aide).toBe("apprendre");
    expect(changed).toHaveBeenCalled();
    expect(t.views.at(-1)).toMatchObject({ aide: "apprendre", subtitle: { jp: "了。" } });
    t.hear({ wake: true, command: "mode direct", mode: "direct" });
    await tick();
    expect(port.setAideCode).toHaveBeenLastCalledWith("direct");
    expect(t.views.at(-1)!.aide).toBe("direct");
  });

  it("mute and unmute persist and announce", async () => {
    const { port } = modeSelf();
    const t = setup({ self: port });
    expect(t.task.runs).toBe(0);
    t.hear({ wake: true, command: "mode muet", mode: "mute" });
    await tick();
    expect(port.setMuet).toHaveBeenLastCalledWith(true);
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce", output: "ecrit", subtitle: null });
    expect(t.notes.at(-1)!.map((n) => n.fr)).toEqual(["Mode muet : je t'écris au lieu de parler."]);
    expect(t.spoken).toEqual([]); // the mode line goes through the output channel: written once muted
    await endSpeech(t);
    t.hear({ wake: true, command: "tu peux parler", mode: "unmute" });
    await tick();
    expect(port.setMuet).toHaveBeenLastCalledWith(false);
    expect(t.views.at(-1)).toMatchObject({ phase: "annonce", output: "voix", subtitle: { jp: "了。", fr: "Je reparle à voix haute." } });
    expect(t.task.runs).toBe(0);
  });

  it("stop cuts an announcement that is still being synthesized", async () => {
    const t = setup();
    await say(t, "quelle heure est-il");
    expect(t.cuts).toEqual([]);
    t.hear({ wake: true, command: "stop", stop: true });
    await tick();
    expect(t.cuts).toEqual(["cut"]);
    expect(t.views.at(-1)!.phase).toBe("veille");
  });

  it("turning on mute cuts active speech immediately", async () => {
    const t = setup({ self: modeSelf().port });
    await say(t, "quelle heure est-il");
    t.orch.setMode("mute");
    await tick();
    expect(t.cuts).toEqual(["cut"]);
    expect(t.views.at(-1)!.output).toBe("ecrit");
  });

  it("explains that the menu cannot open over a task during a video", async () => {
    const t = setup();
    await say(t, "corrige les tests");
    t.orch.setCategory("video");
    t.orch.dispatch({ type: "menuOpen" });
    expect(t.views.at(-1)!.phase).toBe("reflexion");
    expect(t.notes.flat().map((n) => n.fr)).toContain("Le menu ne peut pas s’ouvrir pendant une vidéo.");
  });

  it("starts muted when settings say so, and a failing save keeps the mode for the session", async () => {
    const port = selfPort({ muet: () => true, setMuet: () => { throw new Error("disk full"); } });
    const t = setup({ self: port });
    t.orch.refresh();
    expect(t.views.at(-1)!.output).toBe("ecrit");
    t.orch.setMode("unmute");
    await tick();
    expect(t.views.at(-1)!.output).toBe("voix");
    expect(t.views.at(-1)!.subtitle!.fr).toContain("Mode changé pour cette session seulement : impossible de l'enregistrer (settings.json).");
    expect(t.views.at(-1)!.subtitle!.fr).not.toBe("Je reparle à voix haute.");
  });

  it("a failing coding help save says so instead of announcing success", async () => {
    const t = setup({ self: selfPort({ aideCode: () => "direct", setAideCode: () => { throw new Error("read-only"); } }) });
    t.hear({ wake: true, command: "mode apprendre", mode: "learn" });
    await tick();
    expect(t.views.at(-1)).toMatchObject({ aide: "apprendre", subtitle: { jp: "告。設定を保存できませんでした。" } });
  });

  it("the menu shows muet and aide with their values and toggles them", async () => {
    const { s, port } = modeSelf();
    const t = setup({ self: port });
    await say(t, "menu");
    const items = () => t.views.at(-1)!.menu!.items;
    const keys = items().map((i) => i.key);
    expect(keys.indexOf("muet")).toBe(keys.indexOf("export") + 1);
    expect(keys.indexOf("aide")).toBe(keys.indexOf("export") + 2);
    expect(items().find((i) => i.key === "muet")).toMatchObject({ k: "黙", v: "désactivé" });
    expect(items().find((i) => i.key === "aide")).toMatchObject({ k: "学", v: "Direct" });
    t.orch.dispatch({ type: "menuPick", key: "muet" });
    await tick();
    expect(s.muet).toBe(true);
    expect(t.views.at(-1)!.phase).not.toBe("menu");
    await say(t, "menu");
    expect(items().find((i) => i.key === "muet")!.v).toBe("activé");
    t.hear({ text: "aide au code" });
    await tick();
    expect(s.aide).toBe("apprendre");
    await say(t, "menu");
    expect(items().find((i) => i.key === "aide")!.v).toBe("Apprendre");
    t.orch.dispatch({ type: "menuPick", key: "muet" });
    await tick();
    expect(s.muet).toBe(false);
  });

  it("« Affichage »: discreet by default, the menu goes through the styles of the big scene and back, a spoken name picks one", async () => {
    let affichage: Affichage = "discret";
    const t = setup({ self: selfPort({ affichage: () => affichage, setAffichage: (v) => { affichage = v; } }) });
    const item = () => t.views.at(-1)!.menu!.items.find((i) => i.key === "affichage");
    expect(setup().views.every((v) => v.affichage === "discret")).toBe(true);
    await say(t, "menu");
    expect(item()).toMatchObject({ fr: "Affichage", v: "discret" });
    t.hear({ text: "affichage" });
    await tick();
    expect(t.views.at(-1)).toMatchObject({ affichage: "scene", phase: "annonce" });
    await say(t, "menu");
    expect(item()!.v).toBe("scène classique");
    t.hear({ text: "display" });
    await tick();
    expect(t.views.at(-1)!.affichage).toBe("plaque");
    await say(t, "style cinéma");
    expect(affichage).toBe("cinema");
    expect(t.task.command).toBe("");
    await say(t, "menu");
    t.hear({ text: "affichage" });
    await tick();
    expect(t.views.at(-1)!.affichage).toBe("discret");
    await say(t, "menu");
    t.hear({ text: "affichage plaque" }); // named in the menu: that one, not the next
    await tick();
    expect(affichage).toBe("plaque");
    const broken = setup({ self: selfPort({ affichage: () => "discret", setAffichage: () => { throw new Error("read-only"); } }) });
    await say(broken, "menu");
    broken.orch.dispatch({ type: "menuPick", key: "affichage" });
    await tick();
    expect(broken.views.at(-1)!.subtitle!.jp).toBe("告。設定を保存できませんでした。");
  });

  it("each menu entry toggles the current state in both directions", async () => {
    for (const [muet, aide] of [[false, "direct"], [true, "apprendre"]] as const) {
      const { s, port } = modeSelf(muet, aide);
      const t = setup({ self: port });
      await say(t, "menu");
      t.orch.dispatch({ type: "menuPick", key: "muet" });
      await tick();
      expect(s.muet).toBe(!muet);
      expect(t.views.at(-1)!.output).toBe(muet ? "voix" : "ecrit");
      await say(t, "menu");
      t.orch.dispatch({ type: "menuPick", key: "aide" });
      await tick();
      expect(s.aide).toBe(aide === "direct" ? "apprendre" : "direct");
      expect(t.views.at(-1)!.aide).toBe(s.aide);
    }
  });

  it("from the menu, « Grand Sage, mode muet » is a mode word, not a task for Claude", async () => {
    const { s, port } = modeSelf();
    const t = setup({ self: port });
    await say(t, "menu");
    t.hear({ text: "Grand Sage, mode muet", wake: true, command: "mode muet", mode: "mute" });
    await tick();
    expect(t.task.runs).toBe(0);
    expect(s.muet).toBe(true);
  });
});

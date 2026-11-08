import { describe, expect, it } from "vitest";
import { EMPTY_RITUALS, type RitualData } from "../ritualStore.js";
import { EMPTY_SUGGESTIONS, type SuggestionsData } from "../suggestions.js";
import type { ImprovePort, OrchestratorOptions, SelfPort, SuggestionsPort } from "../orchestrator.js";
import { endSpeech, finishTask, growthPort, improvePort, journalPort, say, selfPort, setup, tick, type T } from "./orchestratorHarness.js";

const MONDAY_9 = new Date(2026, 10, 9, 9, 0).getTime(); // Monday 9 November 2026, 9:00
type Ports = NonNullable<OrchestratorOptions["rituals"]>;

function sage(skills: string[], over: { self?: Partial<SelfPort>; improve?: Partial<ImprovePort>; clock?: { now: number } } = {}) {
  const store = { data: structuredClone(EMPTY_SUGGESTIONS) as SuggestionsData };
  const suggestions: SuggestionsPort = { load: () => store.data, save: (d) => { store.data = d; }, warning: null };
  const growth = growthPort({ competences: skills.map((id) => ({ id, date: "2026-09-01T00:00:00.000Z" })) }, { objectif: 1e9 });
  const appended: string[] = [];
  const self = selfPort({ appendBacklog: (texte) => { appended.push(texte); }, ...over.self });
  const prepared: string[] = [];
  const improve = improvePort({ prepare: async (id) => { prepared.push(id); return `/copies/${id}`; }, ...over.improve });
  const rituals = { data: structuredClone(EMPTY_RITUALS) as RitualData };
  const ports: Ports = {
    store: { load: () => structuredClone(rituals.data), save: (d) => { rituals.data = structuredClone(d); } },
    snapshot: async () => null, write: async () => null, search: async () => null, activity: () => [],
    settings: () => ({ soir: true, exclus: [] }), openProject: () => {},
  };
  const clock = over.clock ?? { now: MONDAY_9 - 3_600_000 };
  const t = setup({ suggestions, self, improve, growth, journal: journalPort({}, { save: () => {} }), rituals: ports, now: () => clock.now });
  return { ...t, store, growth, appended, prepared, rituals, clock };
}

/** A task that reads a page of `host` with WebFetch, then ends. */
async function readsPage(t: T, host: string, command = "cherche la doc") {
  await say(t, command);
  t.task.emit({ type: "tool", tool: "WebFetch", detail: `WebFetch https://${host}/x`, target: host });
  await finishTask(t);
  await endSpeech(t);
}

const keys = (t: ReturnType<typeof sage>) => t.orch.suggestionsSnapshot().map((s) => s.cle);

describe("Guide suprême: shortcut proposals", () => {
  it("without the skill: no site is recorded and nothing is proposed", async () => {
    const t = sage([]);
    for (let i = 0; i < 5; i++) await readsPage(t, "developer.mozilla.org");
    expect(Object.keys(t.store.data.observations.sites ?? {})).toEqual([]);
    expect(keys(t).filter((k) => k.startsWith("raccourci:"))).toEqual([]);
  });

  it("a site read 5 times is proposed as a shortcut; « oui » adds it through the usual shortcut path", async () => {
    const t = sage(["guide-supreme"]);
    for (let i = 0; i < 4; i++) await readsPage(t, "developer.mozilla.org");
    expect(keys(t)).not.toContain("raccourci:developer.mozilla.org");
    await readsPage(t, "developer.mozilla.org");
    const s = t.orch.suggestionsSnapshot().find((x) => x.cle === "raccourci:developer.mozilla.org")!;
    expect(s.action).toEqual({ type: "raccourci", nom: "Mozilla", url: "https://developer.mozilla.org" });
    t.orch.acceptSuggestion(s.id);
    expect(t.growth.data.raccourcis).toEqual({ Mozilla: "https://developer.mozilla.org" });
    expect(t.growth.data.compteurs.raccourcisAjoutes).toBe(1);
    expect(t.orch.suggestionsSnapshot().find((x) => x.id === s.id)?.etat).toBe("faite");
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Mozilla");
  });

  it("the https links of the user's phrase count too", async () => {
    const t = sage(["guide-supreme"]);
    for (let i = 0; i < 5; i++) {
      await say(t, `résume https://news.ycombinator.com/item?id=${i}`);
      await finishTask(t);
      await endSpeech(t);
    }
    expect(keys(t)).toContain("raccourci:news.ycombinator.com");
  });
});

describe("Auto-évolution: backlog lines", () => {
  const LOG = "Error: la voix coupe\nError: la voix coupe\nError: la voix coupe\n";

  it("without the skill: no line is proposed", () => {
    const t = sage([], { self: { readLog: () => LOG } });
    t.orch.detectAll();
    expect(keys(t).filter((k) => k.startsWith("ligne:"))).toEqual([]);
  });

  it("a repeated error is proposed as a backlog line; « oui » appends it", () => {
    const t = sage(["auto-evolution"], { self: { readLog: () => LOG } });
    t.orch.detectAll();
    const s = t.orch.suggestionsSnapshot().find((x) => x.cle.startsWith("ligne:"))!;
    expect(s.action).toEqual({ type: "ligne", texte: "Error: la voix coupe" });
    t.orch.acceptSuggestion(s.id);
    expect(t.appended).toEqual(["Error: la voix coupe"]);
    expect(t.orch.suggestionsSnapshot().find((x) => x.id === s.id)?.etat).toBe("faite");
  });

  it("a failed write marks the line failed", () => {
    const t = sage(["auto-evolution"], { self: { readLog: () => LOG, appendBacklog: () => { throw new Error("disque plein"); } } });
    t.orch.detectAll();
    const s = t.orch.suggestionsSnapshot().find((x) => x.cle.startsWith("ligne:"))!;
    t.orch.acceptSuggestion(s.id);
    expect(t.orch.suggestionsSnapshot().find((x) => x.id === s.id)?.etat).toBe("echouee");
  });
});

describe("Autocréation: chained improvements", () => {
  const BACKLOG = ["a", "b", "c", "d", "e", "f", "g"].map((l) => `- [ ] ligne ${l}`).join("\n");

  /** The improvement being worked ends, is verified, then merged from the window; its announcement ends. */
  async function mergeCurrent(t: ReturnType<typeof sage>) {
    await tick(); await tick();
    t.task.emit({ type: "mode", mode: "execution" });
    await finishTask(t, "execution", undefined, false);
    await tick();
    await endSpeech(t); // « prête »
    expect((await t.orch.acceptImprovement(t.prepared.at(-1)!)).ok).toBe(true);
    await tick();
    // « fusionnée », then a skill the merge may unlock: the offer comes once the announcements are over
    for (let i = 0; i < 4 && !t.views.at(-1)?.confirm && t.views.at(-1)?.phase === "annonce"; i++) await endSpeech(t);
  }
  const offered = (t: ReturnType<typeof sage>) => t.views.at(-1)?.confirm;

  it("without the skill: nothing is offered after a merge", async () => {
    const t = sage([], { self: { readBacklog: () => BACKLOG } });
    t.orch.improveNext();
    await mergeCurrent(t);
    expect(offered(t)).toBeNull();
  });

  it("the next line is offered after each merge, at most 5 improvements, each validated in the window", async () => {
    const t = sage(["autocreation"], { self: { readBacklog: () => BACKLOG } });
    t.orch.improveNext();
    for (let n = 1; n <= 5; n++) {
      await mergeCurrent(t);
      if (n === 5) break;
      expect(offered(t)).toMatchObject({ kind: "suggestion", detail: expect.stringContaining(`ligne ${"abcde"[n]}`) });
      t.orch.speechDone(t.plays.at(-1)!.id);
      t.hear({ text: "oui", confirm: "yes" });
      await tick();
    }
    expect(t.prepared).toHaveLength(5);
    expect(offered(t)).toBeNull(); // never a sixth
  });

  it("« non » stops the chain", async () => {
    const t = sage(["autocreation"], { self: { readBacklog: () => BACKLOG } });
    t.orch.improveNext();
    await mergeCurrent(t);
    expect(offered(t)).toMatchObject({ kind: "suggestion" });
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "non", confirm: "no" });
    await tick();
    await endSpeech(t);
    expect(t.prepared).toHaveLength(1);
    expect(offered(t)).toBeNull();
  });
});

describe("Maître du temps: routines", () => {
  const PHRASE = "planifie chaque lundi à 9 h, ouvre mon mail";

  it("without the skill: the routine phrases go to Claude as ordinary requests", async () => {
    const t = sage([]);
    await say(t, PHRASE);
    expect(t.task.command).toBe(PHRASE);
    await finishTask(t);
    await endSpeech(t);
    await say(t, "liste mes routines");
    expect(t.task.command).toBe("liste mes routines");
  });

  it("is reformulated, saved on « oui », then runs at its time in Analyse", async () => {
    const t = sage(["maitre-temps"]);
    await say(t, PHRASE);
    expect(t.task.runs).toBe(0);
    expect(t.views.at(-1)?.confirm).toMatchObject({ kind: "habitude", detail: expect.stringContaining("ouvre mon mail") });
    expect(t.views.at(-1)?.confirm?.detail).toContain("9 h 00");
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "oui", confirm: "yes" });
    await tick();
    expect(t.rituals.data.planifiees).toMatchObject([{ jours: [1], heure: 9, minute: 0, commande: "ouvre mon mail", execution: false }]);
    await endSpeech(t);
    t.clock.now = MONDAY_9;
    t.orch.tick(MONDAY_9);
    await tick();
    expect(t.task.command).toBe("ouvre mon mail");
    expect(t.task.extra?.mode).toBe("analyse");
    expect(t.rituals.data.planifiees[0].derniere).toBe(new Date(MONDAY_9).toISOString());
  });

  it("muted: the reformulation is a written note, answered like the voice question", async () => {
    const t = sage(["maitre-temps"], { self: { muet: () => true } });
    await say(t, PHRASE);
    expect(t.spoken.filter((x) => x.includes("ルーティン"))).toEqual([]);
    expect(t.notes.at(-1)?.find((n) => n.id === "habit:routine-save")?.fr).toContain("ouvre mon mail");
    t.orch.dispatch({ type: "click", id: "habit:routine-save", ok: true });
    await tick();
    expect(t.rituals.data.planifiees).toHaveLength(1);
  });

  it("Escape on the reformulation saves nothing", async () => {
    const t = sage(["maitre-temps"]);
    await say(t, PHRASE);
    t.orch.dispatch({ type: "escape" });
    await tick();
    t.orch.dispatch({ type: "click", id: "habit:routine-save", ok: true }); // a late click finds nothing to save
    await tick();
    expect(t.rituals.data.planifiees).toEqual([]);
  });

  it("« non » saves nothing", async () => {
    const t = sage(["maitre-temps"]);
    await say(t, PHRASE);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "non", confirm: "no" });
    await tick();
    expect(t.rituals.data.planifiees).toEqual([]);
    expect(t.task.runs).toBe(0);
  });

  it("a routine allowed to edit still asks at each run; « non » runs it in Analyse", async () => {
    const t = sage(["maitre-temps"]);
    t.rituals.data.planifiees = [{ id: "r1", jours: [1], heure: 9, minute: 0, commande: "range le dossier", execution: true, derniere: null }];
    t.clock.now = MONDAY_9;
    t.orch.tick(MONDAY_9);
    await tick();
    expect(t.task.runs).toBe(0);
    expect(t.views.at(-1)?.confirm).toMatchObject({ kind: "habitude", detail: "Routine : lancer en exécution ?" });
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "non", confirm: "no" });
    await tick();
    expect(t.task.command).toBe("range le dossier");
    expect(t.task.extra?.mode).toBe("analyse");
  });

  it("« oui » to that question runs it in Exécution", async () => {
    const t = sage(["maitre-temps"]);
    t.rituals.data.planifiees = [{ id: "r1", jours: [1], heure: 9, minute: 0, commande: "range le dossier", execution: true, derniere: null }];
    t.clock.now = MONDAY_9;
    t.orch.tick(MONDAY_9);
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "oui", confirm: "yes" });
    await tick();
    expect(t.task.extra?.mode).toBe("execution");
  });
});

import { describe, expect, it } from "vitest";
import { EMPTY_MEMORY, type MemoryData } from "../memoryStore.js";
import { PENDING_MS, type RitualHost } from "../ritualRunner.js";
import { EMPTY_RITUALS, type RitualData } from "../ritualStore.js";
import { EMPTY_SUGGESTIONS, type SuggestionsData } from "../suggestions.js";
import type { ImprovePort, OrchestratorOptions, SelfPort, SuggestionsPort } from "../orchestrator.js";
import { endSpeech, finishTask, growthPort, improvePort, journalPort, say, selfPort, setup, tick, type T } from "./orchestratorHarness.js";

const MONDAY_9 = new Date(2026, 10, 9, 9, 0).getTime(); // Monday 9 November 2026, 9:00
type Ports = NonNullable<OrchestratorOptions["rituals"]>;

function sage(skills: string[], over: { self?: Partial<SelfPort>; improve?: Partial<ImprovePort>; clock?: { now: number } } = {}) {
  const counts = { updates: 0 };
  const memory = { data: structuredClone(EMPTY_MEMORY) as MemoryData };
  const store = { data: structuredClone(EMPTY_SUGGESTIONS) as SuggestionsData };
  const suggestions: SuggestionsPort = { load: () => store.data, save: (d) => { store.data = d; }, warning: null };
  const growth = growthPort({ competences: skills.map((id) => ({ id, date: "2026-09-01T00:00:00.000Z" })) }, { objectif: 1e9 });
  const appended: string[] = [];
  const self = selfPort({ appendBacklog: async (texte) => { appended.push(texte); return { ok: true, reason: "" }; }, ...over.self });
  const prepared: string[] = [];
  const improve = improvePort({ prepare: async (id) => { prepared.push(id); return `/copies/${id}`; }, ...over.improve });
  const rituals = { data: structuredClone(EMPTY_RITUALS) as RitualData };
  const ports: Ports = {
    store: { load: () => structuredClone(rituals.data), save: (d) => { rituals.data = structuredClone(d); } },
    snapshot: async () => null, write: async () => null, search: async () => null, activity: () => [],
    settings: () => ({ soir: true, exclus: [] }), openProject: () => {},
  };
  const clock = over.clock ?? { now: MONDAY_9 - 3_600_000 };
  const t = setup({ suggestions, self, improve, growth, journal: journalPort({}, { save: () => {} }), rituals: ports, now: () => clock.now,
    onUpdateRequested: () => { counts.updates++; },
    memory: { load: () => memory.data, save: (m) => { memory.data = m; }, warning: null, projectDir: "/p" } });
  return { ...t, store, growth, appended, prepared, rituals, clock, counts, memory };
}

/** A task that reads a page of `host` with WebFetch, then ends. */
async function readsPage(t: T, host: string, command = "cherche la doc", scheme = "https") {
  await say(t, command);
  t.task.emit({ type: "tool", tool: "WebFetch", detail: `WebFetch ${scheme}://${host}/x`, target: host });
  await finishTask(t);
  await endSpeech(t);
}

/** What the orchestrator lends the rituals (private): a routine started by the runner at a chosen moment. */
const routineHost = (t: ReturnType<typeof sage>): RitualHost => (t.orch as unknown as { ritualHost(): RitualHost }).ritualHost();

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
    await tick(); // shown with its voice
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Mozilla");
  });

  it("a page read over http, or on a local-network name, is not an observed https site", async () => {
    const t = sage(["guide-supreme"]);
    for (let i = 0; i < 5; i++) await readsPage(t, "example.org", "cherche la doc", "http");
    for (let i = 0; i < 5; i++) await readsPage(t, "nas.local");
    expect(Object.keys(t.store.data.observations.sites ?? {})).toEqual([]);
    expect(keys(t).filter((k) => k.startsWith("raccourci:"))).toEqual([]);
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

  it("a repeated error is proposed as a backlog line; « oui » appends it", async () => {
    const t = sage(["auto-evolution"], { self: { readLog: () => LOG } });
    t.orch.detectAll();
    const s = t.orch.suggestionsSnapshot().find((x) => x.cle.startsWith("ligne:"))!;
    expect(s.action).toEqual({ type: "ligne", texte: "Error: la voix coupe" });
    t.orch.acceptSuggestion(s.id);
    expect(t.orch.suggestionsSnapshot().find((x) => x.id === s.id)?.etat).toBe("acceptee"); // no second « oui » meanwhile
    await tick();
    expect(t.appended).toEqual(["Error: la voix coupe"]);
    expect(t.orch.suggestionsSnapshot().find((x) => x.id === s.id)?.etat).toBe("faite");
    expect(t.views.at(-1)?.subtitle?.fr).toBe("C’est noté dans les améliorations.");
  });

  it("a refused commit (dirty file, wrong branch…) marks the line failed and says « impossible »", async () => {
    const t = sage(["auto-evolution"], { self: { readLog: () => LOG,
      appendBacklog: async () => ({ ok: false, reason: "docs/ameliorations.md a déjà des modifications non enregistrées." }) } });
    t.orch.detectAll();
    const s = t.orch.suggestionsSnapshot().find((x) => x.cle.startsWith("ligne:"))!;
    t.orch.acceptSuggestion(s.id);
    await tick();
    expect(t.orch.suggestionsSnapshot().find((x) => x.id === s.id)?.etat).toBe("echouee");
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Ajout impossible : docs/ameliorations.md a déjà des modifications non enregistrées.");
  });

  it("a failed write marks the line failed", async () => {
    const t = sage(["auto-evolution"], { self: { readLog: () => LOG, appendBacklog: async () => { throw new Error("disque plein"); } } });
    t.orch.detectAll();
    const s = t.orch.suggestionsSnapshot().find((x) => x.cle.startsWith("ligne:"))!;
    t.orch.acceptSuggestion(s.id);
    await tick();
    expect(t.orch.suggestionsSnapshot().find((x) => x.id === s.id)?.etat).toBe("echouee");
    expect(t.views.at(-1)?.subtitle?.fr).toContain("Ajout impossible : disque plein");
  });
});

describe("Auto-évolution: a backlog line waits for the improvement to end", () => {
  const BACKLOG = "- [ ] ligne a\n- [ ] ligne b";
  const lineSuggestion = (t: ReturnType<typeof sage>) => {
    t.orch.detectAll();
    return t.orch.suggestionsSnapshot().find((x) => x.cle.startsWith("ligne:"))!;
  };
  const LOG = "Error: la voix coupe\nError: la voix coupe\nError: la voix coupe\n";

  it("a line accepted during an improvement is not appended, stays « nouvelle », and says « already improving »", async () => {
    const t = sage(["auto-evolution"], { self: { readLog: () => LOG, readBacklog: () => BACKLOG } });
    const s = lineSuggestion(t);
    t.orch.improveNext(); // an improvement copy now exists
    await tick();
    const before = t.views.length;
    t.orch.acceptSuggestion(s.id);
    await tick();
    expect(t.appended).toEqual([]);
    expect(t.orch.suggestionsSnapshot().find((x) => x.id === s.id)?.etat).toBe("nouvelle");
    expect(t.views.length).toBeGreaterThan(before);
    expect(JSON.stringify(t.views.slice(before))).toContain("une amélioration est déjà en cours");
  });

  it("once the improvement has ended, accepting it appends normally", async () => {
    const t = sage(["auto-evolution"], { self: { readLog: () => LOG, readBacklog: () => BACKLOG } });
    const s = lineSuggestion(t);
    t.orch.improveNext();
    await tick();
    t.orch.acceptSuggestion(s.id);
    expect(t.appended).toEqual([]);
    await t.orch.rejectImprovement(t.prepared.at(-1)!);
    await tick();
    t.orch.acceptSuggestion(s.id);
    await tick();
    expect(t.appended).toEqual(["Error: la voix coupe"]);
    expect(t.orch.suggestionsSnapshot().find((x) => x.id === s.id)?.etat).toBe("faite");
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

  it("CHAIN_MAX counts every improvement of the chain, even a first one without a backlog line", async () => {
    const LOG = "Error: boom\nError: boom\nError: boom\n";
    const t = sage(["autocreation"], { self: { readBacklog: () => BACKLOG, readLog: () => LOG } });
    t.orch.detectAll();
    t.orch.acceptSuggestion(t.orch.suggestionsSnapshot().find((x) => x.cle.startsWith("code:log:"))!.id);
    for (let n = 1; n <= 5; n++) {
      await mergeCurrent(t);
      if (n === 5) break;
      expect(offered(t)).toMatchObject({ kind: "suggestion", detail: expect.stringMatching(/^Enchaîner avec l’amélioration : ligne/) });
      t.orch.speechDone(t.plays.at(-1)!.id);
      t.hear({ text: "oui", confirm: "yes" });
      await tick();
    }
    expect(t.prepared).toHaveLength(5);
    expect(offered(t)?.detail ?? "").not.toMatch(/^Enchaîner/); // no sixth in the chain (the weekly code proposal may come)
  });

  it("a chained improvement that fails keeps the update and « Publier » of the earlier merge", async () => {
    let verify = { ok: true, reason: "" };
    const t = sage(["autocreation"], { self: { readBacklog: () => BACKLOG }, improve: { verify: async () => verify } });
    t.orch.improveNext();
    await mergeCurrent(t);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "oui", confirm: "yes" }); // chained 2 starts
    await tick(); await tick();
    expect(t.prepared).toHaveLength(2);
    t.orch.updateAfterImprovement(); // the window closed meanwhile: waits for the chained one
    expect(t.counts.updates).toBe(0);
    verify = { ok: false, reason: "tests rouges" };
    t.task.emit({ type: "mode", mode: "execution" });
    await finishTask(t, "execution", undefined, false);
    await tick(); await tick();
    expect(t.counts.updates).toBe(1); // merge 1 is applied
    expect((await t.orch.publishImprovement()).ok).toBe(false); // the update took « Publier » with it, as after any update
  });

  it("…and « Terminer » after the failure still applies merge 1; « Publier » is still reachable before it", async () => {
    let verify = { ok: true, reason: "" };
    const t = sage(["autocreation"], { self: { readBacklog: () => BACKLOG }, improve: { verify: async () => verify } });
    t.orch.improveNext();
    await mergeCurrent(t);
    t.orch.speechDone(t.plays.at(-1)!.id);
    t.hear({ text: "oui", confirm: "yes" });
    await tick(); await tick();
    verify = { ok: false, reason: "tests rouges" };
    t.task.emit({ type: "mode", mode: "execution" });
    await finishTask(t, "execution", undefined, false);
    await tick(); await tick();
    expect(t.counts.updates).toBe(0);
    expect((await t.orch.publishImprovement()).ok).toBe(true);
    t.orch.updateAfterImprovement();
    expect(t.counts.updates).toBe(1);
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

  it("a routine queued behind a busy Sage keeps Analyse", async () => {
    const t = sage(["maitre-temps"]);
    await say(t, "explique le code");
    routineHost(t).run({ command: "ouvre mon mail", mode: "analyse" });
    expect(t.task.command).toBe("explique le code");
    await finishTask(t);
    await endSpeech(t);
    expect(t.task.command).toBe("ouvre mon mail");
    expect(t.task.extra?.mode).toBe("analyse");
  });

  it("a routine asked for Exécution and left unanswered (Escape) runs in Analyse", async () => {
    const t = sage(["maitre-temps"]);
    t.rituals.data.planifiees = [{ id: "r1", jours: [1], heure: 9, minute: 0, commande: "range le dossier", execution: true, derniere: null }];
    t.clock.now = MONDAY_9;
    t.orch.tick(MONDAY_9);
    await tick();
    t.orch.dispatch({ type: "escape" });
    await tick();
    expect(t.task.command).toBe("range le dossier");
    expect(t.task.extra?.mode).toBe("analyse");
  });

  it("a queued routine never starts during a video: it waits for its end", async () => {
    const t = sage(["maitre-temps"]);
    await say(t, "explique le code");
    routineHost(t).run({ command: "ouvre mon mail", mode: "analyse" });
    t.orch.setCategory("video");
    await finishTask(t);
    await tick();
    for (let i = 0; i < 3; i++) { if (t.plays.length) t.orch.speechDone(t.plays.at(-1)!.id); t.orch.flushAnnouncements(); await tick(); }
    expect(t.task.command).toBe("explique le code"); // a user's queued request would start here, a routine does not
    t.clock.now += 5 * 60_000;
    t.orch.setCategory("autre");
    for (let i = 0; i < 3 && t.task.command !== "ouvre mon mail"; i++) await endSpeech(t);
    expect(t.task.command).toBe("ouvre mon mail");
    expect(t.task.extra?.mode).toBe("analyse");
  });

  it("…and is dropped like a ritual when the video lasts too long", async () => {
    const t = sage(["maitre-temps"]);
    await say(t, "explique le code");
    routineHost(t).run({ command: "ouvre mon mail", mode: "analyse" });
    t.orch.setCategory("video");
    await finishTask(t);
    await tick();
    t.clock.now += PENDING_MS + 60_000;
    t.orch.setCategory("autre");
    for (let i = 0; i < 3; i++) if (t.plays.length) await endSpeech(t);
    expect(t.task.command).toBe("explique le code");
  });

  it("a routine always starts a fresh session, even right after a conversation it could continue", async () => {
    const t = sage(["maitre-temps"]);
    t.rituals.data.planifiees = [{ id: "r1", jours: [1], heure: 9, minute: 0, commande: "ouvre mon mail", execution: false, derniere: null }];
    t.clock.now = MONDAY_9 - 60_000;
    await say(t, "explique le code");
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s1" });
    await finishTask(t);
    await endSpeech(t);
    t.clock.now = MONDAY_9;
    t.orch.tick(MONDAY_9);
    await tick();
    expect(t.task.command).toBe("ouvre mon mail");
    expect(t.task.context).toBeUndefined();
    await finishTask(t);
    await endSpeech(t);
    await say(t, "et ensuite ?"); // the user's own next request still continues the user's conversation
    expect(t.task.context?.sessionId).toBe("s1");
  });

  it("a routine is never a heard phrase: no habit is counted for it", async () => {
    const t = sage(["maitre-temps"]);
    t.rituals.data.planifiees = [{ id: "r1", jours: [1], heure: 9, minute: 0, commande: "ouvre mon mail", execution: false, derniere: null }];
    t.hear({ text: "oui", confirm: "yes" }); // the last input was heard
    t.clock.now = MONDAY_9;
    t.orch.tick(MONDAY_9);
    await tick();
    expect(t.task.command).toBe("ouvre mon mail");
    expect(Object.keys(t.memory.data.habitudes)).toEqual([]);
    await finishTask(t);
    await endSpeech(t);
    await say(t, "ouvre mon mail"); // the same phrase asked by the user is a habit
    expect(Object.keys(t.memory.data.habitudes)).toEqual(["tache:ouvre mon mail"]);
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
    expect(t.views.at(-1)?.confirm).toMatchObject({ kind: "habitude", detail: "Routine « range le dossier » : lancer en exécution ?" });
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

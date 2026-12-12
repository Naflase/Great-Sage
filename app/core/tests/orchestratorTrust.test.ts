import { describe, expect, it } from "vitest";
import type { Grants } from "../../brain/policy.js";
import { EMPTY_SUGGESTIONS, type Suggestion, type SuggestionsData } from "../suggestions.js";
import { addEntry, type JournalData, EMPTY_JOURNAL } from "../journal.js";
import { t as tr } from "../i18n.js";
import { type T, SUMMARY, askConfirm, endSpeech, finishTask, growthPort, improvePort, journalPort, selfPort, setup, tick } from "./orchestratorHarness.js";

const DAY = new Date("2026-11-08T14:00:00+01:00").getTime();
const USUAL = "lance les tests du module date";

/** A self port that keeps brain.grants in memory, as settings.json would. */
function grantsSelf(start: Partial<Grants> = {}, written: string[] = []) {
  let grants: Grants = { webSearch: false, webFetch: false, subagents: false, ...start };
  return { written, now: () => grants,
    self: selfPort({ grants: () => grants, setGrant: (key, on) => { written.push(`${key}:${on}`); grants = { ...grants, [key]: on }; } }, written) };
}

/** Three earlier successful runs of the same request, each with « oui pour tout ». */
function usualJournal(times = 3): JournalData {
  let j = EMPTY_JOURNAL;
  for (let i = 0; i < times; i++) j = addEntry(j, { type: "tache", texte: USUAL, issue: "reussie", toutAccepte: true }, new Date(DAY - (i + 1) * 3_600_000));
  return j;
}

function withSkills(skills: string[], extra: Parameters<typeof setup>[0] = {}) {
  const growth = growthPort({ competences: skills.map((id) => ({ id, date: "2026-09-01T00:00:00.000Z" })) }, { objectif: 1e9 });
  return setup({ growth, now: () => DAY, ...extra });
}

const menu = (t: T) => t.views.at(-1)!.menu;
const keys = (t: T) => menu(t)?.items.map((i) => i.key) ?? [];
const confirm = (t: T) => { const v = t.views.at(-1)!; return v.phase === "confirmation" ? v.confirm : null; };

describe("the trust page (plan 20, lot C)", () => {
  it("no « confiance » entry without the skills", () => {
    const g = grantsSelf();
    const t = withSkills([], { self: g.self });
    t.orch.dispatch({ type: "menuOpen" });
    expect(keys(t)).not.toContain("confiance");
    t.orch.dispatch({ type: "menuPick", key: "confiance" });
    expect(menu(t)?.page).toBe("main");
  });

  it("with Œil céleste alone, only the free search switch, off by default", () => {
    const g = grantsSelf();
    const t = withSkills(["oeil-celeste"], { self: g.self });
    t.orch.dispatch({ type: "menuOpen" });
    expect(keys(t)).toContain("confiance");
    t.orch.dispatch({ type: "menuPick", key: "confiance" });
    expect(menu(t)?.page).toBe("confiance");
    expect(keys(t)).toEqual(["rechercheLibre", "retour"]);
    expect(menu(t)!.items[0].v).toBe(tr("menu.off"));
    expect(menu(t)!.items[0].on).toBe(false);
  });

  it("a switch writes brain.grants and stays on the page; a second pick turns it off", () => {
    const g = grantsSelf();
    const t = withSkills(["oeil-celeste"], { self: g.self });
    t.orch.dispatch({ type: "menuOpen" });
    t.orch.dispatch({ type: "menuPick", key: "confiance" });
    t.orch.dispatch({ type: "menuPick", key: "rechercheLibre" });
    expect(g.written).toEqual(["webSearch:true"]);
    expect(menu(t)?.page).toBe("confiance");
    expect(menu(t)!.items[0]).toMatchObject({ v: tr("menu.on"), on: true });
    t.orch.dispatch({ type: "menuPick", key: "rechercheLibre" });
    expect(g.written).toEqual(["webSearch:true", "webSearch:false"]);
  });

  it("a switch whose skill is not owned is neither shown nor applied", () => {
    const g = grantsSelf();
    const t = withSkills(["oeil-celeste"], { self: g.self });
    t.orch.dispatch({ type: "menuOpen" });
    t.orch.dispatch({ type: "menuPick", key: "confiance" });
    t.orch.dispatch({ type: "menuPick", key: "sousAgents" });
    expect(g.written).toEqual([]);
  });

  it("by voice: « active / désactive la recherche libre » with the skill", async () => {
    const g = grantsSelf();
    const t = withSkills(["oeil-celeste"], { self: g.self });
    t.hear({ wake: true, command: "active la recherche libre" });
    await tick();
    expect(g.written).toEqual(["webSearch:true"]);
    expect(t.task.runs).toBe(0);
    await endSpeech(t);
    t.hear({ wake: true, command: "disable free search" });
    await tick();
    expect(g.written).toEqual(["webSearch:true", "webSearch:false"]);
  });

  it("by voice, a switch that cannot be saved says so, changes nothing and starts no task", async () => {
    let grants: Grants = { webSearch: false, webFetch: false, subagents: false };
    let changed = 0;
    const self = selfPort({ grants: () => grants, setGrant: () => { throw new Error("EACCES"); } }, []);
    const t = withSkills(["oeil-celeste"], { self, onSettingsChanged: () => { changed++; } });
    t.hear({ wake: true, command: "active la recherche libre" });
    await tick();
    expect(t.views.at(-1)?.subtitle?.fr).toContain(tr("orchestrator.grant.saveFailed"));
    expect(grants.webSearch).toBe(false);
    expect(changed).toBe(0);
    expect(t.task.runs).toBe(0);
  });

  it("in the menu, « désactive … » sets the switch off (never a toggle that would turn it on)", () => {
    const g = grantsSelf();
    const t = withSkills(["oeil-celeste"], { self: g.self });
    t.orch.dispatch({ type: "menuOpen" });
    t.orch.dispatch({ type: "menuPick", key: "confiance" });
    t.hear({ text: "désactive la recherche libre" });
    expect(g.written).toEqual(["webSearch:false"]);
    t.hear({ text: "recherche libre" });
    expect(g.written).toEqual(["webSearch:false", "webSearch:true"]);
  });

  it.each(["coupe la recherche libre", "arrête la recherche", "stop free search"])(
    "in the menu, a negative phrase never turns an off switch on: %s", (text) => {
      const g = grantsSelf();
      const t = withSkills(["oeil-celeste"], { self: g.self });
      t.orch.dispatch({ type: "menuOpen" });
      t.orch.dispatch({ type: "menuPick", key: "confiance" });
      t.hear({ text });
      expect(g.written.filter((w) => w.endsWith(":true"))).toEqual([]);
    });

  it.each([["reflexion"], ["confirmation"]] as const)("said during a task (%s): the task screen stays, the answer comes after it", async (phase) => {
    const g = grantsSelf();
    const t = withSkills(["oeil-celeste"], { self: g.self });
    t.hear({ wake: true, command: "corrige la date" });
    if (phase === "confirmation") {
      t.task.emit({ type: "mode", mode: "execution" });
      void askConfirm(t, "c1", { auto: true });
    }
    expect(t.views.at(-1)!.phase).toBe(phase);
    t.hear({ wake: true, command: "active la recherche libre" });
    await tick();
    expect(g.written).toEqual(["webSearch:true"]);
    expect(t.views.at(-1)!.phase).toBe(phase);
    if (phase === "confirmation") t.orch.dispatch({ type: "click", id: "c1", ok: true });
    await finishTask(t, "execution", SUMMARY, phase === "reflexion");
    const line = tr("orchestrator.grantOn", { name: tr("menu.grant.webSearch") });
    for (let i = 0; i < 4 && !t.views.some((v) => v.subtitle?.fr === line); i++) await endSpeech(t);
    expect(t.views.some((v) => v.subtitle?.fr === line)).toBe(true);
  });

  it("by voice without the skill: an ordinary request, nothing written", async () => {
    const g = grantsSelf();
    const t = withSkills([], { self: g.self });
    t.hear({ wake: true, command: "active la recherche libre" });
    await tick();
    expect(g.written).toEqual([]);
    expect(t.task.runs).toBe(1);
  });
});

describe("effective grants of a task", () => {
  it("the switch on AND the skill owned; a stale switch grants nothing", () => {
    const g = grantsSelf({ webSearch: true, webFetch: true, subagents: true });
    const t = withSkills(["oeil-celeste"], { self: g.self });
    t.hear({ wake: true, command: "cherche la météo" });
    expect(t.task.extra?.grants).toEqual({ webSearch: true, webFetch: false, subagents: false });
  });

  it("without the skills: no grants passed (today's behaviour)", () => {
    const g = grantsSelf({ webSearch: true, webFetch: true, subagents: true });
    const t = withSkills([], { self: g.self });
    t.hear({ wake: true, command: "cherche la météo" });
    expect(t.task.extra?.grants).toBeUndefined();
  });

  it("read again at each attempt: a switch turned off before a retry no longer counts", async () => {
    const g = grantsSelf({ webSearch: true });
    const t = withSkills(["oeil-celeste"], { self: g.self });
    t.hear({ wake: true, command: "cherche la météo" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "s1" });
    t.task.emit({ type: "mode", mode: "analyse" });
    expect(t.task.extra?.grants).toEqual({ webSearch: true, webFetch: false, subagents: false });
    g.self.setGrant!("webSearch", false);
    await finishTask(t, "analyse", { ...SUMMARY, status: "failure", fr: "Raté." }, false);
    await endSpeech(t);
    expect(t.task.runs).toBe(2);
    expect(t.task.extra?.grants).toBeUndefined();
  });
});

describe("effective grants: never for an improvement", () => {
  it("an improvement of the Sage's own code (workdir) gets no grants, even with the switches on and the skills owned", async () => {
    const g = grantsSelf({ webSearch: true, webFetch: true, subagents: true });
    const self = { ...g.self, readBacklog: () => "- [ ] Rendre le menu plus lisible" };
    const sugg = { data: { ...EMPTY_SUGGESTIONS } as SuggestionsData };
    const t = withSkills(["oeil-celeste", "filet-celeste", "calcul-parallele"], { self, improve: improvePort(),
      suggestions: { load: () => sugg.data, save: (d) => { sugg.data = d; }, warning: null } });
    t.orch.improveNext();
    await tick(); await tick();
    expect(t.task.workdir).toBeDefined();
    expect(t.task.extra?.grants).toBeUndefined();
  });
});

describe("Lien de confiance: the usual-task question", () => {
  const ownedLink = () => withSkills(["lien-confiance"], { journal: journalPort(usualJournal()) });

  it("asks once before the first question; « oui » accepts the ordinary ones, a DANGER one is still asked", async () => {
    const t = ownedLink();
    t.hear({ wake: true, command: USUAL });
    t.task.emit({ type: "mode", mode: "execution" });
    const first = askConfirm(t, "c1", { auto: true });
    expect(confirm(t)?.kind).toBe("confiance");
    expect(t.spoken.length).toBeGreaterThan(0);
    t.orch.dispatch({ type: "click", id: confirm(t)!.id, ok: true });
    await expect(first).resolves.toBe("all");
    expect(confirm(t)).toBeNull();
    const danger = askConfirm(t, "c2", { auto: false, tool: "Bash", detail: "rm -rf build", reason: "commande dangereuse" });
    expect(confirm(t)).toMatchObject({ id: "c2", kind: "action" });
    t.orch.dispatch({ type: "click", id: "c2", ok: false });
    await expect(danger).resolves.toBe(false);
    askConfirm(t, "c3", { auto: true }); // after « oui »: no second usual-task question
    expect(confirm(t)?.kind).toBe("action");
  });

  it("a task that ends during a video takes its usual-task question with it", async () => {
    const t = ownedLink();
    t.hear({ wake: true, command: USUAL });
    t.task.emit({ type: "mode", mode: "execution" });
    askConfirm(t, "c1", { auto: true });
    expect(confirm(t)?.kind).toBe("confiance");
    t.orch.setCategory("video");
    await finishTask(t, "execution", SUMMARY, false);
    await endSpeech(t);
    expect(t.views.at(-1)!.phase).toBe("veille");
    t.orch.setCategory("code");
    await tick();
    expect(confirm(t)).toBeNull();
  });

  it("« non »: the question that was waiting is asked as usual", async () => {
    const t = ownedLink();
    t.hear({ wake: true, command: USUAL });
    t.task.emit({ type: "mode", mode: "execution" });
    const first = askConfirm(t, "c1", { auto: true });
    t.orch.dispatch({ type: "click", id: confirm(t)!.id, ok: false });
    expect(confirm(t)).toMatchObject({ id: "c1", kind: "action" });
    t.orch.dispatch({ type: "click", id: "c1", ok: true });
    await expect(first).resolves.toBe(true);
    askConfirm(t, "c2", { auto: true });
    expect(confirm(t)).toMatchObject({ id: "c2", kind: "action" }); // asked once per task
  });

  it("a first DANGER question: asked before the usual-task question, which waits for an ordinary one", () => {
    const t = ownedLink();
    t.hear({ wake: true, command: USUAL });
    t.task.emit({ type: "mode", mode: "execution" });
    void askConfirm(t, "c1", { auto: false, tool: "Bash", detail: "rm -rf build" });
    expect(confirm(t)).toMatchObject({ id: "c1", kind: "action" });
  });

  it("without the skill, or a task that is not repeated: no question", () => {
    const none = withSkills([], { journal: journalPort(usualJournal()) });
    none.hear({ wake: true, command: USUAL });
    void askConfirm(none, "c1", { auto: true });
    expect(confirm(none)).toMatchObject({ id: "c1", kind: "action" });
    const fresh = withSkills(["lien-confiance"], { journal: journalPort(usualJournal(2)) });
    fresh.hear({ wake: true, command: USUAL });
    void askConfirm(fresh, "c1", { auto: true });
    expect(confirm(fresh)).toMatchObject({ id: "c1", kind: "action" });
  });

  it("the task's journal entry keeps « tout accepté »", async () => {
    const j = journalPort();
    const t = withSkills([], { journal: j });
    t.hear({ wake: true, command: USUAL });
    t.task.emit({ type: "mode", mode: "execution" });
    const first = askConfirm(t, "c1", { auto: true });
    t.orch.dispatch({ type: "click", id: "c1", ok: true, all: true });
    await first;
    await finishTask(t, "execution", SUMMARY, false);
    expect(j.data.entries.find((e) => e.type === "tache")).toMatchObject({ texte: USUAL, issue: "reussie", toutAccepte: true });
    const k = journalPort();
    const u = withSkills([], { journal: k });
    u.hear({ wake: true, command: USUAL });
    await finishTask(u, "execution");
    expect(k.data.entries.find((e) => e.type === "tache")?.toutAccepte).toBeUndefined();
  });
});

describe("confirmation proposals (Discernement, Confiance totale)", () => {
  const suggestion = (action: Suggestion["action"]): Suggestion => ({ id: "s1", cle: "confirmation:x", famille: "reglage", titre: "x", detail: "",
    etat: "nouvelle", date: "2026-11-01T00:00:00.000Z", maj: "2026-11-01T00:00:00.000Z", action });
  const accept = (action: Suggestion["action"]) => {
    const written: string[] = [];
    const sugg = { data: { ...EMPTY_SUGGESTIONS, items: [suggestion(action)] } as SuggestionsData };
    const t = withSkills([], { self: selfPort({}, written), suggestions: { load: () => sugg.data, save: (d) => { sugg.data = d; }, warning: null } });
    t.orch.acceptSuggestion("s1");
    return written;
  };

  it.each([["auto"], ["toujours"], ["risque"]] as const)("an accepted proposal sets its level: %s", (niveau) => {
    expect(accept({ type: "confirmation", niveau })).toEqual([`confirmation:${niveau}`]);
  });

  it("no level (the older proposal) means « risque »", () => {
    expect(accept({ type: "confirmation" })).toEqual(["confirmation:risque"]);
  });

  it("Discernement's proposal is recorded after a task", async () => {
    const sugg = { data: { ...EMPTY_SUGGESTIONS, observations: { ...EMPTY_SUGGESTIONS.observations,
      confirmations: Array.from({ length: 5 }, () => ({ date: new Date(DAY - 3_600_000).toISOString(), ok: false })) } } as SuggestionsData };
    const t = withSkills(["discernement"], { self: selfPort({ confirmation: () => "risque" }),
      suggestions: { load: () => sugg.data, save: (d) => { sugg.data = d; }, warning: null } });
    t.hear({ wake: true, command: "corrige la date" });
    await finishTask(t, "execution");
    expect(sugg.data.items.find((s) => s.action.type === "confirmation")?.action).toEqual({ type: "confirmation", niveau: "toujours" });
    const none = { data: { ...sugg.data, items: [] } as SuggestionsData };
    const u = withSkills([], { self: selfPort({ confirmation: () => "risque" }),
      suggestions: { load: () => none.data, save: (d) => { none.data = d; }, warning: null } });
    u.hear({ wake: true, command: "corrige la date" });
    await finishTask(u, "execution");
    expect(none.data.items.some((s) => s.action.type === "confirmation" && s.action.niveau !== undefined)).toBe(false);
  });
});

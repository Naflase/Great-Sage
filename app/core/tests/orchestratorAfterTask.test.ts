import { describe, expect, it } from "vitest";
import type { Summary } from "../../brain/events.js";
import { EMPTY_SUGGESTIONS, type SuggestionsData } from "../suggestions.js";
import { t as tr } from "../i18n.js";
import { type T, SUMMARY, endSpeech, finishTask, growthPort, improvePort, selfPort, setup, tick } from "./orchestratorHarness.js";

const DAY = new Date("2026-11-08T14:00:00+01:00").getTime(); // daytime: the late hour does not shorten the replies
const SUITE = "lance les tests du module date";
const OFFER = () => tr("afterTask.offer", { suite: SUITE });

function withSkills(skills: string[], extra: Parameters<typeof setup>[0] = {}) {
  let clock = DAY;
  const growth = growthPort({ competences: skills.map((id) => ({ id, date: "2026-09-01T00:00:00.000Z" })) }, { objectif: 1e9 });
  const sugg = { data: { ...EMPTY_SUGGESTIONS } as SuggestionsData };
  const t = setup({ growth, now: () => clock, suggestions: { load: () => sugg.data, save: (d) => { sugg.data = d; }, warning: null },
    self: selfPort(), ...extra });
  return { ...t, sugg, advance: (ms: number) => { clock += ms; } };
}

/** A user task with a session, its report, then the end of the report's phrase. */
async function task(t: T, command: string, summary: Summary = SUMMARY) {
  t.hear({ wake: true, command });
  t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-1" });
  await finishTask(t, "execution", summary);
  await endSpeech(t);
}

const asked = (t: T) => { const v = t.views.at(-1)!; return v.phase === "confirmation" && v.confirm?.kind === "suggestion" ? v.confirm : null; };

describe("after a task (plan 20, lot B)", () => {
  it("offers the next step once after a success with Anticipation; « oui » resumes the session with it", async () => {
    const t = withSkills(["anticipation"]);
    await task(t, "corrige la date", { ...SUMMARY, suite: SUITE });
    const c = asked(t);
    expect(c?.detail).toBe(OFFER());
    expect(t.task.runs).toBe(1); // nothing started without « oui »
    t.orch.dispatch({ type: "click", id: c!.id, ok: true });
    await tick();
    expect(t.task.runs).toBe(2);
    expect(t.task.command).toBe(SUITE);
    expect(t.task.context).toEqual({ sessionId: "sess-1", previous: "corrige la date" });
  });

  it("« non » to the offer starts nothing and it is not asked again", async () => {
    const t = withSkills(["anticipation"]);
    await task(t, "corrige la date", { ...SUMMARY, suite: SUITE });
    t.orch.dispatch({ type: "click", id: asked(t)!.id, ok: false });
    await tick();
    await endSpeech(t);
    expect(t.task.runs).toBe(1);
    expect(asked(t)).toBeNull();
    expect(t.sugg.data.items[0].etat).toBe("refusee");
  });

  it.each([["anticipation"], ["origine"]])("with %s, no suite in the report: no question", async (skill) => {
    const t = withSkills([skill]);
    await task(t, "corrige la date");
    expect(asked(t)).toBeNull();
  });

  it("Prédiction offers after a success like Anticipation", async () => {
    const t = withSkills(["origine"]);
    await task(t, "corrige la date", { ...SUMMARY, suite: SUITE });
    expect(asked(t)?.detail).toBe(OFFER());
  });

  it("no offer without the skill, after a failure, or after an improvement", async () => {
    const none = withSkills([]);
    await task(none, "corrige la date", { ...SUMMARY, suite: SUITE });
    expect(asked(none)).toBeNull();
    expect(none.task.extra?.aptitudes).toBeUndefined(); // today's behaviour exactly
    const failed = withSkills(["anticipation"]);
    await task(failed, "corrige la date", { ...SUMMARY, status: "failure", suite: SUITE });
    expect(asked(failed)).toBeNull();
    const self = selfPort({ readBacklog: () => "- [ ] Rendre le menu plus lisible" });
    const imp = withSkills(["anticipation"], { self, improve: improvePort() });
    imp.orch.improveNext();
    await tick(); await tick();
    expect(imp.task.workdir).toBeDefined();
    expect(imp.task.extra?.aptitudes).toBeUndefined();
    imp.task.emit({ type: "session", apiKeySource: "none", sessionId: "s2" });
    await finishTask(imp, "execution", { ...SUMMARY, suite: SUITE });
    expect(imp.sugg.data.items.some((s) => s.action.type === "suite")).toBe(false);
  });

  it("during a video the offer waits and is never spoken; it comes at the exit", async () => {
    const t = withSkills(["anticipation"]);
    t.hear({ wake: true, command: "corrige la date" });
    t.task.emit({ type: "session", apiKeySource: "none", sessionId: "sess-1" });
    t.orch.setCategory("video");
    await finishTask(t, "execution", { ...SUMMARY, suite: SUITE });
    await tick();
    expect(asked(t)).toBeNull();
    expect(t.spoken.some((s) => s.includes(SUITE))).toBe(false);
    t.orch.setCategory("code");
    await tick();
    for (let i = 0; i < 3 && !asked(t); i++) await endSpeech(t);
    expect(asked(t)?.detail).toBe(OFFER());
  });

  it("muted, the offer is a written note with its buttons", async () => {
    const t = withSkills(["anticipation"], { self: selfPort({ muet: () => true }) });
    await task(t, "corrige la date", { ...SUMMARY, suite: SUITE });
    expect(t.notes.flat().some((n) => n.confirm && n.fr.includes(SUITE))).toBe(true);
  });

  it("asks the brain for the aptitudes owned", async () => {
    const t = withSkills(["anticipation", "oeil-expert", "pensee-parallele", "resistance-refus"]);
    t.hear({ wake: true, command: "corrige la date" });
    expect(t.task.extra?.aptitudes).toEqual({ suite: true, relecture: true, etapes: true, autreApproche: true });
  });

  it("a refused action is not asked again with Résistance au refus: the brain is told to find another approach", async () => {
    const t = withSkills(["resistance-refus"]);
    t.hear({ wake: true, command: "corrige la date" });
    expect(t.task.extra?.aptitudes).toEqual({ autreApproche: true });
  });

  it("Empathie: the fourth request within ten minutes asks for short replies", async () => {
    const t = withSkills(["empathie"]);
    for (let i = 0; i < 3; i++) {
      await task(t, `demande ${i}`);
      expect(t.task.extra?.aptitudes).toBeUndefined();
      t.advance(60_000);
    }
    t.hear({ wake: true, command: "demande 4" });
    expect(t.task.extra?.aptitudes).toEqual({ bref: true });
  });

  it("TodoWrite with 4 items shows « Étape 3/4 »; without Pensée parallèle no line", async () => {
    const todos = { todos: [{ content: "a", status: "completed" }, { content: "b", status: "completed" },
      { content: "écrire le test", status: "in_progress" }, { content: "d", status: "pending" }] };
    for (const [skills, shown] of [[["pensee-parallele"], true], [[], false]] as const) {
      const t = withSkills([...skills]);
      t.hear({ wake: true, command: "corrige la date" });
      t.task.emit({ type: "mode", mode: "execution" });
      t.task.emit({ type: "tool", tool: "TodoWrite", detail: "TodoWrite", step: { k: 3, n: 4, titre: "écrire le test" } });
      await tick();
      const line = tr("afterTask.step", { k: "3", n: "4", titre: "écrire le test" });
      expect(t.views.at(-1)!.subtitle?.fr === line).toBe(shown);
    }
  });

  it("relecture items are added to the report chips with Œil d'expert", async () => {
    const t = withSkills(["oeil-expert"]);
    t.hear({ wake: true, command: "corrige la date" });
    await finishTask(t, "execution", { ...SUMMARY, chips: ["2 fichiers"], relecture: ["oubli du cas vide"] });
    const o = t.views.at(-1)!.outcome;
    expect(o?.type === "done" && o.summary.chips).toEqual(["2 fichiers", tr("afterTask.review", { item: "oubli du cas vide" })]);
  });
});

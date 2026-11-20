import { describe, expect, it } from "vitest";
import { t as tr } from "../i18n.js";
import { COACH_AVAILABLE, COACH_DEFAULTS, type CoachSettings } from "../coach/settings.js";
import { makePersonalGate } from "../../electron/coachWiring.js";
import { endSpeech, say, setup, tick, type T } from "./orchestratorHarness.js";

/** The coach's switches kept in memory, as settings.json would; the personal level goes through the real warning gate. */
function switches(o: { start?: Partial<CoachSettings>; answer?: number; failActif?: boolean } = {}) {
  let now: CoachSettings = { ...COACH_DEFAULTS, ...o.start };
  const written: string[] = [];
  let asked = 0;
  const gate = makePersonalGate({
    show: async () => { asked++; return o.answer ?? 0; },
    save: (on) => { written.push(`personnel:${on}`); now = { ...now, personnel: on }; },
  });
  const port = {
    active: () => false, setHidden: () => {},
    switches: {
      settings: () => now,
      setActif: (on: boolean) => { if (!o.failActif) { written.push(`actif:${on}`); now = { ...now, actif: on }; } return now.actif; },
      setFunction: (f: string, on: boolean) => { written.push(`${f}:${on}`); now = { ...now, fonctions: { ...now.fonctions, [f]: on } }; },
      setPersonnel: gate,
    },
  };
  return { port, written, asked: () => asked, now: () => now };
}

const menu = (t: T) => t.views.at(-1)!.menu;
const keys = (t: T) => menu(t)?.items.map((i) => i.key) ?? [];
const item = (t: T, key: string) => menu(t)?.items.find((i) => i.key === key);
const subtitles = (t: T) => t.views.map((v) => v.subtitle?.fr).filter(Boolean);
const openPage = (t: T) => { t.orch.dispatch({ type: "menuOpen" }); t.orch.dispatch({ type: "menuPick", key: "coach" }); };

describe("the coach page of the ring menu", () => {
  it("the main page always has the « Coach League » entry, showing off", () => {
    const s = switches();
    const t = setup({ coach: s.port });
    t.orch.dispatch({ type: "menuOpen" });
    expect(item(t, "coach")).toMatchObject({ fr: tr("tray.coach"), v: tr("menu.off") });
  });

  it("no entry without the coach's switches", () => {
    const t = setup({ coach: { active: () => false, setHidden: () => {} } });
    t.orch.dispatch({ type: "menuOpen" });
    expect(keys(t)).not.toContain("coach");
  });

  it("coach off: only « Activé » and « Retour »", () => {
    const t = setup({ coach: switches().port });
    openPage(t);
    expect(menu(t)?.page).toBe("coach");
    expect(keys(t)).toEqual(["coachActif", "retour"]);
    expect(item(t, "coachActif")).toMatchObject({ fr: tr("tray.coach.on"), v: tr("menu.off") });
  });

  it("coach on: « Activé », each available function, « Usage personnel », « Retour »", () => {
    const t = setup({ coach: switches({ start: { actif: true } }).port });
    openPage(t);
    expect(keys(t)).toEqual(["coachActif", ...COACH_AVAILABLE.map((f) => `coach:${f}`), "coachPersonnel", "retour"]);
    expect(item(t, "coachActif")).toMatchObject({ v: tr("menu.on"), sel: true });
    expect(item(t, "coach:duel")).toMatchObject({ fr: tr("tray.coach.fn.duel"), v: tr("menu.on"), sel: true });
    expect(item(t, "coachPersonnel")).toMatchObject({ fr: tr("tray.coach.personal"), v: tr("menu.off") });
  });

  it("« Activé » turns the coach on and answers as the tray does", async () => {
    const s = switches();
    const t = setup({ coach: s.port });
    openPage(t);
    t.orch.dispatch({ type: "menuPick", key: "coachActif" });
    await tick();
    expect(s.written).toEqual(["actif:true"]);
    expect(subtitles(t)).toContain(tr("coach.enabled"));
    expect(t.task.runs).toBe(0);
  });

  it("« Activé » turns it off again with no answer, the page stays", () => {
    const s = switches({ start: { actif: true } });
    const t = setup({ coach: s.port });
    openPage(t);
    t.orch.dispatch({ type: "menuPick", key: "coachActif" });
    expect(s.written).toEqual(["actif:false"]);
    expect(menu(t)?.page).toBe("coach");
    expect(keys(t)).toEqual(["coachActif", "retour"]);
  });

  it("a function switch flips it and stays on the page", () => {
    const s = switches({ start: { actif: true } });
    const t = setup({ coach: s.port });
    openPage(t);
    t.orch.dispatch({ type: "menuPick", key: "coach:objets" });
    expect(s.written).toEqual(["objets:false"]);
    expect(item(t, "coach:objets")).toMatchObject({ v: tr("menu.off") });
    expect(item(t, "coach:objets")?.sel).toBeUndefined();
  });

  it("coach off: a function or the personal level is never written", async () => {
    const s = switches();
    const t = setup({ coach: s.port });
    openPage(t);
    t.orch.dispatch({ type: "menuPick", key: "coach:duel" });
    t.orch.dispatch({ type: "menuPick", key: "coachPersonnel" });
    await tick();
    expect(s.written).toEqual([]);
    expect(s.asked()).toBe(0);
  });

  it("« Usage personnel » asks the warning: a refusal writes nothing", async () => {
    const s = switches({ start: { actif: true }, answer: 0 });
    const t = setup({ coach: s.port });
    openPage(t);
    t.orch.dispatch({ type: "menuPick", key: "coachPersonnel" });
    await tick();
    expect(s.asked()).toBe(1);
    expect(s.written).toEqual([]);
    expect(item(t, "coachPersonnel")?.v).toBe(tr("menu.off"));
  });

  it("« Usage personnel » with « Activer à mes risques »: on, shown on the page", async () => {
    const s = switches({ start: { actif: true }, answer: 1 });
    const t = setup({ coach: s.port });
    openPage(t);
    t.orch.dispatch({ type: "menuPick", key: "coachPersonnel" });
    await tick();
    expect(s.written).toEqual(["personnel:true"]);
    expect(item(t, "coachPersonnel")).toMatchObject({ v: tr("menu.on"), sel: true });
    t.orch.dispatch({ type: "menuPick", key: "coachPersonnel" }); // turning it off asks nothing
    await tick();
    expect(s.asked()).toBe(1);
    expect(s.written).toEqual(["personnel:true", "personnel:false"]);
  });
});

describe("spoken coach switch", () => {
  it("« active le coach » / « désactive le coach »: saved, answered, no task", async () => {
    const s = switches();
    const t = setup({ coach: s.port });
    await say(t, "active le coach");
    expect(s.written).toEqual(["actif:true"]);
    expect(subtitles(t)).toContain(tr("coach.enabled"));
    await endSpeech(t);
    await say(t, "désactive le coach");
    expect(s.written).toEqual(["actif:true", "actif:false"]);
    expect(subtitles(t)).toContain(tr("coach.disabled"));
    expect(t.task.runs).toBe(0);
  });

  it("\"turn on the coach\" / \"turn off the coach\"", async () => {
    const s = switches();
    const t = setup({ coach: s.port });
    await say(t, "turn on the coach");
    await endSpeech(t);
    await say(t, "turn off the coach");
    expect(s.written).toEqual(["actif:true", "actif:false"]);
    expect(t.task.runs).toBe(0);
  });

  it("in the menu, without the wake word", () => {
    const s = switches();
    const t = setup({ coach: s.port });
    openPage(t);
    t.hear({ text: "active le coach" });
    expect(s.written).toEqual(["actif:true"]);
  });

  it("a save that fails says so", async () => {
    const s = switches({ failActif: true });
    const t = setup({ coach: s.port });
    await say(t, "active le coach");
    expect(subtitles(t).some((s) => s!.includes(tr("orchestrator.grant.saveFailed")))).toBe(true);
    expect(subtitles(t)).not.toContain(tr("coach.enabled"));
  });

  it.each(["active le coach vocal de mon jeu", "turn on the coach lights"])("an ordinary request reaches the brain: %s", async (phrase) => {
    const s = switches();
    const t = setup({ coach: s.port });
    await say(t, phrase);
    expect(s.written).toEqual([]);
    expect(t.task.runs).toBe(1);
    expect(t.task.command).toBe(phrase);
  });
});

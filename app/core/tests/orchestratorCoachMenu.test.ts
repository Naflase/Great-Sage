import { describe, expect, it } from "vitest";
import { t as tr } from "../i18n.js";
import { COACH_AVAILABLE, COACH_DEFAULTS, listedFunctions, type CoachAvailable, type CoachFunction, type CoachSettings } from "../coach/settings.js";
import { makePersonalGate } from "../../electron/coachWiring.js";
import { endSpeech, say, setup, tick, type T } from "./orchestratorHarness.js";
import { allowProfils, withProfilsWithdrawn } from "./coachProfilsHelper.js";

allowProfils();

/** The coach's switches kept in memory, as settings.json would; the personal level goes through the real warning gate. */
function switches(o: { start?: Partial<CoachSettings>; answer?: number; failActif?: boolean; failFunction?: boolean;
  listed?: (c: CoachSettings) => readonly CoachAvailable[] } = {}) {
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
      setFunction: (f: CoachFunction, on: boolean) => {
        if (!o.failFunction) { written.push(`${f}:${on}`); now = { ...now, fonctions: { ...now.fonctions, [f]: on } }; }
        return now.fonctions[f];
      },
      setPersonnel: gate,
      ...(o.listed ? { listed: () => o.listed!(now) } : {}),
    },
  };
  return { port, written, asked: () => asked, now: () => now };
}

const menu = (t: T) => t.views.at(-1)!.menu;
const keys = (t: T) => menu(t)?.items.map((i) => i.key) ?? [];
const item = (t: T, key: string) => menu(t)?.items.find((i) => i.key === key);
const subtitles = (t: T) => t.views.map((v) => v.subtitle?.fr).filter(Boolean);
/** The page, coach on, personal level off: the « courant » functions only (plan 21's four, plan 23's three, plan 24's one). */
const COURANT = ["coachActif", "coach:objectifs", "coach:duel", "coach:objets", "coach:bilans", "coach:plan", "coach:runes",
  "coach:profils", "coach:apresPartie", "coachPersonnel", "retour"];
const ALL_TEN = ["coachActif", "coach:objectifs", "coach:duel", "coach:objets", "coach:bilans", "coach:plan", "coach:runes",
  "coach:profils", "coach:apresPartie", "coachPersonnel", "coach:pourcentage", "coach:surnombre", "retour"];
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

  it("coach on: « Activé », each « courant » function, « Usage personnel », « Retour »", () => {
    const t = setup({ coach: switches({ start: { actif: true } }).port });
    openPage(t);
    expect(keys(t)).toEqual(COURANT);
    expect(item(t, "coachActif")).toMatchObject({ v: tr("menu.on"), on: true });
    expect(item(t, "coach:duel")).toMatchObject({ fr: tr("tray.coach.fn.duel"), v: tr("menu.on"), on: true });
    expect(item(t, "coachPersonnel")).toMatchObject({ fr: tr("tray.coach.personal"), v: tr("menu.off") });
  });

  it("a click on « Activé » turns the coach on silently: the page stays and now lists the functions", async () => {
    const s = switches();
    const t = setup({ coach: s.port });
    openPage(t);
    await tick(); // the question of the page is shown with its voice
    const before = new Set(subtitles(t)).size;
    t.orch.dispatch({ type: "menuPick", key: "coachActif" });
    await tick();
    expect(s.written).toEqual(["actif:true"]);
    expect(menu(t)?.page).toBe("coach");
    expect(keys(t)).toEqual(COURANT);
    expect(new Set(subtitles(t)).size).toBe(before); // no new line said
    expect(subtitles(t)).not.toContain(tr("coach.enabled"));
    expect(t.task.runs).toBe(0);
  });

  it("« Activé » turns it off again with no answer, the page stays", async () => {
    const s = switches({ start: { actif: true } });
    const t = setup({ coach: s.port });
    openPage(t);
    await tick(); // the question of the page is shown with its voice
    const before = new Set(subtitles(t)).size;
    t.orch.dispatch({ type: "menuPick", key: "coachActif" });
    await tick();
    expect(s.written).toEqual(["actif:false"]);
    expect(menu(t)?.page).toBe("coach");
    expect(keys(t)).toEqual(["coachActif", "retour"]);
    expect(new Set(subtitles(t)).size).toBe(before); // no new line said
    expect(subtitles(t)).not.toContain(tr("coach.disabled"));
  });

  it("personal level on, all ten listed: the « personnel » switches come after « Usage personnel », with their kanji", () => {
    const t = setup({ coach: switches({ start: { actif: true, personnel: true }, listed: (c) => listedFunctions(c, { modelReady: true }) }).port });
    openPage(t);
    expect(keys(t)).toEqual(ALL_TEN);
    expect(item(t, "coach:pourcentage")).toMatchObject({ k: "勝率", fr: tr("tray.coach.fn.pourcentage"), v: tr("menu.on"), on: true });
    expect(item(t, "coach:surnombre")).toMatchObject({ k: "数的", fr: tr("tray.coach.fn.surnombre"), v: tr("menu.on"), on: true });
  });

  it("personal level on, no listed(): the « courant » functions only", () => {
    const t = setup({ coach: switches({ start: { actif: true, personnel: true } }).port });
    openPage(t);
    expect(keys(t)).toEqual(COURANT);
  });

  it("a listed « personnel » function is shown only while the personal level is on", () => {
    const t = setup({ coach: switches({ start: { actif: true }, listed: () => COACH_AVAILABLE }).port });
    openPage(t);
    expect(keys(t)).toEqual(COURANT);
  });

  it("listed « personnel » switches flip and stay on the page", () => {
    const s = switches({ start: { actif: true, personnel: true }, listed: (c) => listedFunctions(c, { modelReady: true }) });
    const t = setup({ coach: s.port });
    openPage(t);
    t.orch.dispatch({ type: "menuPick", key: "coach:pourcentage" });
    t.hear({ text: "active le surnombre" });
    t.hear({ text: "désactive le surnombre" });
    expect(s.written).toEqual(["pourcentage:false", "surnombre:false"]);
    expect(item(t, "coach:pourcentage")).toMatchObject({ v: tr("menu.off"), on: false });
    expect(menu(t)?.page).toBe("coach");
  });

  it.each([
    ["personal off", { actif: true }, (c: CoachSettings) => listedFunctions(c, { modelReady: true })],
    ["no model", { actif: true, personnel: true }, (c: CoachSettings) => listedFunctions(c, { modelReady: false })],
    ["no listed()", { actif: true, personnel: true }, undefined],
  ] as const)("coach:pourcentage while not listed (%s): never written, said or clicked, no answer", async (_why, start, listed) => {
    const s = switches({ start, ...(listed ? { listed } : {}) });
    const t = setup({ coach: s.port });
    openPage(t);
    await tick(); // the question of the page is shown with its voice
    const before = new Set(subtitles(t)).size;
    t.orch.dispatch({ type: "menuPick", key: "coach:pourcentage" });
    t.hear({ text: "désactive le pourcentage" });
    t.hear({ text: "pourcentage" });
    await tick();
    expect(s.written).toEqual([]);
    expect(new Set(subtitles(t)).size).toBe(before);
    expect(t.task.runs).toBe(0);
  });

  it.each([["coach:inconnu"], ["coach:pourcentage"]] as const)("a key outside the list is never written: %s", (key) => {
    const s = switches({ start: { actif: true } });
    const t = setup({ coach: s.port });
    openPage(t);
    t.orch.dispatch({ type: "menuPick", key: key as never });
    expect(s.written).toEqual([]);
  });

  it("the three pre-game switches show with their kanji, flip by click and by voice, and stay on the page", () => {
    const s = switches({ start: { actif: true } });
    const t = setup({ coach: s.port });
    openPage(t);
    expect(item(t, "coach:plan")).toMatchObject({ k: "作戦", fr: tr("tray.coach.fn.plan"), v: tr("menu.on"), on: true });
    expect(item(t, "coach:runes")).toMatchObject({ k: "符文", fr: tr("tray.coach.fn.runes"), v: tr("menu.on"), on: true });
    expect(item(t, "coach:profils")).toMatchObject({ k: "戦歴", fr: tr("tray.coach.fn.profils"), v: tr("menu.on"), on: true });
    t.orch.dispatch({ type: "menuPick", key: "coach:plan" });
    t.hear({ text: "désactive les runes" });
    t.hear({ text: "coupe les profils" });
    t.hear({ text: "active le plan" });
    expect(s.written).toEqual(["plan:false", "runes:false", "profils:false", "plan:true"]);
    expect(item(t, "coach:runes")).toMatchObject({ v: tr("menu.off"), on: false });
    expect(menu(t)?.page).toBe("coach");
  });

  it("the post-game report switch shows after « Profils » with 戦評, flips by click and by voice, and stays on the page", () => {
    const s = switches({ start: { actif: true }, listed: (c) => listedFunctions(c, { modelReady: false }) });
    const t = setup({ coach: s.port });
    openPage(t);
    expect(keys(t)).toEqual(COURANT);
    expect(item(t, "coach:apresPartie")).toMatchObject({ k: "戦評", fr: tr("tray.coach.fn.apresPartie"), v: tr("menu.on"), on: true });
    t.orch.dispatch({ type: "menuPick", key: "coach:apresPartie" });
    t.hear({ text: "active le post-game report" });
    t.hear({ text: "désactive le bilan d'après-partie" });
    t.hear({ text: "désactive les bilans" });
    expect(s.written).toEqual(["apresPartie:false", "apresPartie:true", "apresPartie:false", "bilans:false"]);
    expect(item(t, "coach:apresPartie")).toMatchObject({ v: tr("menu.off"), on: false });
    expect(menu(t)?.page).toBe("coach");
  });

  it("the post-game report switch withdrawn: not shown, neither a click nor a word writes it", () => {
    const s = switches({ start: { actif: true }, listed: (c) => listedFunctions(c, { modelReady: true, withdrawn: new Set(["apresPartie"]) }) });
    const t = setup({ coach: s.port });
    openPage(t);
    expect(keys(t)).toEqual(COURANT.filter((k) => k !== "coach:apresPartie"));
    t.orch.dispatch({ type: "menuPick", key: "coach:apresPartie" });
    t.hear({ text: "désactive le bilan d'après-partie" });
    expect(s.written).toEqual([]);
  });

  it("a pre-game switch withdrawn from the list is not shown, and neither a click nor a word writes it", () => {
    const s = switches({ start: { actif: true }, listed: (c) => listedFunctions(c, { modelReady: true, withdrawn: new Set(["runes"]) }) });
    const t = setup({ coach: s.port });
    openPage(t);
    expect(keys(t)).toEqual(COURANT.filter((k) => k !== "coach:runes"));
    t.orch.dispatch({ type: "menuPick", key: "coach:runes" });
    t.hear({ text: "désactive les runes" });
    expect(s.written).toEqual([]);
  });

  it("profils as shipped (in WITHDRAWN): not on the page, personal level or not, and neither a click nor a word writes it", async () => {
    await withProfilsWithdrawn(() => {
      const s = switches({ start: { actif: true, personnel: true }, listed: (c) => listedFunctions(c, { modelReady: true }) });
      const t = setup({ coach: s.port });
      openPage(t);
      expect(keys(t)).toEqual(ALL_TEN.filter((k) => k !== "coach:profils"));
      t.orch.dispatch({ type: "menuPick", key: "coach:profils" });
      t.hear({ text: "désactive les profils" });
      t.hear({ text: "turn off the profiles" });
      expect(s.written).toEqual([]);
      expect(s.now().fonctions.profils).toBe(true);
      // the same without a port that lists: the page itself refuses a withdrawn function
      const bare = switches({ start: { actif: true } });
      const t2 = setup({ coach: bare.port });
      openPage(t2);
      expect(keys(t2)).not.toContain("coach:profils");
    });
  });

  it("a coach switch picked from another page is never written", () => {
    const s = switches({ start: { actif: true } });
    const t = setup({ coach: s.port });
    t.orch.dispatch({ type: "menuOpen" });
    t.orch.dispatch({ type: "menuPick", key: "coach:duel" });
    t.orch.dispatch({ type: "menuPick", key: "coachActif" });
    expect(s.written).toEqual([]);
  });

  it("a function that cannot be saved says so", async () => {
    const s = switches({ start: { actif: true }, failFunction: true });
    const t = setup({ coach: s.port });
    openPage(t);
    t.orch.dispatch({ type: "menuPick", key: "coach:duel" });
    await tick();
    expect(subtitles(t).some((x) => x!.includes(tr("orchestrator.grant.saveFailed")))).toBe(true);
  });

  it.each([
    ["activé", true, false, ["actif:true"]], ["activé", true, true, []], ["on", true, true, []],
    ["désactivé", false, true, ["actif:false"]], ["off", false, false, []],
  ] as const)("said on the page, « %s » sets « Activé » (start %s/%s), never toggles", (phrase, _on, start, written) => {
    const s = switches({ start: { actif: start } });
    const t = setup({ coach: s.port });
    openPage(t);
    t.hear({ text: phrase });
    expect(s.written.filter((w) => w.startsWith("actif"))).toEqual(written);
    expect(menu(t)?.page).toBe("coach");
  });

  it("said on the page, a function's name turns it on and a negative phrase turns it off", () => {
    const s = switches({ start: { actif: true } });
    const t = setup({ coach: s.port });
    openPage(t);
    t.hear({ text: "désactive les objets" });
    t.hear({ text: "désactive les objets" });
    t.hear({ text: "objets" });
    t.hear({ text: "objets" });
    expect(s.written).toEqual(["objets:false", "objets:true"]);
  });

  it("a function switch flips it and stays on the page", () => {
    const s = switches({ start: { actif: true } });
    const t = setup({ coach: s.port });
    openPage(t);
    t.orch.dispatch({ type: "menuPick", key: "coach:objets" });
    expect(s.written).toEqual(["objets:false"]);
    expect(item(t, "coach:objets")).toMatchObject({ v: tr("menu.off") });
    expect(item(t, "coach:objets")?.on).toBe(false);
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
    expect(item(t, "coachPersonnel")).toMatchObject({ v: tr("menu.on"), on: true });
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

  it.each(["arrête le coach", "stop the coach"])("« %s » is still a stop, as before: the coach is untouched, nothing starts", async (phrase) => {
    const s = switches({ start: { actif: true } });
    const t = setup({ coach: s.port });
    t.hear({ wake: true, command: phrase, text: phrase, stop: true });
    await tick();
    expect(s.written).toEqual([]);
    expect(t.task.runs).toBe(0);
    t.hear({ wake: true, command: "corrige la date" });
    await tick();
    t.hear({ wake: true, command: phrase, text: phrase, stop: true });
    await tick();
    expect(t.task.stopped).toBe(true); // during a task, the stop still stops it
    expect(s.written).toEqual([]);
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

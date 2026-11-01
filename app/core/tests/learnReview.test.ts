import { afterEach, describe, expect, it, vi } from "vitest";
import { labelled } from "../lines.js";
import { t } from "../i18n.js";
import { EMPTY_CACHE, EMPTY_LEARN, cacheKey, type LearnData } from "../learnStore.js";
import type { Animation } from "../learnTypes.js";
import type { LearnPorts } from "../learnRunner.js";
import { EMPTY_RITUALS, type RitualData } from "../ritualStore.js";
import { endSpeech, growthPort, selfPort, setup, tick } from "./orchestratorHarness.js";

const DIR = "/demo";
const at = (day: number) => new Date(2026, 9, day, 8).getTime();
const animation: Animation = { cle: "src/a.ts#total", empreinte: "abcdef0123456789", titre: "Total", etapes: [
  { ligne: 1, texte: "Start", variables: [], appel: null }], recap: "Total", idee: "Loop", surTonCode: "Loop",
  notions: ["boucle-for"], exemple: true };
const OFFER = () => t("learn.review.offer", { notion: "boucle for" });
const subtitle = () => labelled({ jp: "問。", fr: OFFER() }).fr;
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };
const active: Array<ReturnType<typeof setup>> = [];
afterEach(() => { active.splice(0).forEach((h) => h.orch.dispose()); vi.restoreAllMocks(); });

function harness(o: { cached?: boolean; habit?: boolean; mute?: boolean; timeoutMs?: number; start?: number } = {}) {
  const clock = { now: o.start ?? at(22) };
  let data: LearnData = { ...structuredClone(EMPTY_LEARN), projets: { [DIR]: { mode: "apprendre", annonce: "2026-10-01T08:00:00.000Z",
    plusTard: 0, dernierPlusTard: null, objectifDemande: "2026-10-01", niveau: null, feuille: null, rayures: [], refusees: [],
    notions: { "boucle-for": { etat: "a_revoir", vue: null, revoir: "2026-10-21T08:00:00.000Z" } } } } };
  const brain = { planRoadmap: vi.fn(async () => null), planTrajet: vi.fn(async () => null), writeSteps: vi.fn(async () => null),
    verifyStep: vi.fn(async () => null), showCode: vi.fn(async () => null) };
  const key = cacheKey(DIR, animation.empreinte, ["const x = 1;"], "debutant", "fr");
  const learn: LearnPorts = { store: { load: () => structuredClone(data), save: (d) => { data = structuredClone(d); } },
    cache: { load: () => o.cached === false ? structuredClone(EMPTY_CACHE) : { version: 1, entrees: {
      [key]: { animation, lignes: 10, code: null, vu: "2026-10-21T08:00:00.000Z" } } }, save: () => {} }, brain,
    settings: () => ({ auto: false, niveau: "debutant", testsAuto: [], fichiersFeuille: [] }), saveTestsAuto: () => {}, language: () => "fr" };
  let ritual: RitualData = { ...structuredClone(EMPTY_RITUALS), asked: o.habit ? ["actus", "soir"] : ["meteo", "actus", "soir"] };
  const h = setup({ now: () => clock.now, ...(o.timeoutMs ? { suggestTimeoutMs: o.timeoutMs } : {}), learn, growth: growthPort({ competences: o.habit ? [{ id: "aurore", date: "2026-10-01" }] : [] }),
    ...(o.mute ? { self: selfPort({ muet: () => true, setMuet: () => {} }) } : {}),
    rituals: { store: { load: () => structuredClone(ritual), save: (d) => { ritual = structuredClone(d); } },
      snapshot: async () => null, write: async () => null, search: async () => null, activity: () => [],
      settings: () => ({ soir: true, exclus: [] }), openProject: () => {} } });
  active.push(h);
  const morning = async () => { h.orch.moment({ kind: "ouverture", at: clock.now, absentMs: null }); await settle(); };
  const answer = async (ok: boolean) => { h.orch.dispatch({ type: "click", id: "habit:learn-review", ok }); await settle(); };
  const orders = async () => { const ac = new AbortController(); const p = h.orch.learnServer()!.wait({ projet: DIR, fenetre: "review-test" }, ac.signal); ac.abort(); return p; };
  return { ...h, clock, morning, answer, orders, brain, data: () => data };
}

describe("morning learning review", () => {
  it("the morning offers one review, never a quiz", async () => {
    const h = harness(); await h.morning();
    expect(h.data().revue.jour).toBeNull();
    await endSpeech(h);
    expect(h.views.at(-1)?.confirm).toMatchObject({ id: "habit:learn-review", kind: "habitude" });
    expect(h.views.at(-1)?.subtitle?.fr).toBe(subtitle());
    await endSpeech(h);
    h.hear({ text: "oui", confirm: "yes" }); await settle();
    expect(h.task.runs).toBe(0);
    h.orch.projectOpened({ project: DIR, editor: "code" });
    expect((await h.orders()).map((o) => o.type)).toEqual(["jouer"]);
    for (const call of Object.values(h.brain)) expect(call).not.toHaveBeenCalled();
  });

  it("waits until the habit question has been answered", async () => {
    const h = harness({ habit: true }); await h.morning(); await endSpeech(h);
    expect(h.views.at(-1)?.confirm?.id).toBe("habit:meteo");
    expect(h.data().revue.jour).toBeNull();
    await endSpeech(h);
    h.orch.dispatch({ type: "click", id: "habit:meteo", ok: false }); await settle();
    expect(h.data().revue.jour).toBeNull();
    await endSpeech(h);
    expect(h.views.at(-1)?.subtitle?.fr).toBe(subtitle());
  });

  it("at most one review a day; not now is respected until tomorrow", async () => {
    const h = harness(); await h.morning(); await endSpeech(h); await h.answer(false); await endSpeech(h);
    await h.morning(); h.orch.tick(); h.orch.flushAnnouncements(); await settle();
    expect(h.views.at(-1)?.confirm).toBeNull();
    expect(h.data().revue.jour).toBe("2026-10-22");
    h.orch.projectOpened({ project: DIR, editor: "code" });
    expect(await h.orders()).toEqual([]);
    h.clock.now = at(23); await h.morning(); await endSpeech(h);
    expect(h.views.at(-1)?.subtitle?.fr).toBe(subtitle());
    expect(h.data().revue.jour).toBe("2026-10-23");
  });

  it("no review when nothing is cached", async () => {
    const h = harness({ cached: false });
    const offer = vi.spyOn(h.orch.learnServer()!, "offerReview");
    await h.morning(); await endSpeech(h);
    h.orch.flushAnnouncements(); h.orch.tick();
    expect(offer).toHaveBeenCalledTimes(1);
    expect(h.views.at(-1)?.confirm).toBeNull();
    expect(h.data().revue.jour).toBeNull();
  });

  it("without the editor the review waits for the first open project; Compris marks it understood", async () => {
    const h = harness(); await h.morning(); await endSpeech(h); await h.answer(true);
    expect(await h.orders()).toEqual([]);
    h.orch.projectOpened({ project: DIR, editor: "code" });
    expect(await h.orders()).toEqual([{ type: "jouer", animation, numeros: Array.from({ length: 10 }, (_, i) => i + 1), niveau: 1, reextraire: true }]);
    h.orch.learnServer()!.event({ type: "fin", cle: animation.cle, choix: "compris" });
    expect(h.data().projets[DIR].notions["boucle-for"]).toMatchObject({ etat: "vue", revoir: null });
  });

  it("with a live editor wait, Yes plays the cached review immediately", async () => {
    const h = harness(); await h.morning(); await endSpeech(h);
    const ac = new AbortController();
    const waiting = h.orch.learnServer()!.wait({ projet: DIR, fenetre: "live-review" }, ac.signal);
    await h.answer(true); ac.abort();
    expect((await waiting).map((o) => o.type)).toEqual(["jouer"]);
  });

  it("a video holds the offer with the greeting", async () => {
    const h = harness(); h.orch.setCategory("video"); await h.morning();
    expect(h.plays).toEqual([]); expect(h.data().revue.jour).toBeNull();
    h.orch.setCategory("code"); await settle();
    expect(h.data().revue.jour).toBeNull(); await endSpeech(h);
    expect(h.views.at(-1)?.subtitle?.fr).toBe(subtitle());
  });

  it("a video during the offer restores the same review question", async () => {
    const h = harness(); await h.morning(); await endSpeech(h);
    h.orch.setCategory("video"); await settle();
    h.orch.setCategory("code"); await settle();
    expect(h.views.at(-1)?.confirm?.id).toBe("habit:learn-review");
    expect(h.views.at(-1)?.subtitle?.fr).toBe(subtitle());
  });

  it("mute offers the review in a written note", async () => {
    const h = harness({ mute: true }); await h.morning();
    await endSpeech(h);
    expect(h.notes.flat().some((n) => n.fr === OFFER())).toBe(true);
    expect(h.spoken).toEqual([]);
  });
  it("registers the review question with the phase hook so Escape works, and Escape closes it", async () => {
    const h = harness(); await h.morning(); await endSpeech(h);
    expect(h.views.at(-1)?.confirm?.id).toBe("habit:learn-review");
    expect(h.phases.at(-1)).toBe("confirmation");
    h.orch.dispatch({ type: "escape" }); await settle();
    expect(h.views.at(-1)?.confirm).toBeNull();
    expect(h.data().revue.jour).toBe("2026-10-22");
    expect(await h.orders()).toEqual([]);
  });

  it("an unanswered review closes as not now after the delay", async () => {
    const h = harness({ timeoutMs: 30 }); await h.morning(); await endSpeech(h);
    expect(h.views.at(-1)?.confirm?.id).toBe("habit:learn-review");
    await new Promise((r) => setTimeout(r, 80)); await settle();
    expect(h.views.at(-1)?.confirm).toBeNull();
    h.orch.projectOpened({ project: DIR, editor: "code" });
    expect(await h.orders()).toEqual([]);
  });

  it.each(["jeu", "video"] as const)("a %s that starts after the greeting holds the review without consuming the day", async (cat) => {
    const h = harness({ habit: true }); await h.morning(); await endSpeech(h);
    expect(h.views.at(-1)?.confirm?.id).toBe("habit:meteo");
    h.orch.dispatch({ type: "click", id: "habit:meteo", ok: false }); await settle(); h.orch.setCategory(cat); await endSpeech(h); h.orch.tick(); h.orch.flushAnnouncements(); await settle();
    expect(h.views.at(-1)?.confirm).toBeNull();
    expect(h.data().revue.jour).toBeNull();
    h.orch.setCategory("code"); await settle(); await endSpeech(h);
    expect(h.views.at(-1)?.subtitle?.fr).toBe(subtitle());
    expect(h.data().revue.jour).toBe("2026-10-22");
  });

  it("does not cut a pending free answer: the review waits for the city", async () => {
    const h = harness({ habit: true }); await h.morning(); await endSpeech(h);
    h.orch.dispatch({ type: "click", id: "habit:meteo", ok: true }); await settle(); await endSpeech(h);
    h.orch.tick(); h.orch.flushAnnouncements(); await settle();
    expect(h.views.at(-1)?.confirm?.id).not.toBe("habit:learn-review");
    expect(h.data().revue.jour).toBeNull();
  });

  it("an unanswered city only holds the review for that day", async () => {
    const h = harness({ habit: true }); await h.morning(); await endSpeech(h);
    h.orch.dispatch({ type: "click", id: "habit:meteo", ok: true }); await settle(); await endSpeech(h);
    h.orch.tick(); h.orch.flushAnnouncements(); await settle();
    expect(h.data().revue.jour).toBeNull();
    h.clock.now = at(23); await h.morning(); await endSpeech(h);
    expect(h.views.at(-1)?.subtitle?.fr).toBe(subtitle());
    expect(h.data().revue.jour).toBe("2026-10-23");
  });

  it("the day starts at 5:00: 4:59 still belongs to yesterday, 5:01 is a new day with a new review", async () => {
    const h = harness(); await h.morning(); await endSpeech(h); await h.answer(false); await endSpeech(h);
    expect(h.data().revue.jour).toBe("2026-10-22");
    h.clock.now = new Date(2026, 9, 23, 4, 59).getTime(); await h.morning(); await endSpeech(h);
    h.orch.tick(); h.orch.flushAnnouncements(); await settle();
    expect(h.views.at(-1)?.confirm).toBeNull();
    expect(h.data().revue.jour).toBe("2026-10-22");
    h.clock.now = new Date(2026, 9, 23, 5, 1).getTime(); await h.morning(); await endSpeech(h);
    expect(h.views.at(-1)?.subtitle?.fr).toBe(subtitle());
    expect(h.data().revue.jour).toBe("2026-10-23");
  });

  it("two greetings the same day make one offer", async () => {
    const h = harness();
    const offer = vi.spyOn(h.orch.learnServer()!, "offerReview");
    await h.morning(); await endSpeech(h); await h.answer(false); await endSpeech(h);
    await h.morning(); await endSpeech(h); h.orch.tick(); h.orch.flushAnnouncements(); await settle();
    const shown = h.views.filter((v) => v.confirm?.id === "habit:learn-review").length;
    expect(h.views.at(-1)?.confirm).toBeNull();
    expect(offer.mock.calls.length).toBe(1);
    expect(shown).toBeGreaterThan(0);
    expect(h.data().revue.jour).toBe("2026-10-22");
  });
});

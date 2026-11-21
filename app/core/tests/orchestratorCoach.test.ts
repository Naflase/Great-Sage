import { afterEach, describe, expect, it, vi } from "vitest";
import { COACH_SPEECH_GRACE_MS, COACH_VOICE_LATE_MS } from "../orchestrator.js";
import { askConfirm, endSpeech, finishTask, say, selfPort, setup, tick, type T } from "./orchestratorHarness.js";

const LINE = "告。一分後、バロン。";
afterEach(() => { vi.useRealTimers(); });

/** A coach that records each setHidden call. */
const coachOf = (active = true) => {
  const hidden: boolean[] = [];
  return { hidden, port: { active: () => active, setHidden: (on: boolean) => { hidden.push(on); } } };
};
const mic = (t: T) => t.listening.at(-1);
const subtitles = (t: T) => t.views.map((v) => v.subtitle?.fr).filter(Boolean);

describe("the coach's voice past the in-game mute", () => {
  it("in a game the coach speaks and the Sage does not", async () => {
    const t = setup();
    t.orch.setCategory("jeu");
    expect(await t.orch.coachSpeak(LINE)).toBe(true);
    expect(t.spoken).toEqual([LINE]);
    expect(t.coachPlays).toEqual([{ id: expect.any(String), path: expect.stringMatching(/\.wav$/), ms: 1500 }]);
    expect(t.plays).toEqual([]);
    expect(t.notes.flat()).toEqual([]);
    expect(t.views.at(-1)?.phase ?? "veille").toBe("veille");
    expect(t.phases).toEqual([]);
    t.orch.coachSpeechDone(t.coachPlays[0]!.id);
    t.orch.announce({ jp: "告。保存しました。", fr: "C'est enregistré." });
    await tick();
    expect(t.notes.flat().map((n) => n.fr)).toContain("C'est enregistré."); // an announcement during a game is still a written note
    expect(t.spoken).toEqual([LINE]);
  });

  describe("not spoken", () => {
    it("manual mute", async () => {
      const t = setup({ self: selfPort({ muet: () => true, setMuet: () => {} }) });
      t.orch.setCategory("jeu");
      expect(await t.orch.coachSpeak(LINE)).toBe(false);
      expect(t.coachPlays).toEqual([]);
      expect(t.spoken).toEqual([]);
      expect(mic(t)).not.toBe(false);
    });
    it("a video in front", async () => {
      const t = setup();
      t.orch.setCategory("video");
      expect(await t.orch.coachSpeak(LINE)).toBe(false);
      expect(t.coachPlays).toEqual([]);
      expect(t.spoken).toEqual([]);
      expect(mic(t)).not.toBe(false);
    });
    it("a Sage phrase playing", async () => {
      const t = setup();
      t.orch.announce({ jp: "告。", fr: "Une annonce." });
      await tick();
      expect(t.plays).toHaveLength(1);
      const before = t.listening.length;
      expect(await t.orch.coachSpeak(LINE)).toBe(false);
      expect(t.coachPlays).toEqual([]);
      expect(t.listening.length).toBe(before); // the microphone stays as the Sage's phrase left it
      await endSpeech(t);
      expect(mic(t)).toBe(true);
    });
    it("while listening (ecoute)", async () => {
      const t = setup({ listenTimeoutMs: 10_000 });
      t.hear({ wake: true, command: "" });
      expect(t.views.at(-1)!.phase).toBe("ecoute");
      expect(await t.orch.coachSpeak(LINE)).toBe(false);
      expect(t.coachPlays).toEqual([]);
      expect(mic(t)).not.toBe(false);
      t.orch.dispose();
    });
    it("voice offline: the synthesis fails", async () => {
      const t = setup();
      t.voice.speak = async () => null;
      expect(await t.orch.coachSpeak(LINE)).toBe(false);
      expect(t.coachPlays).toEqual([]);
      expect(mic(t)).toBe(true);
    });
    it("a synthesis that took 3 s", async () => {
      let clock = 1_000_000;
      const t = setup({ now: () => clock });
      t.voice.speak = async (id) => { clock += 3000; return { path: `/tmp/${id}.wav`, duration: 1 }; };
      expect(3000).toBeGreaterThan(COACH_VOICE_LATE_MS);
      expect(await t.orch.coachSpeak(LINE)).toBe(false);
      expect(t.coachPlays).toEqual([]);
      expect(mic(t)).toBe(true);
    });
    it("no coach audio channel on the screen", async () => {
      const t = setup();
      delete (t.ui as { coachPlay?: unknown }).coachPlay;
      expect(await t.orch.coachSpeak(LINE)).toBe(false);
      expect(t.spoken).toEqual([]);
      expect(mic(t)).not.toBe(false);
    });
  });

  it("the microphone is closed while the phrase plays and reopens at coachSpeechDone", async () => {
    const t = setup();
    t.orch.setCategory("jeu");
    await t.orch.coachSpeak(LINE);
    expect(mic(t)).toBe(false);
    t.orch.coachSpeechDone(t.coachPlays[0]!.id);
    expect(mic(t)).toBe(true);
  });

  it("a Sage speechDone during a coach phrase does not reopen it", async () => {
    const t = setup();
    t.orch.setCategory("jeu");
    await t.orch.coachSpeak(LINE);
    t.orch.announce({ jp: "告。", fr: "Une note." }); // written during a game, its subtitle time ends through speechDone
    await tick();
    expect(t.plays).toHaveLength(1);
    await endSpeech(t);
    expect(mic(t)).toBe(false);
    t.orch.coachSpeechDone(t.coachPlays[0]!.id);
    expect(mic(t)).toBe(true);
  });

  it("coachSpeechDone during a Sage phrase does not reopen it", async () => {
    const t = setup();
    await t.orch.coachSpeak(LINE);
    t.orch.announce({ jp: "告。", fr: "Une annonce." });
    await tick();
    expect(t.spoken).toEqual([LINE, "告。"]);
    t.orch.coachSpeechDone(t.coachPlays[0]!.id);
    expect(mic(t)).toBe(false);
    await endSpeech(t);
    expect(mic(t)).toBe(true);
  });

  it("a screen that never answers: reopened after duration + 1000 ms", async () => {
    vi.useFakeTimers();
    const t = setup();
    t.orch.setCategory("jeu");
    await t.orch.coachSpeak(LINE);
    vi.advanceTimersByTime(1500 + COACH_SPEECH_GRACE_MS - 1);
    expect(mic(t)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(mic(t)).toBe(true);
    t.orch.coachSpeechDone(t.coachPlays[0]!.id); // a late answer changes nothing
    expect(t.listening.filter((on) => on)).toHaveLength(1);
    t.orch.dispose();
  });

  it("dispose clears that timer", async () => {
    vi.useFakeTimers();
    const t = setup();
    t.orch.setCategory("jeu");
    await t.orch.coachSpeak(LINE);
    t.orch.dispose();
    vi.advanceTimersByTime(10_000);
    expect(mic(t)).toBe(false);
  });
});

describe("« cache » / « montre » hide or show the coach", () => {
  it("« Grand Sage, cache »: hidden, answered, no task", async () => {
    const c = coachOf();
    const t = setup({ coach: c.port });
    await say(t, "cache");
    expect(c.hidden).toEqual([true]);
    expect(subtitles(t)).toContain("Coach masqué.");
    expect(t.spoken).toContain("了。");
    expect(t.task.runs).toBe(0);
  });

  it("« montre »: shown", async () => {
    const c = coachOf();
    const t = setup({ coach: c.port });
    await say(t, "montre");
    expect(c.hidden).toEqual([false]);
    expect(subtitles(t)).toContain("Coach affiché.");
    expect(t.task.runs).toBe(0);
  });

  it("hide / show the coach", async () => {
    const c = coachOf();
    const t = setup({ coach: c.port });
    await say(t, "hide");
    await endSpeech(t);
    await say(t, "show the coach");
    expect(c.hidden).toEqual([true, false]);
    expect(t.task.runs).toBe(0);
  });

  it("heard while listening, without the wake word", async () => {
    const c = coachOf();
    const t = setup({ coach: c.port, listenTimeoutMs: 10_000 });
    t.hear({ wake: true, command: "" });
    t.hear({ text: "cache toi" });
    await tick();
    expect(c.hidden).toEqual([true]);
    expect(subtitles(t)).toContain("Coach masqué.");
    expect(t.task.runs).toBe(0);
    t.orch.dispose();
  });

  /** What a phrase did, compared between a Sage with an active coach and one without a coach. */
  const outcome = async (phrase: string, coach?: ReturnType<typeof coachOf>["port"]) => {
    const t = setup(coach ? { coach } : {});
    await say(t, phrase);
    return { runs: t.task.runs, command: t.task.command, phases: t.phases, opened: t.opened, spoken: t.spoken, views: t.views.map((v) => v.phase) };
  };
  it.each(["cache le fichier secret", "montre ta croissance", "show your growth", "hide the file"])("« %s » behaves as before", async (phrase) => {
    const c = coachOf();
    expect(await outcome(phrase, c.port)).toEqual(await outcome(phrase));
    expect(c.hidden).toEqual([]);
  });

  it("coach inactive: « cache » reaches the reducer as before", async () => {
    const c = coachOf(false);
    const t = setup({ coach: c.port });
    await say(t, "cache");
    expect(c.hidden).toEqual([]);
    expect(await outcome("cache", c.port)).toEqual(await outcome("cache"));
    expect(t.task.runs).toBe(1);
    expect(t.task.command).toBe("cache");
  });

  it("said during a task, the answer waits for rest", async () => {
    const c = coachOf();
    const t = setup({ coach: c.port });
    await say(t, "combien de fichiers");
    await say(t, "cache");
    expect(c.hidden).toEqual([true]);
    expect(subtitles(t)).not.toContain("Coach masqué.");
    expect(t.task.runs).toBe(1);
    expect(t.task.stopped).toBe(false);
    await finishTask(t);
    await endSpeech(t);
    expect(subtitles(t)).toContain("Coach masqué.");
  });
});

describe("« oui » imports the rune page the card offers", () => {
  /** A coach whose rune offer is open (or not, or throws), counting each accept. */
  const runesOf = (offered: () => boolean = () => true) => {
    const r = { accepted: 0, asked: 0 };
    const port = { active: () => true, setHidden: () => {}, runes: { offered: () => { r.asked++; return offered(); }, accept: () => { r.accepted++; } } };
    return { r, port };
  };
  /** What a phrase did, compared between a Sage with that coach and one without a coach. */
  const outcome = async (phrase: string, coach?: ReturnType<typeof runesOf>["port"]) => {
    const t = setup(coach ? { coach } : {});
    await say(t, phrase);
    return { runs: t.task.runs, command: t.task.command, phases: t.phases, opened: t.opened, spoken: t.spoken, views: t.views.map((v) => v.phase) };
  };

  it("with an offer, « Grand Sage, oui » accepts once and dispatches nothing else", async () => {
    const c = runesOf();
    const t = setup({ coach: c.port });
    await say(t, "oui");
    expect(c.r.accepted).toBe(1);
    expect(t.orch.phase).toBe("veille");
    expect(t.phases).toEqual([]);
    expect(t.spoken).toEqual([]);   // no answer: the card and the coach's phrase say the outcome
    expect(t.plays).toEqual([]);
    expect(t.task.runs).toBe(0);
  });

  it.each(["ouais", "yes", "importe les runes", "Import the runes."])("« %s » accepts too", async (phrase) => {
    const c = runesOf();
    const t = setup({ coach: c.port });
    await say(t, phrase);
    expect(c.r.accepted).toBe(1);
    expect(t.task.runs).toBe(0);
  });

  it("while listening, « oui » accepts and the Sage stops listening", async () => {
    const c = runesOf();
    const t = setup({ coach: c.port, listenTimeoutMs: 10_000 });
    t.hear({ wake: true, command: "" });
    expect(t.orch.phase).toBe("ecoute");
    t.hear({ text: "oui", confirm: "yes" });
    await tick();
    expect(c.r.accepted).toBe(1);
    expect(t.orch.phase).toBe("veille");
    expect(t.task.runs).toBe(0);
    expect(t.spoken).toEqual([]);
    t.orch.dispose();
  });

  it("without the wake word, at rest, « oui » is not taken", async () => {
    const c = runesOf();
    const t = setup({ coach: c.port });
    t.hear({ text: "oui", confirm: "yes" });
    await tick();
    expect(c.r.accepted).toBe(0);
  });

  it("no offer: « oui » goes on as today", async () => {
    const c = runesOf(() => false);
    expect(await outcome("oui", c.port)).toEqual(await outcome("oui"));
    expect(c.r.accepted).toBe(0);
    expect(c.r.asked).toBe(1);
  });

  it("an offered() that throws: as no offer", async () => {
    const c = runesOf(() => { throw new Error("boom"); });
    expect(await outcome("oui", c.port)).toEqual(await outcome("oui"));
    expect(c.r.accepted).toBe(0);
  });

  it("an accept() that throws: still handled, nothing else dispatched", async () => {
    const port = { active: () => true, setHidden: () => {}, runes: { offered: () => true, accept: () => { throw new Error("boom"); } } };
    const t = setup({ coach: port });
    await say(t, "oui");
    expect(t.task.runs).toBe(0);
    expect(t.orch.phase).toBe("veille");
  });

  it.each(["oui oui", "oui mais non", "yes please do it"])("« %s » is not the offer's yes", async (phrase) => {
    const c = runesOf();
    expect(await outcome(phrase, c.port)).toEqual(await outcome(phrase));
    expect(c.r.accepted).toBe(0);
  });

  it("during a confirmation, « oui » answers the confirmation and accept is never called", async () => {
    const c = runesOf();
    const t = setup({ coach: c.port });
    t.hear({ wake: true, command: "corrige les tests" });
    t.task.emit({ type: "mode", mode: "execution" });
    const answer = askConfirm(t, "c1", { tool: "Bash", detail: "Bash git push", reason: "git" });
    await tick();
    t.orch.speechDone(t.plays.at(-1)!.id);
    expect(t.orch.phase).toBe("confirmation");
    t.hear({ wake: true, command: "oui", text: "Grand Sage oui", confirm: "yes" });   // with the wake word too
    expect(await answer).toBe(true);
    expect(t.orch.phase).toBe("travail");
    expect(c.r.accepted).toBe(0);
  });

  it("in the ring menu, « oui » is not taken", async () => {
    const c = runesOf();
    const t = setup({ coach: c.port, listenTimeoutMs: 10_000 });
    t.orch.dispatch({ type: "menuOpen" });
    expect(t.orch.phase).toBe("menu");
    t.hear({ text: "oui", confirm: "yes" });
    t.hear({ wake: true, command: "oui", text: "Grand Sage oui", confirm: "yes" });
    await tick();
    expect(c.r.accepted).toBe(0);
    t.orch.dispose();
  });

  it("while the Sage works or speaks, « Grand Sage, oui » is not taken", async () => {
    const c = runesOf();
    const t = setup({ coach: c.port });
    await say(t, "combien de fichiers");
    await say(t, "oui");
    expect(c.r.accepted).toBe(0);
    await finishTask(t);
    expect(t.orch.phase).toBe("annonce");
    await say(t, "oui");
    expect(c.r.accepted).toBe(0);
  });

  it("« Grand Sage, stop »: never an import", async () => {
    const c = runesOf();
    const t = setup({ coach: c.port });
    t.hear({ wake: true, stop: true, command: "oui" });
    await tick();
    expect(c.r.accepted).toBe(0);
  });

  it("a coach without the rune port: « oui » goes on as today", async () => {
    const t = setup({ coach: coachOf().port });
    await say(t, "oui");
    const plain = setup();
    await say(plain, "oui");
    expect(t.task.runs).toBe(plain.task.runs);
    expect(t.task.command).toBe(plain.task.command);
  });
});

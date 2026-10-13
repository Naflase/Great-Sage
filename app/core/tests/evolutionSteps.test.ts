import { describe, expect, it } from "vitest";
import { PREPARED_PHRASES } from "../phrases.js";
import { labelled } from "../lines.js";
import { EVOLUTION_STEPS, NOTICE_STEP, REDUCED_STEPS, WORLD_PHRASES, EVOLUTION_QUESTION, SPEECH, speechMs } from "../evolutionSteps.js";

const names = (s: typeof EVOLUTION_STEPS) => s.map((x) => x.name);
const sum = (s: typeof EVOLUTION_STEPS) => s.reduce((n, x) => n + x.ms, 0);

describe("evolution steps", () => {
  it("follow the validated storyline: 8 steps, one failure cycle, then the gold", () => {
    expect(NOTICE_STEP).toMatchObject({ name: "notice", voice: "sage", line: { jp: "告。" } });
    expect(EVOLUTION_QUESTION.jp).toBe("問。進化が可能です。大賢者の進化を申請しますか？");
    expect(EVOLUTION_QUESTION.fr).toBe("Je peux évoluer. Veux-tu que je demande l'évolution du Grand Sage ?");
    expect(names(EVOLUTION_STEPS)).toEqual(["ok", "prog", "attempt", "tiles", "attempt", "veins", "ring", "emb"]);
    // the validated split (anim-avant-apres.html, cas 3): 了 0.6 · 進化中 1.4 · attempt 1.0 · T1 · attempt 0.6 · veins · Successful 1.2 · 智慧之王 2.3
    expect(EVOLUTION_STEPS.map((s) => s.ms)).toEqual([600, 1400, 1000, 2750, 600, 2420, 1200, 2300]);
    expect(EVOLUTION_STEPS.at(-1)!.line!.jp).toBe("ユニークスキル「大賢者」が究極能力「智慧之王ラファエル」へと進化しました。");
    expect(EVOLUTION_STEPS.at(-1)!.voice).toBe("world");
  });

  it("lasts about 12 s after « oui » (≤ 12.5 s), the Notice 1.2 s", () => {
    expect(sum(EVOLUTION_STEPS)).toBeGreaterThanOrEqual(11_500);
    expect(sum(EVOLUTION_STEPS)).toBeLessThanOrEqual(12_500);
    expect(NOTICE_STEP.ms).toBe(1200);
  });

  it("no step under 1 s, except the two the validated split keeps short (了 and the second attempt)", () => {
    const short = EVOLUTION_STEPS.map((s, i) => (s.ms < 1000 ? `${i}:${s.name}` : null)).filter(Boolean);
    expect(short).toEqual(["0:ok", "4:attempt"]);
    for (const s of EVOLUTION_STEPS) expect(s.ms, s.name).toBeGreaterThanOrEqual(600);
    // a hard cut (different scene without fade) only between an attempt and a failure
    const fades = new Set(["ok", "prog", "tiles", "veins", "ring", "emb"]);
    EVOLUTION_STEPS.forEach((s, i) => {
      const prev = EVOLUTION_STEPS[i - 1];
      if (prev && !fades.has(s.name)) expect(["attempt", "failed"]).toContain(s.name);
    });
  });

  it("the speech estimate follows its documented constants", () => {
    expect(SPEECH.moraPerSecond).toBeCloseTo(7.5 * 0.95, 5); // VOICEVOX at the configured speedScale 0.95
    expect(speechMs("了。")).toBe(Math.round(SPEECH.padMs + (2 / SPEECH.moraPerSecond) * 1000)); // kanji = 2 morae, final 。 = no pause
    expect(speechMs("大賢者、進化中。")).toBe(Math.round(SPEECH.padMs + SPEECH.pauseMs + (12 / SPEECH.moraPerSecond) * 1000));
    expect(speechMs("しょう")).toBe(Math.round(SPEECH.padMs + (2 / SPEECH.moraPerSecond) * 1000)); // small kana join the previous mora
    expect(speechMs("「スキル」")).toBe(speechMs("スキル")); // quotes are silent
  });

  it("no spoken line is longer than its step (the orchestrator does not wait for the voice)", () => {
    // the last step is held by its line (announceId): the emblem stays until the line ends, so it cannot be cut
    for (const s of [NOTICE_STEP, ...EVOLUTION_STEPS.slice(0, -1)]) {
      if (!s.line) continue;
      expect(speechMs(s.line.jp), `${s.name} « ${s.line.jp} »`).toBeLessThanOrEqual(s.ms);
    }
    for (const s of REDUCED_STEPS.slice(0, -1)) if (s.line) expect(speechMs(s.line.jp), s.name).toBeLessThanOrEqual(s.ms);
  });

  it("reduced motion keeps only 了 and the emblem, with the same texts", () => {
    expect(names(REDUCED_STEPS)).toEqual(["ok", "emb"]);
    expect(REDUCED_STEPS[0].line!.jp).toBe(EVOLUTION_STEPS[0].line!.jp);
    expect(REDUCED_STEPS[0].line!.fr).toBe(EVOLUTION_STEPS[0].line!.fr);
    expect(REDUCED_STEPS[1]).toBe(EVOLUTION_STEPS.at(-1));
    expect(REDUCED_STEPS[0].ms).toBeGreaterThanOrEqual(1500); // the 了 card is read, not flashed
  });

  it("every spoken line is prepared, each with its own voice", () => {
    for (const s of [NOTICE_STEP, ...EVOLUTION_STEPS]) {
      if (!s.line) continue;
      if (s.voice === "world") expect(WORLD_PHRASES, s.line.jp).toContain(s.line.jp);
      else expect(PREPARED_PHRASES, s.line.jp).toContain(s.line.jp);
    }
    expect(PREPARED_PHRASES).toContain(EVOLUTION_QUESTION.jp);
    expect(WORLD_PHRASES).not.toContain(EVOLUTION_QUESTION.jp);
  });

  it("M2: the « en cours » step leaves time for its whole line", () => {
    const prog = EVOLUTION_STEPS.find((s) => s.name === "prog")!;
    expect(prog.line!.jp).toBe("進化中。");
    expect(prog.line!.fr).toBe("Évolution du Grand Sage en cours.");
    expect(speechMs(prog.line!.jp)).toBeLessThanOrEqual(prog.ms);
  });

  it("the offer is a question: 問, subtitle « Question : »", () => {
    expect(labelled(EVOLUTION_QUESTION).fr).toBe("Question : Je peux évoluer. Veux-tu que je demande l'évolution du Grand Sage ?");
  });
});

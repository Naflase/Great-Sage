import { describe, expect, it } from "vitest";
import { PREPARED_PHRASES } from "../phrases.js";
import { labelled } from "../lines.js";
import { EVOLUTION_STEPS, NOTICE_STEP, REDUCED_STEPS, WORLD_PHRASES, EVOLUTION_QUESTION } from "../evolutionSteps.js";

const names = (s: typeof EVOLUTION_STEPS) => s.map((x) => x.name);

describe("evolution steps", () => {
  it("follow the validated storyline", () => {
    expect(NOTICE_STEP).toMatchObject({ name: "notice", voice: "sage", line: { jp: "告。" } });
    expect(EVOLUTION_QUESTION.jp).toBe("問。進化が可能です。大賢者の進化を申請しますか？");
    expect(EVOLUTION_QUESTION.fr).toBe("Je peux évoluer. Veux-tu que je demande l'évolution du Grand Sage ?");
    expect(names(EVOLUTION_STEPS)).toEqual(["ok", "prog", "attempt", "failed", "attempt", "failed", "attempt", "failed",
      "tiles", "attempt", "tiles2", "attempt", "failed", "veins", "ring", "emb"]);
    expect(EVOLUTION_STEPS.slice(2, 8).map((s) => s.ms)).toEqual([1500, 1300, 1100, 1000, 800, 800]);
    expect(EVOLUTION_STEPS.at(-1)!.line!.jp).toBe("ユニークスキル「大賢者」が究極能力「智慧之王ラファエル」へと進化しました。");
  });

  it("is comfortable: no step shorter than 0.8 s, about 40 s in all", () => {
    for (const s of EVOLUTION_STEPS) expect(s.ms, s.name).toBeGreaterThanOrEqual(800);
    const total = EVOLUTION_STEPS.reduce((n, s) => n + s.ms, 0) + NOTICE_STEP.ms;
    expect(total).toBeGreaterThanOrEqual(35_000);
    expect(total).toBeLessThanOrEqual(50_000);
    // a hard cut (different scene without fade) only between an attempt and a failure
    const fades = new Set(["ok", "prog", "tiles", "tiles2", "veins", "ring", "emb"]);
    EVOLUTION_STEPS.forEach((s, i) => {
      const prev = EVOLUTION_STEPS[i - 1];
      if (prev && !fades.has(s.name)) expect(["attempt", "failed"]).toContain(s.name);
    });
  });

  it("reduced motion keeps only 了 and the emblem", () => {
    expect(names(REDUCED_STEPS)).toEqual(["ok", "emb"]);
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
    expect(EVOLUTION_STEPS.find((s) => s.name === "prog")!.ms).toBeGreaterThanOrEqual(3800);
  });

  it("the offer is a question: 問, subtitle « Question : »", () => {
    expect(labelled(EVOLUTION_QUESTION).fr).toBe("Question : Je peux évoluer. Veux-tu que je demande l'évolution du Grand Sage ?");
  });
});

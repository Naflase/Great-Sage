import { KNOWLEDGE_PHRASES } from "../skillKnowledge.js";
import { describe, expect, it } from "vitest";
import { ALREADY_KNOWN, NOTHING_TO_FORGET, SAVE_FAILED, SITE_NOT_ADDED, knowledgeLine } from "../growthLines.js";
import { NEW_CONVERSATION, RELOAD, REPEAT, ackLine, confirmLine, outcomeLine } from "../lines.js";
import { PREPARED_PHRASES } from "../phrases.js";
import { COACH_PHRASES } from "../coach/lines.js";
import { CONSEIL_JP } from "../growthLines.js";

describe("PREPARED_PHRASES", () => {
  it("always prepares the coach's phrases, so a coach turned on from the menu speaks at once", () => {
    for (const p of COACH_PHRASES) expect(PREPARED_PHRASES).toContain(p);
  });

  it("prepares the already-evolved answer", () => {
    expect(PREPARED_PHRASES).toContain("解。すでに進化しています。");
  });

  it("does not prepare the obsolete evolution announcement", () => {
    expect(PREPARED_PHRASES).not.toContain("告。進化が完了しました。智慧之王、ラファエルです。");
  });

  it("holds every fixed phrase the Sage says, once each", () => {
    const expected = [
      ackLine("analyse").jp, ackLine("execution").jp, REPEAT.jp, NEW_CONVERSATION.jp, RELOAD.jp,
      confirmLine({ id: "c", kind: "action", detail: "x", reason: "y" }).jp,
      confirmLine({ id: "c", kind: "continue", detail: "", reason: "" }).jp,
      outcomeLine({ type: "failed", reason: "x" }, 0).jp, outcomeLine({ type: "stopped" }, 0).jp,
      ALREADY_KNOWN.jp, NOTHING_TO_FORGET.jp, SITE_NOT_ADDED.jp, SAVE_FAILED.jp, knowledgeLine([]).jp,
    ];
    expect(PREPARED_PHRASES).toEqual(expect.arrayContaining(expected));
    expect(new Set(PREPARED_PHRASES).size).toBe(PREPARED_PHRASES.length);
  });
});

describe("prepared phrases (compétences)", () => {
  it("prepares the fixed advice line", () => {
    expect(PREPARED_PHRASES).toContain(CONSEIL_JP);
  });
});

describe("prepared phrases (knowledge by level)", () => {
  it("prepares every fixed answer about skills", () => {
    for (const p of KNOWLEDGE_PHRASES) expect(PREPARED_PHRASES).toContain(p);
  });
});

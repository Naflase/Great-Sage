import { describe, expect, it } from "vitest";
import { initialState, reduce, type OnboardingAction, type OnboardingState } from "../onboardingState.js";

const run = (s: OnboardingState, ...a: OnboardingAction[]) => a.reduce(reduce, s);
const voice = (rvc: boolean) => ({ type: "voiceStatus", voice: { voicevox: true, rvc } }) as const;

describe("onboarding reducer", () => {
  it("starts on the intro with nothing known", () => {
    expect(initialState()).toMatchObject({ step: "intro", voice: null, refreshes: 0, introSkipped: false, name: "", sayName: false, error: null });
  });
  it("introDone goes to voice without marking the intro skipped", () => {
    const s = run(initialState(), { type: "introDone" });
    expect(s.step).toBe("voice");
    expect(s.introSkipped).toBe(false);
  });
  it("introSkip goes to voice and marks the intro skipped", () => {
    const s = run(initialState(), { type: "introSkip" });
    expect(s).toMatchObject({ step: "voice", introSkipped: true });
  });
  it("stores the voice status", () => {
    expect(run(initialState(), voice(false)).voice).toEqual({ voicevox: true, rvc: false });
  });
  it("counts refresh actions", () => {
    const s = run(initialState(), { type: "refresh" }, { type: "refresh" }, { type: "refresh" });
    expect(s.refreshes).toBe(3);
  });
  it("voiceContinue is refused while the RVC model is missing", () => {
    const s = run(initialState(), { type: "introDone" }, voice(false), { type: "voiceContinue" });
    expect(s.step).toBe("voice");
  });
  it("voiceContinue is refused while the status is unknown", () => {
    expect(run(initialState(), { type: "introDone" }, { type: "voiceContinue" }).step).toBe("voice");
  });
  it("voiceContinue works once the RVC model is found", () => {
    const s = run(initialState(), { type: "introDone" }, voice(true), { type: "voiceContinue" });
    expect(s.step).toBe("name");
  });
  it("voiceSkip is always allowed", () => {
    const s = run(initialState(), { type: "introDone" }, { type: "voiceSkip" });
    expect(s.step).toBe("name");
  });
  it("nameInput cleans the name with cleanName", () => {
    const s = run(initialState(), { type: "introDone" }, { type: "voiceSkip" }, { type: "nameInput", value: "  Na\u0000fl‮ase  " });
    expect(s.name).toBe("Naflase");
  });
  it("nameInput caps the name at 40 characters", () => {
    const s = run({ ...initialState(), step: "name" }, { type: "nameInput", value: "x".repeat(60) });
    expect([...s.name]).toHaveLength(40);
  });
  it("toggleSay flips the voice permission", () => {
    const base = { ...initialState(), step: "name" as const };
    expect(run(base, { type: "toggleSay" }).sayName).toBe(true);
    expect(run(base, { type: "toggleSay" }, { type: "toggleSay" }).sayName).toBe(false);
  });
  it("nameContinue needs a non-empty name", () => {
    const base = { ...initialState(), step: "name" as const };
    expect(run(base, { type: "nameContinue" }).step).toBe("name");
    expect(run(base, { type: "nameInput", value: "   " }, { type: "nameContinue" }).step).toBe("name");
    expect(run(base, { type: "nameInput", value: "Sage" }, { type: "nameContinue" }).step).toBe("fin");
  });
  it("readingInput keeps what is typed, drops control characters, caps at 24, only on the name step", () => {
    const base = { ...initialState(), step: "name" as const };
    expect(run(base, { type: "readingInput", value: "ナフ\u0007ラセ" }).reading).toBe("ナフラセ");
    expect([...run(base, { type: "readingInput", value: "ア".repeat(40) }).reading]).toHaveLength(24);
    expect(run(base, { type: "readingInput", value: "naf" }).reading).toBe("naf");
    expect(reduce(initialState(), { type: "readingInput", value: "ナ" })).toEqual(initialState());
  });
  it("nameContinue refuses a non-katakana reading with the « reading » error, accepts a valid or empty one", () => {
    const base = { ...initialState(), step: "name" as const };
    const named = run(base, { type: "nameInput", value: "Sage" });
    const bad = run(named, { type: "readingInput", value: "sage" }, { type: "nameContinue" });
    expect(bad).toMatchObject({ step: "name", error: "reading" });
    expect(run(bad, { type: "readingInput", value: "セージ" }).error).toBeNull();
    expect(run(named, { type: "readingInput", value: "セージ" }, { type: "nameContinue" })).toMatchObject({ step: "fin", reading: "セージ" });
    expect(run(named, { type: "readingInput", value: "  " }, { type: "nameContinue" }).step).toBe("fin");
  });
  it("nameSkip also drops the reading", () => {
    const s = run({ ...initialState(), step: "name" }, { type: "readingInput", value: "セージ" }, { type: "nameSkip" });
    expect(s.reading).toBe("");
  });
  it("nameSkip goes to fin and drops any typed name", () => {
    const s = run({ ...initialState(), step: "name" }, { type: "nameInput", value: "Sage" }, { type: "toggleSay" }, { type: "nameSkip" });
    expect(s).toMatchObject({ step: "fin", name: "", sayName: false });
  });
  it("ignores actions from the wrong step", () => {
    const s = initialState();
    expect(reduce(s, { type: "nameSkip" })).toBe(s);
    expect(reduce(s, { type: "voiceSkip" })).toBe(s);
    expect(reduce({ ...s, step: "fin" }, { type: "introSkip" }).step).toBe("fin");
  });
  it("walks the whole happy path", () => {
    const s = run(initialState(), { type: "introDone" }, voice(false), { type: "folderOpened" }, { type: "refresh" }, voice(true),
      { type: "voiceContinue" }, { type: "nameInput", value: "Naflase" }, { type: "nameContinue" }, { type: "finDone" });
    expect(s).toMatchObject({ step: "fin", name: "Naflase", refreshes: 1, folderOpened: true, introSkipped: false });
  });
});

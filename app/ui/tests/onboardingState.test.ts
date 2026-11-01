import { describe, expect, it } from "vitest";
import { initialState, reduce, type OnboardingAction, type OnboardingState } from "../onboardingState.js";

const run = (s: OnboardingState, ...a: OnboardingAction[]) => a.reduce(reduce, s);
const voice = (rvc: boolean) => ({ type: "voiceStatus", voice: { voicevox: true, rvc } }) as const;

describe("onboarding reducer", () => {
  it("starts on the intro with nothing known", () => {
    expect(initialState()).toMatchObject({ step: "intro", voice: null, refreshes: 0, introSkipped: false, name: "", sayName: false, error: null });
  });
  it("introDone goes to the provider step without marking the intro skipped", () => {
    const s = run(initialState(), { type: "introDone" });
    expect(s.step).toBe("provider");
    expect(s.introSkipped).toBe(false);
  });
  it("introSkip goes to the provider step and marks the intro skipped", () => {
    const s = run(initialState(), { type: "introSkip" });
    expect(s).toMatchObject({ step: "provider", introSkipped: true });
  });
  it("stores the voice status", () => {
    expect(run(initialState(), voice(false)).voice).toEqual({ voicevox: true, rvc: false });
  });
  it("counts refresh actions", () => {
    const s = run(initialState(), { type: "refresh" }, { type: "refresh" }, { type: "refresh" });
    expect(s.refreshes).toBe(3);
  });
  it("voiceContinue is refused while the RVC model is missing", () => {
    const s = run(initialState(), { type: "introDone" }, { type: "providerSkip" }, voice(false), { type: "voiceContinue" });
    expect(s.step).toBe("voice");
  });
  it("voiceContinue is refused while the status is unknown", () => {
    expect(run(initialState(), { type: "introDone" }, { type: "providerSkip" }, { type: "voiceContinue" }).step).toBe("voice");
  });
  it("voiceContinue works once the RVC model is found", () => {
    const s = run(initialState(), { type: "introDone" }, { type: "providerSkip" }, voice(true), { type: "voiceContinue" });
    expect(s.step).toBe("name");
  });
  it("voiceSkip is always allowed", () => {
    const s = run(initialState(), { type: "introDone" }, { type: "providerSkip" }, { type: "voiceSkip" });
    expect(s.step).toBe("name");
  });
  it("nameInput cleans the name with cleanName", () => {
    const s = run(initialState(), { type: "introDone" }, { type: "providerSkip" }, { type: "voiceSkip" }, { type: "nameInput", value: "  Na\u0000fl‮ase  " });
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
    const s = run(initialState(), { type: "introDone" }, { type: "providerSkip" }, voice(false), { type: "folderOpened" }, { type: "refresh" }, voice(true),
      { type: "voiceContinue" }, { type: "nameInput", value: "Naflase" }, { type: "nameContinue" }, { type: "finDone" });
    expect(s).toMatchObject({ step: "fin", name: "Naflase", refreshes: 1, folderOpened: true, introSkipped: false });
  });
});

describe("onboarding reducer: the language step", () => {
  const first = (lang?: "fr" | "en") => initialState({ askLanguage: true, lang });
  it("a first launch starts on the language step, the system language preselected", () => {
    expect(first("en")).toMatchObject({ step: "lang", lang: "en", error: null });
    expect(first("fr")).toMatchObject({ step: "lang", lang: "fr" });
    expect(first()).toMatchObject({ step: "lang", lang: "fr" });
  });
  it("without askLanguage (existing users, a replayed intro) there is no language step", () => {
    expect(initialState({ askLanguage: false, lang: "en" })).toMatchObject({ step: "intro", lang: "en" });
    expect(initialState().step).toBe("intro");
  });
  it("an invalid language falls back to French", () => {
    expect(initialState({ askLanguage: true, lang: "de" as never }).lang).toBe("fr");
  });
  it("langSelect moves the selection, only on the language step and only to fr / en", () => {
    expect(run(first("fr"), { type: "langSelect", lang: "en" })).toMatchObject({ step: "lang", lang: "en" });
    expect(run(first("fr"), { type: "langSelect", lang: "de" as never }).lang).toBe("fr");
    expect(run(initialState(), { type: "langSelect", lang: "en" }).lang).toBe("fr");
  });
  it("langChosen goes to the intro with the chosen language", () => {
    expect(run(first("fr"), { type: "langChosen", lang: "en" })).toMatchObject({ step: "intro", lang: "en", error: null });
  });
  it("langChosen is ignored outside the step or for an invalid language", () => {
    expect(run(first("fr"), { type: "langChosen", lang: "xx" as never }).step).toBe("lang");
    const intro = initialState();
    expect(run(intro, { type: "langChosen", lang: "en" })).toBe(intro);
  });
  it("the intro actions do nothing while the language is being chosen", () => {
    expect(run(first(), { type: "introSkip" }).step).toBe("lang");
    expect(run(first(), { type: "introDone" }).step).toBe("lang");
  });
  it("langError shows the error on the step, a new selection clears it", () => {
    const s = run(first("fr"), { type: "langError" });
    expect(s).toMatchObject({ step: "lang", error: "lang" });
    expect(run(s, { type: "langSelect", lang: "en" }).error).toBeNull();
    expect(run(initialState(), { type: "langError" }).error).toBeNull();
  });
});

describe("onboarding reducer: the provider step", () => {
  const report = { claude: "connecte", codex: "absent" } as const;
  const onProvider = () => run(initialState(), { type: "introDone" });
  it("starts with no provider and no report", () => {
    expect(initialState()).toMatchObject({ provider: null, report: null });
  });
  it("intro -> provider -> voice, with a choice or without", () => {
    expect(onProvider().step).toBe("provider");
    expect(run(initialState(), { type: "introSkip" }).step).toBe("provider");
    expect(run(onProvider(), { type: "providerChosen", provider: "codex" })).toMatchObject({ step: "voice", provider: "codex" });
    expect(run(onProvider(), { type: "providerSkip" })).toMatchObject({ step: "voice", provider: null });
  });
  it("stores the detection report with the recommendation", () => {
    expect(run(onProvider(), { type: "providerReport", report, recommended: "claude" })).toMatchObject({ report, recommended: "claude" });
  });
  it("a report arriving after the step is left changes nothing", () => {
    const s = run(onProvider(), { type: "providerSkip" });
    expect(reduce(s, { type: "providerReport", report, recommended: "codex" })).toBe(s);
  });
  it("refuses « local » and unknown providers (nothing changes)", () => {
    const s = onProvider();
    expect(reduce(s, { type: "providerChosen", provider: "local" as never })).toBe(s);
    expect(reduce(s, { type: "providerChosen", provider: "gpt" as never })).toBe(s);
  });
  it("provider actions do nothing on another step", () => {
    const s = initialState();
    expect(reduce(s, { type: "providerChosen", provider: "claude" })).toBe(s);
    expect(reduce(s, { type: "providerSkip" })).toBe(s);
  });
  it("an error can be shown and is cleared by a new report", () => {
    const e = run(onProvider(), { type: "providerError" });
    expect(e.error).toBe("provider");
    expect(run(e, { type: "providerReport", report, recommended: "claude" }).error).toBeNull();
  });

  describe("provider-only mode (existing installs)", () => {
    const only = () => initialState({ only: "provider" });
    it("starts on the provider step", () => {
      expect(only()).toMatchObject({ step: "provider", only: "provider" });
    });
    it("choosing a provider goes straight to the end, never to voice or name", () => {
      expect(run(only(), { type: "providerChosen", provider: "codex" })).toMatchObject({ step: "fin", provider: "codex" });
    });
    it("skipping keeps no provider and goes to the end", () => {
      expect(run(only(), { type: "providerSkip" })).toMatchObject({ step: "fin", provider: null });
    });
    it("the normal flow is unchanged", () => {
      expect(run(initialState(), { type: "introDone" }, { type: "providerSkip" }).step).toBe("voice");
    });
  });
});

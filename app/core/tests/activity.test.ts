import { describe, expect, it } from "vitest";
import { classifyFront, DEFAULT_RULES, isCategory, mergeRules } from "../activity.js";
import type { ContextRules } from "../activity.js";

const f = (name: string, title: string | null = null, steamGame = false) => ({ name, title, steamGame });

describe("activity classification", () => {
  it.each([
    ["IINA", "video"], ["VLC", "video"], ["QuickTime Player", "video"],
    ["TV", "video"], ["Netflix", "video"], ["League of Legends", "jeu"],
    ["League Client", "jeu"], ["Riot Client", "jeu"], ["Steam", "jeu"],
    ["Visual Studio Code", "code"], ["Code", "code"], ["Cursor", "code"],
    ["Terminal", "code"], ["iTerm2", "code"], ["iTerm", "code"],
    ["Xcode", "code"], ["Finder", "autre"],
  ])("classifies default app %s as %s", (name, category) => {
    expect(classifyFront(f(name), DEFAULT_RULES)).toBe(category);
  });

  it.each([
    ["Safari", "Lo-fi beats - YouTube"],
    ["Brave Browser", "Disney+ | Accueil"],
    ["Google Chrome", "NETFLIX"],
    ["Arc", "Prime Video"],
    ["Microsoft Edge", "Twitch"],
    ["Safari", "Crunchyroll"],
  ])("recognizes a video title in %s", (name, title) => {
    expect(classifyFront(f(name, title), DEFAULT_RULES)).toBe("video");
  });

  it("an unmatched browser tab title is autre", () => {
    expect(classifyFront(f("Google Chrome", "Pull request #12"), DEFAULT_RULES)).toBe("autre");
  });

  it.each(["Notes", "Firefox", "__proto__", "constructor", "toString"])("ignores video titles outside known browsers: %s", (name) => {
    expect(classifyFront(f(name, "YouTube ideas"), DEFAULT_RULES)).toBe("autre");
  });

  it("a browser without a readable title is autre", () => {
    expect(classifyFront(f("Safari", null), DEFAULT_RULES)).toBe("autre");
    expect(classifyFront(f("Safari", ""), DEFAULT_RULES)).toBe("autre");
  });

  it("Steam games count as jeu", () => {
    expect(classifyFront(f("Hades", null, true), DEFAULT_RULES)).toBe("jeu");
  });

  it("user rules win key by key", () => {
    const r = mergeRules({ applications: { vlc: "autre", obsidian: "code" }, titres: { coursera: "video" } });
    expect(classifyFront(f("VLC"), r)).toBe("autre");
    expect(classifyFront(f("Obsidian"), r)).toBe("code");
    expect(classifyFront(f("Arc", "Coursera – Week 2"), r)).toBe("video");
    expect(classifyFront(f("IINA"), r)).toBe("video");
    expect(classifyFront(f("Safari", "YouTube"), r)).toBe("video");
    expect(classifyFront(f("VLC"), DEFAULT_RULES)).toBe("video");
    expect(classifyFront(f("VLC"), mergeRules({}))).toBe("video");
  });

  it("user title rules override matching defaults", () => {
    expect(classifyFront(f("Safari", "YouTube"), mergeRules({ titres: { youtube: "autre" } }))).toBe("autre");
  });

  it("app rules take priority over Steam and browser titles", () => {
    const r = mergeRules({ applications: { safari: "code", hades: "autre" } });
    expect(classifyFront(f("Safari", "YouTube", true), r)).toBe("code");
    expect(classifyFront(f("Hades", null, true), r)).toBe("autre");
  });

  it("Steam takes priority over browser titles", () => {
    expect(classifyFront(f("Safari", "YouTube", true), DEFAULT_RULES)).toBe("jeu");
  });

  it("title patterns are literal substrings and first insertion wins", () => {
    const r: ContextRules = { applications: {}, titres: { "disney+": "code", disney: "jeu" } };
    expect(classifyFront(f("Safari", "Watch DISNEY+ now"), r)).toBe("code");
    expect(classifyFront(f("Safari", "Watch Disney now"), r)).toBe("jeu");
  });

  it.each(["__proto__", "constructor", "toString"])("prototype app keys classify nothing: %s", (name) => {
    expect(classifyFront(f(name), DEFAULT_RULES)).toBe("autre");
  });

  it("inherited app and title rules classify nothing", () => {
    const r: ContextRules = {
      applications: Object.create({ finder: "video" }),
      titres: Object.create({ youtube: "video" }),
    };
    expect(classifyFront(f("Finder"), r)).toBe("autre");
    expect(classifyFront(f("Safari", "YouTube"), r)).toBe("autre");
  });

  it("null front is autre", () => {
    expect(classifyFront(null, DEFAULT_RULES)).toBe("autre");
  });
});

describe("isCategory", () => {
  it.each(["video", "jeu", "code", "autre"])("accepts %s", (value) => {
    expect(isCategory(value)).toBe(true);
  });

  it.each([null, undefined, "Video", "game", "", "__proto__", 0, {}, [], true])("rejects %j", (value) => {
    expect(isCategory(value)).toBe(false);
  });
});

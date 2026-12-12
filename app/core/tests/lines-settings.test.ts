import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, rootFrom } from "../../brain/settings.js";
import { APP_DEFAULTS, addWakeVariant, effectiveAnimations, loadAppSettings, readListen, saveConfirmation, saveLanguage, saveTheme, saveThemeAuto, saveVoiceFeel, setSilenceMs, voiceCredit } from "../appSettings.js";
import { REPEAT, ackLine, confirmLine, outcomeLine } from "../lines.js";

const tmp = () => mkdtempSync(join(tmpdir(), "app-"));
const SUMMARY = { status: "success" as const, jp: "解。二つです。", fr: "Il y en a deux.", chips: [] };

describe("lines", () => {
  it("acknowledges each mode in Japanese with a French subtitle", () => {
    expect(ackLine("analyse")).toEqual({ jp: "了。解析を開始します。", fr: "Compris. Lancement de l'analyse." });
    expect(ackLine("execution")).toEqual({ jp: "了。実行を開始します。", fr: "Compris. Lancement de l'exécution." });
  });

  it("asks confirmations with the reason and the action", () => {
    expect(confirmLine({ id: "c1", kind: "action", detail: "Bash git push", reason: "opération git irréversible" }))
      .toEqual({ jp: "問。この操作を実行してもよろしいですか？", fr: "Confirmez-vous ? opération git irréversible — Bash git push" });
    expect(confirmLine({ id: "c2", kind: "continue", detail: "", reason: "" }).jp).toBe("問。処理に時間がかかっています。続けますか？");
  });

  it("announces outcomes", () => {
    expect(outcomeLine({ type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0.1 }, 3))
      .toEqual({ jp: "解。二つです。", fr: "Il y en a deux." });
    expect(outcomeLine({ type: "failed", reason: "Erreur : réseau" }, 0)).toEqual({ jp: "告。失敗しました。", fr: "Erreur : réseau" });
    expect(outcomeLine({ type: "stopped" }, 2)).toEqual({ jp: "了。停止しました。", fr: "Arrêté. 2 action(s) déjà effectuée(s)." });
    expect(outcomeLine({ type: "stopped" }, 0).fr).toBe("Arrêté. Aucune action effectuée.");
    expect(REPEAT).toEqual({ jp: "問。もう一度お願いします。", fr: "Pouvez-vous répéter ?" });
  });
});

describe("repo root", () => {
  it("is found from sources and from the compiled dist/ folder", () => {
    expect(rootFrom("/repo/app/brain")).toBe("/repo");
    expect(rootFrom("/repo/app/dist/brain")).toBe("/repo");
    expect(ROOT).toBe(resolve(import.meta.dirname, "../../.."));
  });
});

describe("app settings", () => {
  it("defaults", () => {
    expect(loadAppSettings(join(tmp(), "absent.json"))).toEqual(APP_DEFAULTS);
    expect(APP_DEFAULTS.hotkey).toBe("CommandOrControl+Shift+Space");
    expect(APP_DEFAULTS.python).toBe(resolve(ROOT, "runtime/rvc-venv/bin/python"));
  });

  it("reads the app section and the voice service port/speaker", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ voice_service: { port: 9000, voice: { speaker: 14 } },
      app: { hotkey: "Alt+S", listenTimeoutMs: 5000, python: "venv/bin/python" } }));
    expect(loadAppSettings(p)).toEqual({ hotkey: "Alt+S", listenTimeoutMs: 5000, python: resolve(ROOT, "venv/bin/python"),
      voicePort: 9000, speaker: 14, speed: 0.95, intonation: 0.8, shortcuts: APP_DEFAULTS.shortcuts, objectif: APP_DEFAULTS.objectif, animations: "complet", theme: "defaut", themeAuto: true, language: "auto", agentsPause: false, surveillance: [], muet: false, aideCode: "direct", affichage: "discret", orbe: null, contexte: {}, titresNavigateur: null, rituels: { soir: true, exclus: [] },
      apprentissage: { auto: true, niveau: "debutant", testsAuto: [], fichiersFeuille: [] }, coach: APP_DEFAULTS.coach });
  });

  it("a malformed file falls back to defaults when reading", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, "{ pas du json");
    expect(loadAppSettings(p)).toEqual(APP_DEFAULTS);
  });

  it("saveConfirmation only changes brain.confirmation", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ voice_service: { port: 8765 }, brain: { confirmation: "toujours", maxTurns: 40 } }));
    saveConfirmation("risque", p);
    expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ voice_service: { port: 8765 }, brain: { confirmation: "risque", maxTurns: 40 } });
  });

  it("saveConfirmation refuses to overwrite a malformed file", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, "{ pas du json");
    expect(() => saveConfirmation("risque", p)).toThrow();
    expect(readFileSync(p, "utf8")).toBe("{ pas du json");
  });

  it("app.theme and app.themeAuto: defaults, validated, saved atomically and reloaded", () => {
    const p = join(tmp(), "settings.json");
    expect(loadAppSettings(p)).toMatchObject({ theme: "defaut", themeAuto: true });
    writeFileSync(p, JSON.stringify({ brain: { confirmation: "auto" }, app: { theme: "<script>", themeAuto: "yes" } }));
    expect(loadAppSettings(p)).toMatchObject({ theme: "defaut", themeAuto: true });
    saveTheme("aube", p);
    const written = JSON.parse(readFileSync(p, "utf8"));
    expect(written).toEqual({ brain: { confirmation: "auto" }, app: { theme: "aube", themeAuto: "yes" } });
    writeFileSync(p, JSON.stringify({ app: { theme: "nuit", themeAuto: true } }));
    expect(loadAppSettings(p)).toMatchObject({ theme: "nuit", themeAuto: true });
    saveTheme("defaut", p);
    expect(loadAppSettings(p)).toMatchObject({ theme: "defaut", themeAuto: true });
  });

  it("saveThemeAuto persists the switch and keeps the rest", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ app: { theme: "nuit", themeAuto: true }, brain: { confirmation: "auto" } }));
    saveThemeAuto(false, p);
    expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ app: { theme: "nuit", themeAuto: false }, brain: { confirmation: "auto" } });
    expect(loadAppSettings(p)).toMatchObject({ theme: "nuit", themeAuto: false });
  });

  it("saveTheme refuses to overwrite a malformed file", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, "{ pas du json");
    expect(() => saveTheme("aube", p)).toThrow();
    expect(readFileSync(p, "utf8")).toBe("{ pas du json");
  });

  it("saveVoiceFeel changes only speed and intonation, atomically, and keeps every other key", () => {
    const p = join(tmp(), "settings.json");
    const start = { app: { theme: "aube" }, brain: { confirmation: "auto" },
      voice_service: { port: 8765, voice: { speaker: 30, speed: 0.95, intonation: 0.8, pitch: 0, effect: 1.0, use_rvc: true }, listen: { silence_ms: 700 } } };
    writeFileSync(p, JSON.stringify(start));
    saveVoiceFeel({ speed: 1.1 }, p);
    const a = JSON.parse(readFileSync(p, "utf8"));
    expect(a).toEqual({ ...start, voice_service: { ...start.voice_service, voice: { ...start.voice_service.voice, speed: 1.1 } } });
    saveVoiceFeel({ speed: 0.85, intonation: 1.0 }, p);
    expect(JSON.parse(readFileSync(p, "utf8")).voice_service.voice).toMatchObject({ speaker: 30, speed: 0.85, intonation: 1.0, use_rvc: true });
    expect(loadAppSettings(p)).toMatchObject({ speed: 0.85, intonation: 1.0, speaker: 30 });
    expect(existsSync(`${p}.tmp`)).toBe(false); // written through a temporary file, then renamed
  });

  it("saveVoiceFeel refuses out-of-range values and writes nothing; malformed files are left alone", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ voice_service: { voice: { speed: 0.95, intonation: 0.8 } } }));
    const before = readFileSync(p, "utf8");
    for (const bad of [{ speed: 1.6 }, { speed: 0.4 }, { intonation: 2.1 }, { intonation: -1 }, { speed: Number.NaN }, {}, { speed: 1, intonation: 9 }]) {
      expect(() => saveVoiceFeel(bad, p)).toThrow(RangeError);
    }
    expect(() => saveVoiceFeel({ speed: "1" as unknown as number }, p)).toThrow(RangeError);
    expect(readFileSync(p, "utf8")).toBe(before);
    saveVoiceFeel({ speed: 0.5, intonation: 0 }, p); // the bounds are allowed
    expect(loadAppSettings(p)).toMatchObject({ speed: 0.5, intonation: 0 });
    const bad = join(tmp(), "bad.json");
    writeFileSync(bad, "{ pas du json");
    expect(() => saveVoiceFeel({ speed: 1 }, bad)).toThrow();
    expect(readFileSync(bad, "utf8")).toBe("{ pas du json");
  });

  it("reads speed and intonation, falling back to the defaults for bad values", () => {
    const p = join(tmp(), "settings.json");
    expect(loadAppSettings(join(tmp(), "none.json"))).toMatchObject({ speed: 0.95, intonation: 0.8 });
    writeFileSync(p, JSON.stringify({ voice_service: { voice: { speed: 9, intonation: "x" } } }));
    expect(loadAppSettings(p)).toMatchObject({ speed: 0.95, intonation: 0.8 });
  });

  it("names the VOICEVOX voice for the credit", () => {
    expect(voiceCredit(30)).toBe("VOICEVOX:No.7");
    expect(voiceCredit(999)).toBe("VOICEVOX:speaker 999");
  });
});


describe("quick shortcuts settings", () => {
  it("defaults to YouTube and Discord", () => {
    expect(APP_DEFAULTS.shortcuts).toEqual({ YouTube: "https://www.youtube.com", Discord: "app:Discord" });
  });

  it("reads the user's list and drops anything that is not an https site or an app name", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ app: { raccourcis: {
      Gmail: "https://mail.google.com", Spotify: "app:Spotify", Evil: "javascript:alert(1)", Local: "file:///etc/passwd",
      Shell: "app:Terminal; rm -rf ~", Http: "http://insecure.example", Nombre: 3 } } }));
    expect(loadAppSettings(p).shortcuts).toEqual({ Gmail: "https://mail.google.com", Spotify: "app:Spotify" });
  });
});


describe("growth objective", () => {
  it("defaults to 100 000 and reads croissance.objectif", () => {
    expect(APP_DEFAULTS.objectif).toBe(100_000);
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ croissance: { objectif: 5000 } }));
    expect(loadAppSettings(p).objectif).toBe(5000);
    writeFileSync(p, JSON.stringify({ croissance: { objectif: -1 } }));
    expect(loadAppSettings(p).objectif).toBe(100_000);
  });
});

describe("animations setting", () => {
  it("reads app.animations, defaulting to complet", () => {
    const file = join(tmp(), "settings.json");
    writeFileSync(file, JSON.stringify({ app: { animations: "reduit" } }));
    expect(loadAppSettings(file).animations).toBe("reduit");
    writeFileSync(file, JSON.stringify({ app: { animations: "n'importe quoi" } }));
    expect(loadAppSettings(file).animations).toBe("complet");
    expect(APP_DEFAULTS.animations).toBe("complet");
  });
});

describe("self-tuning writers", () => {
  it("adds a wake variant and changes the silence delay, keeping everything else", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ app: { hotkey: "Alt+S" }, voice_service: { listen: { model: "m", silence_ms: 700 } } }));
    addWakeVariant("de vansage", p);
    addWakeVariant("de vansage", p); // no duplicate
    setSilenceMs(850, p);
    const data = JSON.parse(readFileSync(p, "utf8"));
    expect(data.app).toEqual({ hotkey: "Alt+S" });
    expect(data.voice_service.listen).toEqual({ model: "m", silence_ms: 850, wake_variants: ["de vansage"] });
    expect(readListen(p)).toEqual({ silenceMs: 850, variants: ["de vansage"] });
    expect(readListen(join(tmp(), "absent.json"))).toEqual({ silenceMs: 700, variants: [] });
  });

  it("writes nothing when settings.json is not valid JSON", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, "{ cassé");
    expect(() => addWakeVariant("x y z", p)).toThrow();
    expect(() => setSilenceMs(900, p)).toThrow();
    expect(readFileSync(p, "utf8")).toBe("{ cassé");
  });
});

describe("safe writing of the confirmation mode", () => {
  it("goes through a temporary file: if it cannot be written, settings.json is untouched", () => {
    const dir = mkdtempSync(join(tmpdir(), "sage-set-"));
    const p = join(dir, "settings.json");
    writeFileSync(p, JSON.stringify({ brain: { confirmation: "toujours" }, autre: 1 }, null, 2));
    const before = readFileSync(p, "utf8");
    mkdirSync(`${p}.tmp`); // the temporary file cannot be created
    expect(() => saveConfirmation("auto", p)).toThrow();
    expect(readFileSync(p, "utf8")).toBe(before);
  });
});

describe("reduced animations", () => {
  it("the app setting or the macOS setting reduces them", () => {
    expect(effectiveAnimations("complet", false)).toBe("complet");
    expect(effectiveAnimations("reduit", false)).toBe("reduit");
    expect(effectiveAnimations("complet", true)).toBe("reduit");
  });
});

describe("language setting (app.language)", () => {
  it("defaults to auto", () => {
    expect(APP_DEFAULTS.language).toBe("auto");
    expect(loadAppSettings(join(tmp(), "absent.json")).language).toBe("auto");
  });

  it.each([["fr", "fr"], ["en", "en"], ["auto", "auto"], ["de", "auto"], ["EN", "auto"], [1, "auto"], [null, "auto"], [["en"], "auto"]])(
    "reads %j as %s", (value, expected) => {
      const p = join(tmp(), "settings.json");
      writeFileSync(p, JSON.stringify({ app: { language: value } }));
      expect(loadAppSettings(p).language).toBe(expected);
    });

  it("saveLanguage changes only app.language, atomically", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ app: { theme: "nuit" }, brain: { confirmation: "auto" } }));
    saveLanguage("en", p);
    expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ app: { theme: "nuit", language: "en" }, brain: { confirmation: "auto" } });
    expect(existsSync(`${p}.tmp`)).toBe(false);
    saveLanguage("auto", p);
    expect(loadAppSettings(p).language).toBe("auto");
  });

  it("saveLanguage refuses anything but auto / fr / en and writes nothing", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, JSON.stringify({ app: { language: "fr" } }));
    for (const bad of ["de", "", "EN", 1, null, undefined]) expect(() => saveLanguage(bad as never, p)).toThrow(RangeError);
    expect(JSON.parse(readFileSync(p, "utf8"))).toEqual({ app: { language: "fr" } });
  });

  it("saveLanguage refuses to overwrite a malformed file", () => {
    const p = join(tmp(), "settings.json");
    writeFileSync(p, "{ pas du json");
    expect(() => saveLanguage("en", p)).toThrow();
    expect(readFileSync(p, "utf8")).toBe("{ pas du json");
  });
});

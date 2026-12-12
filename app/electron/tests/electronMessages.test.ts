import { afterEach, describe, expect, it } from "vitest";
import { riskyBash, dangerousBash, decide } from "../../brain/policy.js";
import { fr } from "../../core/locales/fr.js";
import { en } from "../../core/locales/en.js";
import { setLanguage, t, translate } from "../../core/i18n.js";

afterEach(() => setLanguage("fr"));

const keys = Object.keys(fr).filter((k) => /^(policy\.reason|tray|window|dialog|backup|improve|fake)\./.test(k));

describe("electron messages", () => {
  it("fr and en hold the same keys and the same {params} for the main-process area", () => {
    const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    expect(keys.length).toBeGreaterThan(100);
    for (const k of keys) {
      expect(en, k).toHaveProperty(k);
      expect(params((en as Record<string, string>)[k]!), k).toEqual(params((fr as Record<string, string>)[k]!));
    }
  });

  it.each([
    ["tray.quit", "Quit", undefined],
    ["tray.confirmation.always", "Always ask", undefined],
    ["tray.voice", "Voice: X", { credit: "X" }],
    ["window.memory", "Memory — Great Sage", { name: "Great Sage" }],
    ["dialog.encrypted.message", "Great Sage cannot open its encrypted memory", { name: "Great Sage" }],
    ["backup.announce.failed", "Backup failed: boom", { reason: "boom" }],
    ["improve.reason.forbidden", "forbidden file modified: .gitignore", { file: ".gitignore" }],
  ] as const)("%s in English", (key, expected, params) => {
    expect(translate("en", key, params)).toBe(expected);
  });

  it("the permission reasons follow the active language", () => {
    setLanguage("en");
    expect(riskyBash("rm -rf x")).toBe("file deletion");
    expect(dangerousBash("ls /etc", "/tmp/p")).toBe("path outside the project");
    expect(decide("mcp__a__b", {}, "execution", "risque", "/tmp/p")).toEqual({ action: "ask", reason: "tool mcp__a__b" });
    expect(decide("Edit", {}, "analyse", "risque", "/tmp/p")).toMatchObject({ action: "deny", reason: t("policy.reason.analyse") });
    setLanguage("fr");
    expect(riskyBash("rm -rf x")).toBe("suppression de fichiers");
  });
});

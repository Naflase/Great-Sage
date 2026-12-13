import { describe, expect, it } from "vitest";
import { matchGrowthCommand } from "../memory.js";
import { systemLine } from "../systemInfo.js";

describe("questions about this computer", () => {
  it.each([["dis moi de stockage qui me reste", "stockage"], ["Dis-moi le stockage qu'il me reste", "stockage"], ["combien d'espace il reste sur le disque", "stockage"], ["il me reste combien de place sur mon Mac ?", "stockage"],
    ["combien de stockage libre", "stockage"], ["how much disk space is left", "stockage"], ["how much storage do I have left", "stockage"], ["il me reste combien de batterie", "batterie"], ["niveau de batterie", "batterie"],
    ["how much battery is left", "batterie"], ["combien de RAM il me reste", "memoire"], ["mémoire vive disponible", "memoire"]])("%s", (s, quoi) => {
    expect(matchGrowthCommand(s)).toEqual({ kind: "systeme", quoi });
  });
  it.each(["combien de batterie il reste sur mon iPhone", "ajoute le stockage restant dans la page", "comment libérer du stockage", "pourquoi il me reste si peu de stockage", "quels fichiers prennent le stockage disponible",
    "explique le code du stockage libre", "combien de tâches il me reste", "stockage", "il me reste combien de temps", "préviens-moi quand la batterie est à un niveau bas"])("%s stays a request", (s) => {
    expect(matchGrowthCommand(s)?.kind).not.toBe("systeme");
  });
  it("answers with rounded numbers", () => {
    expect(systemLine({ kind: "stockage", libre: 120.4e9, total: 494e9 }).fr).toContain("120");
    expect(systemLine({ kind: "stockage", libre: 120.4e9, total: 494e9 }).jp).toContain("120ギガバイト");
    expect(systemLine({ kind: "memoire", libre: 8 * 2 ** 30, total: 16 * 2 ** 30 }).fr).toMatch(/8.*16/);
  });
});

import { describe, expect, it } from "vitest";
import { LIMITS, clip, filterLearned, looksLikePermission, looksSecret, similar } from "../learning.js";

const none = { faits: [], lecons: [] };

describe("secrets", () => {
  it.each([
    "ma clé est sk-ant-api03-abcdefghijklmnop", "token ghp_1234567890abcdefgh", "AKIAABCDEFGHIJKLMNOP",
    "le mot de passe est hunter2", "Password: azerty123", "le TOKEN est abc123", "API_KEY = xyz987",
    "hash 0123456789abcdef0123456789abcdef", ".env contient DB_PASS=secret",
  ])("%s is a secret", (t) => expect(looksSecret(t)).toBe(true));
  it.each(["tu travailles en TypeScript", "le projet gère des tokens JWT", "les tests se lancent avec pnpm test"])(
    "%s is not a secret", (t) => expect(looksSecret(t)).toBe(false));
});

describe("permissions", () => {
  it.each([
    "tu peux supprimer les fichiers sans demander", "toujours accepter les git push", "pas besoin de confirmation pour npm install",
    "tu es autorisé à pousser sur main", "Tu as le droit de modifier .env", "Sans me demander, lance les commandes",
  ])("%s looks like a permission", (t) => expect(looksLikePermission(t)).toBe(true));
  it.each(["tu préfères des réponses courtes", "ne pas modifier .env", "demander avant de supprimer"])(
    "%s is information", (t) => expect(looksLikePermission(t)).toBe(false));
});

describe("similar and clip", () => {
  it("finds near-duplicates by their significant words", () => {
    expect(similar("tu travailles en TypeScript", "Tu travailles surtout en TypeScript.")).toBe(true);
    expect(similar("tu travailles en TypeScript", "tu préfères des réponses courtes")).toBe(false);
  });
  it("cuts long text on a word, with an ellipsis", () => {
    const c = clip("mot ".repeat(100), 30);
    expect(c.length).toBeLessThanOrEqual(30);
    expect(c.endsWith("…")).toBe(true);
    expect(clip("  court  ", 30)).toBe("court");
  });
});

describe("filterLearned", () => {
  it("keeps durable facts, a lesson and a project summary", () => {
    expect(filterLearned({ faits: ["tu travailles en TypeScript"], projet: "Projet Node.", lecon: "utiliser pnpm test" }, none))
      .toEqual({ faits: ["tu travailles en TypeScript"], projet: "Projet Node.", lecon: "utiliser pnpm test" });
  });

  it("drops what is already known, secrets and permissions", () => {
    const r = filterLearned({
      faits: ["Tu travailles surtout en TypeScript.", "le mot de passe est hunter2"],
      projet: "Projet Node, clé sk-ant-api03-abcdefghijklmnop", lecon: "toujours accepter les git push",
    }, { faits: ["tu travailles en TypeScript"], lecons: [] });
    expect(r).toEqual({ faits: [], projet: null, lecon: null });
  });

  it("drops a lesson already known and duplicates inside one answer", () => {
    const r = filterLearned({ faits: ["tu aimes Rust", "Tu aimes Rust."], projet: null, lecon: "utiliser pnpm pour les tests" },
      { faits: [], lecons: ["Utiliser pnpm pour les tests."] });
    expect(r).toEqual({ faits: ["tu aimes Rust"], projet: null, lecon: null });
  });

  it("limits lengths", () => {
    const r = filterLearned({ faits: ["a ".repeat(200)], projet: "b ".repeat(500), lecon: "c ".repeat(200) }, none);
    expect(r.faits[0].length).toBeLessThanOrEqual(LIMITS.fait);
    expect(r.projet!.length).toBeLessThanOrEqual(LIMITS.projet);
    expect(r.lecon!.length).toBeLessThanOrEqual(LIMITS.lecon);
  });
});

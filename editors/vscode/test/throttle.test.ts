import { describe, expect, it } from "vitest";
import { Throttle } from "../src/throttle.js";

describe("Throttle", () => {
  it("envoie le premier battement, attend 120 s et envoie à la borne exacte", () => {
    const throttle = new Throttle();
    expect(throttle.shouldSend("a", false, 0)).toBe(true);
    expect(throttle.shouldSend("a", false, 119_999)).toBe(false);
    expect(throttle.shouldSend("a", false, 120_000)).toBe(true);
    expect(throttle.shouldSend("a", true, 120_001)).toBe(true);
    expect(throttle.shouldSend("b", false, 1)).toBe(true);
    expect(throttle.shouldSend("a", false, 240_000)).toBe(false);
    expect(throttle.shouldSend("a", false, 240_001)).toBe(true);
  });
  it("respecte un intervalle personnalisé et ne décale pas sur un refus", () => {
    const throttle = new Throttle(10);
    expect(throttle.shouldSend("a", false, 0)).toBe(true);
    expect(throttle.shouldSend("a", false, 9)).toBe(false);
    expect(throttle.shouldSend("a", false, 10)).toBe(true);
  });
  it("oublie la plus ancienne des 2 001 clés", () => {
    const throttle = new Throttle();
    for (let i = 0; i < 2_001; i++) expect(throttle.shouldSend(`k${i}`, false, 0)).toBe(true);
    expect(throttle.shouldSend("k1", false, 2)).toBe(false);
    expect(throttle.shouldSend("k2000", false, 2)).toBe(false);
    expect(throttle.shouldSend("k0", false, 2)).toBe(true);
  });
  it("un fichier encore actif n'est jamais oublié : renvoyer k0 évince k1, pas k0", () => {
    const throttle = new Throttle();
    for (let i = 0; i < 2_000; i++) expect(throttle.shouldSend(`k${i}`, false, 0)).toBe(true);
    expect(throttle.shouldSend("k0", true, 1)).toBe(true);
    expect(throttle.shouldSend("new", false, 2)).toBe(true);
    expect(throttle.shouldSend("k0", false, 3)).toBe(false);
    expect(throttle.shouldSend("k1", false, 3)).toBe(true);
  });
});

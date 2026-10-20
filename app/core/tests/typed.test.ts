import { describe, expect, it } from "vitest";
import { typedHeard } from "../typed.js";

describe("typed requests", () => {
  it.each([undefined, null, 42, {}, { text: "oui", wake: true }, "", " ", "\u0000\n\u007f\u0085"])("ignores empty or non-string input %j", (payload) => {
    expect(typedHeard(payload)).toBeNull();
  });
  it.each([0x200e, 0x200f, 0x2028, 0x2029, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069])("strips invisible direction and line controls %i", (code) => {
    const control = String.fromCharCode(code);
    expect(typedHeard(control)).toBeNull();
    expect(typedHeard(`mé${control}moire`)?.text).toBe("mémoire");
  });
  it("sanitizes before constructing the same Heard shape as voice", () => {
    expect(typedHeard("  analyse\u0000 ce projet\n  ")).toEqual({ text: "analyse ce projet", command: "analyse ce projet", wake: true, stop: false, confirm: null, mode: null });
    expect(typedHeard("a".repeat(501))?.text).toHaveLength(500);
    expect(typedHeard("a".repeat(499) + " " + "x")?.text).toBe("a".repeat(499));
  });
  it.each(["yes", "yeah", "oui", "vas-y", "ok", "okay", "d’accord", "confirme", "fais-le", "go", "valide"])("translates yes: %s", (text) => {
    expect(typedHeard(text)?.confirm).toBe("yes");
  });
  it.each(["no", "nope", "cancel", "non", "annule", "annuler", "refuse", "pas", "ne", "n", "jamais", "attends", "attend", "stop", "arrête"])("translates no: %s", (text) => {
    expect(typedHeard(text)?.confirm).toBe("no");
  });
  it.each(["all", "yes to all", "allow all", "tout", "oui à tout", "oui pour tout", "ok à tout", "ok pour tout", "d’accord à tout", "d’accord pour tout", "tout accepter", "accepte tout", "accepter tout"])("translates all: %s", (text) => {
    expect(typedHeard(text)?.confirm).toBe("all");
  });
  it.each(["cancel", "STOP", "arrête", "arrête-toi", "halte"])("translates stop: %s", (text) => {
    expect(typedHeard(text)?.stop).toBe(true);
  });
  it("typed « tais-toi » is the mute word, not stop", () => {
    expect(typedHeard("tais-toi")).toMatchObject({ stop: false, mode: "mute" });
  });
  it.each(["ne modifie pas ce fichier", "valide ce projet", "stop le service", "tout expliquer", "yesterday", "<b>analyse</b>"])("keeps other text as a command: %s", (text) => {
    expect(typedHeard(text)).toEqual({ text, command: text, wake: true, stop: false, confirm: null, mode: null });
  });
});

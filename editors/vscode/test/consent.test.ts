import { describe, expect, it } from "vitest";
import { Consent, type Memento } from "../src/consent.js";

function memory(): Memento {
  const data = new Map<string, unknown>();
  return {
    get: <T>(key: string) => structuredClone(data.get(key)) as T | undefined,
    update: async (key, value) => { data.set(key, structuredClone(value)); },
  };
}

describe("Consent", () => {
  it("mémorise le refus et l'accord par projet avec la clé prévue", async () => {
    const store = memory();
    const consent = new Consent(store);
    expect(consent.choice("/p")).toBeUndefined();
    await consent.set("/p", "non");
    expect(new Consent(store).choice("/p")).toBe("non");
    await consent.set("/q", "oui");
    expect(consent.choice("/p")).toBe("non");
    expect(consent.choice("/q")).toBe("oui");
    expect(consent.choice("/other")).toBeUndefined();
    expect(store.get("grandSage.consent")).toEqual({ "/p": "non", "/q": "oui" });
  });
  it("persiste la pause et la reprise", async () => {
    const store = memory();
    const consent = new Consent(store);
    expect(consent.paused()).toBe(false);
    await consent.setPaused(true);
    expect(new Consent(store).paused()).toBe(true);
    expect(store.get("grandSage.pause")).toBe(true);
    await consent.setPaused(false);
    expect(new Consent(store).paused()).toBe(false);
  });
  it("désactive les dépendances par défaut et conserve le choix par projet", async () => {
    const store = memory();
    const consent = new Consent(store);
    expect(consent.deps("/p")).toBe(false);
    await consent.setDeps("/p", true);
    expect(new Consent(store).deps("/p")).toBe(true);
    expect(consent.deps("/q")).toBe(false);
    expect(store.get("grandSage.dependances")).toEqual({ "/p": true });
    await consent.setDeps("/p", false);
    expect(new Consent(store).deps("/p")).toBe(false);
  });
});

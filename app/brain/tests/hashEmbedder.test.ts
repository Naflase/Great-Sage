import { describe, expect, it } from "vitest";
import { HASH_DIMS, hashEmbedder } from "../hashEmbedder.js";

const signal = new AbortController().signal;
const one = async (text: string) => (await hashEmbedder().embed([text], signal))[0];

describe("hash embedder", () => {
  it("same text, same vector", async () => {
    expect(await one("quelle heure est-il")).toEqual(await one("quelle heure est-il"));
    expect(await one("Quelle heure est-il ?")).toEqual(await one("quelle heure est il"));
    expect(await one("quelle heure est-il")).not.toEqual(await one("quel temps fait-il"));
  });

  it("names its size", async () => {
    expect(hashEmbedder().id).toBe("hash-256");
    expect(hashEmbedder().dims).toBe(HASH_DIMS);
    expect((await one("heure")).length).toBe(256);
    expect(hashEmbedder(64).id).toBe("hash-64");
    expect((await hashEmbedder(64).embed(["a", "b"], signal)).map((v) => v.length)).toEqual([64, 64]);
  });

  it("a text with no word gives a zero vector", async () => {
    expect((await one("!!!")).every((v) => v === 0)).toBe(true);
  });

  it("an aborted signal rejects", async () => {
    await expect(hashEmbedder().embed(["heure"], AbortSignal.abort())).rejects.toThrow();
  });
});

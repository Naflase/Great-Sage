// The one runtime client of Riot's web API, driven by a fake transport and a fake limiter: nothing here reaches Riot.
import { describe, expect, it } from "vitest";
import type { RiotPlatform } from "../../core/coach/lcuData.js";
import {
  createRiotWeb, fetchRiotWebHttp, RIOT_WEB_MAX_BYTES, RIOT_WEB_TIMEOUT_MS, type RiotWebHttp, type WebAnswer,
} from "../coach/riotWeb.js";

const KEY = "RGAPI-0badc0de-7e57-4a11-9e1d-5ec12e7deadb";
const PUUID = "pUuId-Marker_0123456789abcdefABCDEF-zz";
const PATH = `/lol/league/v4/entries/by-puuid/${PUUID}`;

type Answer = { status: number; body: string } | Error;

function setup(answers: Answer[] = [{ status: 200, body: "[]" }], key: string | null = KEY) {
  const seen: Array<{ url: string; headers: Record<string, string> }> = [];
  const logs: string[] = [];
  let waits = 0;
  const http: RiotWebHttp = {
    async get(url, headers) {
      seen.push({ url, headers: { ...headers } });
      const a = answers.shift() ?? { status: 200, body: "{}" };
      if (a instanceof Error) throw a;
      return a;
    },
  };
  const web = createRiotWeb({ key: async () => key, http, limiter: { wait: async () => { waits++; } }, log: (l) => logs.push(l) });
  return { web, seen, logs, waits: () => waits };
}

describe("the Riot web client", () => {
  it("the URL is https://euw1.api.riotgames.com/lol/league/v4/entries/by-puuid/<id>", async () => {
    const s = setup();
    await s.web.get("euw1", PATH);
    expect(s.seen.map((c) => c.url)).toEqual([`https://euw1.api.riotgames.com/lol/league/v4/entries/by-puuid/${PUUID}`]);
    const k = setup();
    await k.web.get("kr", "/lol/champion-mastery/v4/champion-masteries/by-puuid/abc/top?count=3");
    expect(k.seen[0].url).toBe("https://kr.api.riotgames.com/lol/champion-mastery/v4/champion-masteries/by-puuid/abc/top?count=3");
  });

  it("the key travels only in X-Riot-Token", async () => {
    const s = setup();
    await s.web.get("euw1", PATH);
    expect(s.seen).toHaveLength(1);
    expect(s.seen[0].headers).toEqual({ "X-Riot-Token": KEY, accept: "application/json" });
    for (const c of s.seen) expect(c.url).not.toContain(KEY);
  });

  it("every call waits on the limiter first", async () => {
    const s = setup([{ status: 200, body: "{}" }, { status: 200, body: "{}" }]);
    await s.web.get("euw1", PATH);
    await s.web.get("na1", PATH);
    expect(s.waits()).toBe(2);
  });

  it("a platform outside PLATFORMS, a path with \"@evil.test\", \"//\", \"..\" or a space: down and no call", async () => {
    const s = setup();
    const bad: Array<[string, string]> = [
      ["euw2", PATH], ["EUW1", PATH], ["evil.test/", PATH], ["", PATH], [undefined as unknown as string, PATH],
      ["euw1", "@evil.test/lol/league/v4/entries"], ["euw1", "/lol/league/v4/entries@evil.test"],
      ["euw1", "//evil.test/lol/league/v4/x"], ["euw1", "/lol/league/v4//entries"],
      ["euw1", "/lol/league/v4/../../x"], ["euw1", "/lol/league/v4/entries/.."], ["euw1", "/lol/league/v4/%2e%2e/x"],
      ["euw1", "/lol/league/v4/entries by-puuid"], ["euw1", "/lol/league/v4/entries\n"], ["euw1", "/lol/league/v4/a#b"],
      ["euw1", "lol/league/v4/entries"], ["euw1", "/riot/account/v1/accounts/me"], ["euw1", "/lol/league/v44/entries"],
      ["euw1", `/lol/league/v4/${"a".repeat(201)}`], ["euw1", 42 as unknown as string],
    ];
    for (const [platform, path] of bad) {
      expect(await s.web.get(platform as RiotPlatform, path)).toEqual({ kind: "down" });
    }
    expect(s.seen).toEqual([]);
    expect(s.waits()).toBe(0);
  });

  it("a path holding \"rgapi-\" or \"api_key\", in any case: down and no call (the key never rides in a URL)", async () => {
    const s = setup();
    for (const path of [
      `/lol/league/v4/entries/by-puuid/x?k=${KEY}`, `/lol/league/v4/${KEY}`, "/lol/league/v4/entries/rgapi-x", "/lol/league/v4/entries/RgApI-x",
      "/lol/league/v4/entries?api_key=abc", "/lol/league/v4/entries/x?API_KEY=1", "/lol/league/v4/Api_Key",
    ]) {
      expect(await s.web.get("euw1", path)).toEqual({ kind: "down" });
    }
    expect(s.seen).toEqual([]);
    expect(s.waits()).toBe(0);
  });

  it("the path check accepts what profiles need", async () => {
    const s = setup([{ status: 200, body: "{}" }, { status: 200, body: "{}" }]);
    expect((await s.web.get("euw1", "/lol/spectator/v5/active-games/by-summoner/a_b-C%3D")).kind).toBe("ok");
    expect((await s.web.get("euw1", `/lol/league/v4/${"a".repeat(200)}`)).kind).toBe("ok");
  });

  it("no key (deleted during a fetch, say): down, never « refused by Riot », and no call (A-M1)", async () => {
    const s = setup([], null);
    expect(await s.web.get("euw1", PATH)).toEqual({ kind: "down" });
    expect(s.seen).toEqual([]);
    expect(s.waits()).toBe(0);
  });

  it("a key that does not have the key's shape is never sent: down, not refused (A-M1)", async () => {
    for (const k of ["", "RGAPI-abc", `${KEY}\r\nHost: evil.test`]) {
      const s = setup([], k);
      expect(await s.web.get("euw1", PATH)).toEqual({ kind: "down" });
      expect(s.seen).toEqual([]);
    }
  });

  it("a key source that throws: down and no call", async () => {
    const seen: string[] = [];
    const web = createRiotWeb({
      key: async () => { throw new Error(`keychain ${KEY}`); },
      http: { get: async (u) => { seen.push(u); return { status: 200, body: "{}" }; } },
      limiter: { wait: async () => {} }, log: () => {},
    });
    expect(await web.get("euw1", PATH)).toEqual({ kind: "down" });
    expect(seen).toEqual([]);
  });

  it("still wanted after the limiter's wait, or no call: down (A-I1)", async () => {
    const s = setup([{ status: 200, body: "{}" }, { status: 200, body: "{}" }]);
    expect(await s.web.get("euw1", PATH, () => false)).toEqual({ kind: "down" });
    expect(s.seen).toEqual([]);
    expect(await s.web.get("euw1", PATH, () => { throw new Error("x"); })).toEqual({ kind: "down" });
    expect(s.seen).toEqual([]);
    expect((await s.web.get("euw1", PATH, () => true)).kind).toBe("ok");
    expect(s.seen).toHaveLength(1);
  });

  it("200 + JSON → ok with the parsed body", async () => {
    const s = setup([{ status: 200, body: '[{"tier":"GOLD"}]' }]);
    expect(await s.web.get("euw1", PATH)).toEqual({ kind: "ok", body: [{ tier: "GOLD" }] });
  });

  it("401 → refused, 403 → refused, 404 → none, 429 → busy and one call only, 500 → down, \"{oops\" → down", async () => {
    const cases: Array<[Answer, WebAnswer]> = [
      [{ status: 401, body: "{}" }, { kind: "refused" }],
      [{ status: 403, body: "{}" }, { kind: "refused" }],
      [{ status: 404, body: "{}" }, { kind: "none" }],
      [{ status: 429, body: "{}" }, { kind: "busy" }],
      [{ status: 500, body: "{}" }, { kind: "down" }],
      [{ status: 302, body: "{}" }, { kind: "down" }],
      [{ status: 200, body: "{oops" }, { kind: "down" }],
      [new Error("socket hang up"), { kind: "down" }],
    ];
    for (const [answer, expected] of cases) {
      const s = setup([answer, { status: 200, body: "{}" }]);
      expect(await s.web.get("euw1", PATH)).toEqual(expected);
      expect(s.seen).toHaveLength(1);
    }
  });

  it("a limiter that throws: down, no call", async () => {
    const seen: string[] = [];
    const web = createRiotWeb({
      key: async () => KEY, http: { get: async (u) => { seen.push(u); return { status: 200, body: "{}" }; } },
      limiter: { wait: async () => { throw new Error("stop"); } }, log: () => {},
    });
    expect(await web.get("euw1", PATH)).toEqual({ kind: "down" });
    expect(seen).toEqual([]);
  });

  it("nothing logged holds the key, a puuid or \"api.riotgames\"", async () => {
    const s = setup([
      { status: 200, body: "{}" }, { status: 401, body: KEY }, { status: 404, body: PUUID }, { status: 429, body: "" },
      { status: 200, body: "{oops" }, new Error(`connect ECONNREFUSED https://euw1.api.riotgames.com${PATH}?k=${KEY}`),
    ]);
    for (let i = 0; i < 6; i++) await s.web.get("euw1", PATH);
    expect(s.logs).toEqual(["riot 200", "riot 401", "riot 404", "riot 429", "riot 200", "riot error"]);
    for (const l of s.logs) {
      expect(l).not.toContain(KEY);
      expect(l).not.toContain(PUUID);
      expect(l).not.toContain("api.riotgames");
      expect(l).toMatch(/^riot (\d{3}|error)$/);
    }
  });

  it("a status that is not a number is logged as an error, not echoed", async () => {
    const s = setup([{ status: `200 ${KEY}` as unknown as number, body: "{}" }]);
    expect(await s.web.get("euw1", PATH)).toEqual({ kind: "down" });
    expect(s.logs).toEqual(["riot error"]);
  });

  it("no answer carries the key, whatever Riot sends back", async () => {
    const s = setup([{ status: 200, body: JSON.stringify({ echoed: "fine" }) }, { status: 401, body: KEY }]);
    const answers = [await s.web.get("euw1", PATH), await s.web.get("euw1", PATH)];
    expect(JSON.stringify(answers)).not.toContain(KEY);
    expect(JSON.stringify(s.web)).not.toContain(KEY);
  });
});

describe("fetchRiotWebHttp, the real transport", () => {
  type Seen = { url: string; init: RequestInit };
  function fakeFetch(make: () => Response) {
    const seen: Seen[] = [];
    const impl = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), init: init ?? {} });
      return make();
    }) as typeof fetch;
    return { impl, seen };
  }

  it("fetchRiotWebHttp uses redirect \"error\"", async () => {
    const f = fakeFetch(() => new Response('{"a":1}', { status: 200 }));
    const answer = await fetchRiotWebHttp(f.impl).get(`https://euw1.api.riotgames.com${PATH}`, { "X-Riot-Token": KEY, accept: "application/json" });
    expect(answer).toEqual({ status: 200, body: '{"a":1}' });
    expect(f.seen).toHaveLength(1);
    expect(f.seen[0].init.redirect).toBe("error");
    expect(f.seen[0].init.method).toBe("GET");
    expect(f.seen[0].init.headers).toEqual({ "X-Riot-Token": KEY, accept: "application/json" });
    expect(f.seen[0].url).not.toContain(KEY);
  });

  it("each request carries a timeout signal of RIOT_WEB_TIMEOUT_MS", async () => {
    expect(RIOT_WEB_TIMEOUT_MS).toBe(5000);
    const timeouts: number[] = [];
    const real = AbortSignal.timeout;
    AbortSignal.timeout = (ms: number) => { timeouts.push(ms); return real.call(AbortSignal, ms); };
    try {
      const f = fakeFetch(() => new Response("{}", { status: 200 }));
      await fetchRiotWebHttp(f.impl).get(`https://euw1.api.riotgames.com${PATH}`, {});
      expect(f.seen[0].init.signal).toBeInstanceOf(AbortSignal);
      expect(timeouts).toEqual([5000]);
    } finally {
      AbortSignal.timeout = real;
    }
  });

  it("the body is cut at RIOT_WEB_MAX_BYTES and the rest is not read", async () => {
    expect(RIOT_WEB_MAX_BYTES).toBe(512 * 1024);
    let pulled = 0;
    const chunk = new Uint8Array(64 * 1024).fill(0x61);
    const stream = new ReadableStream<Uint8Array>({
      pull(c) { pulled++; if (pulled > 1000) c.close(); else c.enqueue(chunk); },
    });
    const f = fakeFetch(() => new Response(stream, { status: 200 }));
    const answer = await fetchRiotWebHttp(f.impl).get(`https://euw1.api.riotgames.com${PATH}`, {});
    expect(answer.body.length).toBe(RIOT_WEB_MAX_BYTES);
    expect(pulled).toBeLessThan(20);
  });

  it("a body under the limit comes back whole, non-ASCII included", async () => {
    const body = JSON.stringify({ name: "Kai'Sa — Évelynn" });
    const f = fakeFetch(() => new Response(body, { status: 404 }));
    expect(await fetchRiotWebHttp(f.impl).get(`https://euw1.api.riotgames.com${PATH}`, {})).toEqual({ status: 404, body });
  });

  it("refuses to send the header anywhere but https://<platform>.api.riotgames.com, without naming the address", async () => {
    const f = fakeFetch(() => new Response("{}", { status: 200 }));
    const http = fetchRiotWebHttp(f.impl);
    for (const url of [
      `http://euw1.api.riotgames.com${PATH}`, `https://evil.test${PATH}`, `https://euw1.api.riotgames.com.evil.test${PATH}`,
      `https://user:pw@euw1.api.riotgames.com${PATH}`, `https://euw1.api.riotgames.com:8443${PATH}`, "not a url",
    ]) {
      const err = await http.get(url, { "X-Riot-Token": KEY }).then(() => null, (e: unknown) => e);
      expect(err).toBeInstanceOf(Error);
      expect(String((err as Error).message)).not.toContain(KEY);
      expect(String((err as Error).message)).not.toContain("evil");
    }
    expect(f.seen).toEqual([]);
  });
});

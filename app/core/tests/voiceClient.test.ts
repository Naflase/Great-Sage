import { describe, expect, it } from "vitest";
import type { Heard } from "../types.js";
import { type SocketLike, VoiceClient } from "../voiceClient.js";

class FakeSocket implements SocketLike {
  sent: any[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.closed = true; this.onclose?.(); }
  receive(msg: object) { this.onmessage?.({ data: JSON.stringify(msg) }); }
}

function setup(opts: { retryMs?: number; speakTimeoutMs?: number; rescanTimeoutMs?: number; prepare?: string[]; prepareWorld?: string[] } = {}) {
  const sockets: FakeSocket[] = [];
  const client = new VoiceClient("ws://test", { ...opts, connect: () => { const s = new FakeSocket(); sockets.push(s); return s; } });
  client.start();
  const ready = () => sockets.at(-1)!.receive({ type: "ready", voicevox: true, rvc: true, listening: true });
  return { client, sockets, ready };
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe("VoiceClient", () => {
  it("rescans and resolves with the next fresh ready status", async () => {
    const { client, sockets, ready } = setup();
    ready();
    const statuses: unknown[] = [];
    client.onStatus((status) => statuses.push(status));
    const result = client.rescan();
    expect(sockets[0].sent).toEqual([{ type: "rescan" }]);
    sockets[0].receive({ type: "pong" });
    sockets[0].receive({ type: "ready", voicevox: false, rvc: true, listening: false });
    expect(await result).toEqual({ connected: true, voicevox: false, rvc: true, listening: false });
    expect(statuses).toEqual([client.status]);
    client.stop();
  });

  it("rejects rescan when offline or when sending fails", async () => {
    const { client, sockets, ready } = setup();
    await expect(client.rescan()).rejects.toThrow(/offline/i);
    ready();
    sockets[0].send = () => { throw new Error("send failed"); };
    await expect(client.rescan()).rejects.toThrow("send failed");
    client.stop();
  });

  it("rejects timed out rescans and allows another rescan", async () => {
    const { client, ready } = setup({ rescanTimeoutMs: 20 });
    ready();
    await expect(client.rescan()).rejects.toThrow(/timed out/i);
    const next = client.rescan();
    ready();
    expect((await next).connected).toBe(true);
    client.stop();
  });

  it.each(["disconnect", "stop"])("rejects all pending rescans on %s", async (action) => {
    const { client, sockets, ready } = setup({ retryMs: 10_000 });
    ready();
    const first = expect(client.rescan()).rejects.toThrow(/closed/i);
    const second = expect(client.rescan()).rejects.toThrow(/closed/i);
    if (action === "stop") client.stop();
    else sockets[0].close();
    await Promise.all([first, second]);
    client.stop();
  });

  it("is offline until the service says ready", () => {
    const { client, ready } = setup();
    expect(client.online).toBe(false);
    ready();
    expect(client.online).toBe(true);
    expect(client.status).toEqual({ connected: true, voicevox: true, rvc: true, listening: true });
  });

  it("speaks and resolves with the matching spoken message", async () => {
    const { client, sockets, ready } = setup();
    ready();
    const p = client.speak("s1", "了。");
    expect(sockets[0].sent).toEqual([{ type: "speak", id: "s1", text: "了。" }]);
    sockets[0].receive({ type: "spoken", id: "s2", path: "/x", duration: 1, voice: "voicevox", warnings: [] });
    sockets[0].receive({ type: "spoken", id: "s1", path: "/a.wav", duration: 2.5, voice: "voicevox+rvc", warnings: [] });
    expect(await p).toEqual({ path: "/a.wav", duration: 2.5, voice: "voicevox+rvc", warnings: [] });
  });

  describe("a long phrase in parts", () => {
    const first = { type: "spoken", id: "s1", path: "/1.wav", duration: 2, voice: "voicevox", warnings: [], more: true };
    const start = async (opts = {}) => {
      const t = setup({ retryMs: 10_000, ...opts });
      t.ready();
      const parts: unknown[] = [];
      const p = t.client.speak("s1", "長い。", undefined, (part) => parts.push(part));
      return { ...t, parts, p };
    };

    it("is asked for only by a caller that takes the parts, and delivers them in order", async () => {
      const { client, sockets, parts, p } = await start();
      expect(sockets[0].sent).toEqual([{ type: "speak", id: "s1", text: "長い。", parts: true }]);
      sockets[0].receive(first);
      expect(await p).toMatchObject({ path: "/1.wav", duration: 2, more: true });
      sockets[0].receive({ type: "part", id: "other", path: "/x.wav", duration: 1, more: true });
      sockets[0].receive({ type: "part", id: "s1", path: "/2.wav", duration: 3, more: true });
      sockets[0].receive({ type: "part", id: "s1", path: "/3.wav", duration: 1, more: false });
      sockets[0].receive({ type: "part", id: "s1", path: "/4.wav", duration: 1, more: false }); // over: ignored
      expect(parts).toEqual([{ path: "/2.wav", duration: 3, more: true }, { path: "/3.wav", duration: 1, more: false }]);
      client.stop();
      expect(parts).toHaveLength(2);
    });

    it.each(["a lost connection", "a part that never comes"])("always ends: %s", async (how) => {
      const { client, sockets, parts, p } = await start({ speakTimeoutMs: 20 });
      sockets[0].receive(first);
      await p;
      if (how === "a lost connection") sockets[0].close();
      else await tick(40);
      expect(parts).toEqual([{ path: null, duration: 0, more: false }]);
      client.stop();
    });
  });

  it("ignores a spoken or error id that names no pending speech, prototype names included", () => {
    const { sockets, ready } = setup();
    ready();
    for (const id of ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"]) {
      expect(() => sockets[0].receive({ type: "spoken", id, path: "/x", duration: 1 })).not.toThrow();
      expect(() => sockets[0].receive({ type: "error", id })).not.toThrow();
    }
  });

  it("resolves null on a service error, when offline, on timeout and on disconnect", async () => {
    const { client, sockets, ready } = setup({ speakTimeoutMs: 20, retryMs: 10_000 });
    expect(await client.speak("x", "了。")).toBeNull(); // offline
    ready();
    const e = client.speak("e1", "");
    sockets[0].receive({ type: "error", id: "e1", message: "texte vide" });
    expect(await e).toBeNull();
    expect(await client.speak("t1", "了。")).toBeNull(); // timeout
    const d = client.speak("d1", "了。");
    sockets[0].close();
    expect(await d).toBeNull();
    expect(client.online).toBe(false);
    client.stop();
  });

  it("forwards heard phrases with safe defaults", () => {
    const { client, sockets, ready } = setup();
    const got: Heard[] = [];
    client.onHeard((h) => got.push(h));
    ready();
    sockets[0].receive({ type: "heard", text: "Grand Sage, analyse", wake: true, command: "analyse", stop: false, confirm: null });
    sockets[0].receive({ type: "heard", text: "oui", confirm: "yes" });
    sockets[0].receive({ type: "heard", text: "oui pour tout", confirm: "all" });
    sockets[0].receive("pas du json" as never);
    expect(got).toEqual([
      { text: "Grand Sage, analyse", wake: true, command: "analyse", stop: false, confirm: null, mode: null },
      { text: "oui", wake: false, command: "", stop: false, confirm: "yes", mode: null },
      { text: "oui pour tout", wake: false, command: "", stop: false, confirm: "all", mode: null },
    ]);
  });

  it("keeps a known mode and drops anything else", () => {
    const { client, sockets } = setup();
    const got: Heard[] = [];
    client.onHeard((h) => got.push(h));
    for (const mode of ["mute", "unmute", "learn", "direct", "rm -rf", 42, null, {}, ["learn"]]) {
      sockets[0].receive({ type: "heard", text: "mode", mode });
    }
    expect(got.map((h) => h.mode)).toEqual(["mute", "unmute", "learn", "direct", null, null, null, null, null]);
    client.stop();
  });

  it("toggles listening only when connected", () => {
    const { client, sockets, ready } = setup();
    client.setListening(false);
    expect(sockets[0].sent).toEqual([]);
    ready();
    client.setListening(false);
    expect(sockets[0].sent).toEqual([{ type: "listen", enabled: false }]);
  });

  it("sends the voice feel live, only when connected and only valid values", () => {
    const { client, sockets, ready } = setup();
    client.setFeel({ speed: 1.1 });
    expect(sockets[0].sent).toEqual([]);
    ready();
    client.setFeel({ speed: 1.1, intonation: 1.0 });
    client.setFeel({ intonation: 0.6 });
    client.setFeel({ speed: 2, intonation: -1 }); // out of range: nothing to send
    client.setFeel({ speed: 1.6, intonation: 0.8 }); // the bad one is dropped, the good one goes
    expect(sockets[0].sent).toEqual([
      { type: "settings", speed: 1.1, intonation: 1.0 },
      { type: "settings", intonation: 0.6 },
      { type: "settings", intonation: 0.8 },
    ]);
  });

  it("reconnects after the service restarts, and stop() ends it", async () => {
    const { client, sockets } = setup({ retryMs: 10 });
    sockets[0].close();
    await tick(30);
    expect(sockets.length).toBeGreaterThanOrEqual(2);
    client.stop();
    const count = sockets.length;
    await tick(30);
    expect(sockets.length).toBe(count);
  });
});

describe("prepared phrases", () => {
  it("asks the service to prepare the fixed phrases each time it (re)connects", () => {
    const { sockets, ready } = setup({ prepare: ["了。", "問。"], retryMs: 1 });
    ready();
    expect(sockets[0].sent).toContainEqual({ type: "prepare", texts: ["了。", "問。"] });
  });

  it("asks once per connection: a mere status change (the microphone, at each phrase spoken) prepares nothing", async () => {
    const { client, sockets, ready } = setup({ prepare: ["了。"], retryMs: 1 });
    const asked = (i: number) => sockets[i].sent.filter((m) => m.type === "prepare").length;
    ready();
    sockets[0].receive({ type: "ready", voicevox: true, rvc: true, listening: false });
    ready();
    expect(asked(0)).toBe(1);
    expect(client.status.listening).toBe(true); // the status itself is still followed
    sockets[0].close();
    await tick(20);
    ready();
    expect(asked(1)).toBe(1);
    client.stop();
  });

  it("sends nothing to prepare when there is no list", () => {
    const { sockets, ready } = setup();
    ready();
    expect(sockets[0].sent.filter((m) => m.type === "prepare")).toEqual([]);
  });

  it("asks for the Voix du Monde by name and prepares its phrases apart", () => {
    const { client, sockets, ready } = setup({ prepare: ["告。"], prepareWorld: ["了。"] });
    ready();
    expect(sockets[0].sent).toContainEqual({ type: "prepare", texts: ["告。"], world: ["了。"] });
    void client.speak("s1", "了。", "world");
    expect(sockets[0].sent.at(-1)).toEqual({ type: "speak", id: "s1", text: "了。", voice: "world" });
  });
});

it("sends and retains the listening language across reconnects, rejecting invalid values", async () => {
  const { client, sockets, ready } = setup({ retryMs: 1 });
  client.setListeningLanguage("en");
  expect(sockets[0].sent).toEqual([]);
  ready();
  expect(sockets[0].sent).toContainEqual({ type: "settings", language: "en" });
  client.setListeningLanguage("fr");
  client.setListeningLanguage("auto" as "en");
  expect(sockets[0].sent.at(-1)).toEqual({ type: "settings", language: "fr" });
  sockets[0].close();
  await tick(20);
  ready();
  expect(sockets.at(-1)!.sent).toContainEqual({ type: "settings", language: "fr" });
  client.stop();
});

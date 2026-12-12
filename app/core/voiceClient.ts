import { isModeWord } from "./modeWords.js";
import { isLanguage, type Language } from "./i18n.js";
import type { Heard } from "./types.js";

export interface SocketLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export interface Spoken {
  path: string;
  duration: number;
  voice: string;
  warnings: string[];
  /** The phrase goes on: its following sounds come through `onPart`. */
  more?: boolean;
}

/** A following sound of a long phrase; `path` null when the rest could not be made. `more: false` ends the phrase. */
export interface SpokenPart {
  path: string | null;
  duration: number;
  more: boolean;
}

export interface VoiceStatus {
  connected: boolean;
  voicevox: boolean;
  rvc: boolean;
  listening: boolean;
}

export interface VoiceClientOptions {
  connect?: (url: string) => SocketLike;
  retryMs?: number;
  speakTimeoutMs?: number;
  rescanTimeoutMs?: number;
  /** Fixed phrases the service prepares in advance, so they are spoken at once. */
  prepare?: string[];
  /** Voix du Monde phrases, prepared with its own speaker (spec 4b §4.1). */
  prepareWorld?: string[];
}

const NO_MORE: SpokenPart = { path: null, duration: 0, more: false };
const OFFLINE: VoiceStatus = { connected: false, voicevox: false, rvc: false, listening: false };

/** Client of the local voice service (voice/README.md). Speech failures resolve to null; rescans reject. */
export class VoiceClient {
  status: VoiceStatus = { ...OFFLINE };
  private socket: SocketLike | null = null;
  private pending = new Map<string, (r: Spoken | null) => void>();
  /** Phrases whose following sounds are still to come; the function also restarts their time limit. */
  private streams = new Map<string, (p: SpokenPart) => void>();
  private rescans = new Set<(status: VoiceStatus | Error) => void>();
  private heardCbs: Array<(h: Heard) => void> = [];
  private statusCbs: Array<(s: VoiceStatus) => void> = [];
  private retry: ReturnType<typeof setTimeout> | undefined;
  private stopped = true;
  private listeningLanguage: Language | undefined;

  constructor(private readonly url: string, private readonly opts: VoiceClientOptions = {}) {}

  get online(): boolean {
    return this.status.connected;
  }

  get micOnline(): boolean {
    return this.status.connected && this.status.listening;
  }

  start(): void {
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retry);
    const s = this.socket;
    this.socket = null;
    s?.close();
    this.setStatus({ ...OFFLINE });
    this.flush();
  }

  onHeard(cb: (h: Heard) => void): void {
    this.heardCbs.push(cb);
  }

  onStatus(cb: (s: VoiceStatus) => void): void {
    this.statusCbs.push(cb);
  }

  /** With `onPart`, a long phrase may come in several sounds: the first one resolves, the others follow until `more` is false. */
  speak(id: string, text: string, voice?: "world", onPart?: (p: SpokenPart) => void): Promise<Spoken | null> {
    if (!this.socket || !this.online) return Promise.resolve(null);
    const socket = this.socket;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve(null);
      }, this.opts.speakTimeoutMs ?? 30_000);
      this.pending.set(id, (r) => {
        clearTimeout(timer);
        if (r?.more && onPart) this.follow(id, onPart);
        resolve(r);
      });
      try {
        socket.send(JSON.stringify({ type: "speak", id, text, ...(voice ? { voice } : {}), ...(onPart ? { parts: true } : {}) }));
      } catch {
        this.pending.get(id)?.(null);
        this.pending.delete(id);
      }
    });
  }

  /** Delivers the following sounds of a phrase; a last one always comes, even when the service is gone or stuck. */
  private follow(id: string, onPart: (p: SpokenPart) => void): void {
    let timer: ReturnType<typeof setTimeout>;
    const take = (p: SpokenPart) => {
      clearTimeout(timer);
      if (p.more) arm();
      else this.streams.delete(id);
      onPart(p);
    };
    const arm = () => { timer = setTimeout(() => take(NO_MORE), this.opts.speakTimeoutMs ?? 30_000); };
    this.streams.set(id, take);
    arm();
  }

  setListening(on: boolean): void {
    if (this.online) this.send({ type: "listen", enabled: on });
  }

  /** Live voice feel (voice/README.md « settings »); the service refuses values out of range, which are not sent here either. */
  setFeel(feel: { speed?: number; intonation?: number }): void {
    const ok = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
    const msg: { type: "settings"; speed?: number; intonation?: number } = { type: "settings" };
    if (ok(feel.speed, 0.5, 1.5)) msg.speed = feel.speed;
    if (ok(feel.intonation, 0, 2)) msg.intonation = feel.intonation;
    if (this.online && (msg.speed !== undefined || msg.intonation !== undefined)) this.send(msg);
  }

  /** Keep the resolved UI language for this connection and subsequent service restarts. */
  setListeningLanguage(language: Language): void {
    if (!isLanguage(language)) return;
    this.listeningLanguage = language;
    if (this.online) this.send({ type: "settings", language });
  }

  rescan(): Promise<VoiceStatus> {
    if (!this.socket || !this.online) return Promise.reject(new Error("Voice service offline"));
    const socket = this.socket;
    return new Promise((resolve, reject) => {
      const finish = (result: VoiceStatus | Error) => {
        clearTimeout(timer);
        this.rescans.delete(finish);
        if (result instanceof Error) reject(result);
        else resolve(result);
      };
      const timer = setTimeout(() => finish(new Error("Voice rescan timed out")), this.opts.rescanTimeoutMs ?? 30_000);
      this.rescans.add(finish);
      try {
        socket.send(JSON.stringify({ type: "rescan" }));
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private send(message: object): void {
    try {
      this.socket?.send(JSON.stringify(message));
    } catch {
      // the close handler will mark us offline
    }
  }

  private open(): void {
    const connect = this.opts.connect ?? ((u: string) => new WebSocket(u) as unknown as SocketLike);
    let s: SocketLike;
    try {
      s = connect(this.url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.socket = s;
    s.onmessage = (ev) => this.handle(ev.data);
    s.onerror = () => {};
    s.onclose = () => {
      if (this.socket !== s) return;
      this.socket = null;
      this.setStatus({ ...OFFLINE });
      this.flush();
      this.scheduleRetry();
    };
  }

  private scheduleRetry(): void {
    if (this.stopped) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.open(), this.opts.retryMs ?? 2000);
  }

  private handle(data: unknown): void {
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!m || typeof m !== "object") return;
    if (m.type === "ready") {
      const connecting = !this.status.connected;
      if (this.listeningLanguage) this.send({ type: "settings", language: this.listeningLanguage });
      this.setStatus({ connected: true, voicevox: m.voicevox === true, rvc: m.rvc === true, listening: m.listening === true });
      for (const finish of [...this.rescans]) finish(this.status);
      // once per connection: the service itself redoes the phrases when the model or the voice changes (voice/README.md)
      const world = this.opts.prepareWorld ?? [];
      if (connecting && (this.opts.prepare?.length || world.length)) {
        this.send({ type: "prepare", texts: this.opts.prepare ?? [], ...(world.length ? { world } : {}) });
      }
    } else if (m.type === "heard") {
      const h: Heard = {
        text: String(m.text ?? ""), wake: m.wake === true, command: String(m.command ?? ""), stop: m.stop === true,
        mode: isModeWord(m.mode) ? m.mode : null,
        confirm: m.confirm === "yes" || m.confirm === "no" || m.confirm === "all" ? m.confirm : null,
      };
      for (const cb of this.heardCbs) cb(h);
    } else if (m.type === "spoken" || m.type === "error") {
      const id = String(m.id);
      const resolve = this.pending.get(id);
      if (typeof resolve !== "function") return; // an id that names no pending speech
      this.pending.delete(id);
      resolve(m.type === "spoken"
        ? { path: String(m.path), duration: Number(m.duration) || 0, voice: String(m.voice ?? ""),
          warnings: Array.isArray(m.warnings) ? m.warnings.map(String) : [], ...(m.more === true ? { more: true } : {}) }
        : null);
    } else if (m.type === "part") {
      this.streams.get(String(m.id))?.({ path: typeof m.path === "string" ? m.path : null, duration: Number(m.duration) || 0, more: m.more === true });
    }
  }

  private setStatus(s: VoiceStatus): void {
    this.status = s;
    for (const cb of this.statusCbs) cb(s);
  }

  private flush(): void {
    for (const finish of [...this.rescans]) finish(new Error("Voice connection closed"));
    const all = [...this.pending.values()];
    this.pending.clear();
    for (const resolve of all) resolve(null);
    for (const take of [...this.streams.values()]) take(NO_MORE);
  }
}

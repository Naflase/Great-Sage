import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import { __fire, __reset, __run, __statusItem } from "./vscodeFake.js";
import { start, type StartDeps } from "../src/extension.js";
import { BeatClient } from "../src/client.js";
import type { Memento } from "../src/consent.js";
import { STATUS_OBSERVE, STATUS_PAUSE } from "../src/status.js";

const fake = vscode as unknown as {
  window: { showInformationMessage: ReturnType<typeof vi.fn>; activeTextEditor: unknown };
  workspace: {
    isTrusted: boolean;
    getWorkspaceFolder: ReturnType<typeof vi.fn>;
    fs: { readFile: ReturnType<typeof vi.fn>; stat: ReturnType<typeof vi.fn> };
  };
};

function memory(): Memento & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: <T>(key: string) => structuredClone(data.get(key)) as T | undefined,
    update: async (key, value) => { data.set(key, structuredClone(value)); },
  };
}

function doc(fsPath: string, languageId = "typescript") {
  return { uri: { scheme: "file", fsPath }, languageId, getText: vi.fn(() => "SECRET_CONTENT") };
}

let ctx: { subscriptions: { dispose(): unknown }[]; globalState: ReturnType<typeof memory> };
let posts: { url: string; body: string }[];
let projects: { url: string; body: string }[];
let windowState: (e: { focused: boolean }) => unknown;
let ignored: Set<string>;
let gitCalls: number;
let answerFor: (url: string) => number | Promise<number>;
let t: number;
let flush: () => Promise<void>;

function boot(answer?: string, paused = false) {
  ctx = { subscriptions: [], globalState: memory() };
  posts = [];
  projects = [];
  ctx.globalState.data.set("grandSage.pause", paused);
  ignored = new Set();
  gitCalls = 0;
  answerFor = () => 200;
  fake.workspace.fs.stat.mockResolvedValue({ type: 1, size: 100 });
  t = 1_000_000;
  fake.window.showInformationMessage.mockResolvedValue(answer);
  fake.workspace.getWorkspaceFolder.mockImplementation((uri: { fsPath: string }) =>
    uri.fsPath.startsWith("/p/") ? { uri: { scheme: "file", fsPath: "/p" }, name: "p", index: 0 } : undefined);
  const client = new BeatClient({
    readToken: async () => ({ port: 4000, jeton: "a".repeat(64) }),
    post: async (url, _token, body) => { (url.endsWith("/projet") ? projects : posts).push({ url, body }); return answerFor(url); },
  });
  const deps: StartDeps = {
    git: {
      ignored: async (_f: string, rel: string) => { gitCalls++; return ignored.has(rel); },
      branch: async () => { gitCalls++; return "main"; },
    },
    client,
    now: () => t,
    appName: "Visual Studio Code",
  };
  ({ flush } = start(ctx as never, deps));
  return client;
}

beforeEach(() => {
  __reset();
  Object.assign(vscode.workspace, { workspaceFolders: undefined });
  Object.assign(vscode.window, { onDidChangeWindowState: (fn: typeof windowState) => {
    windowState = fn;
    return { dispose() {} };
  } });
});
afterEach(() => ctx?.subscriptions.forEach((d) => d.dispose()));

describe("extension", () => {
  it("rien avant le consentement : « Non » est mémorisé et rien n'est envoyé", async () => {
    const client = boot("Non");
    await __fire("open", doc("/p/src/a.ts"));
    expect(fake.window.showInformationMessage).toHaveBeenCalledWith("Autoriser Grand Sage à observer ce projet ?", "Oui", "Non");
    expect(client.size).toBe(0);
    expect(ctx.globalState.data.get("grandSage.consent")).toEqual({ "/p": "non" });
    await __fire("open", doc("/p/src/b.ts"));
    expect(fake.window.showInformationMessage).toHaveBeenCalledTimes(1);
    expect(client.size).toBe(0);
  });
  it("« Oui » : un battement", async () => {
    const client = boot("Oui");
    await __fire("open", doc("/p/src/a.ts"));
    expect(client.size).toBe(1);
    expect(ctx.globalState.data.get("grandSage.consent")).toEqual({ "/p": "oui" });
    await flush();
    expect(JSON.parse(posts[0].body).battements[0]).toEqual({
      time: t, project: "/p", file: "src/a.ts", language: "typescript", branch: "main", isWrite: false, editor: "vscode",
    });
  });
  it("question fermée : rien envoyé, rien mémorisé, pas reposée de la session", async () => {
    const client = boot(undefined);
    await __fire("open", doc("/p/src/a.ts"));
    await __fire("open", doc("/p/src/b.ts"));
    expect(client.size).toBe(0);
    expect(ctx.globalState.data.get("grandSage.consent")).toBeUndefined();
    expect(fake.window.showInformationMessage).toHaveBeenCalledTimes(1);
  });
  it("hors d'un dossier de travail ou fichier sensible : rien, sans question", async () => {
    const client = boot("Oui");
    await __fire("open", doc("/elsewhere/a.ts"));
    expect(fake.window.showInformationMessage).not.toHaveBeenCalled();
    await __fire("open", doc("/p/.env.local"));
    expect(client.size).toBe(0);
  });
  it("pause : plus rien n'est envoyé et la barre d'état le dit", async () => {
    const client = boot("Oui");
    await __fire("open", doc("/p/src/a.ts"));
    expect(__statusItem.command).toBe("grandSage.togglePause");
    await __run("grandSage.togglePause");
    expect(__statusItem.text).toBe(STATUS_PAUSE);
    await __fire("open", doc("/p/src/b.ts"));
    await __fire("save", doc("/p/src/c.ts"));
    expect(client.size).toBe(1);
    await flush();
    expect(posts).toHaveLength(0);
    await __run("grandSage.togglePause");
    await flush();
    expect(posts).toHaveLength(1);
  });
  it("aucun contenu jamais envoyé ni lu", async () => {
    boot("Oui");
    const d = doc("/p/src/a.ts");
    const read = vi.fn(() => [{ text: "sk-ant-api03-SECRET" }]);
    const change = { document: d };
    Object.defineProperty(change, "contentChanges", { get: read, enumerable: true });
    await __fire("change", change);
    await flush();
    expect(posts).toHaveLength(1);
    expect(posts[0].body).not.toContain("SECRET_CONTENT");
    expect(posts[0].body).not.toContain("sk-ant");
    expect(d.getText).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });
  it("fichier ignoré par git : rien", async () => {
    const client = boot("Oui");
    ignored.add("dist/out.js");
    await __fire("open", doc("/p/dist/out.js", "javascript"));
    expect(client.size).toBe(0);
  });
  it("deuxième modification 30 s plus tard : pas de second battement ; une sauvegarde passe", async () => {
    const client = boot("Oui");
    await __fire("change", { document: doc("/p/src/a.ts") });
    t += 30_000;
    await __fire("change", { document: doc("/p/src/a.ts") });
    expect(client.size).toBe(1);
    await __fire("save", doc("/p/src/a.ts"));
    expect(client.size).toBe(2);
  });
  it("envoie dès 10 battements en file", async () => {
    boot("Oui");
    for (let i = 0; i < 10; i++) await __fire("open", doc(`/p/src/f${i}.ts`));
    await vi.waitFor(() => expect(posts).toHaveLength(1));
    expect(JSON.parse(posts[0].body).battements).toHaveLength(10);
  });
  it("barre d'état : observe sur un projet autorisé, consentement sur un projet refusé", async () => {
    boot("Oui");
    fake.window.activeTextEditor = { document: doc("/p/src/a.ts") };
    await __fire("activeEditor", fake.window.activeTextEditor);
    expect(__statusItem.text).toBe(STATUS_OBSERVE);
    fake.window.showInformationMessage.mockResolvedValue("Non");
    await __run("grandSage.consent");
    expect(ctx.globalState.data.get("grandSage.consent")).toEqual({ "/p": "non" });
    expect(__statusItem.command).toBe("grandSage.consent");
    fake.window.showInformationMessage.mockResolvedValue("Oui");
    await __run("grandSage.consent");
    expect(ctx.globalState.data.get("grandSage.consent")).toEqual({ "/p": "oui" });
    expect(__statusItem.command).toBe("grandSage.togglePause");
  });
  it("dépendances : désactivées par défaut, une activation envoie les noms, une désactivation les efface", async () => {
    boot("Oui");
    fake.workspace.fs.readFile.mockImplementation(async (uri: { fsPath: string }) => {
      if (uri.fsPath === "/p/package.json") return new TextEncoder().encode(JSON.stringify({ dependencies: { react: "1", vite: "2" } }));
      throw new Error("ENOENT");
    });
    await __fire("save", doc("/p/package.json", "json"));
    await flush();
    expect(posts.filter((p) => p.url.endsWith("/dependances"))).toHaveLength(0);
    fake.window.activeTextEditor = { document: doc("/p/src/a.ts") };
    await __run("grandSage.dependencies");
    const dep = posts.filter((p) => p.url.endsWith("/dependances"));
    expect(dep).toHaveLength(1);
    expect(JSON.parse(dep[0].body)).toEqual({ project: "/p", actif: true, noms: ["react", "vite"] });
    // A save within 10 min does not send again.
    await __fire("save", doc("/p/package.json", "json"));
    expect(posts.filter((p) => p.url.endsWith("/dependances"))).toHaveLength(1);
    t += 600_000;
    await __fire("save", doc("/p/package.json", "json"));
    expect(posts.filter((p) => p.url.endsWith("/dependances"))).toHaveLength(2);
    await __run("grandSage.dependencies");
    const last = posts.filter((p) => p.url.endsWith("/dependances")).at(-1)!;
    expect(JSON.parse(last.body)).toEqual({ project: "/p", actif: false, noms: [] });
  });
  it("« Non » après « Oui » : les battements en file ne partent jamais", async () => {
    const client = boot("Oui");
    await __fire("open", doc("/p/src/a.ts"));
    expect(client.size).toBe(1);
    fake.window.activeTextEditor = { document: doc("/p/src/a.ts") };
    fake.window.showInformationMessage.mockResolvedValue("Non");
    await __run("grandSage.consent");
    expect(client.size).toBe(0);
    await flush();
    expect(posts).toHaveLength(0);
  });
  it("un battement d'un projet refusé autrement est écarté à l'envoi", async () => {
    const client = boot("Oui");
    await __fire("open", doc("/p/src/a.ts"));
    await ctx.globalState.update("grandSage.consent", { "/p": "non" });
    await flush();
    expect(posts).toHaveLength(0);
    expect(client.size).toBe(0);
  });
  it("espace de travail non approuvé : aucun appel à git, fichier traité comme ignoré", async () => {
    const client = boot("Oui");
    fake.workspace.isTrusted = false;
    await __fire("open", doc("/p/src/a.ts"));
    expect(gitCalls).toBe(0);
    expect(client.size).toBe(0);
  });
  it("dépendances : un fichier de plus de 1 Mio ou un lien symbolique n'est jamais lu", async () => {
    boot("Oui");
    fake.workspace.fs.stat.mockImplementation(async (uri: { fsPath: string }) => {
      if (uri.fsPath === "/p/package.json") return { type: 1, size: 1_048_577 };
      if (uri.fsPath === "/p/requirements.txt") return { type: 1 | 64, size: 10 };
      throw new Error("ENOENT");
    });
    fake.workspace.fs.readFile.mockResolvedValue(new TextEncoder().encode("{}"));
    await __fire("open", doc("/p/src/a.ts"));
    fake.window.activeTextEditor = { document: doc("/p/src/a.ts") };
    await __run("grandSage.dependencies");
    expect(fake.workspace.fs.readFile).not.toHaveBeenCalled();
    const dep = posts.filter((p) => p.url.endsWith("/dependances"));
    expect(JSON.parse(dep[0].body)).toEqual({ project: "/p", actif: true, noms: [] });
  });
  it("dépendances activées pendant la pause : envoyées dès la reprise, sans attendre 10 min", async () => {
    boot("Oui");
    fake.workspace.fs.readFile.mockImplementation(async (uri: { fsPath: string }) => {
      if (uri.fsPath === "/p/package.json") return new TextEncoder().encode(JSON.stringify({ dependencies: { react: "1" } }));
      throw new Error("ENOENT");
    });
    await __fire("open", doc("/p/src/a.ts"));
    fake.window.activeTextEditor = { document: doc("/p/src/a.ts") };
    await __run("grandSage.togglePause");
    await __run("grandSage.dependencies");
    expect(posts.filter((p) => p.url.endsWith("/dependances"))).toHaveLength(0);
    await __run("grandSage.togglePause");
    t += 1_000;
    await __fire("save", doc("/p/package.json", "json"));
    expect(posts.filter((p) => p.url.endsWith("/dependances"))).toHaveLength(1);
  });
  it("dépendances : un envoi échoué n'est pas compté, deux sauvegardes rapprochées n'envoient qu'une fois", async () => {
    boot("Oui");
    fake.workspace.fs.readFile.mockImplementation(async (uri: { fsPath: string }) => {
      if (uri.fsPath === "/p/package.json") return new TextEncoder().encode(JSON.stringify({ dependencies: { react: "1" } }));
      throw new Error("ENOENT");
    });
    await __fire("open", doc("/p/src/a.ts"));
    fake.window.activeTextEditor = { document: doc("/p/src/a.ts") };
    const depPosts = () => posts.filter((p) => p.url.endsWith("/dependances")).length;
    answerFor = () => 500;
    await __run("grandSage.dependencies");
    expect(depPosts()).toBe(1);
    answerFor = () => 200;
    t += 1_000;
    await __fire("save", doc("/p/package.json", "json"));
    expect(depPosts()).toBe(2);
    // Now sent: within 10 min no new send; then two quick saves while one send is running → one send.
    t += 600_000;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    answerFor = async () => { await gate; return 200; };
    const a = __fire("save", doc("/p/package.json", "json"));
    const b = __fire("save", doc("/p/package.json", "json"));
    await vi.waitFor(() => expect(depPosts()).toBe(3));
    release();
    await Promise.all([a, b]);
    expect(depPosts()).toBe(3);
  });
  it("un échec pendant l'observation ne remonte jamais à l'hôte d'extensions", async () => {
    const events: [string, unknown][] = [
      ["open", doc("/p/src/a.ts")], ["change", { document: doc("/p/src/a.ts") }],
      ["save", doc("/p/src/a.ts")], ["activeEditor", { document: doc("/p/src/a.ts") }],
    ];
    for (const [name, e] of events) {
      ctx?.subscriptions.forEach((s) => s.dispose());
      __reset();
      const client = boot("Oui");
      // The consent answer cannot be stored: globalState.update rejects.
      ctx.globalState.update = async () => { throw new Error("disque plein"); };
      await expect(__fire(name, e), name).resolves.toBeUndefined();
      expect(client.size).toBe(0);
    }
  });
  it("un envoi qui échoue (10 battements, minuterie) ne remonte jamais à l'hôte", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const client = boot("Oui");
      vi.spyOn(client, "flush").mockRejectedValue(new Error("réseau"));
      for (let i = 0; i < 10; i++) await __fire("open", doc(`/p/src/f${i}.ts`));
      await vi.advanceTimersByTimeAsync(30_000);
      await new Promise((r) => setImmediate(r));
      expect(client.flush).toHaveBeenCalledTimes(2);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
      vi.useRealTimers();
    }
  });
});



describe("open project", () => {
  const folders = (...paths: string[]) => Object.assign(vscode.workspace, { workspaceFolders: paths.map((fsPath, index) => ({ uri: { scheme: "file", fsPath }, name: "project", index })) });
  it("sends the first workspace folder at activation without project consent", async () => {
    folders("/p", "/second");
    boot();
    await vi.waitFor(() => expect(projects).toHaveLength(1));
    expect(JSON.parse(projects[0].body)).toEqual({ project: "/p", editor: "Visual Studio Code" });
    expect(fake.window.showInformationMessage).not.toHaveBeenCalled();
  });
  it("sends null for an empty window and the folder on focus and workspace changes", async () => {
    boot();
    await vi.waitFor(() => expect(projects).toHaveLength(1));
    expect(JSON.parse(projects[0].body)).toEqual({ project: null, editor: "Visual Studio Code" });
    folders("/p");
    await ctx.globalState.update("grandSage.consent", { "/p": "non" });
    await windowState({ focused: false });
    expect(projects).toHaveLength(1);
    await windowState({ focused: true });
    expect(JSON.parse(projects[1].body).project).toBe("/p");
    folders("/other");
    await __fire("folders", {});
    expect(JSON.parse(projects[2].body).project).toBe("/other");
  });
  it("never sends while paused, including activation", async () => {
    folders("/p");
    boot(undefined, true);
    await windowState({ focused: true });
    await __fire("folders", {});
    expect(projects).toHaveLength(0);
    await __run("grandSage.togglePause");
    await windowState({ focused: true });
    expect(projects).toHaveLength(1);
    await __run("grandSage.togglePause");
    t += 10_000;
    await windowState({ focused: true });
    expect(projects).toHaveLength(1);
  });
  it("two focuses in 5 s send once per folder, including pending sends", async () => {
    boot();
    await vi.waitFor(() => expect(projects).toHaveLength(1));
    folders("/p");
    let finish!: (status: number) => void;
    answerFor = () => new Promise<number>((resolve) => { finish = resolve; });
    const first = windowState({ focused: true });
    await vi.waitFor(() => expect(projects).toHaveLength(2));
    t += 5_000;
    await windowState({ focused: true });
    expect(projects).toHaveLength(2);
    finish(200);
    await first;
    answerFor = () => 200;
    t += 5_000;
    await windowState({ focused: true });
    expect(projects).toHaveLength(3);
    folders("/other");
    await __fire("folders", {});
    folders("/p");
    await __fire("folders", {});
    expect(projects).toHaveLength(4);
  });
});


it("sendProject sends only the two fields and reports unavailable or refused sends", async () => {
  const post = vi.fn(async () => 200);
  const client = new BeatClient({ readToken: async () => ({ port: 4000, jeton: "test-token" }), post });
  expect(await client.sendProject({ project: null, editor: "Visual Studio Code", content: "secret" } as never)).toBe(true);
  expect(post).toHaveBeenCalledWith("http://127.0.0.1:4000/projet", "test-token", '{"project":null,"editor":"Visual Studio Code"}');
  post.mockResolvedValueOnce(400);
  expect(await client.sendProject({ project: "/p", editor: "Code" })).toBe(false);
  post.mockRejectedValueOnce(new Error("offline"));
  expect(await client.sendProject({ project: "/p", editor: "Code" })).toBe(false);
  const stopped = new BeatClient({ readToken: async () => ({ port: 0, jeton: "test-token" }), post });
  post.mockClear();
  expect(await stopped.sendProject({ project: null, editor: "Code" })).toBe(false);
  expect(post).not.toHaveBeenCalled();
});

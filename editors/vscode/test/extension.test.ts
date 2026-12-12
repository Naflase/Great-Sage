import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import { __commands, __fire, __panels, __receive, __reset, __run, __statusItem, FileType, Range, SymbolKind } from "./vscodeFake.js";
import { start, type StartDeps } from "../src/extension.js";
import { BeatClient } from "../src/client.js";
import type { Memento } from "../src/consent.js";
import { STATUS_OFF, STATUS_PAUSE, STATUS_READY, STATUS_REFUSED } from "../src/status.js";
import { VERIFY_DEBOUNCE_MS, type Order } from "../../../app/core/learnTypes.js";

const fake = vscode as unknown as {
  window: { showInformationMessage: ReturnType<typeof vi.fn>; activeTextEditor: unknown };
  workspace: {
    isTrusted: boolean;
    getWorkspaceFolder: ReturnType<typeof vi.fn>;
    openTextDocument: ReturnType<typeof vi.fn>;
    fs: { readFile: ReturnType<typeof vi.fn>; stat: ReturnType<typeof vi.fn>; readDirectory: ReturnType<typeof vi.fn> };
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
let stop: () => void;

function boot(answer?: string, paused = false, learn?: StartDeps["learn"]) {
  ctx = { subscriptions: [], globalState: memory(), extensionUri: { scheme: "file", fsPath: "/ext" } } as typeof ctx;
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
    learn,
  };
  ({ flush, stop } = start(ctx as never, deps));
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
    const client = boot("No");
    await __fire("open", doc("/p/src/a.ts"));
    expect(fake.window.showInformationMessage).toHaveBeenCalledWith("Allow Great Sage to observe this project?", "Yes", "No");
    expect(client.size).toBe(0);
    expect(ctx.globalState.data.get("grandSage.consent")).toEqual({ "/p": "non" });
    await __fire("open", doc("/p/src/b.ts"));
    expect(fake.window.showInformationMessage).toHaveBeenCalledTimes(1);
    expect(client.size).toBe(0);
  });
  it("« Oui » : un battement", async () => {
    const client = boot("Yes");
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
    const client = boot("Yes");
    await __fire("open", doc("/elsewhere/a.ts"));
    expect(fake.window.showInformationMessage).not.toHaveBeenCalled();
    await __fire("open", doc("/p/.env.local"));
    expect(client.size).toBe(0);
  });
  it("pause : plus rien n'est envoyé et la barre d'état le dit", async () => {
    const client = boot("Yes");
    await __fire("open", doc("/p/src/a.ts"));
    expect(__statusItem.command).toBe("grandSage.menu");
    await __run("grandSage.togglePause");
    expect(__statusItem.text).toBe(STATUS_PAUSE());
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
    boot("Yes");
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
    const client = boot("Yes");
    ignored.add("dist/out.js");
    await __fire("open", doc("/p/dist/out.js", "javascript"));
    expect(client.size).toBe(0);
  });
  it("deuxième modification 30 s plus tard : pas de second battement ; une sauvegarde passe", async () => {
    const client = boot("Yes");
    await __fire("change", { document: doc("/p/src/a.ts") });
    t += 30_000;
    await __fire("change", { document: doc("/p/src/a.ts") });
    expect(client.size).toBe(1);
    await __fire("save", doc("/p/src/a.ts"));
    expect(client.size).toBe(2);
  });
  it("envoie dès 10 battements en file", async () => {
    boot("Yes");
    for (let i = 0; i < 10; i++) await __fire("open", doc(`/p/src/f${i}.ts`));
    await vi.waitFor(() => expect(posts).toHaveLength(1));
    expect(JSON.parse(posts[0].body).battements).toHaveLength(10);
  });
  it("barre d'état : observe sur un projet autorisé, consentement sur un projet refusé", async () => {
    boot("Yes");
    fake.window.activeTextEditor = { document: doc("/p/src/a.ts") };
    await __fire("activeEditor", fake.window.activeTextEditor);
    expect(__statusItem.text).toBe(STATUS_READY());
    fake.window.showInformationMessage.mockResolvedValue("No");
    await __run("grandSage.consent");
    expect(ctx.globalState.data.get("grandSage.consent")).toEqual({ "/p": "non" });
    expect(__statusItem.text).toBe(STATUS_REFUSED());
    fake.window.showInformationMessage.mockResolvedValue("Yes");
    await __run("grandSage.consent");
    expect(ctx.globalState.data.get("grandSage.consent")).toEqual({ "/p": "oui" });
    expect(__statusItem).toMatchObject({ text: STATUS_READY(), command: "grandSage.menu" });
  });
  it("dépendances : désactivées par défaut, une activation envoie les noms, une désactivation les efface", async () => {
    boot("Yes");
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
    const client = boot("Yes");
    await __fire("open", doc("/p/src/a.ts"));
    expect(client.size).toBe(1);
    fake.window.activeTextEditor = { document: doc("/p/src/a.ts") };
    fake.window.showInformationMessage.mockResolvedValue("No");
    await __run("grandSage.consent");
    expect(client.size).toBe(0);
    await flush();
    expect(posts).toHaveLength(0);
  });
  it("un battement d'un projet refusé autrement est écarté à l'envoi", async () => {
    const client = boot("Yes");
    await __fire("open", doc("/p/src/a.ts"));
    await ctx.globalState.update("grandSage.consent", { "/p": "non" });
    await flush();
    expect(posts).toHaveLength(0);
    expect(client.size).toBe(0);
  });
  it("espace de travail non approuvé : aucun appel à git, fichier traité comme ignoré", async () => {
    const client = boot("Yes");
    fake.workspace.isTrusted = false;
    await __fire("open", doc("/p/src/a.ts"));
    expect(gitCalls).toBe(0);
    expect(client.size).toBe(0);
  });
  it("dépendances : un fichier de plus de 1 Mio ou un lien symbolique n'est jamais lu", async () => {
    boot("Yes");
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
    boot("Yes");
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
    boot("Yes");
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
      const client = boot("Yes");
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
      const client = boot("Yes");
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

describe("learn mode in the editor", () => {
  function learnFake() {
    const loops: { signal: AbortSignal; projet: () => string | null; onOrder: (o: Order) => void }[] = [];
    const client = {
      context: { langue: "fr" as const, mode: "apprendre" as const },
      loop: vi.fn((projet: () => string | null, onOrder: (o: Order) => void, signal: AbortSignal) => {
        loops.push({ signal, projet, onOrder });
        return new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      }),
      explain: vi.fn(async () => null),
      roadmap: vi.fn(async () => null),
      verify: vi.fn(async () => ({ tient: true, raison: "" })),
      event: vi.fn(async () => true),
    };
    const tests = { find: vi.fn(async () => null), run: vi.fn(async () => "ok" as const) };
    const factory = vi.fn(() => client);
    return { client, tests, loops, learn: { client: factory, tests } as unknown as StartDeps["learn"] };
  }
  const roadmap = { objectif: "Un jeu", validee: true, maj: "2026-10-20T10:00:00.000Z",
    etapes: [{ id: "etape-1", titre: "Afficher la grille", minutes: 10, fichiers: ["src/app.ts"], symbole: null, etat: "en_cours" as const }] };
  const consented = () => {
    Object.assign(vscode.workspace, { workspaceFolders: [{ uri: { scheme: "file", fsPath: "/p" }, name: "p", index: 0 }] });
  };

  afterEach(() => vi.useRealTimers());

  it("the long wait runs for a consented project only", async () => {
    consented();
    const f = learnFake();
    boot(undefined, false, f.learn);
    expect(f.loops).toHaveLength(1);
    expect(f.loops[0].projet()).toBeNull(); // no consent yet: the Sage hears of no project to teach
    await ctx.globalState.update("grandSage.consent", { "/p": "oui" });
    expect(f.loops[0].projet()).toBe("/p");
  });

  it("a saved step file is reported once, after the last save", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    consented();
    const f = learnFake();
    boot("Yes", false, f.learn);
    await ctx.globalState.update("grandSage.consent", { "/p": "oui" });
    f.loops[0].onOrder({ type: "montrerFeuille", feuille: roadmap });
    for (let i = 0; i < 5; i++) { await __fire("save", doc("/p/src/app.ts")); await vi.advanceTimersByTimeAsync(2_000); }
    await __fire("save", doc("/p/src/other.ts"));
    await vi.advanceTimersByTimeAsync(VERIFY_DEBOUNCE_MS);
    expect(f.client.event.mock.calls).toEqual([[{ type: "enregistre", projet: "/p", fichier: "src/app.ts" }]]);
  });

  it("pausing the extension stops the loop and every check", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    consented();
    const f = learnFake();
    boot("Yes", false, f.learn);
    await ctx.globalState.update("grandSage.consent", { "/p": "oui" });
    f.loops[0].onOrder({ type: "montrerFeuille", feuille: roadmap });
    await __fire("save", doc("/p/src/app.ts"));
    await __run("grandSage.togglePause");
    expect(f.loops[0].signal.aborted).toBe(true);
    await __fire("save", doc("/p/src/app.ts"));
    await vi.advanceTimersByTimeAsync(VERIFY_DEBOUNCE_MS * 2);
    f.loops[0].onOrder({ type: "verifier", etape: "etape-1", fichier: "src/app.ts", symbole: null, tests: "auto" });
    await vi.advanceTimersByTimeAsync(0);
    expect(f.client.event).not.toHaveBeenCalled();
    expect(f.client.verify).not.toHaveBeenCalled();
    expect(f.tests.find).not.toHaveBeenCalled();
    await __run("grandSage.togglePause");
    expect(f.loops).toHaveLength(2);
    expect(f.loops[1].signal.aborted).toBe(false);
  });

  it("asked by the Sage, the usual entry files at the root are named (never read, never a link or a sensitive file)", async () => {
    consented();
    const f = learnFake();
    boot("Yes", false, f.learn);
    await ctx.globalState.update("grandSage.consent", { "/p": "oui" });
    fake.workspace.fs.readDirectory.mockResolvedValue([["readme.md", FileType.File], ["package.json", FileType.File], [".env", FileType.File],
      ["src", FileType.Directory], ["Cargo.toml", FileType.File | FileType.SymbolicLink], ["notes.md", FileType.File], ["go.mod", FileType.Directory]]);
    f.loops[0].onOrder({ type: "entrees" });
    await vi.waitFor(() => expect(f.client.event).toHaveBeenCalled());
    expect(f.client.event.mock.calls).toEqual([[{ type: "entrees", projet: "/p", fichiers: ["readme.md", "package.json"] }]]);
    expect(fake.workspace.fs.readFile).not.toHaveBeenCalled();
  });

  it("a git-ignored file, or any file of an untrusted workspace, is never read for the roadmap nor offered", async () => {
    consented();
    const f = learnFake();
    boot("Yes", false, f.learn);
    await ctx.globalState.update("grandSage.consent", { "/p": "oui" });
    ignored.add("README.md");
    fake.workspace.fs.readFile.mockResolvedValue(new TextEncoder().encode("# Notes"));
    f.loops[0].onOrder({ type: "feuille", fichiers: ["README.md", "notes.md"] });
    await vi.waitFor(() => expect(f.client.roadmap).toHaveBeenCalled());
    expect(f.client.roadmap).toHaveBeenCalledWith("/p", [{ chemin: "notes.md", texte: "# Notes" }]);
    expect(fake.workspace.fs.readFile).toHaveBeenCalledTimes(1);
    fake.workspace.fs.readDirectory.mockResolvedValue([["README.md", FileType.File], ["package.json", FileType.File]]);
    f.loops[0].onOrder({ type: "entrees" });
    await vi.waitFor(() => expect(f.client.event).toHaveBeenCalled());
    expect(f.client.event.mock.calls).toEqual([[{ type: "entrees", projet: "/p", fichiers: ["package.json"] }]]);
    fake.workspace.isTrusted = false;
    f.client.roadmap.mockClear();
    fake.workspace.fs.readFile.mockClear();
    f.loops[0].onOrder({ type: "feuille", fichiers: ["notes.md"] });
    await vi.waitFor(() => expect(f.client.roadmap).toHaveBeenCalled());
    expect(f.client.roadmap).toHaveBeenCalledWith("/p", []);
    expect(fake.workspace.fs.readFile).not.toHaveBeenCalled();
  });

  it("a git-ignored file is never explained", async () => {
    consented();
    const f = learnFake();
    boot("Yes", false, f.learn);
    await ctx.globalState.update("grandSage.consent", { "/p": "oui" });
    const lines = ["function total() {", "  return 1;", "}"];
    const d = { uri: { scheme: "file", fsPath: "/p/src/gen.ts" }, languageId: "typescript", lineCount: lines.length,
      lineAt: (n: number) => ({ text: lines[n] }), getText: () => lines.join("\n") };
    fake.window.activeTextEditor = { document: d, selection: { active: { line: 1 } } };
    ignored.add("src/gen.ts");
    await __run("grandSage.explain");
    expect(f.client.explain).not.toHaveBeenCalled();
    ignored.clear();
    await __run("grandSage.explain");
    expect(f.client.explain).toHaveBeenCalledTimes(1);
  });

  /** An editor showing /p/src/app.ts: `run` (lines 0-3) calls `helper` (lines 5-8), both found by the symbol provider. */
  function codeEditor() {
    const lines = ["function run() {", "  const a = 1;", "  return helper(a);", "}", "", "function helper(x) {", "  const y = x + 1;", "  return y;", "}"];
    const d = { uri: { scheme: "file", fsPath: "/p/src/app.ts" }, languageId: "typescript", get lineCount() { return lines.length; },
      lineAt: (n: number) => ({ text: lines[n] }),
      getText: (r?: Range) => (r ? lines.slice(r.start.line, Math.min(r.end.line, lines.length - 1) + 1) : lines).join("\n") };
    const sym = (name: string, start: number, end: number) => ({ name, kind: SymbolKind.Function, range: new Range(start, 0, end, 1), selectionRange: new Range(start, 9, start, 9 + name.length), children: [] });
    const helperItem = { name: "helper", kind: SymbolKind.Function, uri: d.uri, range: new Range(5, 0, 8, 1), selectionRange: new Range(5, 9, 5, 15) };
    __commands({
      "vscode.executeDocumentSymbolProvider": () => [sym("run", 0, 3), sym("helper", 5, 8)],
      "vscode.prepareCallHierarchy": (_u: unknown, pos: unknown) => ((pos as { line: number }).line < 5 ? [{ name: "run", kind: SymbolKind.Function, uri: d.uri, range: new Range(0, 0, 3, 1), selectionRange: new Range(0, 9, 0, 12) }] : [helperItem]),
      "vscode.provideOutgoingCalls": (item: unknown) => ((item as { name: string }).name === "run" ? [{ to: helperItem, fromRanges: [] }] : []),
    });
    fake.workspace.openTextDocument.mockResolvedValue(d);
    const editor = { document: d, selection: { active: { line: 1 } }, setDecorations: vi.fn() };
    fake.window.activeTextEditor = editor;
    return editor;
  }
  const animate = (f: ReturnType<typeof learnFake>) => (f.client.explain as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (r: { extrait: { cle: string; empreinte: string } }) => ({ raison: "nouveau",
    animation: { cle: r.extrait.cle, empreinte: r.extrait.empreinte, titre: "T", recap: "", idee: "", surTonCode: "", notions: [], exemple: true,
      etapes: [{ ligne: 1, texte: "a", variables: [], appel: null }, { ligne: 2, texte: "b", variables: [], appel: "helper" }] } }) as never);
  /** The ranges last set on the editor by the newest light: proposed lines (first decoration) and current line (second). */
  const lit = (editor: ReturnType<typeof codeEditor>) => {
    const calls = editor.setDecorations.mock.calls as [unknown, Range[]][];
    const types = [...new Set(calls.map((c) => c[0]))].slice(-2);
    return types.map((type) => ([...calls].reverse().find((c) => c[0] === type)?.[1] ?? []).map((r) => r.start.line));
  };

  it("the line the animation is on is lit in the editor, and cleared at the end or when the panel closes", async () => {
    consented();
    const f = learnFake();
    boot("Yes", false, f.learn);
    await ctx.globalState.update("grandSage.consent", { "/p": "oui" });
    const editor = codeEditor();
    animate(f);
    await __run("grandSage.explain");
    expect(f.client.explain).toHaveBeenCalledTimes(1);
    const cle = (f.client.explain.mock.calls[0] as unknown as [{ extrait: { cle: string; numeros: number[] } }])[0].extrait;
    await vi.waitFor(() => expect(lit(editor)[0]).toEqual([cle.numeros[0] - 1]));
    __receive(__panels[0] as never, { type: "etape", cle: cle.cle, n: 2 });
    await vi.waitFor(() => expect(lit(editor)[1]).toEqual([cle.numeros[1] - 1]));
    __receive(__panels[0] as never, { type: "fin", cle: cle.cle, choix: "compris" });
    expect(lit(editor)).toEqual([[], []]);
    await __run("grandSage.explain");
    await vi.waitFor(() => expect(lit(editor)[0]).toEqual([cle.numeros[0] - 1]));
    __panels.at(-1)!.dispose();
    expect(lit(editor).every((l) => l.length === 0)).toBe(true);
  });

  it("going down into a call explains the called function, and « remonter » comes back", async () => {
    consented();
    const f = learnFake();
    boot("Yes", false, f.learn);
    await ctx.globalState.update("grandSage.consent", { "/p": "oui" });
    codeEditor();
    animate(f);
    await __run("grandSage.explain");
    __receive(__panels[0] as never, { type: "descendre", appel: "helper" });
    await vi.waitFor(() => expect(f.client.explain).toHaveBeenCalledTimes(2));
    expect((f.client.explain.mock.calls[1] as unknown as [{ extrait: { symbole: string } }])[0].extrait.symbole).toBe("helper");
    const shown = () => (__panels[0].webview.postMessage.mock.calls as [{ kind: string; data: { extrait?: { symbole: string }; back?: boolean } }][]).map((c) => c[0]).filter((m) => m.kind === "play");
    __receive(__panels[0] as never, { type: "ready" });
    await vi.waitFor(() => expect(shown().at(-1)?.data).toMatchObject({ extrait: { symbole: "helper" }, back: true }));
    __receive(__panels[0] as never, { type: "zoom", vers: "remonter" });
    await vi.waitFor(() => expect(shown().at(-1)?.data).toMatchObject({ extrait: { symbole: "run" }, back: false }));
    expect(f.client.explain).toHaveBeenCalledTimes(2); // the animation already played comes back, no new call
  });

  // ------------------------------------------------ waiting, failures, menu
  type Msg = { kind: string; data: { raison?: string; actions?: string[]; nom?: string; source?: string } };
  /** The screens the panel shows, in order (the webview says it is ready once). */
  const screens = (): Msg[] => (__panels.at(-1)?.webview.postMessage.mock.calls as [Msg][] | undefined ?? []).map((c) => c[0]);
  const screen = (): Msg | undefined => screens().at(-1);
  const ready = () => __receive(__panels.at(-1) as never, { type: "ready" });
  const press = (action: string) => __receive(__panels.at(-1) as never, { type: "action", action });
  const until = (raison: string) => vi.waitFor(() => { ready(); expect(screen()).toMatchObject({ kind: "fail", data: { raison } }); });
  async function learning(answer?: string) {
    consented();
    const f = learnFake();
    boot(answer, false, f.learn);
    await ctx.globalState.update("grandSage.consent", { "/p": "oui" });
    const editor = codeEditor();
    animate(f);
    return { f, editor, explain: f.client.explain as unknown as ReturnType<typeof vi.fn> };
  }
  /** An explanation that answers only when told to. */
  function held(explain: ReturnType<typeof vi.fn>) {
    const calls: { signal: AbortSignal; answer: () => void }[] = [];
    const play = explain.getMockImplementation() as (r: unknown) => unknown;
    explain.mockImplementation((r: unknown, signal: AbortSignal) => new Promise((resolve) => calls.push({ signal, answer: () => resolve(play(r)) })));
    return calls;
  }

  it("the panel and the status bar say at once that the Sage is at work, then the animation comes", async () => {
    const { explain } = await learning();
    const calls = held(explain);
    void __run("grandSage.explain");
    ready();
    expect(screen()).toMatchObject({ kind: "wait", data: { nom: "app.ts" } });
    expect(JSON.stringify(screens())).not.toContain("/p/");
    expect(__statusItem.text).toContain("analysing");
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    calls[0].answer();
    await vi.waitFor(() => expect(screen()?.kind).toBe("play"));
    expect(__statusItem.text).toBe(STATUS_READY());
  });

  it("the same request twice is one request; another one replaces it and the late answer is dropped", async () => {
    const { explain, editor } = await learning();
    const calls = held(explain);
    void __run("grandSage.explain");
    void __run("grandSage.explain");
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    editor.selection.active.line = 6;
    void __run("grandSage.explain");
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0].signal.aborted).toBe(true);
    ready();
    calls[0].answer();
    await Promise.resolve();
    expect(screen()?.kind).toBe("wait");
    calls[1].answer();
    await vi.waitFor(() => expect(screen()).toMatchObject({ kind: "play", data: { extrait: { symbole: "helper" } } }));
    expect(screens().filter((m) => m.kind === "play")).toHaveLength(1);
  });

  it("cancel, then try again; closing the panel gives the request up without opening it again", async () => {
    const { explain } = await learning();
    const calls = held(explain);
    void __run("grandSage.explain");
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    press("annuler");
    expect(calls[0].signal.aborted).toBe(true);
    await until("annule");
    press("reessayer");
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    const opened = __panels.length;
    __panels.at(-1)!.dispose();
    expect(calls[1].signal.aborted).toBe(true);
    calls[1].answer();
    await new Promise((r) => setTimeout(r, 5));
    expect(__panels).toHaveLength(opened);
    expect(__statusItem.text).toBe(STATUS_READY());
  });

  it.each([["injoignable", "reessayer"], ["delai", "reessayer"], ["occupe", "reessayer"], ["sagePause", "reessayer"], ["horsLigne", "reessayer"], ["refuse", "reessayer"], ["rejet", "reessayer"]])(
    "« %s » is said, with its action", async (raison, action) => {
      const { explain } = await learning();
      explain.mockResolvedValue({ animation: null, raison });
      await __run("grandSage.explain");
      await until(raison);
      expect(screen()?.data.actions).toEqual([action]);
    });

  it("refused in the Sage itself: the project can be taken back", async () => {
    const { f, explain } = await learning();
    (f.client.context as { mode: string }).mode = "non";
    explain.mockResolvedValue({ animation: null, raison: "refuse" });
    await __run("grandSage.explain");
    await until("ecarte");
    press("apprendre");
    await vi.waitFor(() => expect(f.client.event).toHaveBeenCalledWith({ type: "choixProjet", projet: "/p", choix: "apprendre" }));
    await vi.waitFor(() => expect(explain).toHaveBeenCalledTimes(2));
  });

  it("a project not allowed: nothing is read nor sent; allowing it from the panel asks, then explains", async () => {
    const { explain, editor } = await learning("Yes");
    for (const choice of [{}, { "/p": "non" }]) {
      await ctx.globalState.update("grandSage.consent", choice);
      const read = vi.spyOn(editor.document, "lineAt");
      await __run("grandSage.explain");
      await until("consentement");
      expect(read).not.toHaveBeenCalled();
      expect(explain).not.toHaveBeenCalled();
    }
    press("autoriser");
    await vi.waitFor(() => expect(explain).toHaveBeenCalledTimes(1));
    expect(fake.window.showInformationMessage).toHaveBeenCalledWith("Allow Great Sage to observe this project?", "Yes", "No");
  });

  it("paused, untrusted, ignored, outside, protected, refused type: each says why and sends nothing", async () => {
    const { explain, editor } = await learning();
    const show = async (raison: string) => { await __run("grandSage.explain"); await until(raison); };
    const file = (fsPath: string, languageId = "typescript") => { editor.document = { ...editor.document, uri: { scheme: "file", fsPath }, languageId } as never; };
    fake.workspace.isTrusted = false;
    await show("confiance");
    press("approuver");
    expect(vscode.commands.executeCommand).toHaveBeenCalledWith("workbench.trust.manage");
    fake.workspace.isTrusted = true;
    ignored.add("src/app.ts");
    await show("ignore");
    ignored.clear();
    for (const [path, id, raison] of [["/elsewhere/a.ts", "typescript", "horsProjet"], ["/p/.env", "shellscript", "sensible"], ["/p/prod.tfvars", "terraform", "sensible"], ["/p/prod.tfvars.tf", "terraform", "langage"],
      ["/p/a.yaml", "yaml", "langage"], ["/p/dist/a.js", "javascript", "genere"]] as const) {
      file(path, id);
      await show(raison);
      expect(JSON.stringify(screens())).not.toMatch(/\/p\/|elsewhere/);
    }
    await __run("grandSage.togglePause");
    await show("pause");
    expect(explain).not.toHaveBeenCalled();
    file("/p/src/app.ts");
    press("reprendre");
    await vi.waitFor(() => expect(ctx.globalState.data.get("grandSage.pause")).toBe(false));
  });

  it("a generated file offers its source, named without its folder", async () => {
    const { explain, editor } = await learning();
    editor.document = { ...editor.document, uri: { scheme: "file", fsPath: "/p/dist/app.ts" } } as never;
    await __run("grandSage.explain");
    await until("genere");
    expect(screen()?.data).toMatchObject({ actions: ["source"], source: "app.ts" });
    press("source");
    await vi.waitFor(() => expect(explain).toHaveBeenCalledTimes(1));
    expect(vscode.workspace.openTextDocument).toHaveBeenLastCalledWith({ scheme: "file", fsPath: "/p/src/app.ts" });
  });

  it("no editor at all: says what to do", async () => {
    await learning();
    fake.window.activeTextEditor = undefined;
    await __run("grandSage.explain");
    await until("horsProjet");
  });

  it("a pause during the wait stops it, and nothing is played", async () => {
    const { explain } = await learning();
    const calls = held(explain);
    void __run("grandSage.explain");
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await __run("grandSage.togglePause");
    expect(calls[0].signal.aborted).toBe(true);
    await until("pause");
    calls[0].answer();
    await new Promise((r) => setTimeout(r, 5));
    expect(screens().some((m) => m.kind === "play")).toBe(false);
  });

  it("a background check that fails says nothing", async () => {
    const { f } = await learning();
    f.client.verify.mockRejectedValue(new Error("x"));
    f.loops[0].onOrder({ type: "verifier", etape: "etape-1", fichier: "notes.md", symbole: null, tests: "non" });
    f.loops[0].onOrder({ type: "verifier", etape: "etape-1", fichier: "src/app.ts", symbole: null, tests: "non" });
    await new Promise((r) => setTimeout(r, 10));
    expect(__panels).toHaveLength(0);
    expect(fake.window.showInformationMessage).not.toHaveBeenCalled();
  });

  it("the status bar opens a menu: nothing is paused by a click, and each line does what it says", async () => {
    const { f, explain } = await learning();
    const menu = vscode.window.showQuickPick as unknown as ReturnType<typeof vi.fn>;
    const choose = async (id: string | null) => {
      menu.mockImplementation(async (items: { id: string }[]) => items.find((i) => i.id === id));
      await __run("grandSage.menu");
    };
    expect(__statusItem.command).toBe("grandSage.menu");
    await choose(null);
    expect(ctx.globalState.data.get("grandSage.pause")).toBe(false);
    expect((menu.mock.calls[0][0] as { id: string }[]).map((i) => i.id)).toEqual(["expliquer", "refuser", "pause"]);
    await choose("expliquer");
    expect(explain).toHaveBeenCalledTimes(1);
    f.loops[0].onOrder({ type: "montrerFeuille", feuille: roadmap });
    await __run("grandSage.explain");
    await choose("feuille");
    ready();
    expect(screen()?.kind).toBe("roadmap");
    await choose("refuser");
    expect(ctx.globalState.data.get("grandSage.consent")).toEqual({ "/p": "non" });
    expect(__statusItem.text).toBe(STATUS_REFUSED());
    await choose("autoriser");
    expect(ctx.globalState.data.get("grandSage.consent")).toEqual({ "/p": "oui" });
    await choose("pause");
    expect(__statusItem.text).toBe(STATUS_PAUSE());
    await choose("reprendre");
    expect(__statusItem.text).toBe(STATUS_READY());
  });

  it("the bar says when the Sage does not answer, and links appear once it has", async () => {
    consented();
    const f = learnFake();
    boot(undefined, false, f.learn);
    await ctx.globalState.update("grandSage.consent", { "/p": "oui" });
    const changed = (f.learn!.client as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as () => void;
    const lens = (vscode.languages.registerCodeLensProvider as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1)![1] as { onDidChangeCodeLenses(fn: () => void): void; provideCodeLenses(d: unknown): Promise<unknown[]> };
    const refreshed = vi.fn();
    lens.onDidChangeCodeLenses(refreshed);
    const client = f.client as unknown as { context: unknown; reachable: boolean };
    const editor = codeEditor();
    client.context = null;
    client.reachable = false;
    changed();
    expect(__statusItem.text).toBe(STATUS_OFF());
    expect(await lens.provideCodeLenses(editor.document)).toEqual([]);
    for (const [mode, links] of [["apprendre", 2], [null, 2], ["direct", 0], ["non", 0]] as const) {
      refreshed.mockClear();
      Object.assign(client, { reachable: true, context: { langue: "fr", mode } });
      changed();
      expect(refreshed).toHaveBeenCalledTimes(1);
      expect(await lens.provideCodeLenses(editor.document), String(mode)).toHaveLength(links);
    }
    expect(__statusItem.text).toBe(STATUS_READY());
  });

  it("deactivate cancels the wait", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    consented();
    const f = learnFake();
    boot("Yes", false, f.learn);
    await ctx.globalState.update("grandSage.consent", { "/p": "oui" });
    f.loops[0].onOrder({ type: "montrerFeuille", feuille: roadmap });
    await __fire("save", doc("/p/src/app.ts"));
    stop();
    expect(f.loops[0].signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(VERIFY_DEBOUNCE_MS * 2);
    expect(f.client.event).not.toHaveBeenCalled();
  });
});

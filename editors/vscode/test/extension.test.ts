import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import { __fire, __reset, __run, __statusItem } from "./vscodeFake.js";
import { start, type StartDeps } from "../src/extension.js";
import { BeatClient } from "../src/client.js";
import type { Memento } from "../src/consent.js";
import { STATUS_OBSERVE, STATUS_PAUSE } from "../src/status.js";

const fake = vscode as unknown as {
  window: { showInformationMessage: ReturnType<typeof vi.fn>; activeTextEditor: unknown };
  workspace: { getWorkspaceFolder: ReturnType<typeof vi.fn>; fs: { readFile: ReturnType<typeof vi.fn> } };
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
let ignored: Set<string>;
let t: number;
let flush: () => Promise<void>;

function boot(answer?: string) {
  ctx = { subscriptions: [], globalState: memory() };
  posts = [];
  ignored = new Set();
  t = 1_000_000;
  fake.window.showInformationMessage.mockResolvedValue(answer);
  fake.workspace.getWorkspaceFolder.mockImplementation((uri: { fsPath: string }) =>
    uri.fsPath.startsWith("/p/") ? { uri: { scheme: "file", fsPath: "/p" }, name: "p", index: 0 } : undefined);
  const client = new BeatClient({
    readToken: async () => ({ port: 4000, jeton: "a".repeat(64) }),
    post: async (url, _token, body) => { posts.push({ url, body }); return 200; },
  });
  const deps: StartDeps = {
    git: { ignored: async (_f: string, rel: string) => ignored.has(rel), branch: async () => "main" },
    client,
    now: () => t,
    appName: "Visual Studio Code",
  };
  ({ flush } = start(ctx as never, deps));
  return client;
}

beforeEach(() => __reset());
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
});

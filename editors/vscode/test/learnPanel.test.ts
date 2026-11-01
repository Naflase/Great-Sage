import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as vscode from "vscode";
import { __panels, __receive, __reset, Uri, type FakeWebviewPanel } from "./vscodeFake.js";
import type { Animation, Roadmap } from "../../../app/core/learnTypes.js";
import { LearnPanel, type PanelEvent } from "../src/learn/panel.js";

const ctx = { extensionUri: Uri.file("/ext") } as unknown as vscode.ExtensionContext;
const CLE = "src/app.ts#route";
const PROJET = "/Users/moi/projets/api-todo";
const anim = (n = 3): Animation => ({
  cle: CLE, empreinte: "0123456789abcdef", titre: "POST",
  etapes: Array.from({ length: n }, (_, i) => ({ ligne: (i % 4) + 1, texte: `s${i}`, variables: [], appel: null })),
  recap: "r", idee: "i", surTonCode: "c", notions: ["http"], exemple: true,
});
const extrait = { numeros: [1, 2, 3, 4], lignes: ["a", "b", "c", "d"], replieesAvant: 0, replieesApres: 0, fichier: "src/app.ts", symbole: "route" };
const roadmap: Roadmap = {
  objectif: "API", validee: false, maj: "2026-10-23T08:00:00.000Z",
  etapes: [{ id: "a", titre: "Un", minutes: 5, fichiers: [], symbole: null, etat: "a_faire" }],
};
const sent = (p: FakeWebviewPanel) => p.webview.postMessage.mock.calls.map((c) => c[0] as { kind: string; lang: string; data: Record<string, unknown> });
const ready = (p: FakeWebviewPanel) => __receive(p, { type: "ready" });

let panel: LearnPanel;
let events: PanelEvent[];
beforeEach(() => {
  __reset();
  panel = LearnPanel.show(ctx, "fr");
  events = [];
  panel.onEvent((e) => events.push(e));
});
afterEach(() => panel.dispose());

describe("panel host", () => {
  it("opens beside the editor, scripts on, resources limited to media, nothing kept when hidden", () => {
    const p = __panels[0];
    expect(p.showOptions).toBe(vscode.ViewColumn.Beside);
    expect(p.webview.options.enableScripts).toBe(true);
    expect(p.options).not.toHaveProperty("enableScripts");
    expect(p.webview.options).not.toHaveProperty("retainContextWhenHidden");
    expect(p.options.retainContextWhenHidden).toBeFalsy();
    const roots = p.webview.options.localResourceRoots as { fsPath: string }[];
    expect(roots.map((r) => r.fsPath)).toEqual(["/ext/media"]);
  });

  it("the webview CSP forbids remote code", () => {
    const html = __panels[0].webview.html;
    expect(html).toContain("default-src 'none'");
    expect(html).toMatch(/style-src vscode-webview-resource:;/);
    expect(html).toMatch(/script-src 'nonce-[A-Za-z0-9_-]{16,}'/);
    expect(html).toContain("img-src vscode-webview-resource: data:;");
    expect(html).not.toMatch(/https?:/);
    expect(html).not.toContain("unsafe-inline");
    expect(html).not.toContain("unsafe-eval");
    const nonce = /script-src 'nonce-([^']+)'/.exec(html)![1];
    expect(html).toContain(`<script nonce="${nonce}" src=`);
    expect(html).not.toMatch(/<script(?![^>]*nonce)/);
    expect(html).not.toMatch(/\son\w+=|style=/);
  });

  it("a new nonce is generated at each open", () => {
    const first = /nonce-([^']+)'/.exec(__panels[0].webview.html)![1];
    panel.dispose();
    panel = LearnPanel.show(ctx, "fr");
    const second = /nonce-([^']+)'/.exec(__panels[1].webview.html)![1];
    expect(second).not.toBe(first);
    expect(second.length).toBeGreaterThanOrEqual(16);
  });

  it("opening twice reuses the open panel", () => {
    expect(LearnPanel.show(ctx, "en")).toBe(panel);
    expect(__panels).toHaveLength(1);
    expect(__panels[0].reveal).toHaveBeenCalled();
  });

  it("sends nothing before the webview is ready, then the last screen", () => {
    const p = __panels[0];
    panel.showRoadmap(roadmap);
    expect(sent(p)).toEqual([]);
    ready(p);
    expect(sent(p).map((m) => m.kind)).toEqual(["roadmap"]);
    expect(sent(p)[0].lang).toBe("fr");
  });

  it("refuses more than six steps rather than silently cutting them", () => {
    const p = __panels[0];
    ready(p);
    panel.play(anim(7), extrait, 3);
    expect(sent(p)).toEqual([]);
  });

  it("drops an out of range step and still cleans the surviving text", () => {
    const p = __panels[0]; ready(p);
    const a = anim(); a.etapes[0].ligne = 0; a.etapes[1].texte = "x".repeat(5000);
    panel.play(a, extrait, 3);
    const data = sent(p)[0].data as { animation: Animation };
    expect(data.animation.etapes).toHaveLength(2);
    expect(data.animation.etapes[0].ligne).toBe(2);
    expect(data.animation.etapes[0].texte.length).toBeLessThanOrEqual(140);
  });

  it.each([[0, 2, 3, 4], [1, 2, 2, 4], [4, 3, 2, 1]])("refuses invalid extract numbers %j", (...numeros) => {
    const p = __panels[0]; ready(p);
    panel.play(anim(), { ...extrait, numeros }, 3);
    expect(sent(p)).toEqual([]);
  });

  it("cleans message parameters before sending them", () => {
    const p = __panels[0]; ready(p);
    panel.showMessage("learn.step.done", { n: 2, suivante: "  A\u202eB\u0000e\u0301  " });
    expect(sent(p)[0].data).toEqual({ key: "learn.step.done", params: { n: 2, suivante: "ABé" } });
  });

  it("sends only the last project segment with play for breadcrumbs", () => {
    const p = __panels[0]; panel.setProject(PROJET); ready(p);
    panel.play(anim(), extrait, 3);
    expect(sent(p)[0].data.projet).toBe("api-todo");
    expect(JSON.stringify(sent(p))).not.toContain("/Users/moi");
  });

  it("refuses an animation tied to nothing valid and a roadmap that is not one", () => {
    const p = __panels[0];
    ready(p);
    panel.play({ ...anim(), cle: "no-hash" }, extrait, 3);
    panel.showRoadmap({ nope: 1 } as unknown as Roadmap);
    expect(sent(p)).toEqual([]);
  });

  it("never sends the project path to the webview", () => {
    const p = __panels[0];
    panel.setProject(PROJET);
    ready(p);
    panel.showRoadmap(roadmap);
    panel.showMemory({ vues: ["routes"], aRevoir: [], pasVues: [] });
    const json = JSON.stringify(sent(p));
    expect(json).not.toContain("/Users/moi");
    expect(json).toContain("api-todo");
  });

  it("showMessage and the language travel together", () => {
    const p = __panels[0];
    ready(p);
    panel.setLanguage("en");
    panel.showMessage("learn.step.done", { n: 2, suivante: "X" });
    const m = sent(p).find((x) => x.kind === "message")!;
    expect(m.lang).toBe("en");
    expect(m.data).toEqual({ key: "learn.step.done", params: { n: 2, suivante: "X" } });
  });

  it("forwards valid learn events from the webview, adding the project itself", () => {
    const p = __panels[0];
    panel.setProject(PROJET);
    __receive(p, { type: "etape", cle: CLE, n: 2 });
    __receive(p, { type: "proposition", etape: "a", choix: "lancer" });
    __receive(p, { type: "question", cle: CLE, texte: "pourquoi ?" });
    expect(events).toEqual([
      { type: "etape", cle: CLE, n: 2 },
      { type: "proposition", projet: PROJET, etape: "a", choix: "lancer" },
      { type: "question", cle: CLE, texte: "pourquoi ?" },
    ]);
  });

  it("forwards the panel only messages after validating them", () => {
    const p = __panels[0];
    __receive(p, { type: "zoom", vers: "remonter" });
    __receive(p, { type: "zoom", vers: "carte" });
    __receive(p, { type: "descendre", appel: "valider" });
    __receive(p, { type: "controle", action: "pause" });
    expect(events).toEqual([
      { type: "zoom", vers: "remonter" }, { type: "zoom", vers: "carte" }, { type: "descendre", appel: "valider" }, { type: "controle", action: "pause" },
    ]);
  });

  it("validates the local voice control independently of learn events", () => {
    const p = __panels[0];
    __receive(p, { type: "controle", action: "voice", extra: true });
    __receive(p, { type: "controle", action: "voice", vers: "carte" });
    __receive(p, { type: "controle", action: "voice" });
    __receive(p, { type: "etape", cle: CLE, n: 2 });
    expect(events).toEqual([{ type: "controle", action: "voice" }, { type: "etape", cle: CLE, n: 2 }]);
  });

  it("ignores invalid webview messages silently", () => {
    const p = __panels[0];
    panel.setProject(PROJET);
    const bad: unknown[] = [
      null, 3, "x", [], {}, { type: 3 }, { type: "unknown" },
      { type: "zoom", vers: "ciel" }, { type: "zoom" }, { type: "zoom", vers: "carte", extra: 1 },
      { type: "descendre", appel: "a b; rm" }, { type: "descendre", appel: "x".repeat(200) },
      { type: "controle", action: "format" },
      { type: "etape", cle: CLE, n: 99 }, { type: "etape", cle: "..", n: 1 },
      { type: "fin", cle: CLE, choix: "tout" },
      { type: "question", cle: CLE, texte: 4 },
      { type: "choixProjet", projet: PROJET, choix: "direct" }, // not a message the webview may send
      { type: "tests", projet: PROJET, etape: "a", resultat: "ok" },
      { type: "enregistre", projet: PROJET, fichier: "a.ts" },
      { type: "feuilleModif", feuille: { objectif: 1 } },
    ];
    for (const m of bad) expect(() => __receive(p, m)).not.toThrow();
    expect(events).toEqual([]);
  });

  it("ignores a webview message with __proto__ and never pollutes", () => {
    const p = __panels[0];
    panel.setProject(PROJET);
    __receive(p, JSON.parse('{"__proto__":{"type":"fin"},"type":"zoom","vers":"carte"}'));
    __receive(p, JSON.parse('{"type":"proposition","etape":"a","choix":"lancer","__proto__":{"projet":"/x"}}'));
    __receive(p, JSON.parse('{"type":"proposition","etape":"__proto__","choix":"lancer"}'));
    expect(events).toEqual([]);
    expect(({} as { type?: string }).type).toBeUndefined();
  });

  it("drops a project event when the Sage has not told the project yet", () => {
    __receive(__panels[0], { type: "proposition", etape: "a", choix: "lancer" });
    expect(events).toEqual([]);
  });

  it("does not keep an unsafe or relative project", () => {
    panel.setProject("relative/path");
    __receive(__panels[0], { type: "proposition", etape: "a", choix: "lancer" });
    expect(events).toEqual([]);
  });

  it("relays voice controls to the webview", () => {
    const p = __panels[0];
    ready(p);
    panel.control("pause");
    expect(sent(p).filter((m) => m.kind === "control").map((m) => m.data)).toEqual([{ action: "pause" }]);
  });
});

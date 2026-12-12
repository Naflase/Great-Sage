import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { safeProject } from "../../../../app/core/beatRules.js";
import type { Language, MessageKey, Params } from "../../../../app/core/i18n.js";
import { LANGUAGE_NAMES } from "../../../../app/core/learnLanguages.js";
import { cleanAnimation, cleanRoadmap, explainable, validateEvent, validateOrder } from "../../../../app/core/learnProtocol.js";
import { ANIM_STEPS_MAX, TRAJET_MAX, type Animation, type Carte, type LearnEvent, type Proposal, type Roadmap, type Trajet, type Zoom } from "../../../../app/core/learnTypes.js";
import { cleanShort } from "../../../../app/core/untrusted.js";

/** What the panel reports to the extension: learn events, plus the panel's own interface messages (ruling C16). */
export type PanelEvent =
  | LearnEvent
  | { type: "zoom"; vers: Zoom | "remonter" }
  | { type: "descendre"; appel: string }
  | { type: "controle"; action: ControlAction }
  | { type: "action"; action: FailAction | "annuler" };
export type ControlAction = "pause" | "rejouer" | "ralentir" | "passer" | "voice";

/** Why there is no explanation: a closed list, each with its text `learn.fail.<reason>`. */
export const FAIL_REASONS = ["pause", "consentement", "confiance", "horsProjet", "langage", "sensible", "ignore", "genere", "tropGros", "vide", "appel",
  "injoignable", "delai", "occupe", "sagePause", "horsLigne", "refuse", "ecarte", "rejet", "annule", "erreur"] as const;
export type FailReason = (typeof FAIL_REASONS)[number];
/** The button offered with it, each with its text `learn.do.<action>`. */
export const FAIL_ACTIONS = ["autoriser", "reprendre", "approuver", "reessayer", "source", "apprendre", "revenir"] as const;
export type FailAction = (typeof FAIL_ACTIONS)[number];

/** The lines the animation points into: the extract the Sage explained, as the extension sent it. */
export interface PlayExtract {
  numeros: number[]; lignes: string[]; replieesAvant: number; replieesApres: number; fichier: string; symbole: string;
}
export interface ProposalInfo { n: number; total: number; debut: number; fin: number }
export interface MemorySummary { vues: string[]; aRevoir: string[]; pasVues: string[] }

/** The only learn events the webview may send (it never reports tests, saves or project choices). */
const FROM_WEBVIEW = new Set<string>(["proposition", "etape", "fin", "niveau", "montreCode", "question", "feuilleModif"]);
/** Events that name the project: the host adds it (the webview never sees the project path). */
const NEEDS_PROJECT = new Set<string>(["proposition", "feuilleModif"]);
const ZOOMS = ["carte", "trajet", "lignes", "remonter"];
const ACTIONS: readonly string[] = ["pause", "rejouer", "ralentir", "passer", "voice"];
const FUNCTION_NAME = /^[\p{L}\p{N}_$.]{1,80}$/u;
const NAME_MAX = 80;
const FILES_MAX = 8;
const LINKS_MAX = 24;

type Rec = Record<string, unknown>;
interface Outgoing { kind: string; data: Rec }

const isObject = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
/** An object whose own keys are exactly `keys`, all plain data properties (no getter, no `__proto__` key): its values, or null. */
function exact(v: unknown, keys: readonly string[]): Rec | null {
  if (!isObject(v)) return null;
  const proto: unknown = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return null;
  const own = Object.keys(v);
  if (own.length !== keys.length || !keys.every((k) => own.includes(k))) return null;
  const out: Rec = Object.create(null) as Rec;
  for (const k of own) {
    const d = Object.getOwnPropertyDescriptor(v, k);
    if (!d || !("value" in d)) return null;
    out[k] = d.value;
  }
  return out;
}
const field = (v: unknown, k: string): unknown => {
  const d = isObject(v) ? Object.getOwnPropertyDescriptor(v, k) : undefined;
  return d && "value" in d ? d.value : undefined;
};
const escapeAttr = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const lastSegment = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? "";

/** Messages the panel's own interface sends (zoom, go down into a call, voice-like controls): checked here, not by `validateEvent`. */
function localMessage(v: unknown): PanelEvent | null {
  const zoom = exact(v, ["type", "vers"]);
  if (zoom && zoom.type === "zoom" && typeof zoom.vers === "string" && ZOOMS.includes(zoom.vers)) return { type: "zoom", vers: zoom.vers as Zoom | "remonter" };
  const down = exact(v, ["type", "appel"]);
  if (down && down.type === "descendre" && typeof down.appel === "string" && FUNCTION_NAME.test(down.appel)) return { type: "descendre", appel: down.appel };
  const control = exact(v, ["type", "action"]);
  if (control && control.type === "controle" && typeof control.action === "string" && ACTIONS.includes(control.action)) {
    return { type: "controle", action: control.action as ControlAction };
  }
  const act = exact(v, ["type", "action"]);
  if (act && act.type === "action" && typeof act.action === "string" && ["annuler", ...FAIL_ACTIONS].includes(act.action)) {
    return { type: "action", action: act.action as FailAction | "annuler" };
  }
  return null;
}

/**
 * The learn panel, beside the editor. All data sent to the webview is validated or cleaned here first; everything the webview
 * sends back is validated again. Nothing about the code, the paths or the texts is ever logged.
 */
export class LearnPanel implements vscode.Disposable {
  private static current: LearnPanel | null = null;

  /** Opens the panel beside the editor, or shows the one already open. */
  static show(ctx: vscode.ExtensionContext, lang: Language): LearnPanel {
    const open = LearnPanel.current;
    if (open && !open.closed) {
      open.setLanguage(lang);
      open.panel.reveal(vscode.ViewColumn.Beside, true);
      return open;
    }
    return (LearnPanel.current = new LearnPanel(ctx, lang));
  }

  private readonly emitter = new vscode.EventEmitter<PanelEvent>();
  readonly onEvent: vscode.Event<PanelEvent> = this.emitter.event;
  private readonly closedEmitter = new vscode.EventEmitter<void>();
  /** The user closed the panel (or it was disposed). */
  readonly onClosed: vscode.Event<void> = this.closedEmitter.event;
  private readonly panel: vscode.WebviewPanel;
  private readonly listeners: vscode.Disposable[] = [];
  private closed = false;
  private ready = false;
  private screen: Outgoing | null = null;
  private code: Outgoing | null = null;
  private note: Outgoing | null = null;
  private cle: string | null = null;
  /** The source file offered instead of a generated one: kept here, the webview only says « yes ». */
  source: string | null = null;
  /** Absolute project path: given by the Sage, sent back to it with some events, never shown nor logged. */
  private projet: string | null = null;

  private constructor(ctx: vscode.ExtensionContext, private lang: Language) {
    const media = vscode.Uri.joinPath(ctx.extensionUri, "media");
    this.panel = vscode.window.createWebviewPanel("grandSage.learn", vscode.l10n.t("Great Sage"), vscode.ViewColumn.Beside, {
      enableScripts: true, retainContextWhenHidden: false, localResourceRoots: [media],
    });
    const web = this.panel.webview;
    web.html = this.html(media);
    this.listeners.push(
      web.onDidReceiveMessage((m: unknown) => this.receive(m)),
      this.panel.onDidDispose(() => {
        this.closed = true;
        if (LearnPanel.current === this) LearnPanel.current = null;
        this.listeners.forEach((l) => l.dispose());
        this.emitter.dispose();
        this.closedEmitter.fire();
        this.closedEmitter.dispose();
      }),
    );
  }

  private html(media: vscode.Uri): string {
    const web = this.panel.webview;
    const nonce = randomBytes(18).toString("base64url");
    const csp = escapeAttr(web.cspSource);
    const css = escapeAttr(web.asWebviewUri(vscode.Uri.joinPath(media, "learn.css")).toString());
    const js = escapeAttr(web.asWebviewUri(vscode.Uri.joinPath(media, "learn.js")).toString());
    const policy = `default-src 'none'; style-src ${csp}; script-src 'nonce-${nonce}'; img-src ${csp} data:;`;
    return `<!doctype html>
<html lang="${this.lang}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${css}">
<title>${escapeAttr(vscode.l10n.t("Great Sage"))}</title>
</head>
<body>
<div id="root"></div>
<script nonce="${nonce}" src="${js}"></script>
</body>
</html>`;
  }

  // ------------------------------------------------------------------ sending
  setLanguage(lang: Language): void {
    if (lang === "fr" || lang === "en") this.lang = lang;
  }

  /** The Sage's project (absolute path, as in the `annonce` order). Anything unsafe is dropped. */
  setProject(abs: string): void {
    this.projet = typeof abs === "string" && safeProject(abs) ? abs : null;
  }

  private deliver(m: Outgoing): void {
    if (this.closed || !this.ready) return;
    void Promise.resolve(this.panel.webview.postMessage({ kind: m.kind, lang: this.lang, data: m.data })).then(undefined, () => undefined);
  }

  private setScreen(kind: string, data: Rec): void {
    this.screen = { kind, data: { ...data, projet: this.projet ? cleanShort(lastSegment(this.projet), NAME_MAX) ?? "" : "" } };
    this.code = null;
    this.note = null;
    this.deliver(this.screen);
  }

  /** « The Sage is analysing… », with the name of the file or function only. */
  showWait(name: string): void {
    this.setScreen("wait", { nom: cleanShort(lastSegment(String(name ?? "")), NAME_MAX) ?? "" });
  }

  /** No explanation: the reason (closed list), the next action, and « back to the explanation » when there was one. */
  showFail(raison: FailReason, o: { source?: string; action?: FailAction; retour?: boolean } = {}): void {
    if (!FAIL_REASONS.includes(raison)) return;
    this.source = explainable(o.source) ? o.source : null;
    const actions = [...(o.action && (o.action !== "source" || this.source) ? [o.action] : []), ...(o.retour ? ["revenir"] : [])];
    this.setScreen("fail", { raison, actions, langages: LANGUAGE_NAMES, source: this.source ? cleanShort(lastSegment(this.source), NAME_MAX) ?? "" : "" });
  }

  /** `retour`: reached by going down into a call, so « remonter » is offered. */
  play(a: Animation, extrait: PlayExtract, niveau: 1 | 2 | 3, retour = false): void {
    const cle = field(a, "cle"), empreinte = field(a, "empreinte");
    const numeros = Array.isArray(extrait?.numeros) ? extrait.numeros : [];
    const steps = field(a, "etapes");
    if (!Array.isArray(steps) || steps.length > ANIM_STEPS_MAX) return;
    if (numeros.some((n, i) => !Number.isSafeInteger(n) || n < 1 || n > 10_000_000 || (i > 0 && n <= numeros[i - 1]))) return;
    if (typeof cle !== "string" || typeof empreinte !== "string" || ![1, 2, 3].includes(niveau)) return;
    // The lines go through the same cleaning as « show code » (invisible characters, secrets masked again).
    const lines = validateOrder({ type: "code", cle, lignes: Array.isArray(extrait?.lignes) ? extrait.lignes : [] });
    if (lines?.type !== "code" || numeros.length !== lines.lignes.length) return;
    const animation = cleanAnimation(a, { cle, empreinte, lignes: lines.lignes.length });
    if (!animation) return;
    const count = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0);
    this.cle = animation.cle;
    this.setScreen("play", {
      animation, niveau, back: retour === true,
      extrait: {
        numeros: [...numeros], lignes: lines.lignes,
        replieesAvant: count(extrait.replieesAvant), replieesApres: count(extrait.replieesApres),
        fichier: cleanShort(lastSegment(String(extrait.fichier ?? "")), NAME_MAX) ?? "", symbole: cleanShort(extrait.symbole, NAME_MAX) ?? "",
      },
    });
  }

  showRoadmap(r: Roadmap): void {
    const roadmap = cleanRoadmap(r, 1);
    if (roadmap) this.setScreen("roadmap", { roadmap });
  }

  showProposal(p: Proposal, info?: ProposalInfo): void {
    const order = validateOrder({ type: "proposer", proposition: p });
    if (order?.type !== "proposer") return;
    const ok = (v: unknown) => (Number.isSafeInteger(v) && (v as number) > 0 && (v as number) < 10_000_000 ? (v as number) : undefined);
    const clean = info ? { n: ok(info.n), total: ok(info.total), debut: ok(info.debut), fin: ok(info.fin) } : {};
    this.setScreen("proposal", { proposal: order.proposition, info: clean });
  }

  showMemory(s: MemorySummary): void {
    const order = validateOrder({ type: "montrerMemoire", resume: s });
    if (order?.type !== "montrerMemoire") return;
    this.setScreen("memory", { resume: order.resume, projet: this.projet ? cleanShort(lastSegment(this.projet), NAME_MAX) ?? "" : "" });
  }

  showCarte(c: Carte): void {
    const files = (Array.isArray(c?.fichiers) ? c.fichiers : []).slice(0, FILES_MAX);
    if (!files.length || !files.every(explainable)) return;
    const liens = (Array.isArray(c.liens) ? c.liens : []).slice(0, LINKS_MAX).filter(
      (l) => Array.isArray(l) && l.length === 2 && l.every((i) => Number.isSafeInteger(i) && i >= 0 && i < files.length),
    );
    this.setScreen("carte", { carte: { fichiers: files, liens } });
  }

  showTrajet(t: Trajet): void {
    const action = cleanShort(t?.action, 120);
    const fonctions = (Array.isArray(t?.fonctions) ? t.fonctions : []).slice(0, TRAJET_MAX)
      .filter((f) => typeof f?.nom === "string" && FUNCTION_NAME.test(f.nom) && explainable(f.fichier))
      .map((f) => ({ nom: f.nom, fichier: f.fichier }));
    if (!action || !fonctions.length) return;
    this.setScreen("trajet", { trajet: { action, fonctions } });
  }

  /** « Show the code »: the lines go below the animation. */
  showCode(lines: string[]): void {
    if (!this.cle) return;
    const order = validateOrder({ type: "code", cle: this.cle, lignes: lines });
    if (order?.type !== "code") return;
    this.code = { kind: "code", data: { lignes: order.lignes } };
    this.deliver(this.code);
  }

  showMessage(key: MessageKey, params?: Params): void {
    if (typeof key !== "string" || !key.startsWith("learn.")) return;
    const clean: Params = {};
    for (const [k, v] of Object.entries(params ?? {})) {
      if (!/^\w{1,20}$/.test(k)) continue;
      if (typeof v === "string") clean[k] = cleanShort(v, 600) ?? "";
      else if (Number.isFinite(v)) clean[k] = v;
    }
    this.note = { kind: "message", data: { key, params: clean } };
    this.deliver(this.note);
  }

  /** A voice command relayed to the animation (pause, replay, slow, skip). */
  control(action: ControlAction): void {
    if (ACTIONS.includes(action)) this.deliver({ kind: "control", data: { action } });
  }

  // ------------------------------------------------------------------ receiving
  private receive(raw: unknown): void {
    try {
      if (exact(raw, ["type"])?.type === "ready") {
        // A webview (re)loaded: send it what it must show again.
        this.ready = true;
        for (const m of [this.screen, this.code, this.note]) if (m) this.deliver(m);
        return;
      }
      const local = localMessage(raw);
      if (local) { this.emitter.fire(local); return; }
      const type = field(raw, "type");
      if (typeof type !== "string" || !FROM_WEBVIEW.has(type) || !isObject(raw)) return;
      const candidate = NEEDS_PROJECT.has(type) ? (this.projet ? { ...raw, projet: this.projet } : null) : raw;
      const event = candidate && validateEvent(candidate);
      if (event) this.emitter.fire(event);
    } catch {
      // An invalid message is ignored silently.
    }
  }

  dispose(): void {
    if (!this.closed) this.panel.dispose();
  }
}

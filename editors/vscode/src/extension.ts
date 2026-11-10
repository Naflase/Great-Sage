import * as vscode from "vscode";
import { basename, dirname } from "node:path";
import { editorName, makeBeat } from "./beat.js";
import { BeatClient, defaultClientDeps } from "./client.js";
import { Consent } from "./consent.js";
import { DEP_FILES, mergeDeps, parseDeps } from "./deps.js";
import { defaultExec, Git } from "./git.js";
import { statusOf } from "./status.js";
import { Throttle } from "./throttle.js";
import { randomBytes } from "node:crypto";
import { setLanguage, t } from "../../../app/core/i18n.js";
import type { Animation, Extract as CodeExtract, LearnEvent, Order, Roadmap } from "../../../app/core/learnTypes.js";
import { LearnClient } from "./learn/client.js";
import { entryFiles, readRoadmapFiles, type ExtractResult } from "./learn/extract.js";
import { ExplainLens, explainAt } from "./learn/lens.js";
import { LineLight } from "./learn/highlight.js";
import { LearnPanel } from "./learn/panel.js";
import { outgoing, relativeTo, symbolNamed } from "./learn/symbols.js";
import { checkStep, SaveWatcher, vscodeTests, type TestRunner } from "./learn/verify.js";

/** What the editor's side of the learn mode uses of the learn client (tests give a fake). */
export type LearnLink = Pick<LearnClient, "loop" | "explain" | "roadmap" | "verify" | "event" | "context">;

export interface StartDeps {
  git: Pick<Git, "ignored" | "branch">;
  client: BeatClient;
  now(): number;
  appName: string;
  /** The learn mode (plan 18): a client built with the extension's pause, and the project's test task. Absent: no learn mode. */
  learn?: { client(paused: () => boolean): LearnLink; tests: TestRunner };
}

const FLUSH_MS = 30_000;
const FLUSH_AT = 10;
const PROJECT_MS = 10_000;
const DEPS_MS = 10 * 60_000;
const MAX_DEP_BYTES = 1_048_576;
const ask = (): string => vscode.l10n.t("Allow Great Sage to observe this project?");

/** Only these fields of a document are ever read: never getText(), never a change's content. */
interface Doc { uri: vscode.Uri; languageId: string }

/**
 * Wires the editor events to heartbeats. What leaves the editor: a heartbeat's 7 fields (consented project, not paused,
 * not git-ignored, not a protected file) and, only when the per-project option is on, dependency names.
 * The open workspace folder is sent independently of project consent, unless globally paused.
 */
export function start(context: vscode.ExtensionContext, d: StartDeps): { flush(): Promise<void>; stop(): void } {
  const consent = new Consent(context.globalState);
  const throttle = new Throttle();
  const editor = editorName(d.appName);
  const asked = new Set<string>();
  const depsSentAt = new Map<string, number>();
  const depsSending = new Set<string>();
  const projectsSentAt = new Map<string | null, number>();
  let reachable = true;

  const folderOf = (uri: vscode.Uri): string | undefined =>
    uri.scheme === "file" ? vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath : undefined;
  const activeFolder = (): string | undefined => {
    const doc = vscode.window.activeTextEditor?.document;
    return doc ? folderOf(doc.uri) : undefined;
  };

  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  context.subscriptions.push(item);
  const updateStatus = (): void => {
    const paused = consent.paused();
    const folder = activeFolder();
    const choice = folder ? consent.choice(folder) : undefined;
    const s = statusOf({ paused, choice, reachable });
    item.text = s.text;
    item.tooltip = s.tooltip;
    item.command = !paused && folder && choice !== "oui" ? "grandSage.consent" : "grandSage.togglePause";
    item.show();
  };

  const flush = async (): Promise<void> => {
    if (consent.paused()) return;
    // Paused between batches stops the flush; a beat of a project no longer « oui » is removed unsent.
    reachable = await d.client.flush({ stop: () => consent.paused(), keep: (b) => consent.choice(b.project) === "oui" });
    updateStatus();
  };

  /** For the background flushes (timer, full queue): a failure never rejects into the extension host. */
  const flushQuietly = async (): Promise<void> => {
    try {
      await flush();
    } catch {
      // the beats stay queued for the next flush
    }
  };

  const sendProject = async (): Promise<void> => {
    if (consent.paused()) return;
    const project = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
    const now = d.now();
    const last = projectsSentAt.get(project);
    if (last !== undefined && now - last < PROJECT_MS) return;
    // Reserve before awaiting the client: overlapping focus events still cost one send.
    projectsSentAt.set(project, now);
    try {
      await d.client.sendProject({ project, editor: d.appName });
    } catch {
      // the next event after the throttle window can retry
    }
  };

  const sendable = (folder: string): boolean => !consent.paused() && consent.choice(folder) === "oui" && consent.deps(folder);

  const sendDeps = async (folder: string, force: boolean): Promise<void> => {
    const last = depsSentAt.get(folder);
    if (!force && last !== undefined && d.now() - last < DEPS_MS) return;
    if (!sendable(folder) || depsSending.has(folder)) return;
    depsSending.add(folder);
    try {
      await readAndSendDeps(folder);
    } finally {
      depsSending.delete(folder);
    }
  };

  const readAndSendDeps = async (folder: string): Promise<void> => {
    const base = vscode.Uri.file(folder);
    const lists: string[][] = [];
    for (const name of DEP_FILES) {
      try {
        const uri = vscode.Uri.joinPath(base, name);
        // Checked before reading: never a link, never more than parseDeps' 1 MiB.
        const st = await vscode.workspace.fs.stat(uri);
        if ((st.type & vscode.FileType.SymbolicLink) !== 0 || st.size > MAX_DEP_BYTES) continue;
        const bytes = await vscode.workspace.fs.readFile(uri);
        lists.push(parseDeps(name, new TextDecoder().decode(bytes)));
      } catch {
        // absent or unreadable: no names from this file
      }
    }
    if (!sendable(folder)) return;
    // Remembered only once the Sage accepted it: a send suppressed by a pause or failed is retried at the next save.
    if (await d.client.sendDeps(folder, true, mergeDeps(lists))) depsSentAt.set(folder, d.now());
  };

  /** Asks once per session per folder; remembered only when the user answers. */
  const allowed = async (folder: string): Promise<boolean> => {
    const choice = consent.choice(folder);
    if (choice !== undefined) return choice === "oui";
    if (asked.has(folder)) return false;
    asked.add(folder);
    const yes = vscode.l10n.t("Yes"), no = vscode.l10n.t("No");
    const answer = await vscode.window.showInformationMessage(ask(), yes, no);
    if (answer === yes || answer === no) await consent.set(folder, answer === yes ? "oui" : "non");
    if (answer === no) d.client.drop(folder);
    updateStatus();
    return answer === yes;
  };

  const observe = async (doc: Doc, isWrite: boolean): Promise<void> => {
    if (consent.paused() || doc.uri.scheme !== "file") return;
    const folder = folderOf(doc.uri);
    const info = { scheme: doc.uri.scheme, fsPath: doc.uri.fsPath, languageId: doc.languageId };
    // Checked before any question or git call: a protected file or an unsafe folder never goes further.
    const draft = makeBeat(info, folder, { now: d.now(), isWrite, branch: null, editor });
    if (!folder || !draft) return;
    if (!(await allowed(folder))) return;
    const name = basename(doc.uri.fsPath);
    if (isWrite && dirname(doc.uri.fsPath) === folder && (DEP_FILES as readonly string[]).includes(name) && consent.deps(folder)) {
      await sendDeps(folder, false);
    }
    // An untrusted workspace never runs git (its config could run commands): its files count as ignored.
    if (!vscode.workspace.isTrusted || await d.git.ignored(folder, draft.file)) return;
    if (!throttle.shouldSend(`${folder}\n${draft.file}`, isWrite, d.now())) return;
    const branch = await d.git.branch(folder);
    // Re-checked after the awaits: a pause or a refusal given meanwhile wins.
    if (consent.paused() || consent.choice(folder) !== "oui") return;
    const beat = makeBeat(info, folder, { now: d.now(), isWrite, branch, editor });
    if (!beat) return;
    d.client.push(beat);
    if (d.client.size >= FLUSH_AT) void flushQuietly();
  };

  /** Never rejects into the extension host: a failure (globalState.update, git, the client) only loses that beat. */
  const watch = async (doc: Doc, isWrite: boolean): Promise<void> => {
    try {
      await observe(doc, isWrite);
    } catch {
      // the beat is lost, nothing else
    }
  };

  context.subscriptions.push(
    vscode.window.onDidChangeWindowState((state) => { if (state.focused) return sendProject(); }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => sendProject()),
    vscode.workspace.onDidOpenTextDocument((doc) => watch(doc, false)),
    // Only e.document is read: never e.contentChanges.
    vscode.workspace.onDidChangeTextDocument((e) => watch(e.document, false)),
    vscode.workspace.onDidSaveTextDocument((doc) => watch(doc, true)),
    vscode.window.onDidChangeActiveTextEditor(async (e) => {
      try {
        updateStatus();
      } catch {
        // the status bar is cosmetic
      }
      if (e) await watch(e.document, false);
    }),
    vscode.commands.registerCommand("grandSage.togglePause", async () => {
      await consent.setPaused(!consent.paused());
      if (consent.paused()) learn?.stop();
      else learn?.start();
      updateStatus();
    }),
    vscode.commands.registerCommand("grandSage.consent", async () => {
      const folder = activeFolder();
      if (!folder) {
        void vscode.window.showInformationMessage(vscode.l10n.t("Open a file from a project to choose."));
        return;
      }
      const yes = vscode.l10n.t("Yes"), no = vscode.l10n.t("No");
      const answer = await vscode.window.showInformationMessage(ask(), yes, no);
      if (answer === yes) await consent.set(folder, "oui");
      if (answer === no) {
        await consent.set(folder, "non");
        // Withdrawn consent: beats queued while « oui » never leave.
        d.client.drop(folder);
        if (consent.deps(folder)) {
          await consent.setDeps(folder, false);
          await d.client.sendDeps(folder, false, []);
        }
      }
      updateStatus();
    }),
    vscode.commands.registerCommand("grandSage.dependencies", async () => {
      const folder = activeFolder();
      if (!folder || consent.choice(folder) !== "oui") {
        void vscode.window.showInformationMessage(vscode.l10n.t("First allow Great Sage to observe this project."));
        return;
      }
      if (consent.deps(folder)) {
        await consent.setDeps(folder, false);
        await d.client.sendDeps(folder, false, []);
        void vscode.window.showInformationMessage(vscode.l10n.t("Great Sage no longer reads this project's dependencies."));
      } else {
        await consent.setDeps(folder, true);
        await sendDeps(folder, true);
        void vscode.window.showInformationMessage(vscode.l10n.t("Great Sage reads the names of this project's dependencies (never the versions or the contents)."));
      }
    }),
  );

  const learn = d.learn ? startLearn(context, consent, d.learn, d.git) : null;
  const timer = setInterval(() => void flushQuietly(), FLUSH_MS);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
  updateStatus();
  void sendProject();
  if (!consent.paused()) learn?.start();
  return { flush, stop: () => learn?.stop() };
}

/**
 * The editor's side of the learn mode: the long wait for the Sage's orders, the panel, the « Explain » link, step checks.
 * Only a consented project is ever named to the Sage; nothing runs while the extension is paused. Nothing is logged.
 */
function startLearn(context: vscode.ExtensionContext, consent: Consent, deps: NonNullable<StartDeps["learn"]>,
  git: StartDeps["git"]): { start(): void; stop(): void } {
  const client = deps.client(() => consent.paused());
  let loop: AbortController | null = null;
  let panel: LearnPanel | null = null;
  /** Roadmap steps last shown by the Sage (their files are watched on save, their symbols explained on « lancer »). */
  let steps: Roadmap["etapes"] = [];
  const extracts = new Map<string, CodeExtract>();
  /** The animation shown, the ones left by going down into calls (« remonter »), and the editor light on its lines. */
  let playing: { a: Animation; e: CodeExtract } | null = null;
  const upstack: { a: Animation; e: CodeExtract }[] = [];
  let light: LineLight | null = null;
  const unlight = (): void => { light?.dispose(); light = null; };
  let mode = client.context?.mode ?? null;

  const root = (): vscode.Uri | null => {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
    return folder && folder.scheme === "file" && !consent.paused() && consent.choice(folder.fsPath) === "oui" ? folder : null;
  };
  const projet = (): string | null => root()?.fsPath ?? null;
  const lens = new ExplainLens(() => client.context?.mode === "apprendre" && root() !== null);
  const send = (e: LearnEvent): void => { if (!consent.paused()) void client.event(e).catch(() => undefined); };
  /** Same rule as the heartbeats: an untrusted workspace never runs git, so its files count as ignored (a failure too). */
  const ignored = async (folder: string, rel: string): Promise<boolean> => {
    try { return !vscode.workspace.isTrusted || await git.ignored(folder, rel); } catch { return true; }
  };
  /** A git-ignored file is never explained nor checked. */
  const extractChecked = async (doc: vscode.TextDocument, line: number, base: vscode.Uri): Promise<ExtractResult> => {
    const r = await explainAt(doc, line, base);
    return r.ok && await ignored(base.fsPath, r.extrait.fichier) ? { ok: false, raison: "sensible" } : r;
  };

  const showPanel = (): LearnPanel => {
    const lang = client.context?.langue ?? "fr";
    setLanguage(lang);
    const shown = LearnPanel.show(context, lang);
    if (shown !== panel) {
      panel = shown;
      shown.onClosed(() => unlight());
      shown.onEvent((e) => {
        if (e.type === "descendre") { void goDown(e.appel).catch(() => undefined); return; }
        if (e.type === "zoom") { if (e.vers === "remonter") goUp(); return; } // the map and path zooms are not built yet
        if (e.type === "controle") return; // the panel handles them itself
        if (e.type === "etape" && playing?.a.cle === e.cle) {
          const s = playing.a.etapes[e.n - 1];
          if (s) light?.step(playing.e.numeros, s.ligne);
        }
        if (e.type === "fin" && e.choix !== "rejouer") unlight();
        send(e);
        if (e.type === "proposition" && e.choix === "lancer") void launch(e.etape).catch(() => undefined); // the editor starts it
      });
    }
    const dir = projet();
    if (dir) shown.setProject(dir);
    return shown;
  };

  /** The proposed lines lit in an editor showing the explained file (§5.4), then the current line as the animation goes. */
  const lightUp = (e: CodeExtract): void => {
    unlight();
    const base = root();
    if (!base || !e.numeros.length) return;
    const fsPath = vscode.Uri.joinPath(base, ...e.fichier.split("/")).fsPath;
    const editor = [vscode.window.activeTextEditor, ...(vscode.window.visibleTextEditors ?? [])].find((ed) => ed?.document.uri.fsPath === fsPath);
    if (!editor) return;
    light = new LineLight(editor);
    light.follow(e.cle, e.empreinte);
    light.range({ start: e.numeros[0] - 1, end: e.numeros[e.numeros.length - 1] - 1 });
  };

  const play = (a: Animation, e: CodeExtract, niveau: 1 | 2 | 3): void => {
    extracts.set(e.cle, e);
    while (extracts.size > 20) extracts.delete(extracts.keys().next().value as string);
    playing = { a, e };
    showPanel().play(a, e, niveau, upstack.length > 0);
    lightUp(e);
  };

  /** « Remonter »: the animation left by going down into a call comes back (no new call to the Sage). */
  const goUp = (): void => {
    const prev = upstack.pop();
    if (prev) play(prev.a, prev.e, 1);
  };

  const extractIn = async (fichier: string, symbole: string | null): Promise<ExtractResult> => {
    const base = root();
    if (!base) return { ok: false, raison: "horsProjet" };
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(base, ...fichier.split("/")));
    const found = symbole ? await symbolNamed(doc, symbole) : null;
    return extractChecked(doc, found?.range.start ?? 0, base);
  };

  const explain = async (r: ExtractResult): Promise<void> => {
    if (!r.ok) {
      if (r.raison === "genere" && r.source) void vscode.window.showInformationMessage(t("learn.generated", { source: r.source }));
      return;
    }
    const res = await client.explain({ extrait: r.extrait, niveau: 1, zoom: "lignes" });
    if (!res?.animation) return;
    upstack.length = 0; // a new explanation starts a new path
    play(res.animation, r.extrait, 1);
  };

  /** 🔍 on a call: the called function (found by the editor's call hierarchy, inside the project) is explained in turn. */
  const goDown = async (appel: string): Promise<void> => {
    const cur = playing, base = root();
    if (!cur || !base || !cur.e.symbole) return;
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(base, ...cur.e.fichier.split("/")));
    const from = await symbolNamed(doc, cur.e.symbole);
    const target = from ? (await outgoing(doc, from)).find((c) => c.nom === appel) : undefined;
    if (!target) return;
    const r = await extractIn(target.fichier, target.nom);
    if (!r.ok) return explain(r);
    const res = await client.explain({ extrait: r.extrait, niveau: 1, zoom: "lignes" });
    if (!res?.animation || playing !== cur) return;
    upstack.push(cur);
    while (upstack.length > 10) upstack.shift();
    play(res.animation, r.extrait, 1);
  };

  const explainDoc = async (doc: vscode.TextDocument | undefined, line: number): Promise<void> => {
    const base = root();
    if (!doc || !base || vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.fsPath !== base.fsPath) return;
    await explain(await extractChecked(doc, line, base));
  };

  const launch = async (etape: string): Promise<void> => {
    const step = steps.find((s) => s.id === etape);
    if (step?.fichiers[0]) await explain(await extractIn(step.fichiers[0], step.symbole));
  };

  const saves = new SaveWatcher(() => steps.filter((s) => s.etat !== "faite").flatMap((s) => s.fichiers), (fichier) => {
    const dir = projet();
    if (dir) send({ type: "enregistre", projet: dir, fichier });
  });

  const onOrder = async (o: Order): Promise<void> => {
    if (consent.paused()) return;
    const dir = projet();
    if (client.context?.mode !== mode) { mode = client.context?.mode ?? null; lens.refresh(); }
    if (!dir) return;
    switch (o.type) {
      case "annonce": {
        const choices = { [t("learn.announce.ok")]: "apprendre", [t("learn.announce.direct")]: "direct",
          [t("learn.announce.notThis")]: "non", [t("learn.announce.later")]: "plusTard" } as const;
        const answer = await vscode.window.showInformationMessage(t("learn.announce", { projet: dir.split(/[\\/]/).pop() ?? "" }), ...Object.keys(choices));
        const choix = answer === undefined ? undefined : choices[answer];
        if (choix) send({ type: "choixProjet", projet: dir, choix });
        return;
      }
      case "objectif": {
        const texte = (await vscode.window.showInputBox({ prompt: t("learn.goal.ask") }))?.trim();
        if (texte) send({ type: "objectif", projet: dir, texte: texte.slice(0, 200) });
        return;
      }
      case "proposer":
        steps = [...steps.filter((s) => s.id !== o.proposition.etape.id), o.proposition.etape];
        showPanel().showProposal(o.proposition);
        return;
      case "montrerFeuille":
        steps = o.feuille.etapes;
        showPanel().showRoadmap(o.feuille);
        return;
      case "montrerMemoire": showPanel().showMemory(o.resume); return;
      case "code": panel?.showCode(o.lignes); return;
      case "controle": // « zoom » by voice: only « remonter » exists for now (map and path not built yet)
        if (o.action !== "zoom") panel?.control(o.action);
        else if (o.vers === "remonter") goUp();
        return;
      case "arreter":
        saves.cancel();
        unlight();
        upstack.length = 0;
        panel?.dispose();
        panel = null;
        lens.refresh();
        return;
      case "expliquerCurseur": {
        const ed = vscode.window.activeTextEditor;
        await explainDoc(ed?.document, ed?.selection.active.line ?? 0);
        return;
      }
      case "lancer": return launch(o.etape);
      case "jouer": {
        const e = extracts.get(o.animation.cle);
        if (e && e.empreinte === o.animation.empreinte) play(o.animation, e, o.niveau);
        return;
      }
      case "entrees": { // T19: names only; the Sage asks before any of them is read
        const base = root();
        const fichiers: string[] = [];
        for (const n of base ? await entryFiles(base) : []) if (base && !(await ignored(base.fsPath, n))) fichiers.push(n);
        if (base && projet() === dir) send({ type: "entrees", projet: dir, fichiers });
        return;
      }
      case "feuille": {
        const base = root();
        const feuille = base ? await client.roadmap(dir, await readRoadmapFiles(base, o.fichiers, (rel) => ignored(base.fsPath, rel))) : null;
        if (feuille) { steps = feuille.etapes; showPanel().showRoadmap(feuille); }
        return;
      }
      case "verifier": {
        const n = Math.max(1, steps.findIndex((s) => s.id === o.etape) + 1);
        await checkStep(dir, o, {
          paused: () => consent.paused() || projet() !== dir,
          extract: async (fichier, symbole) => { const r = await extractIn(fichier, symbole); return r.ok ? r.extrait : null; },
          verify: (etape, extrait) => client.verify({ projet: dir, etape, extrait }),
          event: (e) => client.event(e),
          // a modal, every time: « Lancer les tests · Pas maintenant » (closing it is a no)
          ask: async (q) => (await vscode.window.showInformationMessage(q, { modal: true }, t("learn.tests.run"), t("learn.tests.no"))) === t("learn.tests.run"),
          question: t("learn.tests.ask", { n }),
          runner: deps.tests,
          notYet: (raison) => {
            void Promise.resolve(vscode.window.showInformationMessage(t("learn.step.notYet", { raison }), t("learn.step.explain"), t("learn.propose.later")))
              .then(async (a) => { if (a === t("learn.step.explain")) await explain(await extractIn(o.fichier, o.symbole)); }, () => undefined);
          },
        });
        return;
      }
    }
  };

  const stop = (): void => {
    loop?.abort();
    loop = null;
    saves.cancel();
  };
  context.subscriptions.push(
    lens, saves, { dispose: stop }, { dispose: () => panel?.dispose() }, { dispose: unlight },
    vscode.languages.registerCodeLensProvider({ scheme: "file" }, lens),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      const base = root();
      const rel = base && doc.uri.scheme === "file" ? relativeTo(base.fsPath, doc.uri.fsPath) : null;
      if (rel) saves.saved(rel);
    }),
    vscode.commands.registerCommand("grandSage.explain", async () => {
      const ed = vscode.window.activeTextEditor;
      try { await explainDoc(ed?.document, ed?.selection.active.line ?? 0); } catch { /* nothing shown */ }
    }),
    vscode.commands.registerCommand("grandSage.explainAt", async (uri: unknown, line: unknown) => {
      if (!uri || typeof line !== "number" || !Number.isSafeInteger(line) || line < 0) return;
      try { await explainDoc(await vscode.workspace.openTextDocument(uri as vscode.Uri), line); } catch { /* nothing shown */ }
    }),
  );
  return {
    start: () => {
      if (loop || consent.paused()) return;
      const ac = new AbortController();
      loop = ac;
      void client.loop(projet, (o) => { void onOrder(o).catch(() => undefined); }, ac.signal).catch(() => undefined);
    },
    stop,
  };
}

let current: { flush(): Promise<void>; stop(): void } | undefined;

export function activate(context: vscode.ExtensionContext): void {
  current = start(context, {
    git: new Git(defaultExec, Date.now),
    client: new BeatClient(defaultClientDeps),
    now: Date.now,
    appName: vscode.env.appName,
    learn: {
      client: (paused) => new LearnClient(defaultClientDeps, randomBytes(16).toString("hex"), { paused }),
      tests: vscodeTests,
    },
  });
}

export async function deactivate(): Promise<void> {
  current?.stop();
  await current?.flush();
}

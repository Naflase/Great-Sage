import * as vscode from "vscode";
import type { Choice } from "./consent.js";

// English is the source text; l10n/bundle.l10n.fr.json holds the French. Functions, so the bundle is read when shown.
export const STATUS_READY = (): string => vscode.l10n.t("◇ Great Sage · ready to explain");
export const STATUS_PAUSE = (): string => vscode.l10n.t("◇ Great Sage · paused");
export const STATUS_ASK = (): string => vscode.l10n.t("◇ Great Sage · needs your OK");
export const STATUS_REFUSED = (): string => vscode.l10n.t("◇ Great Sage · project refused");
export const STATUS_OFF = (): string => vscode.l10n.t("◇ Great Sage · not running");
export const STATUS_IDLE = (): string => vscode.l10n.t("◇ Great Sage");
export const STATUS_BUSY = (): string => `$(loading~spin) ${vscode.l10n.t("Great Sage is analysing…")}`;

/** What the status bar says. A click always opens the menu: nothing is switched by accident. */
export function statusOf(s: { paused: boolean; choice: Choice | undefined; reachable: boolean; busy?: boolean; folder?: boolean }): {
  text: string; tooltip: string;
} {
  if (s.paused) return { text: STATUS_PAUSE(), tooltip: vscode.l10n.t("Nothing is observed nor explained. Click to resume.") };
  if (s.folder === false) return { text: STATUS_IDLE(), tooltip: vscode.l10n.t("Open a project folder: Great Sage can then explain its code.") };
  if (s.choice === "non") return { text: STATUS_REFUSED(), tooltip: vscode.l10n.t("You refused this project: nothing is observed nor explained. Click to allow it.") };
  if (s.choice === undefined) return { text: STATUS_ASK(), tooltip: vscode.l10n.t("This project is not allowed yet. Click to allow it and get explanations.") };
  if (s.busy) return { text: STATUS_BUSY(), tooltip: vscode.l10n.t("The explanation opens beside your code. Click for the menu.") };
  if (!s.reachable) return { text: STATUS_OFF(), tooltip: vscode.l10n.t("Great Sage does not answer: open the Great Sage app. Click for the menu.") };
  return { text: STATUS_READY(), tooltip: vscode.l10n.t("Great Sage observes this project and can explain the code at the cursor. Click: explain, allow or refuse, pause.") };
}

export type MenuChoice = "expliquer" | "feuille" | "memoire" | "autoriser" | "refuser" | "pause" | "reprendre";

/** The lines of the status bar's menu: only what works right now. */
export function menuItems(s: { paused: boolean; folder: boolean; choice: Choice | undefined; editor: boolean; roadmap: boolean; memory: boolean }): { id: MenuChoice; label: string; detail?: string }[] {
  const allowed = s.folder && s.choice === "oui";
  return [
    ...(s.paused ? [{ id: "reprendre" as const, label: `$(debug-start) ${vscode.l10n.t("Resume")}`, detail: vscode.l10n.t("Great Sage observes the allowed projects and explains again.") }] : []),
    ...(!s.paused && s.editor ? [{ id: "expliquer" as const, label: `$(play) ${vscode.l10n.t("Explain this code")}`, detail: vscode.l10n.t("The block at the cursor, step by step, beside your code.") }] : []),
    ...(!s.paused && allowed && s.roadmap ? [{ id: "feuille" as const, label: `$(list-ordered) ${vscode.l10n.t("My roadmap")}` }] : []),
    ...(!s.paused && allowed && s.memory ? [{ id: "memoire" as const, label: `$(mortar-board) ${vscode.l10n.t("What I know")}` }] : []),
    ...(s.folder && s.choice !== "oui" ? [{ id: "autoriser" as const, label: `$(check) ${vscode.l10n.t("Allow this project")}`, detail: vscode.l10n.t("Great Sage may observe it, and explain the code you ask about.") }] : []),
    ...(s.folder && s.choice !== "non" ? [{ id: "refuser" as const, label: `$(circle-slash) ${vscode.l10n.t("Refuse this project")}`, detail: vscode.l10n.t("Nothing from this project is sent any more.") }] : []),
    ...(!s.paused ? [{ id: "pause" as const, label: `$(debug-pause) ${vscode.l10n.t("Pause everything")}`, detail: vscode.l10n.t("No observation and no explanation, in every project.") }] : []),
  ];
}

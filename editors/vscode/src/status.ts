import * as vscode from "vscode";
import type { Choice } from "./consent.js";

// English is the source text; l10n/bundle.l10n.fr.json holds the French. Functions, so the bundle is read when shown.
export const STATUS_OBSERVE = (): string => vscode.l10n.t("◇ Great Sage · observing");
export const STATUS_PAUSE = (): string => vscode.l10n.t("◇ Great Sage · paused");
export const STATUS_ASK = (): string => vscode.l10n.t("◇ Great Sage · needs your OK");

export function statusOf(s: { paused: boolean; choice: Choice | undefined; reachable: boolean }): {
  text: string; tooltip: string;
} {
  if (s.paused) return { text: STATUS_PAUSE(), tooltip: vscode.l10n.t("Observation paused — click to resume") };
  if (s.choice === "non") {
    return { text: STATUS_PAUSE(), tooltip: vscode.l10n.t("Observation refused for this project — click to be asked again") };
  }
  if (s.choice === undefined) return { text: STATUS_ASK(), tooltip: vscode.l10n.t("Project not yet allowed — click to allow it") };
  return {
    text: STATUS_OBSERVE(),
    tooltip: s.reachable
      ? vscode.l10n.t("Great Sage is observing this project — click to pause")
      : vscode.l10n.t("Great Sage is observing this project — click to pause (Great Sage unreachable)"),
  };
}

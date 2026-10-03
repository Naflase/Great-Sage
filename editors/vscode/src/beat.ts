import { isAbsolute, relative, sep } from "node:path";
import { LANGUAGE_ID, safeProject, safeRelPath } from "../../../app/core/beatRules.js";
import type { Beat } from "../../../app/core/beats.js";

export interface DocInfo { scheme: string; fsPath: string; languageId: string }

/**
 * Where the user works, never what they type: built only from the document's path and language id.
 * null for anything that is not a file inside a safe project folder, or a protected, secret or order-like path.
 */
export function makeBeat(
  doc: DocInfo, folder: string | undefined, o: { now: number; isWrite: boolean; branch: string | null; editor: string },
): Beat | null {
  if (doc.scheme !== "file" || !folder || !safeProject(folder)) return null;
  const rel = relative(folder, doc.fsPath).split(sep).join("/");
  if (!rel || isAbsolute(rel) || rel === ".." || rel.startsWith("../") || !safeRelPath(rel)) return null;
  const language = doc.languageId.toLowerCase();
  if (!LANGUAGE_ID.test(language)) return null;
  return { time: o.now, project: folder, file: rel, language, branch: o.branch, isWrite: o.isWrite, editor: o.editor };
}

export function editorName(appName: string): string {
  if (/cursor/i.test(appName)) return "cursor";
  if (/vscodium/i.test(appName)) return "vscodium";
  return "vscode";
}

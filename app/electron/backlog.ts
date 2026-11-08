import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { backlogText } from "../core/autonomy.js";
import { t } from "../core/i18n.js";

/**
 * Auto-évolution: appends « - [ ] texte » to docs/ameliorations.md on its own line. The text is cleaned again (one line,
 * no brackets, bounded) and refused when nothing survives; written to a temp file then renamed, so a crash never leaves half a file.
 */
export function appendBacklog(file: string, texte: string): void {
  const line = backlogText(texte);
  if (line === null) throw new Error(t("autonomy.lineEmpty"));
  const before = existsSync(file) ? readFileSync(file, "utf8") : "";
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, `${before}${before === "" || before.endsWith("\n") ? "" : "\n"}- [ ] ${line}\n`, { flag: "wx" });
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

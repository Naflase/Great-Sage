import { t } from "../core/i18n.js";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { RitualPorts } from "../core/ritualRunner.js";
import { HABIT_WINDOW_DAYS } from "../core/rituals.js";
import { parseTaskFile } from "../core/tasks.js";
import type { ProjectSnapshot } from "./projectState.js";

/** The editors the Sage may open a project in (D6): anything else is Visual Studio Code. */
export function editorApp(editor: string | null): string {
  const e = (editor ?? "").toLowerCase();
  if (e === "cursor") return "Cursor";
  if (e === "vscodium") return "VSCodium";
  if (e.includes("insiders")) return "Visual Studio Code - Insiders";
  return "Visual Studio Code";
}

/**
 * « Projets » page → `open -a <known editor> <known folder>`: only a folder the runner offers (`known`) and that still exists,
 * no shell, and neither the folder nor a failure is ever logged.
 */
export function makeOpenProject(o: { known: () => readonly string[]; exec: (file: string, args: string[]) => void }): (dir: string, editor: string | null) => void {
  return (dir, editor) => {
    try {
      if (!dir.startsWith("/") || !o.known().includes(dir) || !statSync(dir).isDirectory()) return;
      o.exec("/usr/bin/open", ["-a", editorApp(editor), dir]);
    } catch {
      // a click on a vanished folder must not break the Sage
    }
  };
}

export const openExec = (file: string, args: string[]): void => { execFile(file, args, () => {}); };

/** Times of activity in milliseconds: beats (their `time` is ms) and journal entries of the last HABIT_WINDOW_DAYS days. */
export function activityTimes(beats: ReadonlyArray<{ time: number }>, entries: ReadonlyArray<{ date: string }>, now: number): number[] {
  const since = now - HABIT_WINDOW_DAYS * 86_400_000;
  const out: number[] = [];
  for (const b of beats) if (Number.isFinite(b.time) && b.time >= since) out.push(b.time);
  for (const e of entries) {
    const t = new Date(e.date).getTime();
    if (Number.isFinite(t) && t >= since) out.push(t);
  }
  return out;
}

const FAKE_TASK_MAX = 65_536;

/** Fake mode (e2e): a fixed snapshot from TODO.md when the folder exists; no git, no network. */
function fakeSnapshot(dir: string): ProjectSnapshot | null {
  try {
    if (!statSync(dir).isDirectory()) return null;
    const file = join(dir, "TODO.md");
    const fichier = existsSync(file) && statSync(file).size <= FAKE_TASK_MAX ? parseTaskFile(readFileSync(file, "utf8")) : [];
    return { fichier, todo: [], git: null, commits: [] };
  } catch {
    return null;
  }
}

export function fakeRitualPorts(base: Pick<RitualPorts, "store" | "openProject" | "activity">,
  settings: RitualPorts["settings"] = () => ({ soir: true, exclus: [] })): RitualPorts {
  return {
    ...base,
    snapshot: async (dir) => fakeSnapshot(dir),
    write: async (i) => ({ jp: "おはよう。", fr: t("fake.ritual", { kind: i.kind }) }),
    search: async () => null,
    settings,
  };
}

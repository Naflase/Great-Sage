import { t } from "./i18n.js";
import { renameSync } from "node:fs";
import { basename } from "node:path";
import { EDITOR, FUTURE_MS, LANGUAGE_ID, safeProject } from "./beatRules.js";
import { validateBeat, validateDependencies, type Beat } from "./beats.js";
import { FRAMEWORKS } from "./languages.js";
import { EMPTY_WORK, prune, type WorkData } from "./work.js";
import { readProtected, writeProtected } from "./protectedStore.js";

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const own = (v: Record<string, unknown>, key: string): unknown => Object.hasOwn(v, key) ? v[key] : undefined;
const seconds = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

function numbers(raw: unknown, validKey: (key: string) => boolean): Record<string, number> {
  if (!isObject(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, number] => validKey(entry[0]) && seconds(entry[1])));
}

/** Stored beats since 2000 bypass the retention age floor so pruning can freeze them. */
function storedBeat(raw: unknown, now: number): Beat | null {
  if (!isObject(raw)) return null;
  const time = own(raw, "time");
  if (typeof time !== "number" || time < Date.UTC(2000, 0, 1) || !Number.isFinite(new Date(time).getTime()) || time > now + FUTURE_MS) return null;
  // Validate the original shape with a clock no later than the beat. Keep the real future bound above.
  return validateBeat(raw, Math.min(now, time));
}

function coerce(raw: unknown, now: Date): WorkData | null {
  if (!isObject(raw) || own(raw, "version") !== 1) return null;
  const data: WorkData = structuredClone(EMPTY_WORK);
  const beats = own(raw, "battements");
  if (Array.isArray(beats)) {
    for (const item of beats) {
      const beat = storedBeat(item, now.getTime());
      if (beat) data.battements.push(beat);
    }
  }
  const anciens = own(raw, "anciens");
  if (isObject(anciens)) {
    for (const [day, value] of Object.entries(anciens)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isObject(value)) continue;
      const total = own(value, "total");
      if (!seconds(total)) continue;
      const tool = (key: string): boolean => EDITOR.test(key);
      const agents = own(value, "agents");
      const agentsLangages = own(value, "agentsLangages");
      const langages = numbers(own(value, "langages"), key => LANGUAGE_ID.test(key));
      // Agent seconds are a share of the day: never above its total, nor above their language (0 when it is absent),
      // each one and their sum (scaled down by one factor when it is over: deterministic, the shares keep their ratio).
      const capped = (rec: Record<string, number>, max: number): Record<string, number> => {
        const each = Object.entries(rec).map(([key, v]): [string, number] => [key, Math.min(v, max)]);
        const sum = each.reduce((s, [, v]) => s + v, 0);
        return Object.fromEntries(sum > max ? each.map(([key, v]) => [key, (v * max) / sum]) : each);
      };
      data.anciens[day] = { total, langages,
        projets: numbers(own(value, "projets"), safeProject),
        frameworks: numbers(own(value, "frameworks"), key => FRAMEWORKS.some(f => f.id === key)),
        ...(isObject(agents) ? { agents: capped(numbers(agents, tool), total) } : {}),
        ...(isObject(agentsLangages) ? { agentsLangages: Object.fromEntries(Object.entries(agentsLangages)
          .filter((e): e is [string, Record<string, unknown>] => LANGUAGE_ID.test(e[0]) && isObject(e[1]))
          .map(([lang, v]) => [lang, capped(numbers(v, tool), Object.hasOwn(langages, lang) ? langages[lang] : 0)])) } : {}) };
    }
  }
  const dependances = own(raw, "dependances");
  if (isObject(dependances)) {
    for (const [project, value] of Object.entries(dependances)) {
      if (!safeProject(project) || !isObject(value)) continue;
      const date = own(value, "date");
      if (typeof date !== "string" || !Number.isFinite(Date.parse(date))) continue;
      const dep = validateDependencies({ project, actif: true, noms: own(value, "noms") });
      if (dep && dep.noms.length > 0) data.dependances[project] = { noms: dep.noms, date };
    }
  }
  return prune(data, now);
}

/** locked: the file cannot be decrypted; it is left as it is and saveWork writes nothing until the next start. */
export function loadWork(path: string, now: Date = new Date()): { data: WorkData; warning: string | null; locked?: true } {
  const read = readProtected(path);
  if (read.kind === "absent") return { data: structuredClone(EMPTY_WORK), warning: null };
  if (read.kind === "locked") return { data: structuredClone(EMPTY_WORK), locked: true,
    warning: t("workStore.locked", { file: basename(path) }) };
  try {
    const data = read.kind === "text" ? coerce(JSON.parse(read.text), now) : null;
    if (data) return { data, warning: null };
  } catch {
    // Unreadable JSON is put aside below, like the other stores.
  }
  const aside = `${path}.corrompu-${now.toISOString().replace(/[:.]/g, "-")}`;
  try {
    renameSync(path, aside);
  } catch {
    return { data: structuredClone(EMPTY_WORK), warning: t("workStore.cannotSetAside", { file: basename(path) }) };
  }
  return { data: structuredClone(EMPTY_WORK), warning: t("workStore.setAside", { file: basename(aside) }) };
}

/** Encrypted at rest (secureFile); a no-op while the file is locked. */
export function saveWork(path: string, d: WorkData): void {
  writeProtected(path, JSON.stringify(d, null, 2) + "\n");
}

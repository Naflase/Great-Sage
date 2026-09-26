import { isAbsolute, relative } from "node:path";

const MAX = 80;
const clip = (s: string) => (s.length > MAX ? s.slice(0, MAX - 1) + "…" : s);

function shortPath(value: unknown, projectDir: string): string {
  const p = String(value ?? "");
  if (!p || !isAbsolute(p)) return p;
  const rel = relative(projectDir, p);
  return rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel : p;
}

/** One short line for the execution panel, e.g. "Read src/app.ts" or "Bash npm test". */
export function describeTool(tool: string, input: Record<string, unknown>, projectDir: string): string {
  switch (tool) {
    case "Read":
    case "Write":
    case "Edit":
    case "MultiEdit":
      return clip(`${tool} ${shortPath(input.file_path, projectDir)}`);
    case "NotebookEdit":
      return clip(`${tool} ${shortPath(input.notebook_path, projectDir)}`);
    case "Bash":
      return clip(`Bash ${String(input.command ?? "").replace(/\s+/g, " ").trim()}`);
    case "Grep":
      return clip(`Grep "${String(input.pattern ?? "")}"`);
    case "Glob":
      return clip(`Glob ${String(input.pattern ?? "")}`);
    case "WebFetch":
      return clip(`WebFetch ${String(input.url ?? "")}`);
    case "WebSearch":
      return clip(`WebSearch ${String(input.query ?? "")}`);
    default:
      return tool;
  }
}

/** What the work scene places: a project-relative path, a web host or a short search query. */
export function toolTarget(tool: string, input: Record<string, unknown>, projectDir: string): string | undefined {
  switch (tool) {
    case "Read":
    case "Write":
    case "Edit":
    case "MultiEdit":
      return shortPath(input.file_path, projectDir) || undefined;
    case "NotebookEdit":
      return shortPath(input.notebook_path, projectDir) || undefined;
    case "WebFetch":
      try {
        return new URL(String(input.url ?? "")).host || undefined;
      } catch {
        return undefined;
      }
    case "WebSearch": {
      const q = String(input.query ?? "").replace(/\s+/g, " ").trim();
      return q ? (q.length > 40 ? q.slice(0, 39) + "…" : q) : undefined;
    }
    default:
      return undefined;
  }
}

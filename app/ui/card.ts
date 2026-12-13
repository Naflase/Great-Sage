import type { TaskOutcome } from "../brain/events.js";
import { formatCount, t } from "../core/i18n.js";
import { NOTE_MS, type Note } from "../core/notes.js";
import type { View } from "../core/types.js";
import { isScene } from "../core/outputMode.js";
import { setRich } from "./rich.js";

/** This view is shown by the card beside the orb. The menu, the celebrations and the evolution keep their own screens. */
export const discreet = (v: View): boolean =>
  !isScene(v.affichage) && v.phase !== "menu" && !v.celebration && v.confirm?.kind !== "evolution";

/** New buttons under the pointer answer nothing for this long: a click meant for what was there before is lost, never misread. */
export const ARM_MS = 600;

/** Time to read a text on screen. */
export const readMs = (text: string): number => 3000 + text.length * 66;

const STEPS = { Read: "read", Write: "edit", Edit: "edit", MultiEdit: "edit", NotebookEdit: "edit", Bash: "run", Grep: "search",
  WebFetch: "page", WebSearch: "web" } as const;

/** A panel line (brain/describe.ts: « Read src/a.ts ») in plain words. */
export function stepWords(tool: { detail: string; denied: boolean }): string {
  if (tool.denied) return t("ui.card.step.denied");
  const cut = tool.detail.indexOf(" ");
  const name = cut < 0 ? tool.detail : tool.detail.slice(0, cut);
  const what = cut < 0 ? "" : tool.detail.slice(cut + 1).trim();
  if (name === "Glob") return t("ui.card.step.list");
  if (!what || !Object.hasOwn(STEPS, name)) return t("ui.card.step.working");
  return t(`ui.card.step.${STEPS[name as keyof typeof STEPS]}`, { what });
}

/** « Réponse : … » without its label: the card's title already says it. */
function bare(fr: string): string {
  for (const key of ["lines.labelNotice", "lines.labelAnswer", "lines.labelQuestion"] as const) {
    const prefix = t("lines.labelPrefix", { label: t(key) });
    if (fr.startsWith(prefix)) return fr.slice(prefix.length).trimStart();
  }
  return fr;
}

function stepOf(v: View, line: string): string {
  if (v.retry) return line || t("ui.card.step.retry", { attempt: formatCount(v.retry.attempt), max: formatCount(v.retry.max) });
  if (v.subtitle && !v.subtitle.jp) return line; // the plan's own step (« Étape 2/5 : … »)
  const last = v.tools.at(-1);
  return last ? stepWords(last) : line || t(v.phase === "reflexion" ? "ui.card.step.thinking" : "ui.card.step.working");
}

const statusOf = (o: TaskOutcome): "success" | "failure" | "stopped" =>
  o.type === "stopped" ? "stopped" : o.type === "failed" || o.summary.status === "failure" ? "failure" : "success";
const HEADS = { success: ["解", "ui.card.answer"], failure: ["失敗", "ui.card.failure"], stopped: ["停止", "ui.card.stopped"] } as const;

/** Something the Sage said, kept on the card after its phrase ended, for the time to read it. */
interface Said { id: string | null; text: string; command: string; chips: string[]; status: keyof typeof HEADS; ms: number; until: number }

export interface CardDeps {
  stop(): void;
  closeNote(id: string): void;
  /** The card changed by itself (closed, time elapsed). */
  changed(): void;
  /** The user is on the card (pointer or keyboard): it does not go away. */
  inUse(): boolean;
}

/**
 * The discreet mode (settings.json app.affichage): request, current step, question and answer in the execution panel,
 * drawn small beside the orb. The answer stays after the phrase ended; this lives in the page only, so neither the voice
 * nor the next request waits for it.
 */
export function mountCard(doc: Document, deps: CardDeps): { update(v: View, notes: readonly Note[], interrupted?: boolean): Note[] } {
  const root = doc.getElementById("sage")!;
  const el = (id: string) => doc.getElementById(id)!;
  const set = (id: string, text: string) => { el(id).textContent = text; }; // as text, never HTML
  const stop = el("card-stop") as HTMLButtonElement;
  const close = el("card-close") as HTMLButtonElement;
  const buttons = [stop, close, ...["yes", "no", "all"].map((id) => el(id) as HTMLButtonElement)];
  let view: View | null = null;
  let answer: Said | null = null;
  let phrase: Said | null = null; // a short line, shown under an answer still being read
  let written: Note | null = null; // muted: the current phrase came as a note
  let closed: string | null | undefined; // closed by the user: the same phrase does not come back
  let away = false;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let arming: ReturnType<typeof setTimeout> | undefined;
  let shape = "";

  const line = (): string => bare(view?.subtitle?.fr ?? (written && written.id === view?.lineId ? written.fr : ""));

  function said(before: Said | null, text: string, o: TaskOutcome | null): Said {
    const v = view!;
    const id = v.lineId ?? null;
    if (before && before.id === id && before.text === text) return before;
    const status = o ? statusOf(o) : "success";
    // a failure written while muted waits for the user, like the note it replaces
    const ms = o && status !== "stopped" ? (status === "failure" && v.output === "ecrit" ? Infinity : Math.max(NOTE_MS, readMs(text))) : readMs(text);
    return { id, text, command: o ? v.command : "", chips: o?.type === "done" ? o.summary.chips : [], status, ms, until: Date.now() + ms };
  }

  /** New buttons wait a moment before they answer; a question keeps its own for as long as it is on screen. */
  function arm(next: string): void {
    if (next === shape) return;
    shape = next;
    clearTimeout(arming);
    const on = next !== "";
    for (const b of buttons) b.disabled = on;
    if (on) arming = setTimeout(() => { for (const b of buttons) b.disabled = false; }, ARM_MS);
  }

  function expire(): void {
    clearTimeout(expiry);
    const next = Math.min(answer?.until ?? Infinity, phrase?.until ?? Infinity);
    if (next === Infinity || away) return;
    expiry = setTimeout(() => {
      // never while it is being said, read or answered
      if (view?.phase === "annonce" || view?.phase === "confirmation" || deps.inUse()) {
        const later = Date.now() + 1000;
        for (const s of [answer, phrase]) if (s && s.until < later) s.until = later;
      }
      const now = Date.now();
      if (answer && answer.until <= now) answer = null;
      if (phrase && phrase.until <= now) phrase = null;
      draw();
      expire();
    }, Math.max(0, next - Date.now()));
  }

  function draw(): void {
    const v = view!;
    const busy = (v.phase === "reflexion" || v.phase === "travail") && v.command !== "";
    const asked = v.phase === "confirmation" && v.confirm !== null;
    const heard = v.phase === "ecoute" ? line() : "";
    const shown = busy || asked || answer !== null || phrase !== null || heard !== "";
    root.dataset.card = shown ? "on" : "off";
    const [kanji, title] = asked ? ["問", t("ui.card.question")]
      : busy ? (v.phase === "reflexion" ? ["考", t("ui.card.thinking")] : v.mode === "execution" ? ["実行", t("ui.card.executing")] : ["解析", t("ui.card.analysing")])
      : answer ? [HEADS[answer.status][0], t(HEADS[answer.status][1])] : ["告", t("app.name")];
    const command = busy || asked ? v.command : answer?.command ?? "";
    set("panel-title", `${kanji} · ${title}`);
    set("command", command ? `« ${command} »` : "");
    set("card-step", busy ? stepOf(v, line()) : "");
    setRich(el("card-answer"), answer?.text ?? "");
    set("card-chips", answer?.chips.join(" · ") ?? "");
    setRich(el("card-line"), phrase?.text ?? heard, !phrase);
    el("panel").dataset.status = answer && !busy ? answer.status : "";
    stop.hidden = !busy;
    close.hidden = busy || asked || !(answer || phrase);
    arm(shown ? `${asked ? v.confirm!.id : ""}|${busy}|${close.hidden}` : "");
    deps.changed();
  }

  stop.addEventListener("click", deps.stop);
  close.addEventListener("click", () => {
    closed = view?.lineId ?? null;
    answer = phrase = null;
    expire();
    draw();
  });

  return {
    update(v, notes, interrupted = false) {
      view = v;
      if (!discreet(v)) {
        away = true;
        clearTimeout(expiry);
        root.dataset.card = "off";
        arm("");
        return [...notes];
      }
      if (away) { // back from the menu or a celebration: the full time to read again
        away = false;
        for (const s of [answer, phrase]) if (s) s.until = Date.now() + s.ms;
      }
      // muted: what the card says of the request is not written a second time beside it; any other message stays a note
      const own = v.phase === "travail" || (v.phase === "annonce" && v.outcome !== null);
      const mine = own ? notes.find((n) => !n.confirm && n.id === v.lineId) : undefined;
      if (mine) {
        written = mine;
        deps.closeNote(mine.id);
      }
      if (interrupted || v.command !== "" && (v.phase === "reflexion" || v.phase === "travail" || v.phase === "confirmation")) answer = phrase = null;
      if (v.phase === "annonce" && (v.lineId ?? null) !== closed) {
        const o = v.outcome;
        const text = line();
        if (o) {
          answer = said(answer, text || (o.type === "done" ? o.summary.fr : o.type === "failed" ? o.reason : ""), o);
          phrase = null;
        } else if (text) phrase = said(phrase, text, null);
      }
      draw();
      expire();
      return notes.filter((n) => n !== mine && !(n.confirm && n.id === v.confirm?.id));
    },
  };
}

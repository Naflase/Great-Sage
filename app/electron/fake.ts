import type { BrainEvent } from "../brain/events.js";
import type { BrainPort, VoicePort } from "../core/orchestrator.js";
import type { Heard } from "../core/types.js";

/** Offline voice for SAGE_FAKE=1: no audio (subtitles only), phrases injected with emit(). */
export class FakeVoice implements VoicePort {
  readonly online = false;
  readonly micOnline = false;
  private cbs: Array<(h: Heard) => void> = [];
  start(): void {}
  stop(): void {}
  onHeard(cb: (h: Heard) => void): void {
    this.cbs.push(cb);
  }
  emit(h: Partial<Heard>): void {
    const heard: Heard = { text: "", wake: false, command: "", stop: false, confirm: null, ...h };
    for (const cb of this.cbs) cb(heard);
  }
  async speak(): Promise<null> {
    return null;
  }
  setListening(): void {}
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Scripted brain for demos and the end-to-end test: "corrige…" runs an Exécution with one confirmation. */
export const fakeBrain: BrainPort = {
  run(command, confirmer, onEvent) {
    let stopped = false;
    const emit = (e: BrainEvent) => {
      if (!stopped) onEvent(e);
    };
    void (async () => {
      const execution = /corrige|crée|supprime/i.test(command);
      await wait(300);
      emit({ type: "session", apiKeySource: "none", sessionId: "fake-session" });
      emit({ type: "mode", mode: execution ? "execution" : "analyse" });
      await wait(800);
      emit({ type: "tool", tool: "Glob", detail: "Glob **/*" });
      await wait(300);
      emit({ type: "tool", tool: "Read", detail: "Read package.json", file: "/fake/package.json" });
      if (execution) {
        await wait(300);
        emit({ type: "tool", tool: "Bash", detail: "Bash npm test" });
        const req = { id: "c1", kind: "action" as const, tool: "Edit", detail: "Edit src/utils/date.ts", reason: "modification de fichier" };
        emit({ type: "confirm", ...req });
        const ok = await confirmer(req, new AbortController().signal);
        emit({ type: "confirmed", id: "c1", ok });
        if (ok) emit({ type: "tool", tool: "Edit", detail: "Edit src/utils/date.ts" });
        else emit({ type: "denied", tool: "Edit", detail: "Edit src/utils/date.ts", reason: "refusé" });
      }
      await wait(400);
      emit({
        type: "done", mode: execution ? "execution" : "analyse", estimatedCostUsd: 0,
        summary: execution
          ? { status: "success", jp: "告。成功しました。テストを三件修正しました。", fr: "3 tests corrigés, 14/14 réussis.", chips: ["3 tests", "14/14 ✓"] }
          : { status: "success", jp: "解。ファイルは四十二件です。", fr: "Le projet contient 42 fichiers.", chips: ["42 fichiers", "0 modification"] },
      });
    })();
    return { stop: () => { stopped = true; onEvent({ type: "stopped" }); } };
  },
};

/** Fake site lookup for demos: only a few well-known sites. */
export async function fakeLookupSite(name: string): Promise<string | null> {
  const known: Record<string, string> = { netflix: "https://www.netflix.com", github: "https://github.com" };
  return known[name.toLowerCase()] ?? null;
}

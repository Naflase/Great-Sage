import { t } from "../core/i18n.js";
import type { BrainEvent } from "../brain/events.js";
import { routeGate } from "../brain/routeGate.js";
import type { Router } from "../brain/router.js";
import type { BrainSettings } from "../brain/settings.js";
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

/** The current fake task keeps failing on its retries (« échoue » demo). */
let failing = false;

/**
 * Scripted brain for demos and the end-to-end tests: "corrige…" runs an Exécution with one confirmation,
 * "…échoue…" fails on every attempt, "réessaie…" fails once and succeeds on the second attempt.
 * Asked for a next step (Anticipation / Prédiction), a first successful attempt gives one.
 */
export const fakeBrain: BrainPort = {
  run(command, confirmer, onEvent, _preferences, _context, _memory, _workdir, extra) {
    let stopped = false;
    const emit = (e: BrainEvent) => {
      if (!stopped) onEvent(e);
    };
    if (extra?.provider === "local") { // a request the router sent to the local AI: one short answer
      void wait(300).then(() => {
        emit({ type: "mode", mode: "analyse" });
        emit({ type: "done", mode: "analyse", estimatedCostUsd: 0,
          summary: { status: "success", jp: "解。ローカルＡＩがお答えします。", fr: t("fake.local", { intent: extra.intent ?? "" }), chips: [t("fake.local.chip")] } });
      });
    } else void (async () => {
      const retry = /(?:Tentative|Attempt) \d\/\d/.test(command); // a new attempt (spec réessai §3)
      if (!retry) failing = /échoue|fail/i.test(command);
      const fail = retry ? failing : failing || /réessai|retry/i.test(command);
      const execution = extra?.mode ? extra.mode === "execution" : /corrige|crée|supprime|fix|create|delete/i.test(command); // a routine's mode is given
      await wait(300);
      emit({ type: "session", apiKeySource: "none", sessionId: "fake-session" });
      emit({ type: "mode", mode: execution ? "execution" : "analyse" });
      const steps: Array<[string, string, string?]> = [
        ["Glob", "Glob **/*"],
        ["Read", "Read package.json", "package.json"],
        ["Read", "Read README.md", "README.md"],
        ["Read", "Read src/app.ts", "src/app.ts"],
        ["Grep", 'Grep "formatDate"'],
        ["Read", "Read src/utils/date.ts", "src/utils/date.ts"],
        ["Read", "Read src/utils/log.ts", "src/utils/log.ts"],
        ["WebFetch", "WebFetch https://developer.mozilla.org/fr/docs/Web/JavaScript", "developer.mozilla.org"], // as describeTool writes it
        ["Read", "Read tests/date.test.ts", "tests/date.test.ts"],
      ];
      for (const [tool, detail, target] of retry ? steps.slice(0, 2) : steps) {
        await wait(retry ? 250 : 350);
        emit({ type: "tool", tool, detail, ...(target ? { target } : {}), ...(tool === "Read" ? { file: `/fake/${target}` } : {}) });
      }
      if (execution && !retry) {
        await wait(300);
        emit({ type: "tool", tool: "Bash", detail: "Bash npm test" });
        emit({ type: "tool", tool: "Edit", detail: "Edit src/utils/date.ts", target: "src/utils/date.ts" });
        const req = { id: "c1", kind: "action" as const, tool: "Edit", detail: "Edit src/utils/date.ts", reason: t("policy.reason.fileEdit") };
        emit({ type: "confirm", ...req, auto: true });
        const ok = (await confirmer(req, new AbortController().signal)) !== false;
        emit({ type: "confirmed", id: "c1", ok });
        if (!ok) emit({ type: "denied", tool: "Edit", detail: "Edit src/utils/date.ts", reason: t("fake.denied") });
      }
      await wait(retry ? 500 : 1200);
      const suite = extra?.aptitudes?.suite && !retry && !fail ? { suite: t("fake.suite") } : {};
      emit({
        type: "done", mode: execution ? "execution" : "analyse", estimatedCostUsd: 0,
        summary: fail
          ? { status: "failure", jp: "告。失敗しました。", fr: t("fake.failure"), chips: [t("fake.failure.chip")] }
          : retry
          ? { status: "success", jp: "告。成功しました。ビルドを修復しました。", fr: t("fake.repaired"), chips: [t("fake.repaired.chip")] }
          : execution
          ? { status: "success", jp: "告。成功しました。テストを三件修正しました。", fr: t("fake.fixed"), chips: [t("fake.fixed.chip.tests"), t("fake.fixed.chip.passed")], ...suite }
          : { status: "success", jp: "解。ファイルは四十二件です。", fr: t("fake.count"), chips: [t("fake.count.chip.files"), t("fake.count.chip.changes")],
            apprentissages: { faits: [t("fake.fact")], projet: t("fake.project"), lecon: null }, ...suite },
      });
    })();
    return { stop: () => { stopped = true; onEvent({ type: "stopped" }); } };
  },
};

/**
 * The brain of a fake run. SAGE_ROUTER_FAKE=1 puts the real router (with the hash embedder) in front of it, only in a
 * development run (`dev`): the installed app attaches no route until it has a local AI. The router is loaded on demand.
 */
export function fakeBrainFor(dev: boolean, routerFake: string | undefined, settings: () => Pick<BrainSettings, "provider" | "localSimple">): BrainPort {
  if (!dev || routerFake !== "1") return fakeBrain;
  let ready: Router | null = null;
  void (async () => {
    const [{ createRouter }, { hashEmbedder, HASH_ROUTER_CONFIG }] = await Promise.all([import("../brain/router.js"), import("../brain/hashEmbedder.js")]);
    ready = await createRouter(hashEmbedder(), HASH_ROUTER_CONFIG);
  })();
  return { ...fakeBrain, route: routeGate({ router: () => ready, settings, localReady: () => true }) };
}

/** Fake site lookup for demos: only a few well-known sites. */
export async function fakeLookupSite(name: string): Promise<string | null> {
  const known: Record<string, string> = { netflix: "https://www.netflix.com", github: "https://github.com" };
  return known[name.toLowerCase()] ?? null;
}

/** Fake narration for demos: a short account from the journal lines. */
export async function fakeNarrate(journal: string[], periode: string): Promise<{ jp: string; fr: string } | null> {
  return { jp: "解。今日は穏やかな一日でした。", fr: t("fake.narration", { periode: `${periode.charAt(0).toUpperCase()}${periode.slice(1)}`, n: journal.length }) };
}

/** Fake naming for demos and the end-to-end tests: the same name every time; a phrase only when one is asked. */
export async function fakeNameSkill(req: { consigne: string; lignes?: string[] }): Promise<{ kanji: string; nom: string; description: string; phrase: string | null }> {
  if (req.lignes?.includes("type : compétence de langage")) return { kanji: "言語", nom: t("fake.skill.language.name"), description: t("fake.skill.language.description"), phrase: null };
  return { kanji: "開拓", nom: t("fake.skill.project.name"), description: t("fake.skill.project.description"),
    phrase: req.consigne.startsWith("phrase : 2") ? "nouvelle route" : null };
}

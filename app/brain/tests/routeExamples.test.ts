import { describe, expect, it } from "vitest";
import { norm } from "../../core/quick.js";
import { COMMAND_INTENTS, MAIN_KINDS, ROUTE_EXAMPLES_MIN, ROUTE_MAX_CHARS, SIMPLE_INTENTS, isLocalCommand, isSimpleIntent } from "../routeIntents.js";
import type { Intent } from "../routeIntents.js";
import { ROUTE_EXAMPLES } from "../routeExamples.js";
import { ANCHORS } from "./routerFixture.js";

const CLASSES: Intent[] = [...SIMPLE_INTENTS, ...MAIN_KINDS];

describe("route examples", () => {
  it("every class has at least 20 examples in each language", () => {
    for (const intent of CLASSES) {
      for (const lang of ["fr", "en"] as const) {
        const n = ROUTE_EXAMPLES.filter((e) => e.intent === intent && e.lang === lang).length;
        expect(n, `${intent}/${lang}`).toBeGreaterThanOrEqual(ROUTE_EXAMPLES_MIN);
      }
    }
  });

  it("the user's own examples are in the set", () => {
    const own: Array<[string, Intent]> = [
      ["quelle heure est-il", "heure"], ["quel temps fait-il", "meteo"], ["quels réseaux wifi sont disponibles", "wifi"],
      ["combien de fichiers dans ce dossier", "fichiers"], ["quel est le statut git", "terminal"],
      ["what time is it", "heure"], ["what's the weather like", "meteo"], ["which wifi networks are around", "wifi"],
      ["how many files are in this folder", "fichiers"], ["what's the git status", "terminal"],
    ];
    for (const [text, intent] of own) {
      expect(ROUTE_EXAMPLES.some((e) => e.intent === intent && norm(e.text) === norm(text)), text).toBe(true);
    }
  });

  it("no two examples are the same request", () => {
    const seen = new Set<string>();
    for (const e of ROUTE_EXAMPLES) {
      const k = norm(e.text);
      expect(seen.has(k), e.text).toBe(false);
      seen.add(k);
    }
  });

  it("every example is short", () => {
    for (const e of ROUTE_EXAMPLES) {
      expect(e.text, e.text).toBe(e.text.trim());
      expect(e.text).not.toContain("\n");
      expect(e.text.length).toBeGreaterThanOrEqual(1);
      expect(e.text.length).toBeLessThanOrEqual(ROUTE_MAX_CHARS);
    }
  });

  it("every simple example contains its intent's anchor", () => {
    for (const e of ROUTE_EXAMPLES) {
      if (isSimpleIntent(e.intent)) expect(ANCHORS[e.intent].test(norm(e.text)), `${e.intent}: ${e.text}`).toBe(true);
    }
  });

  it("command examples name a v1 local command", () => {
    for (const e of ROUTE_EXAMPLES) {
      if (isSimpleIntent(e.intent) && COMMAND_INTENTS.has(e.intent)) {
        expect(e.command, e.text).toBeDefined();
        expect(isLocalCommand(e.command ?? ""), `${e.text} -> ${e.command}`).toBe(true);
      } else {
        expect(e.command, e.text).toBeUndefined();
      }
    }
  });

  it("near misses are in autre", () => {
    for (const intent of SIMPLE_INTENTS) {
      for (const lang of ["fr", "en"] as const) {
        const n = ROUTE_EXAMPLES.filter((e) => e.intent === "autre" && e.lang === lang && ANCHORS[intent].test(norm(e.text))).length;
        expect(n, `${intent}/${lang}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("code, design and analyse have at least 3 examples per language with no verb of change", () => {
    const CHANGE = /\b(?:ajoute|corrige|modifie|change|cree|ecris|supprime|renomme|installe|lance|fais|refactor\w*|add|fix|change|create|write|delete|rename|install|run|make|update|implement\w*|rewrite|remove|build|commit|push)\b/;
    for (const intent of ["code", "design", "analyse"] as const) {
      for (const lang of ["fr", "en"] as const) {
        const n = ROUTE_EXAMPLES.filter((e) => e.intent === intent && e.lang === lang && !CHANGE.test(norm(e.text))).length;
        expect(n, `${intent}/${lang}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("isLocalCommand keeps read-only shapes", () => {
    for (const c of ["ls", "ls -a docs", "git status", "git log --oneline -5", "git branch", "pwd", "wc -l README.md", "du -sh .", "node --version", "rg -i todo",
      "df", "df -h", "networksetup -listallhardwareports", "networksetup -getairportnetwork en0"]) {
      expect(isLocalCommand(c), c).toBe(true);
    }
    for (const c of ["npm test", "npm run build", "pytest", "python3 -m pytest", "cargo test", "make test", "git push", "rm -rf build", "ls | wc -l",
      "cat ~/.ssh/id_rsa", "ls /etc", "ls ../..", "df /etc", "df -h; ls", "networksetup -setairportpower en0 off",
      "networksetup -setairportnetwork en0 x", "networksetup -listpreferredwirelessnetworks en0", ""]) {
      expect(isLocalCommand(c), c).toBe(false);
    }
  });
});

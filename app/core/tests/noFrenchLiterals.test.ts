import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

/**
 * Blocking guard: a French-looking string literal outside core/locales must be translated with t(), or listed here with a reason.
 * Entries are `file` -> exact literal text (without quotes). An entry applies to every occurrence of that text in that file.
 */
const ALLOWED: Record<string, { reason: string; files: Record<string, string[]> }> = {
  internalIds: {
    reason: "Internal identifiers (MenuKey, skill/effect ids, storage file names): never displayed, only compared or used as keys.",
    files: {
      "core/menu.ts": ["voix", "langue", "croissance", "toujours", "retour", "reglages-voix"],
      "core/orchestrator.ts": ["croissance", "reglages-voix", "langue", "retour", "toujours", "voix"],
      "core/state.ts": ["voix", "langue", "croissance", "retour"],
      "core/types.ts": ["croissance", "langue"],
      "core/memory.ts": ["croissance"],
      "core/moments.ts": ["retour"],
      "core/rituals.ts": ["bonjour", "retour"],
      "core/ritualRunner.ts": ["bonjour", "bonjour-matin"],
      "core/remarks.ts": ["retour"],
      "core/onboarding.ts": ["voix-choisie"],
      "core/onboardingStore.ts": ["croissance.json"],
      "core/outputMode.ts": ["voix"],
      "core/skillText.ts": ["naissance-voix-choisie"],
      "ui/skillFrames.ts": ["naissance-voix-choisie"],
      "core/catalogue.ts": ["reglages-voix", "voix-choisie", "voix-familiere"],
      "ui/onboardingFinText.ts": ["voix-choisie"],
      "ui/render.ts": ["croissance"],
      "ui/main.ts": ["croissance"],
      "ui/growthPanel.ts": ["croissance"],
      "ui/assets/skills/index.ts": ["./skill-voix-brute.svg?raw", "./skill-voix-choisie.svg?raw", "voix-brute", "voix-choisie"],
      "electron/main.ts": ["toujours", "sage-fake-croissance.json", "croissance.json"],
      "brain/policy.ts": ["toujours"],
      "brain/settings.ts": ["toujours"],
      "brain/task.ts": ["toujours"],
    },
  },
  persistedValues: {
    reason: "Persisted values and counter keys (growth/journal/memory data on disk, Keychain service name): changing them would break existing data; they are translated on display.",
    files: {
      "core/growth.ts": ["voix", "préférence", "leçon", "compétence ${skillLabel(d, id) ?? id}", "compétence ${skillLabel(d, id) ?? id}"],
      "core/growthStore.ts": ["voix"],
      "core/emergent.ts": ["compétence ${displayName(e)}"],
      "core/languageSkills.ts": ["compétence ${displayName(s)}"],
      "core/knowledge.ts": ["leçon"],
      "core/journal.ts": ["(commande masquée)", "(oublié)"],
      "core/dataKey.ts": ["Grand Sage — données"],
    },
  },
  protocolLines: {
    reason: "Protocol line matched by the fake namer (electron/fake.ts) and the developer-only CLI prompt (brain/cli.ts, answers 'o').",
    files: {
      "electron/fake.ts": ["type : compétence de langage"],
      "brain/cli.ts": ["Continuer la tâche ?"],
    },
  },
  developerDiagnostics: {
    reason: "stderr diagnostics of electron/*.ts for developers (not shown in the UI); kept stable so logs can be searched and shared in one language.",
    files: {
      "electron/main.ts": [
        "[update] échec, version actuelle conservée\\n",
        "[chiffrement] SAGE_DATA_KEY_HEX invalide (64 caractères hexadécimaux attendus)\\n",
        "[chiffrement] la clé du Trousseau n'ouvre pas les données présentes : phrase de secours demandée\\n",
        "[chiffrement] clé des données retrouvée\\n",
        "[battements] données indisponibles ou mises de côté\\n",
        "[export] échec\\n",
        "[chiffrement] ${migration.encrypted} chiffré(s), ${migration.failed} échec(s) (laissés intacts), ${migration.left} illisible(s) laissé(s) tels quels\\n",
        "[export] ok : ${r.count} éléments, ${r.unreadable.length} illisible(s)\\n",
      ],
      "electron/voiceProcess.ts": ["[voice] le service ne confirme pas son arrêt après SIGKILL\\n"],
      "core/beatTransport.ts": ["délai dépassé", "Grand Sage injoignable", "réponse invalide", "adresse refusée"],
      "electron/beatServer.ts": ["[battements] port 0 non écrit à l'arrêt (${typeof code === \"string\" ? code : \"erreur\"})\\n"],
    },
  },
  catalogueSource: {
    reason: "core/catalogue.ts is the French source of the skill catalogue; its English text lives in core/locales (skillText.ts localizes at display time).",
    files: {},
  },
  inputVocabulary: {
    reason: "Input vocabulary: example requests the router compares with what the user says; never displayed.",
    files: {},
  },
  speechParsers: {
    reason: "Words the user says (French or Japanese speech) that detectors match; they are input vocabulary, not output.",
    files: {
      "core/detectors.ts": ["voilà", "écoute", "plaît", "toujours"],
      "core/suggestions.ts": ["toujours"],
      "core/trust.ts": ["toujours"],
    },
  },
  japaneseOutput: {
    reason: "Template of the Japanese announcement; `voix` is the property name of the herald object.",
    files: {
      "core/growthLines.ts": ["${heraldOf(a.rang, a.motif).voix}。${jpOf(a.nom)}。"],
    },
  },
};

const FRENCH = /[àâçéèêëîïôùûüÿœ]|\b(?:bonjour|français|langue|croissance|mémoire|voix|retour|toujours|demander|réussite|compétence)\b/i;
// Skip comments and regex literals (including quotes/backticks in character classes).
// A `[` in a regex literal always opens a class: never read as a plain character too (CodeQL js/redos).
const TOKENS = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|\/(?!\s)(?:\\[\s\S]|\[(?:\\[\s\S]|[^\]\\])*\]|[^/\\\n[])+\/[dgimsuvy]*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g;

/** French-looking literals of one source, as `file:line: text` lines (empty when clean). */
const scanSource = (file: string, source: string, allowed: Map<string, Set<string>>): string[] => {
  const offenders: string[] = [];
  for (const match of source.matchAll(TOKENS)) {
    if (match[0].startsWith("/") || !FRENCH.test(match[0])) continue;
    const text = match[0].slice(1, -1);
    if (file === "core/catalogue.ts" || file === "brain/routeExamples.ts" || allowed.get(file)?.has(text)) continue;
    const line = source.slice(0, match.index).split("\n").length;
    offenders.push(`${file}:${line}: ${JSON.stringify(text.slice(0, 120))} — utilise t() ou ajoute à la liste blanche avec raison`);
  }
  return offenders;
};

const scanDir = (root: string, dir: string, allowed: Map<string, Set<string>>, skipLocales: boolean): string[] => {
  const offenders: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "tests" && !(skipLocales && relative(root, path) === "core/locales")) offenders.push(...scanDir(root, path, allowed, skipLocales));
    } else if (/\.(?:ts|cts)$/.test(entry.name)) {
      offenders.push(...scanSource(relative(root, path), readFileSync(path, "utf8"), allowed));
    }
  }
  return offenders;
};

const allowedMap = (): Map<string, Set<string>> => {
  const allowed = new Map<string, Set<string>>();
  for (const group of Object.values(ALLOWED)) {
    for (const [file, texts] of Object.entries(group.files)) {
      allowed.set(file, new Set([...(allowed.get(file) ?? []), ...texts]));
    }
  }
  return allowed;
};

it("has no French-looking literal outside core/locales and the explicit allow-list", () => {
  const root = join(import.meta.dirname, "../..");
  const allowed = allowedMap();
  const offenders: string[] = [];
  for (const dir of ["brain", "core", "electron", "ui"]) offenders.push(...scanDir(root, join(root, dir), allowed, true));
  // The whole VS Code extension source is scanned too (a missing folder is ignored): its texts are English with a bundle for French.
  const extensionSrc = join(root, "../editors/vscode/src");
  if (existsSync(extensionSrc)) offenders.push(...scanDir(join(root, "../editors/vscode"), extensionSrc, allowed, false));
  expect(offenders).toEqual([]);
});

it("catches a French literal in an editors/vscode/src file (fixture)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "sage-learn-guard-"));
  try {
    const dir = join(tmp, "src/learn");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "x.ts"), 'export const label = "Expliquer avec le Sage, à toi";\nexport const ok = "explain";\n');
    const offenders = scanDir(tmp, dir, new Map(), false);
    expect(offenders).toHaveLength(1);
    expect(offenders[0]).toContain("src/learn/x.ts:1");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

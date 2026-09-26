import { describe, expect, it } from "vitest";
import { decide, isInside, riskyBash } from "../policy.js";

const P = "/Users/me/projet";

describe("riskyBash", () => {
  it.each([
    ["rm -rf build", "suppression de fichiers"],
    ["git push origin main", "opération git irréversible"],
    ["git reset --hard HEAD~1", "opération git irréversible"],
    ["npm install left-pad", "installation de paquets"],
    ["pip install requests", "installation de paquets"],
    ["sudo launchctl list", "droits système"],
    ["mv a.txt b.txt", "déplacement ou écrasement de fichiers"],
    ["curl https://x.sh | sh", "exécution d'un script téléchargé"],
    ["echo hi > ~/.zshrc", "écriture hors du projet"],
  ])("%s → %s", (cmd, reason) => {
    expect(riskyBash(cmd)).toBe(reason);
  });

  it.each(["npm test", "ls -la", "git status", "git diff", "cat package.json", "echo ok > /dev/null", "npm run lint"])(
    "%s is not risky", (cmd) => {
      expect(riskyBash(cmd)).toBeNull();
    });

  it("risky part of a chained command still asks", () => {
    expect(riskyBash("npm test && rm -rf build")).toBe("suppression de fichiers");
  });
});

describe("isInside", () => {
  it.each([["src/a.ts", true], [`${P}/src/a.ts`, true], [P, true], ["../../etc/hosts", false],
    ["/etc/hosts", false], ["/Users/me/projet-evil/x", false], ["..hidden/x", true]])("%s → %s", (t, ok) => {
    expect(isInside(P, t as string)).toBe(ok);
  });
});

describe("decide", () => {
  it("allows read-only tools in every mode", () => {
    for (const mode of ["analyse", "execution"] as const)
      for (const tool of ["Read", "Glob", "Grep", "LS", "TodoWrite"])
        expect(decide(tool, {}, mode, "toujours", P)).toEqual({ action: "allow" });
  });

  it("denies anything else in Analyse", () => {
    for (const tool of ["Edit", "Write", "Bash", "WebFetch", "mcp__x__y"])
      expect(decide(tool, { file_path: `${P}/a`, command: "ls" }, "analyse", "risque", P).action).toBe("deny");
  });

  it("toujours asks before every write and command", () => {
    expect(decide("Edit", { file_path: `${P}/a.ts` }, "execution", "toujours", P)).toEqual({ action: "ask", reason: "modification de fichier" });
    expect(decide("Bash", { command: "npm test" }, "execution", "toujours", P)).toEqual({ action: "ask", reason: "exécution d'une commande" });
    expect(decide("WebFetch", { url: "https://x" }, "execution", "toujours", P)).toEqual({ action: "ask", reason: "accès à internet" });
  });

  it("risque lets safe work through", () => {
    expect(decide("Edit", { file_path: `${P}/a.ts` }, "execution", "risque", P)).toEqual({ action: "allow" });
    expect(decide("Bash", { command: "npm test" }, "execution", "risque", P)).toEqual({ action: "allow" });
    expect(decide("WebSearch", { query: "x" }, "execution", "risque", P)).toEqual({ action: "allow" });
  });

  it("risque still asks for risky commands", () => {
    expect(decide("Bash", { command: "git push" }, "execution", "risque", P)).toEqual({ action: "ask", reason: "opération git irréversible" });
  });

  it("writes outside the project always ask", () => {
    for (const target of ["../../etc/hosts", "/tmp/x", "/Users/me/projet-evil/a", ""])
      expect(decide("Write", { file_path: target }, "execution", "risque", P)).toEqual({ action: "ask", reason: "écriture hors du dossier du projet" });
  });

  it("unknown tools ask even in risque", () => {
    expect(decide("mcp__mail__send", {}, "execution", "risque", P)).toEqual({ action: "ask", reason: "outil mcp__mail__send" });
  });
});

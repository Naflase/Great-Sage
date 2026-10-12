import { describe, expect, it } from "vitest";
import { PROTECTED_HOME_DIRS, rootAllowed, sameDir } from "../protectedRoots.js";

const HOME = "/Users/u";

describe("protected roots (one policy for hooks and watcher)", () => {
  it.each([
    ["/", false], [HOME, false], [`${HOME}/`, false], ["/Users", false], ["/USERS/U", false], ["relatif", false],
    [`${HOME}/.ssh/repo`, false], [`${HOME}/.SSH`, false], [`${HOME}/.aws/x`, false], [`${HOME}/.gnupg/x`, false],
    [`${HOME}/.config/repo`, false], [`${HOME}/Library/repo`, false], [`${HOME}/library/repo`, false],
    [`${HOME}/.claude/repo`, false], [`${HOME}/.codex/repo`, false], [`${HOME}/code/secret-santa`, true], [`${HOME}/code/.env-tools`, true],
    [`${HOME}/code/.git/x`, false], [`${HOME}/code/.aws/x`, false],
    [`${HOME}/code/app`, true], [`${HOME}/Libraryish/app`, true], [`${HOME}/.configs/app`, true], ["/opt/work/app", true],
  ])("%s -> %s", (root, ok) => {
    expect(rootAllowed(root, HOME)).toBe(ok);
  });
  it("compares Unicode forms and case like the disk does", () => {
    const nfd = "/Users/Amélie";
    expect(rootAllowed("/Users/Amélie", nfd)).toBe(false);
    expect(rootAllowed("/users/amélie/library/x", nfd)).toBe(false);
    expect(sameDir("/Users/U/", "/users/u")).toBe(true);
  });
  it("an unknown or root home refuses everything", () => {
    expect(rootAllowed(`${HOME}/code/app`, "/")).toBe(false);
    expect(rootAllowed(`${HOME}/code/app`, "")).toBe(false);
  });
  it("lists the protected home folders", () => {
    expect([...PROTECTED_HOME_DIRS].sort()).toEqual([".aws", ".claude", ".codex", ".config", ".gnupg", ".ssh", "Library"].sort());
  });
});

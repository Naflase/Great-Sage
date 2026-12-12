import { describe, expect, it } from "vitest";
import { parseShell } from "../shellWords.js";

const words = (line: string) => parseShell(line)?.map((c) => c.words.map((w) => w.text)) ?? null;

describe("parseShell", () => {
  it.each([
    ["npm test", [["npm", "test"]]],
    ["a 'b c' \"d e\"f ''", [["a", "b c", "d ef", ""]]],
    ['a "x \\" \\\\ \\$ \\n"', [["a", 'x " \\ $ \\n']]],
    ["a;b && c||d | e\nf\n", [["a"], ["b"], ["c"], ["d"], ["e"], ["f"]]],
    ["a &&\n b |\n\n c", [["a"], ["b"], ["c"]]],
    ["find . -exec x {} \\;", [["find", ".", "-exec", "x", "{}", ";"]]],
    ["X=1 'r'm a=b c#d HEAD~2", [["X=1", "rm", "a=b", "c#d", "HEAD~2"]]],
    ["a 2>&1 >&2 2>/dev/null b", [["a", "b"]]],
  ])("reads %j", (line, expected) => {
    expect(words(line)).toEqual(expected);
  });

  it("keeps files of redirections, pipes and globs apart", () => {
    const [a, b] = parseShell('a x2>o <i | b >> "p q" *.ts "*"')!;
    expect(a.words.map((w) => w.text)).toEqual(["a", "x2"]);
    expect(a.redirects.map((r) => [r.write, r.target.text])).toEqual([[true, "o"], [false, "i"]]);
    expect([a.piped, a.pipes, b.piped, b.pipes]).toEqual([false, true, true, false]);
    expect(b.redirects[0].target.text).toBe("p q");
    expect(b.words.map((w) => w.glob)).toEqual([false, true, false]);
    expect(parseShell("a &> f")![0].redirects).toHaveLength(1);
  });

  it.each([
    "a $X", "a `b`", "a $(b)", 'a "$X"', 'a "`b`"', "a $'x'", "r\\m a", "a \\\n b", 'a "b\\\nc"', "a 'b", 'a "b', "a # b", "#a", "(a)", "a() { b; }", "{ a; }",
    "a {b,c}", "a ~", "a ~/b", "a x=~/b", "a x:~/b", "=ls", "a =ls", "a <<E\nb\nE", "a <<< b", "a <(b)", "a >(b)", "a <> b", "a & b", "a &", "a |& b", "a ;; b", "a &| b",
    "; a", "a && && b", "a | | b", "a >", "a > ; b", "> f", ">&2", "a && >&2", "a >&f", "a >& 2", "a >&2x", "a 12>f", "a! b", "a ^b", "a\u00a0b", "a \u2003b", "a é", "a\rb", "a\fb", "a\0b",
    "if a; then b; fi", "x=1 - rm a", "a ''=ls", "time a", "for x in a; do b; done", "function f", "- a", "noglob a", "a >! b", "a 2&>f", "a; ! b", "a *(x)",
  ])("is not sure of %j", (line) => {
    expect(parseShell(line)).toBeNull();
  });
});

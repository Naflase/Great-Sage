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
    "a {b,c}", "a ~", "a ~/b", "a x=~/b", "a x:~/b", "=ls", "a =ls", "a <<E\n$b\nE", "a <<E\n`b`\nE", "a <<E\nb\\\\c\nE", "a <<'E'\nb", "a <<-E\nb\nE", "a <<\\\\E\nb\nE", "a <<A <<B\nA\nB", "a <<E; b $X\nE", "a <<< b", "a <(b)", "a >(b)", "a <> b", "a & b", "a &", "a |& b", "a ;; b", "a &| b",
    "; a", "a && && b", "a | | b", "a >", "a > ; b", "> f", ">&2", "a && >&2", "a >&f", "a >& 2", "a >&2x", "a 12>f", "a! b", "a ^b", "a\u00a0b", "a \u2003b", "a é", "a\rb", "a\fb", "a\0b",
    "if a; then b; fi", "x=1 - rm a", "a ''=ls", "time a", "for x in a; do b; done", "function f", "- a", "noglob a", "a >! b", "a 2&>f", "a; ! b", "a *(x)",
  ])("is not sure of %j", (line) => {
    expect(parseShell(line)).toBeNull();
  });
});

describe("parseShell: heredocs", () => {
  const first = (line: string) => parseShell(line)?.[0];
  it("a literal heredoc is the input of its command", () => {
    expect(first("a <<'E' > f && b\nrm $X `c`\n\\d 'x\nE\nc")).toMatchObject({ input: "rm $X `c`\n\\d 'x\n", redirects: [{ write: true }] });
    expect(words("a <<'E' > f && b\nrm $X\nE\nc")).toEqual([["a"], ["b"], ["c"]]);
    expect(first("a - <<\"EOF\"\nE\nEOF")).toMatchObject({ input: "E\n" });
    expect(first("a <<E\nplain (text) 'x\nE")).toMatchObject({ input: "plain (text) 'x\n" });
    expect(first("a <<'E'\nE")).toMatchObject({ input: "" });
    expect(words("a <<'E' | b\nrm x\nE")).toEqual([["a"], ["b"]]);
  });

  const message = (body: string) => words(`git commit -m "$(cat <<'EOF'\n${body}\nEOF\n)"`);
  it.each(["fix: rm", "feat(ui): add (a) panel\n\n- don't", "a `b` $(c) \"d\"".replace("$(c)", ""), "", "a\n\n", "## x: #12 (see y)"])("the usual commit message is one word: %j", (body) => {
    expect(message(body)).toEqual([["git", "commit", "-m", body.replace(/\n+$/, "")]]);
  });

  it.each(["a) b", "don't (say 'x') b", "(\na)", "a (\\) b", "`(`)", "a \\", "a \\\nb", "EOF\nrm a", "a\nEOF\n)\" ; rm a #"])("but not when bash 3.2 may end it earlier, or the text ends it: %j", (body) => {
    expect(message(body)).toBeNull();
  });

  it.each(["\"$(cat <<'EOF'\na\nEOF)\"", "\"$(cat <<EOF\na\nEOF\n)\"", "\"x $(cat <<'EOF'\na\nEOF\n)\"", "\"$(cat <<'EOF'\na\nEOF\n; rm a)\"", "\"$(cat <<'EOF' | sh\na\nEOF\n)\"", "$(cat <<'EOF'\na\nEOF\n)"])("nor another shape: %s", (word) => {
    expect(parseShell(`a ${word}`)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { decode, parsePieces, parseShell } from "../shellWords.js";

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
    "; a", "a && && b", "a | | b", "a >", "a > ; b", "a > > b", "> f", ">&2", "a && >&2", "a >&f", "a >& 2", "a >&2x", "a 12>f", "a! b", "a ^b", "a\u00a0b", "a \u2003b", "a é", "a\rb", "a\fb", "a\0b",
    "if a; then b; fi", "x=1 - rm a", "''- rm a", "a ''=ls", "time a", "for x in a; do b; done", "function f", "- a", "noglob a", "a >! b", "a 2&>f", "a; ! b", "a *(x)",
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

describe("parsePieces", () => {
  const pieces = (line: string, top: string | null = null) => parsePieces(line, top).commands.map((c) => c.words.map((w) => (w.unknown ? `${w.text}<${w.unknown}>` : w.text)).join(" "));

  it.each([
    ["(a; b) & c", ["a", "b", "c"]], ["if a; then b; elif c; then d; fi", ["a", "b", "c", "d"]], ["! { a; }", ["a"]], ["f() { a; }; f", ["a", "f"]], ["while a; do b; done", ["a", "b"]], ["case $X in a) b;; *) c;; esac", ["b", "c"]],
    ["a # b 'c\nd", ["a", "d"]], ["r\\m a\\\nb", ["rm ab"]], ["a $X \"$X\" x$X ${X}y ${X:-z} $1 $@", ["a <all> <all> x<part> y<part> <all> <all> <all>"]], ["$'r\\x6d' $\"b\"", ["rm b"]], ["X=rm; $X a", ["X=rm", "rm a"]], ["export X=rm; $X a", ["export X=rm", "rm a"]],
    ["echo X=rm; $X", ["echo X=rm", "<all>"]], ["X=a; X=$(b); $X", ["X=a", "X=<part>", "<all>"]], ["r{m,x} {a,b}", ["rm rx a b"]], ["a $((1 + 2)) b", ["a <all> b"]], ["a é", ["a é"]], ["a $", ["a $"]], ["a \"$(b \\\"c)\" d", ["a <all> d"]], ["$(echo rm) a `echo b`", ["rm a b"]], ["cd $PWD/a", ["cd ./a"]],
    ["a 'b", ["a b"]], ["a <(b) c", ["a <all> c"]], ["for x in a b; do c; done", ["c"]], ["a $(b \"c\\\")\" d) e", ["a <all> e"]],
  ])("reads %j", (line, expected) => {
    expect(pieces(line)).toEqual(expected);
  });

  it("keeps what is substituted, piped and given as input", () => {
    expect(parsePieces("a $(b 'c)' \"d)\") `e` >(f) <(g)").inner).toEqual([{ text: "b 'c)' \"d)\"", piped: false }, { text: "e", piped: false }, { text: "f", piped: true }, { text: "g", piped: false }]);
    expect(parsePieces("a |& b").commands.map((c) => c.piped)).toEqual([false, true]);
    expect(parsePieces("a <<< 'b c' d").commands[0]).toMatchObject({ input: "b c", words: [{ text: "a" }, { text: "d" }] });
    expect(parsePieces("a <<-E\n\tb\n\tE\nc $X").commands.map((c) => c.input)).toEqual(["b\n", null]);
    expect(parsePieces("a <<E\n$(b) `c`\nE").inner.map((p) => p.text)).toEqual(["b", "c"]);
    expect(parsePieces("a >& f; b <> g").commands.map((c) => c.redirects.map((r) => r.target.text))).toEqual([["f"], ["g"]]);
    expect(pieces("cd $(git rev-parse --show-toplevel)", "/top")).toEqual(["cd /top"]);
    expect(pieces("cd $(git rev-parse --show-toplevel)")).toEqual(["cd <all>"]);
  });

  it("leaves the text of a literal heredoc out, not that of another", () => {
    expect(parsePieces("a $X <<'E'\nrm b\nE\nc").outline).toBe("a $X <<'E'\n\nc");
    expect(parsePieces("a $X <<E\nrm b\nE\nc").outline).toContain("rm b");
    expect(parsePieces("a $X \"$(cat <<'E'\nrm b\nE\n)\"").outline).not.toContain("rm b");
    expect(parsePieces("a $X $(cat <<'E'\nit's ) b\nE\n) c").inner.map((p) => p.text)).toEqual(["cat <<'E'\nit's ) b\nE\n", " b\nE\n"]); // bash 3.2 may run the end
  });

  it("decodes $'…'", () => expect(decode("\\x41\\102\\n\\\\\\u0043\\'")).toBe("AB\n\\C'"));
});

it("is not sure of a null character nor of a heredoc without a body", () => {
  for (const line of ["a 'b\0c'", "a <<'E'", "a <<'E' > b"]) expect(parseShell(line), line).toBeNull();
});

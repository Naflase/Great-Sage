import { describe, expect, it } from "vitest";
import { plainWords, richPieces } from "../richText.js";

const styled = (text: string) => richPieces(text).filter((p) => p.style).map((p) => [p.style, p.text]);

describe("the light Markdown of an answer", () => {
  it("reads the bold of a real answer and keeps every other word", () => {
    const s = "The easiest skills are **Analyst** (10 successful analyses), **Executor** (10), and **Prudence** (answer 10 prompts). **Memory** is another.";
    expect(styled(s)).toEqual([["strong", "Analyst"], ["strong", "Executor"], ["strong", "Prudence"], ["strong", "Memory"]]);
    expect(plainWords(s)).toBe(s.replaceAll("**", ""));
  });
  it.each([
    ["**« Analyste »** : oui", [["strong", "« Analyste »"]]], ["**Prudence :** dix", [["strong", "Prudence :"]]], ["(**a**)", [["strong", "a"]]],
    ["l'**orbe**, *vite* !", [["strong", "orbe"], ["em", "vite"]]], ["**解析**完了", [["strong", "解析"]]], ["**a *b* c**", [["strong", "a "], ["strong", "b"], ["strong", " c"]]],
    ["**lance `npm test` d'abord**", [["strong", "lance "], ["code", "npm test"], ["strong", " d'abord"]]],
    ["`**a**`", [["code", "**a**"]]], ["## Résumé ##", [["strong", "Résumé"]]],
  ])("%s", (text, pieces) => { expect(styled(text)).toEqual(pieces); });
  it("Japanese has no spaces: bold still reads", () => { expect(plainWords("次は**解析**です。")).toBe("次は解析です。"); });
  it.each(["src/**/*.ts et test/**/*.ts", "**/*.ts et **/*.js", "2 ** 3 ** 4", "2 * 3 * 4", "a*b*c", "__init__ et snake_case_name", "*.ts et *.js", "**jamais fermé", "****", "C# et #42", "a - b", "tab[0](x)",
    "[clic](javascript:alert(1))", "<b>x</b>"])("leaves %s as written", (text) => {
    expect(richPieces(text).map((p) => p.text).join("")).toBe(text);
    expect(styled(text)).toEqual([]);
  });
  it("bullets get a dot, a link keeps its words, lines stay", () => {
    expect(plainWords("- un\n* deux\n  - trois\n1. quatre")).toBe("• un\n• deux\n  • trois\n1. quatre");
    expect(plainWords("voir [la doc](https://example.com/a) ici")).toBe("voir la doc ici");
  });
  it("a hostile text is read quickly", () => {
    const started = performance.now();
    for (const s of ["**a ", "*a ", "`", "[", "[a](http://", "**", "# "]) richPieces(s.repeat(2500));
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

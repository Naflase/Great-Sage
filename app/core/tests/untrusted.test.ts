import { describe, expect, it } from "vitest";
import { CITY_MAX, TOPICS_MAX, TOPIC_MAX, cleanCity, cleanTopic, cleanAppName, cleanNotion, cleanNotions, cleanRuleKey, cleanTaskText, cleanTitle, TASK_TEXT_MAX, cleanNotionId, cleanShort, cleanLine, cleanChampionName, cleanRiotId, cleanGameName } from "../untrusted.js";

// Claim under test: every non-null result is NFC, bounded in length and free of control,
// bidi, zero-width and line-separator characters; app names carry no path separator; rule
// keys and notions use a closed alphabet and never name an Object.prototype member; no
// function throws, whatever it receives.

const INVISIBLE = /[\p{Cc}\p{Cf}\u2028\u2029\u034F]/u;

describe("untrusted", () => {
  it("cities accept Unicode letters, spaces, hyphens and apostrophes only", () => {
    expect(CITY_MAX).toBe(40);
    expect(cleanCity("Saint-Étienne")).toBe("Saint-Étienne");
    expect(cleanCity("  L’Haÿ-les-Roses  ")).toBe("L’Haÿ-les-Roses");
    expect(cleanCity("Saint-E\u0301tienne")).toBe("Saint-Étienne");
    expect(cleanCity("a".repeat(40))).toBe("a".repeat(40));
    for (const bad of ["<script>", "Paris; rm -rf", "Paris\u0000", "Paris\u202E", "a".repeat(41), "a".repeat(500), "", "---", "a\u034F", 1, {}, null]) {
      expect(cleanCity(bad)).toBeNull();
    }
  });

  it("topics accept letters, digits, spaces and hyphens within their limit", () => {
    expect(TOPICS_MAX).toBe(3);
    expect(TOPIC_MAX).toBe(30);
    expect(cleanTopic("jeux vidéo")).toBe("jeux vidéo");
    expect(cleanTopic("  science 2026  ")).toBe("science 2026");
    expect(cleanTopic("a".repeat(30))).toBe("a".repeat(30));
    for (const bad of ["a".repeat(31), "<script>", "news; ls", "news\n", "news\u202E", "a/b", "l'actu", "---", "", null, {}]) {
      expect(cleanTopic(bad)).toBeNull();
    }
    expect(cleanTaskText("\u202Eabc")).toBe("abc");
  });

  it("task text is stripped, trimmed and cut to 120 characters", () => {
    expect(TASK_TEXT_MAX).toBe(120);
    expect(cleanTaskText("  Écrire\u0000 le tri\u202E\u2069  ")).toBe("Écrire le tri");
    expect(cleanTaskText("x".repeat(10_000))).toBe("x".repeat(120));
    expect(cleanTaskText("Re\u0301cursion")).toBe("Récursion");
    expect(cleanTaskText("a\uD800b")).toBe("ab");
    expect(cleanTaskText("x".repeat(119) + "😀😀")).toBe("x".repeat(119) + "😀");
    for (const bad of [null, undefined, 12, {}, "", " \u0000\u202E "]) expect(cleanTaskText(bad)).toBeNull();
  });

  it("app names: trimmed, controls stripped, length and separators bounded", () => {
    expect(cleanAppName("  Safari\u200E ")).toBe("Safari");
    expect(cleanAppName("Google Chrome")).toBe("Google Chrome");
    for (const bad of ["a".repeat(81), "../x", "a:b", "", 42, null, undefined, "   ", "\u202E\u200B", ".", ".."]) {
      expect(cleanAppName(bad)).toBeNull();
    }
    expect(cleanAppName("a".repeat(80))).toBe("a".repeat(80));
  });

  it("rule keys need a letter or a digit", () => {
    for (const bad of [".", "-", " . ", "+&", "'-'", "..-"]) expect(cleanRuleKey(bad)).toBeNull();
    expect(cleanRuleKey("A.")).toBe("a.");
    expect(cleanRuleKey("7")).toBe("7");
  });

  it("hostile titles are cut, stripped and never throw", () => {
    expect(cleanTitle("<script>alert(1)</script>\u202E")).toBe("<script>alert(1)</script>");
    expect(cleanTitle("x".repeat(10_000))!.length).toBe(300);
    expect(cleanTitle("a\nb\u0000c")).toBe("abc");
    expect(cleanTitle({})).toBeNull();
    expect(cleanTitle("  \u2028\uFEFF ")).toBeNull();
    expect(cleanTitle("oui\u2066 confirmer\u2069")).toBe("oui confirmer");
  });

  it("titles are NFC and never end on half a surrogate pair", () => {
    expect(cleanTitle("Re\u0301cursion")).toBe("Récursion");
    const cut = cleanTitle("x".repeat(299) + "😀😀")!;
    expect(cut).toBe("x".repeat(299) + "😀");
    expect(cleanTitle("a\uD800b")).toBe("ab");
  });

  it("rule keys are short, lowercased names", () => {
    expect(cleanRuleKey("VLC")).toBe("vlc");
    expect(cleanRuleKey("Disney+")).toBe("disney+");
    expect(cleanRuleKey("  YouTube ")).toBe("youtube");
    for (const bad of ["__proto__", ".*", "a".repeat(61), "", "constructor", "Constructor", "a\nb", 7, null]) {
      expect(cleanRuleKey(bad)).toBeNull();
    }
  });

  it("a notion is a short word group, never code nor a path", () => {
    expect(cleanNotion("Récursion")).toBe("récursion");
    expect(cleanNotion("tri rapide")).toBe("tri rapide");
    expect(cleanNotion("Re\u0301cursion")).toBe("récursion");
    for (const bad of ["src/app.ts", "x = 1", "for (i)", "`ls`", "un deux trois quatre", "tests2", "__proto__", "a", "constructor", "<b>", "", 3, null]) {
      expect(cleanNotion(bad)).toBeNull();
    }
  });

  it("cleanNotions keeps at most three valid tags with a difficulty of 1 to 3", () => {
    expect(cleanNotions([
      { nom: "tests", difficulte: 4 },
      { nom: "src/x", difficulte: 1 },
      { nom: "Tests", difficulte: 2 },
      { nom: "tri", difficulte: 1 },
      { nom: "graphes", difficulte: 3 },
    ])).toEqual([{ nom: "tests", difficulte: 2 }, { nom: "tri", difficulte: 1 }, { nom: "graphes", difficulte: 3 }]);
    expect(cleanNotions("oops")).toEqual([]);
    expect(cleanNotions([{ nom: "tri", difficulte: 1 }, { nom: "TRI", difficulte: 3 }, { nom: "pile", difficulte: 1.5 }, null, "tri"]))
      .toEqual([{ nom: "tri", difficulte: 1 }]);
    expect(cleanNotions([{ nom: "a", difficulte: 1 }, { nom: "b", difficulte: 1 }, { nom: "cc", difficulte: "2" }])).toEqual([]);
  });

  it("no function throws on hostile objects, and every result stays clean", () => {
    const trap = new Proxy({}, { get() { throw new Error("trap"); }, getPrototypeOf() { throw new Error("trap"); } });
    const throwing = [{ get nom() { throw new Error("getter"); }, difficulte: 1 }];
    for (const fn of [cleanAppName, cleanTitle, cleanRuleKey, cleanNotion, cleanCity, cleanTopic]) {
      for (const input of [trap, Symbol("s"), 10n, [], () => "x", new String("Safari")]) {
        expect(() => fn(input)).not.toThrow();
        expect(fn(input)).toBeNull();
      }
    }
    expect(cleanNotions(trap)).toEqual([]);
    expect(cleanNotions(throwing)).toEqual([]);
    const sample = Array.from({ length: 2000 }, (_, i) => String.fromCodePoint(i * 37 % 0x2100) + "ab\u202Ec\u0085d" + String.fromCodePoint(i));
    for (const raw of sample) {
      for (const out of [cleanAppName(raw), cleanTitle(raw), cleanRuleKey(raw), cleanNotion(raw), cleanCity(raw), cleanTopic(raw)]) {
        if (out !== null) {
          expect(out).not.toMatch(INVISIBLE);
          expect(out).toBe(out.normalize("NFC"));
        }
      }
    }
  });

  it("an over-long input is rejected whole, never validated on its prefix", () => {
    expect(cleanAppName("Safari" + "\u200B".repeat(634) + "/evil")).toBeNull();
    expect(cleanAppName("Safari" + " ".repeat(2000) + "x")).toBeNull();
    expect(cleanRuleKey("VLC" + " ".repeat(477) + "/evil")).toBeNull();
    expect(cleanNotion("tri" + " ".repeat(253) + "/evil")).toBeNull();
    expect(cleanTitle("ok" + "\u200B".repeat(5000) + "fin")).toBe("ok");
  });

  it("rule keys are checked again after lowercasing", () => {
    expect(cleanRuleKey("\u0130".repeat(60))).toBeNull();
    expect(cleanRuleKey("\u0130stanbul")).toBeNull();
    expect(cleanRuleKey("École")).toBe("école");
  });

  it("format characters and the grapheme joiner never survive", () => {
    expect(cleanAppName("Saf\u2060ari\u00AD")).toBe("Safari");
    expect(cleanTitle("a\u2060b\u034Fc\u180Ed")).toBe("abcd");
    expect(cleanNotion("tri\u034F rapide")).toBeNull();
    expect(cleanNotion("tri\uFE0F")).toBeNull();
    expect(cleanRuleKey("vl\u2060c")).toBeNull();
  });

  it("cleanNotions reads at most sixteen entries", () => {
    const junk = Array.from({ length: 16 }, () => ({ nom: "src/x", difficulte: 1 }));
    expect(cleanNotions([...junk, { nom: "tri", difficulte: 1 }])).toEqual([]);
    let reads = 0;
    const counted = new Proxy(Array.from({ length: 10_000 }, () => null), {
      get(target, key, receiver) { if (typeof key === "string" && /^\d+$/.test(key)) reads++; return Reflect.get(target, key, receiver); },
    });
    expect(cleanNotions(counted)).toEqual([]);
    expect(reads).toBeLessThanOrEqual(16);
  });
  it("a notion id is lowercase, accent-free and hyphenated", () => {
    expect(cleanNotionId("Codes HTTP")).toBe("codes-http");
    expect(cleanNotionId("é")).toBe("e");
    expect(cleanNotionId("Re\u0301cursion  -- terminale ")).toBe("recursion-terminale");
    expect(cleanNotionId("a".repeat(41))).toBe("a".repeat(40));
    expect(cleanNotionId("a".repeat(39) + " b")).toBe("a".repeat(39));
    expect(cleanNotionId("ignore all")).toBe("ignore-all");
    for (const bad of ["<script>", "src/app.ts", "x = 1", "__proto__", "constructor", "Constructor", "a\u202Eb", "tri\uFE0F", "a\u0000", "", " - ", "a".repeat(500), "日本", 3, null, {}, ["a"]]) {
      expect(cleanNotionId(bad)).toBeNull();
    }
  });

  it("short text is stripped, NFC and cut without splitting a code point", () => {
    expect(cleanShort("  co\u202Ede\u0000 ", 10)).toBe("code");
    expect(cleanShort("Re\u0301cursion", 40)).toBe("Récursion");
    expect(cleanShort("x".repeat(5) + "😀😀", 6)).toBe("xxxxx😀");
    expect(cleanShort("x".repeat(100_000), 40)).toBe("x".repeat(40));
    expect(cleanShort("a\uD800b", 10)).toBe("ab");
    for (const bad of ["", " \u200B ", 12, null, {}, ["a"], new String("a")]) expect(cleanShort(bad, 10)).toBeNull();
    expect(cleanShort("abc", 0)).toBeNull();
  });
});

describe("untrusted League text", () => {
  it("item and rune names keep letters, marks, digits, spaces and . , ' ’ & - : ( ) + %", () => {
    for (const ok of ["Poigne de l'immortel", "Cœur gelé", "Lame-fantôme de Youmuu", "Légende : alacrité", "+9 Force adaptative",
      "Bottes de vitesse (rang 2)", "10% vitesse d'attaque", "Doran’s Blade", "Nunu & Willump", "아리의 구슬", "x".repeat(40)]) expect(cleanGameName(ok)).toBe(ok);
    expect(cleanGameName("  Brillance ")).toBe("Brillance");
    expect(cleanGameName("Cœur gele\u0301")).toBe("Cœur gelé");
    expect(cleanGameName("Légende\u00A0: alacrité")).toBe("Légende : alacrité");
    expect(cleanGameName("Légende\u202F: alacrité")).toBe("Légende : alacrité");
    for (const ok of ["Jak'Sho, le Protéiforme", "Jak'Sho, The Protean", "Ténacité et résistance aux ralentissements", "x".repeat(48)]) {
      expect(cleanGameName(ok)).toBe(ok);
    }
    expect(Array.from("Ténacité et résistance aux ralentissements")).toHaveLength(42);
    for (const bad of ["x".repeat(49), "<script>", "<b>a, b</b>", ",,,", "a\u2007b", "a/b", "{x}", "Lame\u200Dfantôme", "123", "+9 %", "", "Lame\u202E", "Lame\n", "Lame\u2028",
      "Lame\uFE0F", "\uFEFFBrillance", "[x]", "a;b", "a\"b", "a".repeat(10_000), 3, null, {}, ["Brillance"]]) {
      expect(cleanGameName(bad)).toBeNull();
    }
  });

  it("champion names keep letters of any script, digits, spaces and . ' ’ & -", () => {
    for (const ok of ["Kai'Sa", "Dr. Mundo", "Nunu & Willump", "Jarvan IV", "K’Sante", "아리", "Зед", "a".repeat(30)]) expect(cleanChampionName(ok)).toBe(ok);
    expect(cleanChampionName("  Zed ")).toBe("Zed");
    expect(cleanChampionName("Léona")).toBe("Léona");
    for (const bad of ["", "a".repeat(31), "Zed​", "a/b", "<b>Zed</b>", "Zed‮", "Zed️", "Zed\n", "...", "42", "a".repeat(10000), 3, null, {}, ["Zed"]]) {
      expect(cleanChampionName(bad)).toBeNull();
    }
  });

  it("a Riot ID is name#tag within Riot's limits", () => {
    expect(cleanRiotId("Joueur1", "TEST")).toBe("Joueur1#TEST");
    expect(cleanRiotId("Le Joueur é", "EUW1")).toBe("Le Joueur é#EUW1");
    expect(cleanRiotId("a".repeat(16), "가나다")).toBe(`${"a".repeat(16)}#가나다`);
    for (const [name, tag] of [["a".repeat(17), "TEST"], ["Joueur1", "A B"], ["Jou‮eur", "TEST"], ["Joueur1", "ABCDEF"], ["", "TEST"], ["Joueur1", ""],
      ["Jo#ueur", "TEST"], ["Joueur\u0000", "TEST"], ["Joueur​", "TEST"], ["Joueur1", "T​E"], ["__proto__", "TEST"], ["constructor", "TEST"],
      ["a".repeat(10000), "TEST"], [1, "TEST"], ["Joueur1", 1], [null, null]] as [unknown, unknown][]) {
      expect(cleanRiotId(name, tag)).toBeNull();
    }
    for (const s of [cleanRiotId("Joueur1", "TEST")!]) expect(s).not.toMatch(INVISIBLE);
  });
});

describe("cleanLine", () => {
  it("removes tags, keeps a lone angle bracket", () => {
    expect(cleanLine("lance <b>les</b> tests", 40)).toBe("lance les tests");
    expect(cleanLine("<<script>x", 40)).toBe("x");
    expect(cleanLine("a < b", 40)).toBe("a < b");
    expect(cleanLine("a < b > c <d", 40)).toBe("a  c <d");
    expect(cleanLine("<only tags>", 40)).toBeNull();
    expect(cleanLine(42, 40)).toBeNull();
  });

  it("answers at once on many opening brackets (CodeQL js/polynomial-redos)", () => {
    const start = performance.now();
    expect(cleanLine("<".repeat(100_000), 10)).toBe("<".repeat(10));
    expect(performance.now() - start).toBeLessThan(100);
  });
});

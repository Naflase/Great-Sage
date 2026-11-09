import { describe, expect, it } from "vitest";
import { backlogLines, backlogText, detectSites, nextInChain, siteOf, sitesIn, toolSite } from "../autonomy.js";
import { EMPTY_SUGGESTIONS, observe } from "../suggestions.js";
import type { Detected } from "../detectors.js";

const at = (day: number) => new Date(2026, 8, day, 10);

describe("siteOf", () => {
  it("keeps https hosts only", () => {
    expect(siteOf("http://x.com")).toBeNull();
    expect(siteOf("https://www.GitHub.com/a")).toBe("github.com");
    expect(siteOf("https://127.0.0.1/x")).toBeNull();
    expect(siteOf("https://localhost")).toBeNull();
    expect(siteOf("pas une url")).toBeNull();
    expect(siteOf("app:Discord")).toBeNull();
  });
  it("keeps public names only: no single label, IP literal, localhost or private-use suffix", () => {
    for (const url of ["https://intranet", "https://xn--bcher-kva", "https://www.xn--bcher-kva", "https://[::1]/", "https://[2001:db8::1]",
      "https://10.0.0.1", "https://0x7f.1", "https://1.2.3.4.", "https://localhost.", "https://a.localhost", "https://nas.local",
      "https://box.lan", "https://router.home", "https://db.internal", "https://wiki.intranet", "https://mail.corp",
      "https://printer.home.arpa", "https://home.arpa", "https://site.test", "https://x.invalid", "https://doc.example", "https://NAS.LOCAL."])
      expect(siteOf(url), url).toBeNull();
    for (const [url, host] of [["https://xn--bcher-kva.de/x", "xn--bcher-kva.de"], ["https://bbc.co.uk", "bbc.co.uk"],
      ["https://example.com", "example.com"], ["https://localnews.com", "localnews.com"], ["https://my.lan.example.org", "my.lan.example.org"]])
      expect(siteOf(url), url).toBe(host);
  });
});

describe("detectSites", () => {
  const seen = (host: string, n: number) => {
    let d = EMPTY_SUGGESTIONS;
    for (let i = 0; i < n; i++) d = observe(d, { site: host }, at(10 + i));
    return d.observations;
  };
  it("proposes a shortcut for a host seen 5 times", () => {
    expect(detectSites(seen("github.com", 5), at(15), {})).toEqual([expect.objectContaining({
      cle: "raccourci:github.com", famille: "reglage", action: { type: "raccourci", nom: "Github", url: "https://github.com" } })]);
    expect(detectSites(seen("github.com", 4), at(15), {})).toEqual([]);
  });
  it("names the shortcut from the registrable label, past a two-level public suffix", () => {
    const nom = (host: string) => (detectSites(seen(host, 5), at(15), {})[0]?.action as { nom?: string } | undefined)?.nom;
    expect(nom("bbc.co.uk")).toBe("Bbc");
    expect(nom("news.bbc.co.uk")).toBe("Bbc");
    expect(nom("abc.net.au")).toBe("Abc");
    expect(nom("nhk.co.jp")).toBe("Nhk");
    expect(nom("gov.uk")).toBe("Gov");
    expect(nom("developer.mozilla.org")).toBe("Mozilla");
  });
  it("ignores a host already a shortcut target, and visits out of the window", () => {
    expect(detectSites(seen("youtube.com", 5), at(15), { YouTube: "https://www.youtube.com" })).toEqual([]);
    expect(detectSites(seen("github.com", 5), at(40), {})).toEqual([]);
  });
  it("without sites (old file) nothing", () => {
    expect(detectSites({ variantes: {}, coupures: [], confirmations: [] }, at(15), {})).toEqual([]);
  });
  it("observe keeps at most 200 hosts", () => {
    let d = EMPTY_SUGGESTIONS;
    for (let i = 0; i < 205; i++) d = observe(d, { site: `h${i}.com` }, new Date(2026, 8, 10, 10, 0, i));
    expect(Object.keys(d.observations.sites!)).toHaveLength(200);
    expect(d.observations.sites!["h0.com"]).toBeUndefined();
  });
});

describe("backlogLines", () => {
  const base = { famille: "code" as const, titre: "", detail: "" };
  it("turns only the Sage's own log errors into one clean line; the user's task commands (causes) never (Minor 2)", () => {
    const found: Detected[] = [
      { ...base, cle: "cause:x", action: { type: "cause", commande: "corrige mon projet perso" } },
      { ...base, cle: "code:log:w", action: { type: "code", source: "log", ligne: "a\n- [x] b" } },
      { ...base, cle: "code:log:y", action: { type: "code", source: "log", ligne: "Error: " + "z".repeat(300) } },
      { ...base, cle: "code:backlog:z", action: { type: "code", source: "backlog", ligne: "déjà" } },
    ];
    const r = backlogLines(found);
    expect(r.map((x) => x.cle)).toEqual(["ligne:code:log:w", "ligne:code:log:y"]);
    const a = r[0].action as { texte: string };
    expect(a.texte).not.toMatch(/[\[\]\n]/);
    expect(a.texte).toBe("a - x b");
    expect((r[1].action as { texte: string }).texte.length).toBeLessThanOrEqual(160);
  });
});

describe("nextInChain", () => {
  const md = "- [x] fini\n- [ ] un\n- [ ] deux\n";
  it("gives the first open line not done yet", () => {
    expect(nextInChain(md, [], 0)).toBe("un");
    expect(nextInChain(md, ["un"], 1)).toBe("deux");
    expect(nextInChain(md, ["un", "deux"], 2)).toBeNull();
    expect(nextInChain(null, [], 0)).toBeNull();
  });
  it("stops at 5", () => expect(nextInChain(md, [], 5)).toBeNull());
});

describe("sites seen", () => {
  it("reads the https links of a phrase, at most 3", () => {
    expect(sitesIn("résume https://www.github.com/a/b, et https://docs.rs.")).toEqual(["github.com", "docs.rs"]);
    expect(sitesIn("ouvre http://x.com et github.com")).toEqual([]);
    expect(sitesIn("https://a.com https://b.com https://c.com https://d.com")).toHaveLength(3);
  });
  it("takes the host of an https WebFetch only", () => {
    expect(toolSite({ tool: "WebFetch", detail: "WebFetch https://developer.mozilla.org/fr/", target: "developer.mozilla.org" })).toBe("developer.mozilla.org");
    expect(toolSite({ tool: "WebFetch", detail: "WebFetch https://127.0.0.1:8080/", target: "127.0.0.1:8080" })).toBeNull();
    expect(toolSite({ tool: "WebFetch", detail: "WebFetch http://example.com/", target: "example.com" })).toBeNull();
    expect(toolSite({ tool: "WebFetch", detail: "WebFetch https://nas.local/", target: "nas.local" })).toBeNull();
    expect(toolSite({ tool: "Read", detail: "Read src/a.ts", target: "src/a.ts" })).toBeNull();
    expect(toolSite({ tool: "WebFetch", detail: "WebFetch https://example.com/" })).toBeNull();
  });
});

describe("backlogText", () => {
  it("keeps one bounded line without brackets", () => {
    expect(backlogText("  corriger\n [la] voix ")).toBe("corriger la voix");
    expect(backlogText("[]")).toBeNull();
    expect(backlogText("a".repeat(400))!.length).toBeLessThanOrEqual(160);
  });
});

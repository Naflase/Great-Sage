import { describe, expect, it } from "vitest";
import { EMPTY_SCENE, MAX_SCENE_EFFECTS, MAX_SCENE_ITEMS, type Scene, angleOf, labelOf, ringOf, sceneAdd, sceneDeny } from "../scene.js";

import { toolTarget } from "../../brain/describe.js";

const add = (s: Scene, tool: string, target?: string, detail = `${tool} ${target ?? ""}`.trim()) => sceneAdd(s, { tool, detail, target });

describe("placement", () => {
  it.each(["src/utils/date.ts", "src/app.ts", "C:/Users/alice/file.ts", "C:/Projects/app/file.ts"])("places Windows separators like slashes: %s", (path) => {
    const windows = path.replaceAll("/", "\\");
    expect(angleOf(windows)).toBe(angleOf(path));
    expect(ringOf(windows)).toBe(ringOf(path));
  });

  it.each([
    ["package.json", 1], ["src/app.ts", 2], ["src/utils/date.ts", 3], ["a/b/c/d.ts", 3],
    ["/etc/hosts", 3], ["~/notes.md", 3], ["C:\\Users\\x.txt", 3],
  ])("%s is on orbit %i", (path, ring) => {
    expect(ringOf(path)).toBe(ring);
  });

  it("gives a file the same angle every time, and groups a folder in one sector", () => {
    expect(angleOf("src/utils/date.ts")).toBe(angleOf("src/utils/date.ts"));
    const sector = (2 * Math.PI) / 12;
    const a = angleOf("src/utils/date.ts"), b = angleOf("src/utils/log.ts");
    expect(Math.floor(a / sector)).toBe(Math.floor(b / sector));
    for (const p of ["package.json", "src/app.ts", "x/y/z/w.ts"]) {
      expect(angleOf(p)).toBeGreaterThanOrEqual(0);
      expect(angleOf(p)).toBeLessThan(2 * Math.PI);
    }
  });

  it("shortens long labels and keeps their end", () => {
    const long = "src/components/really/deeply/nested/folder/AVeryLongComponentName.tsx";
    const label = labelOf(long);
    expect(label.length).toBe(32);
    expect(label.startsWith("…")).toBe(true);
    expect(label.endsWith("AVeryLongComponentName.tsx")).toBe(true);
    expect(labelOf("src/app.ts")).toBe("src/app.ts");
  });
});

describe("sceneAdd", () => {
  it("truncates a web search once, keeping the start of the query", () => {
    const target = toolTarget("WebSearch", { query: "  rechercher des documents avec beaucoup de mots supplémentaires  " }, "/projet");
    const item = add(EMPTY_SCENE, "WebSearch", target).items[0];
    expect(item.label).toBe("rechercher des documents avec b…");
    expect(item.key).toBe("w:rechercher des documents avec beaucoup de mots supplémentaires");
    expect(add(EMPTY_SCENE, "WebSearch", "vitest").items[0].label).toBe("vitest");
  });

  it("a read file becomes a node on its orbit", () => {
    const s = add(EMPTY_SCENE, "Read", "src/app.ts");
    expect(s.items).toEqual([{ id: 1, kind: "file", key: "f:src/app.ts", label: "src/app.ts", ring: 2,
      angle: angleOf("src/app.ts"), status: "read", detail: "Read src/app.ts", details: ["Read src/app.ts"] }]);
  });

  it("reading then editing the same file keeps one node, now edited, moved to the end", () => {
    let s = add(EMPTY_SCENE, "Read", "a.ts");
    s = add(s, "Read", "b.ts");
    s = add(s, "Edit", "a.ts");
    expect(s.items.map((i) => [i.label, i.status])).toEqual([["b.ts", "read"], ["a.ts", "edit"]]);
    expect(s.items[1].id).toBe(1);
    s = add(s, "Read", "a.ts");
    expect(s.items.at(-1)!.status).toBe("edit"); // a later read does not undo the edit
  });

  it("a new file written directly is created as edited", () => {
    expect(add(EMPTY_SCENE, "Write", "tests/date.test.ts").items[0].status).toBe("edit");
  });

  it("the web is placed beyond the last orbit", () => {
    const s = add(EMPTY_SCENE, "WebFetch", "developer.mozilla.org");
    expect(s.items[0]).toMatchObject({ kind: "web", ring: 4, label: "developer.mozilla.org", key: "w:developer.mozilla.org" });
  });

  it("searches make waves, commands make pulses, other tools sparks", () => {
    let s = add(EMPTY_SCENE, "Grep", undefined, 'Grep "x"');
    s = add(s, "Glob", undefined, "Glob **/*");
    s = add(s, "Bash", undefined, "Bash npm test");
    s = add(s, "TodoWrite", undefined, "TodoWrite");
    s = add(s, "Read", undefined, "Read"); // a file tool without a target
    expect(s.effects.map((e) => e.kind)).toEqual(["wave", "wave", "pulse", "spark", "spark"]);
    expect(s.items).toEqual([]);
    expect(new Set(s.effects.map((e) => e.id)).size).toBe(5);
  });

  it("keeps the 60 most recent items and the 8 most recent effects", () => {
    let s = EMPTY_SCENE;
    for (let i = 0; i < 100; i++) s = add(s, "Read", `f${i}.ts`);
    for (let i = 0; i < 20; i++) s = add(s, "Bash", undefined, `Bash ${i}`);
    expect(s.items).toHaveLength(MAX_SCENE_ITEMS);
    expect(s.items[0].label).toBe("f40.ts");
    expect(s.effects).toHaveLength(MAX_SCENE_EFFECTS);
  });
});

describe("sceneDeny", () => {
  it("marks the node of the refused action", () => {
    let s = add(EMPTY_SCENE, "Read", ".env", "Read .env");
    s = add(s, "Read", "a.ts", "Read a.ts");
    s = sceneDeny(s, "Read .env");
    expect(s.items.map((i) => i.status)).toEqual(["denied", "read"]);
  });

  it("a refusal still reaches the file when it was read again meanwhile (parallel calls)", () => {
    let s = add(EMPTY_SCENE, "Edit", "src/a.ts", "Edit src/a.ts");
    s = add(s, "Read", "src/a.ts", "Read src/a.ts");
    s = sceneDeny(s, "Edit src/a.ts");
    expect(s.items[0].status).toBe("denied");
  });

  it("a refusal that matches nothing changes nothing", () => {
    const s = add(EMPTY_SCENE, "Read", "a.ts", "Read a.ts");
    expect(sceneDeny(s, "Bash rm -rf x")).toBe(s);
  });
});

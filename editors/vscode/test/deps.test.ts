import { describe, expect, it } from "vitest";
import { DEP_FILES, mergeDeps, parseDeps } from "../src/deps.js";
import { validateDependencies } from "../../../app/core/beats.js";

describe("dependency names", () => {
  it("supports exactly the five dependency files", () => {
    expect(DEP_FILES).toEqual(["package.json", "pyproject.toml", "requirements.txt", "Cargo.toml", "go.mod"]);
  });
  it("reads only package dependency keys, including peer and optional dependencies", () => {
    expect(parseDeps("package.json", JSON.stringify({ name: "x", scripts: { t: "rm -rf /" },
      dependencies: { React: "^19" }, devDependencies: { "@types/node": "^26", vitest: "4" },
      peerDependencies: { react: "*" }, optionalDependencies: { sharp: "https://user:token@host" },
    }))).toEqual(["@types/node", "react", "sharp", "vitest"]);
  });
  it("ignores malformed JSON and non-object dependency sections", () => {
    for (const text of ["{abîmé", "null", "[]", '"react"', '{"dependencies":["react"]}', '{"dependencies":"react"}']) {
      expect(parseDeps("package.json", text)).toEqual([]);
    }
  });
  it("reads requirements without options, URLs, local files, markers or comments", () => {
    expect(parseDeps("requirements.txt", `# c
Django==5.1
-r base.txt
-e editable
--index-url https://user:token@host
requests[socks]>=2 ; python_version>'3'
https://x/y.whl
git+https://user:token@host/repo#egg=leak
git@github.com:org/repo
./local
/private/local
local/archive.whl
archive.whl
named @ https://user:token@host/repo
Flask (>=2) # note
django==4
`)).toEqual(["django", "flask", "named", "requests"]);
  });
  it("reads project arrays and Poetry dependency tables only", () => {
    expect(parseDeps("pyproject.toml", `[project]
name = "ignored"
dependencies = [
 "FastAPI>=0.1", # comment with "fake"
 'requests[socks]>=2; python_version > "3"',
 "named @ https://user:token@host/repo",
]
[project.optional-dependencies]
test = ["ignored"]
[tool.poetry.dependencies]
python = "^3.12"
"Pydantic" = { version = "2", extras = ["email"] }
[tool.poetry.group.dev.dependencies]
Pytest = "8"
[tool.other]
ignored = "1"
`)).toEqual(["fastapi", "named", "pydantic", "pytest", "requests"]);
    expect(parseDeps("pyproject.toml", '[project]\ndependencies = ["A>=1", \'B<2\']')).toEqual(["a", "b"]);
  });
  it("reads Cargo keys without inline-table fields or unrelated tables", () => {
    expect(parseDeps("Cargo.toml", `[package]
name = "ignored"
[dependencies]
tokio = { version = "1", features = ["full"] }
serde = "1"
[dev-dependencies]
'Pretty_Assertions' = "1"
[build-dependencies]
cc = "1"
[features]
ignored = []
`)).toEqual(["cc", "pretty_assertions", "serde", "tokio"]);
  });
  it("reads Go require blocks and single declarations only", () => {
    expect(parseDeps("go.mod", `module example.com/private
go 1.24
require (
 github.com/gin-gonic/gin v1.0 // indirect
 golang.org/x/net v0.1
)
require github.com/Other/lib v1.2
replace example.com/a => ../private
// require example.com/fake v1
`)).toEqual(["github.com/gin-gonic/gin", "github.com/other/lib", "golang.org/x/net"]);
  });
  it("never extracts dependency-looking text from TOML strings or broken arrays", () => {
    expect(parseDeps("pyproject.toml", '[project]\ndescription = """\n[tool.poetry.dependencies]\nleak = "1"\n"""')).toEqual([]);
    expect(parseDeps("pyproject.toml", '[project]\ndependencies = ["react",\n')).toEqual([]);
    expect(parseDeps("Cargo.toml", '[dependencies]\n"broken = "1"\n')).toEqual([]);
  });
  it("uses the app name rules, including traversal and secret rejection", () => {
    const names = ["React", "../../etc", "a b", "a/../b", "ghp_123456789abc", "a".repeat(129), "@types/node", "https://user:token@host"];
    const result = parseDeps("package.json", JSON.stringify({ dependencies: Object.fromEntries(names.map(n => [n, "1"])) }));
    expect(result).toEqual(["@types/node", "react"]);
    expect(validateDependencies({ project: "/workspace/demo", actif: true, noms: result })?.noms).toEqual(result);
  });
  it.each(DEP_FILES)("rejects oversized %s input before parsing", file => {
    const fixtures = {
      "package.json": '{"dependencies":{"react":"1"}}',
      "pyproject.toml": '[project]\ndependencies = ["react"]',
      "requirements.txt": 'react',
      "Cargo.toml": '[dependencies]\nreact = "1"',
      "go.mod": 'require example.com/react v1.0',
    };
    expect(parseDeps(file, fixtures[file] + " ".repeat(1_048_576))).toEqual([]);
  });
  it("measures the size cap in UTF-8 bytes", () => {
    expect(parseDeps("package.json", JSON.stringify({ dependencies: { react: "1" }, description: "é".repeat(524_288) }))).toEqual([]);
  });
  it("accepts whitespace around Go require blocks", () => {
    expect(parseDeps("go.mod", 'require\t(\nexample.com/lib v1.0\n)')).toEqual(["example.com/lib"]);
  });
  it("does not read nested TOML values as dependency keys", () => {
    expect(parseDeps("Cargo.toml", '[dependencies]\ntokio = {\nversion = "1",\nfeatures = ["full"]\n}\nserde = "1"')).toEqual(["serde", "tokio"]);
  });
  it("caps, sorts and deduplicates 400 dependencies", () => {
    const names = Array.from({ length: 400 }, (_, i) => `dep${String(i).padStart(3, "0")}`);
    const result = parseDeps("package.json", JSON.stringify({ dependencies: Object.fromEntries(names.reverse().map(n => [n, "1"])) }));
    expect(result).toHaveLength(300);
    expect(result[0]).toBe("dep000");
    expect(result[299]).toBe("dep299");
  });
  it("merges names safely without mutating inputs and caps the sorted union", () => {
    const lists = [["React", "vitest"], ["react", "@types/node", "a b", "a/../b", "ghp_123456789abc"]];
    const before = structuredClone(lists);
    expect(mergeDeps(lists)).toEqual(["@types/node", "react", "vitest"]);
    expect(lists).toEqual(before);
    expect(mergeDeps([Array.from({ length: 400 }, (_, i) => `dep${i}`)])).toHaveLength(300);
  });
  it("handles invalid runtime inputs without throwing", () => {
    expect(parseDeps("unknown" as typeof DEP_FILES[number], "react")).toEqual([]);
    expect(parseDeps("package.json", null as unknown as string)).toEqual([]);
    expect(mergeDeps(null as unknown as string[][])).toEqual([]);
  });
});

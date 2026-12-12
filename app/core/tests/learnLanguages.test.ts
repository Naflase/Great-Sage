import { describe, expect, it } from "vitest";
import { editorLanguage, LANGUAGE_IDS, learnLanguage } from "../learnLanguages.js";
import { validateExplain, validateVerify } from "../learnProtocol.js";

const OK: [string, string][] = [["a.js", "javascript"], ["a.mjs", "javascript"], ["a.jsx", "javascriptreact"], ["a.ts", "typescript"], ["a.tsx", "typescriptreact"], ["a.py", "python"], ["A.java", "java"], ["a.c", "c"], ["a.h", "cpp"],
  ["a.cpp", "cpp"], ["a.cs", "csharp"], ["a.go", "go"], ["a.rs", "rust"], ["a.php", "php"], ["a.rb", "ruby"], ["a.swift", "swift"], ["a.kt", "kotlin"], ["a.dart", "dart"], ["a.sh", "shellscript"], ["a.zsh", "shellscript"],
  ["a.ps1", "powershell"], ["a.sql", "sql"], ["a.html", "html"], ["a.css", "css"], ["a.scss", "scss"], ["a.vue", "vue"], ["a.svelte", "svelte"], ["main.tf", "terraform"], ["a.hcl", "hcl"], ["Dockerfile", "dockerfile"], ["Dockerfile.prod", "dockerfile"], ["api.dockerfile", "dockerfile"]];
const REFUSED: [string, string][] = [
  // variables and state, whatever the editor calls them
  ["prod.tfvars", "terraform"], ["prod.tfvars", "terraform-vars"], ["prod.auto.tfvars", "hcl"], ["prod.tfvars.json", "json"], ["prod.tfvars.tf", "terraform"], ["PROD.TFVARS", "terraform"], ["terraform.tfstate", "json"], ["terraform.tfstate.backup", "terraform"],
  [".env", "shellscript"], [".env.local", "shellscript"], ["app.env", "shellscript"], ["app.env.ts", "typescript"],
  ["a.json", "json"], ["a.json", "javascript"], ["a.jsonc", "jsonc"], ["a.yaml", "yaml"], ["a.yml", "dockerfile"], ["a.toml", "toml"], ["a.ini", "ini"], ["a.properties", "java"], ["a.xml", "html"], ["a.plist", "xml"], ["a.ipynb", "python"], ["a.log", "log"], ["a.csv", "csv"], ["a.md", "markdown"],
  ["a.txt", "plaintext"], ["main.tf", "plaintext"], ["Dockerfile", "plaintext"], ["Dockerfile.json", "dockerfile"], ["Dockerfile", "shellscript"],
  // the id and the name disagree, or the id is unknown
  ["a.py", "go"], ["a.ts", "javascript"], ["a.txt", "python"], ["notes", "python"], ["a.f90", "fortran"], ["a.py", "constructor"], ["a.py", "__proto__"], ["a.py", ""], ["a.py.txt", "python"],
];

describe("the closed list of the learn mode", () => {
  it("accepts the popular languages, in any folder and case", () => {
    for (const [f, id] of OK) {
      expect(learnLanguage(f, id), f).toBe(id);
      expect(learnLanguage(`src/deep/${f}`, id), f).toBe(id);
    }
    expect(new Set(OK.map((o) => o[1]))).toEqual(new Set(LANGUAGE_IDS));
    expect(learnLanguage("a.PY", "Python")).toBe("python");
  });

  it("refuses everything else: data files, plain text, unknown ids, an id that does not fit the name", () => {
    for (const [f, id] of REFUSED) expect(learnLanguage(f, id), `${f} ${id}`).toBeNull();
    for (const v of [null, undefined, 3, {}, ["a.py"]]) { expect(learnLanguage(v, "python")).toBeNull(); expect(learnLanguage("a.py", v)).toBeNull(); }
  });

  it("the editor may open a .tf file as plain text: that name only", () => {
    expect(editorLanguage("infra/main.tf", "plaintext")).toBe("terraform");
    for (const f of ["prod.tfvars", "x.tfvars.tf", "a.txt", "a.py", "a.hcl", "main.tf.txt"]) expect(editorLanguage(f, "plaintext"), f).toBeNull();
  });

  it("the app refuses an extract outside the list, whatever the client says", () => {
    const extrait = (fichier: string, langage: unknown) => ({ projet: "/Users/moi/projets/site", fichier, langage, cle: `${fichier}#x`, empreinte: "0123456789abcdef", symbole: "x", debut: 1,
      numeros: [1, 2], lignes: ["a = 1", '  password = "hunter2"'], replieesAvant: 0, replieesApres: 0, appels: [] });
    const explain = (f: string, l: unknown) => validateExplain({ fenetre: "abcdefgh12", extrait: extrait(f, l), niveau: 1, zoom: "lignes" });
    const verify = (f: string, l: unknown) => validateVerify({ fenetre: "abcdefgh12", projet: "/Users/moi/projets/site", etape: "a", extrait: extrait(f, l) });
    for (const [f, id] of REFUSED) { expect(explain(f, id), `${f} ${id}`).toBeNull(); expect(verify(f, id), `${f} ${id}`).toBeNull(); }
    expect(explain("main.tf", "terraform")?.extrait.langage).toBe("terraform");
    // masked again on arrival, even when an older extension sent the line as it was
    expect(explain("main.tf", "terraform")?.extrait.lignes).toEqual(["a = 1", "[masked]"]);
    expect(verify("main.tf", "terraform")?.extrait.lignes[1]).toBe("[masked]");
  });
});

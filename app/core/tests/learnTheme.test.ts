import { describe, expect, it } from "vitest";
import { NEANT_CSS_VARS, SAGE_CSS_VARS } from "../learnTheme.js";
import { PALETTES } from "../../ui/scene/themes.js";

describe("learn panel theme", () => {
  it("the panel palette is the Sage palette", () => {
    const sage = PALETTES.sage;
    expect(SAGE_CSS_VARS["--sage-cyan"]).toBe(sage.rings[0]);
    expect(SAGE_CSS_VARS["--sage-bleu"]).toBe(sage.rings[1]);
    expect(SAGE_CSS_VARS["--sage-vert"]).toBe(sage.frame);
    expect(SAGE_CSS_VARS["--sage-orange"]).toBe(sage.edit);
    expect(SAGE_CSS_VARS["--sage-fond"]).toBe("#02101a");
    expect(SAGE_CSS_VARS["--sage-texte"]).toBe("#e8fffb");
  });

  it("the panel variables carry the expected hex values", () => {
    expect(SAGE_CSS_VARS["--sage-cyan"]).toBe("#6ff5e8");
    expect(SAGE_CSS_VARS["--sage-vert"]).toBe("#6dffa0");
    expect(SAGE_CSS_VARS["--sage-bleu"]).toBe("#6aa8ff");
    expect(SAGE_CSS_VARS["--sage-orange"]).toBe("#ffb45f");
    expect(SAGE_CSS_VARS["--sage-fond"]).toBe("#02101a");
    expect(SAGE_CSS_VARS["--sage-texte"]).toBe("#e8fffb");
  });

  it("the Neant palette carries the chosen colours and only hex values", () => {
    expect(NEANT_CSS_VARS["--neant-fond-haut"]).toBe("#060d1f");
    expect(NEANT_CSS_VARS["--neant-fond-bas"]).toBe("#0a1633");
    expect(NEANT_CSS_VARS["--neant-turquoise"]).toBe("#7ff0e4");
    expect(NEANT_CSS_VARS["--neant-violet"]).toBe("#9d8cff");
    expect(NEANT_CSS_VARS["--neant-ambre"]).toBe("#ffb45f");
    expect(NEANT_CSS_VARS["--neant-texte"]).toBe("#e6fbf9");
    for (const [name, value] of Object.entries(NEANT_CSS_VARS)) {
      expect(name).toMatch(/^--neant-[a-z-]+$/);
      expect(value).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

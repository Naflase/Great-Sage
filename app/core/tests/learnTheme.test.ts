import { describe, expect, it } from "vitest";
import { SAGE_CSS_VARS } from "../learnTheme.js";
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
});

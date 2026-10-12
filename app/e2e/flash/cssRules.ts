/** Static scan of a CSS text for the animation rules; pure, no browser. */
export type FindingKind = "steps1" | "fast" | "delay";
export interface Finding { kind: FindingKind; selector: string; animation: string; detail: string }

export const MIN_INFINITE_PERIOD_MS = 333;

const TIME = /^[-+]?(\d*\.?\d+)(ms|s)$/;
const toMs = (tok: string): number | undefined => {
  const m = TIME.exec(tok);
  return m ? Number(m[1]) * (m[2] === "s" ? 1000 : 1) : undefined;
};
const tokens = (v: string): string[] => v.match(/(?:[^\s(]|\([^)]*\))+/g) ?? [];
const isSteps1 = (v: string): boolean => /\bsteps\(\s*1\s*[,)]/.test(v) || /\bstep-(start|end)\b/.test(v);

export function scanCss(source: string): Finding[] {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const vars = new Map<string, string>();
  for (const m of css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) vars.set(m[1]!, m[2]!.trim());
  const resolve = (tok: string): string => {
    const m = /^var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)$/.exec(tok);
    return (m && vars.get(m[1]!)) || tok;
  };
  const out: Finding[] = [];
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = rule[1]!.trim().replace(/\s+/g, " ");
    for (const decl of rule[2]!.split(";")) {
      const at = decl.indexOf(":");
      if (at < 0) continue;
      const prop = decl.slice(0, at).trim().toLowerCase(), value = decl.slice(at + 1).replace(/!important/i, "").trim();
      if (prop === "animation-delay") {
        out.push({ kind: "delay", selector, animation: "", detail: value });
      } else if (prop === "animation-timing-function") {
        if (isSteps1(value)) out.push({ kind: "steps1", selector, animation: "", detail: value });
      } else if (prop === "animation") {
        for (const one of value.split(/,(?![^(]*\))/)) {
          const toks = tokens(one.trim()).map(resolve);
          const times = toks.map(toMs).filter((n): n is number => n !== undefined);
          const name = toks.find((t) => /^[a-z_-][\w-]*$/i.test(t) && !/^(infinite|both|forwards|backwards|none|normal|reverse|alternate|alternate-reverse|running|paused|linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end)$/.test(t)) ?? "";
          if (isSteps1(one)) out.push({ kind: "steps1", selector, animation: name, detail: one.trim() });
          if (toks.includes("infinite") && times[0] !== undefined && times[0] < MIN_INFINITE_PERIOD_MS) out.push({ kind: "fast", selector, animation: name, detail: one.trim() });
          if (times[1] !== undefined && times[1] !== 0) out.push({ kind: "delay", selector, animation: name, detail: one.trim() });
        }
      }
    }
  }
  return out;
}

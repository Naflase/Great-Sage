import type { EvoStepName } from "../core/evolutionSteps.js";
import { t } from "../core/i18n.js";
import { panelsMarkup } from "./panels.js";
import { hold, play, reduced } from "./motion.js";
import { playTiles, stopTiles } from "./tilesGrid.js";

/** The evolution into Raphael (spec 4b §4.2): one layer per step, static markup, never user text. */
const markup = (): string => `
  <div class="layer notice"><div class="stars"></div><div class="glow c"></div><div class="diamond c"></div><div class="kj c">告</div>
    <div class="cap">Notice.</div><div class="bottom">Notice</div></div>
  <div class="layer world"><div class="stars"></div><div class="column"></div><div class="label">大賢者 · GREAT SAGE</div>
    <div class="q"><span>進化が可能です。</span><span>大賢者の進化を申請しますか？</span></div>
    <div class="btns"><button id="evo-yes" type="button">${t("ui.main.yes")}</button><button id="evo-no" type="button">${t("ui.main.no")}</button></div></div>
  <div class="layer ok"><div class="stars"></div><div class="column"></div><div class="box c"><b>了</b><i>${t("ui.evolution.understood")}</i></div><div class="cap">Understood.</div></div>
  <div class="layer prog"><div class="stars"></div><div class="column"></div>
    <div class="kj2"><b>ユニークスキル</b><b class="big">大賢者、進化中</b></div><div class="bar"><i></i></div></div>
  <div class="layer panels evo-panels" data-stage="" data-still="off">${panelsMarkup()}</div>
  <div class="layer fxl"></div>
  <button id="evo-skip" class="skipb" type="button">${t("ui.evolution.skip")}</button>
  <div class="layer ring"><div class="gr gr2 c"></div><div class="gr c glyphs"></div><div class="core c"></div><div class="cap">Successful.</div></div>
  <div class="layer emb"><div class="rays c"></div><div class="dm dm3 c"></div><div class="dm c"></div><div class="dm dm2 c"></div><div class="gem c"></div>
    <div class="title">智慧之王</div><div class="sub">RAPHAEL · ULTIMATE SKILL</div></div>`;

const GLYPHS = "智慧之王解析鑑定思考加速並列演算森羅万象";
let token = 0; // a newer step cancels the running veins

const div = (cls: string, parent: Element) => {
  const e = parent.ownerDocument.createElement("div");
  e.className = cls;
  parent.appendChild(e);
  return e;
};
const shake = (e: HTMLElement, s: number) => { e.style.setProperty("--s", String(s)); e.classList.remove("shk"); void e.offsetWidth; e.classList.add("shk"); };

/** The holds of the veins: 4 pulses of branches (2.5 / s, low contrast), the converging strokes, then ≥ 600 ms after the
 *  ignition before the gold ring screen (measured: 300 ms gave 3 strong changes in 1 s). */
export const veinsTiming = (): number[] => [400, 400, 400, 400, 220, 600];
export const VEINS_MS = veinsTiming().reduce((n, x) => n + x, 0);

/** F2 · golden veins from the edges, revealed by opacity in pulses; the centre ignites, a gold ring, the veins fade
 *  while the gold rises (spec 4b step 10). Reduced motion: the gold at once. */
async function veins(fx: HTMLElement, still: boolean, t: number): Promise<void> {
  fx.innerHTML = "";
  delete fx.dataset.state;
  const doc = fx.ownerDocument;
  const cam = div("cam", fx);
  const sun = div("sunF", cam);
  if (still || reduced()) { sun.classList.add("on"); fx.dataset.state = "done"; return; }
  const NS = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 800 450"); svg.setAttribute("preserveAspectRatio", "none");
  const gold = doc.createElementNS(NS, "g"); gold.setAttribute("class", "gold");
  svg.appendChild(gold); cam.appendChild(svg);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const B: Array<{ d: string; t0: number; w: number }> = [];
  const grow = (x: number, y: number, a: number, len: number, depth: number, t0: number) => {
    let d = `M${x} ${y}`, px = x, py = y;
    for (let i = 1; i <= 6; i++) { const aa = a + (rnd() - 0.5) * 0.9; px += (Math.cos(aa) * len) / 6; py += (Math.sin(aa) * len) / 6; d += ` L${px.toFixed(1)} ${py.toFixed(1)}`; }
    B.push({ d, t0, w: Math.max(1, 4 - depth) });
    if (depth < 3) for (let b = 0; b < (depth ? 2 : 3); b++) grow(px, py, a + (rnd() - 0.5) * 1.4, len * 0.6, depth + 1, t0 + 1);
  };
  const starts: Array<[number, number]> = [[0, 225], [800, 225], [400, 0], [400, 450], [0, 0], [800, 450], [800, 0], [0, 450]];
  for (const [x, y] of starts) grow(x, y, Math.atan2(225 - y, 400 - x), Math.hypot(400 - x, 225 - y) * 0.55, 0, 0);
  // one group per pulse, hidden; each pulse fades its group in (opacity only, nothing drawn stroke by stroke)
  const groups = [0, 1, 2, 3, 4].map(() => { const e = doc.createElementNS(NS, "g"); e.setAttribute("opacity", "0"); gold.appendChild(e); return e; });
  const path = (gp: Element, d: string, w: number) => {
    const p = doc.createElementNS(NS, "path");
    p.setAttribute("d", d); p.setAttribute("stroke-width", String(w));
    gp.appendChild(p);
  };
  for (const b of B) path(groups[Math.min(3, b.t0)], b.d, b.w);
  for (const [x, y] of starts) path(groups[4], `M${(x + 400) / 2} ${(y + 225) / 2} L400 225`, 3);
  fx.dataset.state = "wave";
  const holds = veinsTiming();
  for (let p = 0; p < groups.length; p++) {
    void play(groups[p], [{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
    if (p < 4) shake(cam, 4 + p * 2);
    await hold(holds[p]);
    if (t !== token) return;
  }
  shake(cam, 10);
  void play(div("waveG", cam), [{ scale: 0.03, opacity: 1 }, { scale: 1, opacity: 0 }], { duration: 900, easing: "cubic-bezier(.1,.7,.3,1)" });
  sun.classList.add("on");
  void play(gold, [{ opacity: 1 }, { opacity: 0.55, offset: 0.35 }, { opacity: 0 }], { duration: 1000, easing: "ease-in" });
  fx.dataset.state = "done";
  await hold(holds[5]);
}

export function showEvolution(doc: Document, step: EvoStepName | "world" | null, still: boolean): void {
  const root = doc.getElementById("evo");
  if (!root) return;
  if (!root.firstElementChild) {
    root.innerHTML = markup(); // static markup built by the app: only dictionary text inside
    const ring = root.querySelector(".glyphs")!;
    GLYPHS.split("").forEach((ch, i, a) => { const b = doc.createElement("b"); b.textContent = ch; b.style.rotate = `${(i * 360) / a.length}deg`; ring.appendChild(b); });
  }
  // a language switch while the window lives: the three texts of the markup follow it
  for (const [sel, key] of [["#evo-yes", "ui.main.yes"], ["#evo-no", "ui.main.no"], [".ok i", "ui.evolution.understood"], ["#evo-skip", "ui.evolution.skip"]] as const) {
    const e = root.querySelector(sel);
    if (e) e.textContent = t(key);
  }
  root.dataset.still = still ? "on" : "off";
  const name = step ?? "";
  if (root.dataset.step === name) return;
  root.dataset.step = name;
  const panels = root.querySelector<HTMLElement>(".evo-panels")!;
  panels.dataset.still = still ? "on" : "off";
  const stage = name === "attempt" ? "retrying" : "";
  if (panels.dataset.stage !== stage) { panels.dataset.stage = ""; void panels.offsetWidth; panels.dataset.stage = stage; }
  const run = ++token;
  const fx = root.querySelector<HTMLElement>(".fxl")!;
  stopTiles(fx); // a newer step cancels the running contagion
  if (name === "tiles") void playTiles(fx, 9, { soft: true, hold: 300, still }); // the softened T1 mosaic (tilesTiming)
  else if (name === "veins") void veins(fx, still, run);
}

import type { EvoStepName } from "../core/evolutionSteps.js";
import { t } from "../core/i18n.js";
import { panelsMarkup } from "./panels.js";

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
  <div class="layer ring"><div class="gr gr2 c"></div><div class="gr c glyphs"></div><div class="core c"></div><div class="cap">Successful.</div></div>
  <div class="layer emb"><div class="rays c"></div><div class="dm dm3 c"></div><div class="dm c"></div><div class="dm dm2 c"></div><div class="gem c"></div>
    <div class="title">智慧之王</div><div class="sub">RAPHAEL · ULTIMATE SKILL</div></div>`;

const GLYPHS = "智慧之王解析鑑定思考加速並列演算森羅万象";
let token = 0; // a newer step cancels the running tiles / veins

const wait = (ms: number, t: number) => new Promise<boolean>((r) => setTimeout(() => r(t === token), ms));
const div = (cls: string, parent: Element, css: Partial<CSSStyleDeclaration> = {}) => {
  const e = parent.ownerDocument.createElement("div");
  e.className = cls;
  Object.assign(e.style, css);
  parent.appendChild(e);
  return e;
};
const shake = (e: HTMLElement, s: number) => { e.style.setProperty("--s", String(s)); e.classList.remove("shk"); void e.offsetWidth; e.classList.add("shk"); };

/** T1 · contagion: failure spreads to every tile, 失敗 slams, FAILURE banners, the grid implodes (spec 4b steps 6 and 8). */
async function tiles(fx: HTMLElement, n: number, still: boolean, t: number): Promise<void> {
  fx.innerHTML = "";
  const cam = div("cam", fx);
  const grid = div("grid", cam);
  const T: HTMLElement[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const f = still || (r * 3 + c * 5) % 5 === 0;
    const e = div(`tl ${f ? "f" : "a"}`, grid, { left: `${(c * 100) / n}%`, top: `${(r * 100) / n}%`, width: `${100 / n}%`, height: `${100 / n}%` });
    e.textContent = f ? "敗" : "再";
    e.dataset.r = String(r); e.dataset.c = String(c);
    T.push(e);
  }
  const stamp = () => {
    div("stamp on", cam).textContent = "失敗";
    div("banner t on", cam).textContent = "FAILURE";
    div("banner b on", cam).appendChild(fx.ownerDocument.createElement("span")).textContent = "FAILURE";
  };
  if (still) { stamp(); return; }
  if (n === 9) { // the attempt panel becomes one tile among many
    grid.style.transform = "scale(9)";
    if (!(await wait(60, t))) return;
    grid.style.transition = "transform .32s cubic-bezier(.2,.9,.3,1.15)"; grid.style.transform = "scale(3)";
    if (!(await wait(320, t))) return; shake(cam, 8);
    if (!(await wait(380, t))) return; grid.style.transform = "scale(1)";
    if (!(await wait(320, t))) return; shake(cam, 10);
  } else {       // bursts out of the imploded point
    grid.style.transform = "scale(.02)";
    if (!(await wait(60, t))) return;
    grid.style.transition = "transform .38s cubic-bezier(.2,.9,.3,1.25)"; grid.style.transform = "scale(1)";
    if (!(await wait(380, t))) return; shake(cam, 14);
  }
  let delay = n === 9 ? 650 : 420;
  const min = n === 9 ? 200 : 140;
  const alive = () => T.filter((e) => e.classList.contains("a"));
  while (alive().length) {
    const next = alive().filter((e) => T.some((x) => x.classList.contains("f")
      && Math.abs(Number(x.dataset.r) - Number(e.dataset.r)) + Math.abs(Number(x.dataset.c) - Number(e.dataset.c)) === 1));
    const pick = (next.length ? next : alive());
    pick.slice(0, Math.max(3, Math.ceil(pick.length * 0.55))).forEach((e) => { e.className = "tl f pop"; e.textContent = "敗"; });
    shake(cam, 6);
    if (!(await wait(delay, t))) return;
    delay = Math.max(min, delay * 0.8);
  }
  stamp(); shake(cam, 14);
  if (!(await wait(700, t))) return;
  cam.style.transition = "scale .45s cubic-bezier(.6,0,.9,.4), opacity .45s"; cam.style.scale = ".02"; cam.style.opacity = "0";
}

/** F2 · golden veins from the edges, the centre ignites, the veins fade while the gold rises (spec 4b step 10). */
async function veins(fx: HTMLElement, still: boolean, t: number): Promise<void> {
  fx.innerHTML = "";
  const doc = fx.ownerDocument;
  const cam = div("cam", fx);
  const sun = div("sunF", cam);
  if (still) { sun.classList.add("on"); return; }
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 800 450"); svg.setAttribute("preserveAspectRatio", "none");
  const g = doc.createElementNS("http://www.w3.org/2000/svg", "g"); g.setAttribute("class", "gold");
  svg.appendChild(g); cam.appendChild(svg);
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
  const path = (d: string, w: number) => {
    const p = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", d); p.setAttribute("stroke-width", String(w));
    p.setAttribute("stroke-dasharray", "600"); p.setAttribute("stroke-dashoffset", "600");
    g.appendChild(p);
    p.animate?.([{ strokeDashoffset: 600 }, { strokeDashoffset: 0 }], { duration: 260, fill: "forwards", easing: "cubic-bezier(.2,.8,.3,1)" });
  };
  if (!(await wait(350, t))) return;
  for (let pulse = 0; pulse < 4; pulse++) {
    for (const b of B.filter((x) => x.t0 === pulse)) path(b.d, b.w);
    shake(cam, 5 + pulse * 4);
    if (!(await wait(620, t))) return;
  }
  for (const [x, y] of starts) path(`M${(x + 400) / 2} ${(y + 225) / 2} L400 225`, 3);
  if (!(await wait(260, t))) return;
  shake(cam, 18);
  div("waveG", cam);
  sun.classList.add("on");
  g.animate?.([{ opacity: 1 }, { opacity: 0.55, offset: 0.35 }, { opacity: 0 }], { duration: 2000, easing: "ease-in", fill: "forwards" });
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
  for (const [sel, key] of [["#evo-yes", "ui.main.yes"], ["#evo-no", "ui.main.no"], [".ok i", "ui.evolution.understood"]] as const) {
    const e = root.querySelector(sel);
    if (e) e.textContent = t(key);
  }
  root.dataset.still = still ? "on" : "off";
  const name = step ?? "";
  if (root.dataset.step === name) return;
  root.dataset.step = name;
  const panels = root.querySelector<HTMLElement>(".evo-panels")!;
  panels.dataset.still = still ? "on" : "off";
  const stage = name === "attempt" ? "retrying" : name === "failed" ? "failed" : "";
  if (panels.dataset.stage !== stage) { panels.dataset.stage = ""; void panels.offsetWidth; panels.dataset.stage = stage; }
  const run = ++token;
  const fx = root.querySelector<HTMLElement>(".fxl")!;
  if (name === "tiles") void tiles(fx, 9, still, run);
  else if (name === "tiles2") void tiles(fx, 12, still, run);
  else if (name === "veins") void veins(fx, still, run);
}

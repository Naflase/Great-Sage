import { t } from "../core/i18n.js";
import { askLine } from "../core/ritualLines.js";
import { RAPHAEL_RANKS, heraldMs, heraldOf } from "../core/ranks.js";
import type { View } from "../core/types.js";
import { discreet } from "./card.js";
import { miniMarkup } from "./mini.js";
import { showRetry } from "./panels.js";
import { setRich } from "./rich.js";
import { showEvolution } from "./evolution.js";
import { showMenu } from "./menu.js";
import { renderGrowth } from "./growthPanel.js";
import { playHerald, stopHerald } from "./heraldMotion.js";

const RESULT_TITLES = {
  analyse: ["解析完了。", "Analysis complete."],
  execution: ["成功しました。", "Successful."],
} as const;

function setText(doc: Document, id: string, value: string): void {
  const el = doc.getElementById(id);
  if (el) el.textContent = value; // model output is always inserted as text, never as HTML
}

export function render(doc: Document, v: View): void {
  const root = doc.getElementById("sage");
  if (!root) return;
  const small = discreet(v); // the card beside the orb (ui/card.ts) instead of the full-screen scene
  root.dataset.discret = small ? "on" : "off";
  root.dataset.style = v.affichage === "plaque" || v.affichage === "cinema" ? v.affichage : "classique"; // of the big scene
  root.dataset.phase = v.phase;
  root.dataset.mode = v.mode ?? "";
  root.dataset.voice = v.voiceOnline ? "on" : "off";
  root.dataset.mic = v.micOnline ? "on" : "off";
  root.dataset.confirm = v.confirm ? "on" : "off";
  root.dataset.outcome = v.outcome?.type ?? "none";
  root.dataset.continued = v.continued ? "on" : "off";
  root.dataset.output = v.output ?? "";
  const mark = doc.getElementById("mute-mark");
  if (mark) {
    mark.hidden = v.output !== "ecrit" && v.manualMute !== true;
    mark.setAttribute("aria-label", t("ui.notes.muted"));
  }
  root.dataset.mood = v.mood ?? "repos";
  root.dataset.themeSkin = v.skin ?? "defaut"; // cosmetic colour theme (unlocked by a birth skill); raphael stays separate

  const exec = v.mode === "execution";
  setText(doc, "notice-jp", exec ? "実行" : "解析");
  setText(doc, "notice-en", exec ? "Execution started" : "Analysis started");
  setText(doc, "panel-title", t(exec ? "ui.render.executing" : "ui.render.analysing"));
  setText(doc, "badge", t(exec ? "ui.render.changesAllowed" : "ui.render.readOnly"));
  setText(doc, "command", v.command ? `« ${v.command} »` : "");
  setText(doc, "continued", v.continued ? t("ui.render.continued") : "");

  const list = doc.getElementById("tools");
  if (list) {
    list.replaceChildren(...v.tools.map((tool) => {
      const li = doc.createElement("li");
      li.textContent = tool.detail;
      if (tool.denied) li.classList.add("denied");
      return li;
    }));
  }

  const c = v.confirm;
  // « Tout accepter » belongs to a task's actions and to « Oui pour tout » (learn file read), not to a site, a suggestion or « continuer ? »
  const all = doc.getElementById("all");
  if (all) all.hidden = !((c?.kind === "action" && !c.id.includes(":")) || (c?.kind === "habitude" && c.auto === true));
  setText(doc, "confirm-text", !c ? "" : c.kind === "continue" ? t("ui.render.continueTask")
    : c.kind === "suggestion" ? t("ui.render.suggestion", { detail: c.detail })
    : c.kind === "confiance" ? t("lines.confirmUsualTask")
    : c.kind === "habitude" && (c.detail === "meteo" || c.detail === "actus" || c.detail === "soir") ? askLine(c.detail).fr : c.reason && c.detail ? t("ui.render.reasonDetail", { reason: c.reason, detail: c.detail }) : c.reason || c.detail);

  const result = doc.getElementById("result");
  const o = v.outcome;
  let title = "";
  let sub = "";
  let status = "";
  let chips: string[] = [];
  if (o?.type === "done") {
    // Claude reports whether the request was really accomplished: a partial success is a failure.
    [title, sub] = o.summary.status === "failure" ? ["失敗", "Failure"] : RESULT_TITLES[o.mode];
    status = o.summary.status;
    chips = o.summary.chips;
  } else if (o?.type === "failed") {
    [title, sub, status] = ["失敗", "Failure", "failure"];
  } else if (o?.type === "stopped") {
    [title, sub, status] = ["停止", "Stopped", "stopped"];
  }
  setText(doc, "result-title", title);
  setText(doc, "result-sub", sub);
  if (result) result.dataset.status = status;
  root.dataset.result = status; // colours the whole announcement (red on failure)
  doc.getElementById("chips")?.replaceChildren(...chips.map((text) => {
    const span = doc.createElement("span");
    span.textContent = text;
    return span;
  }));

  // every report opens with a card, like the Sage's announcements: 告 → 報告 · RAPPORT, 解 → 解答 · RÉPONSE
  // the growth panel and the skill herald are their own screens: their line must not also open the Notice card
  const own = v.celebration?.kind === "croissance" || v.celebration?.kind === "skill";
  const first = v.phase === "annonce" && !own ? v.subtitle?.jp.slice(0, 2) : "";
  const report = first === "告。" ? "rapport" : first === "解。" ? "reponse" : "";
  root.dataset.report = report;
  // the Notice card (spec 4b §3): 告 → Notice, 解 → Answer
  const card = doc.getElementById("report");
  if (card && report) {
    const [kanji, word] = report === "reponse" ? ["解", "Answer"] : ["告", "Notice"];
    for (const [sel, text] of [[".kanji", kanji], [".top", `${word}.`], [".bottom", word]] as const) {
      const e = card.querySelector(sel);
      if (e) e.textContent = text;
    }
  }

  for (const [id, text] of [["sub-jp", v.subtitle?.jp], ["sub-fr", v.subtitle?.fr]] as const) {
    const e = doc.getElementById(id);
    if (e) setRich(e, text ?? "", v.confirm !== null); // a question shows its command exactly as it is
  }
  // how much there is to read: the plate of the big scene makes room for it (ui/sage.css)
  const size = (v.subtitle?.fr ?? "").length;
  root.dataset.texte = size > 1200 ? "immense" : size > 420 ? "long" : size > 130 ? "moyen" : "court";
  setText(doc, "warning", v.warning ?? "");

  const g = v.growth;
  root.dataset.theme = g?.evolved ? "raphael" : "sage";
  root.dataset.stage = String(g?.stage ?? 0);
  const mini = doc.getElementById("mini");
  const theme = g?.evolved ? "raphael" : "sage";
  const skin = v.skin ?? "defaut";
  const still = v.animations === "reduit" ? "on" : "off";
  if (mini && (mini.dataset.theme !== theme || mini.dataset.skin !== skin || mini.dataset.still !== still)) {
    mini.innerHTML = miniMarkup(theme, skin); // static markup built by the app, never user text
    mini.dataset.theme = theme;
    mini.dataset.skin = skin;
    mini.dataset.still = still;
  }
  root.dataset.celebration = v.celebration?.kind ?? "";
  root.dataset.still = v.animations === "reduit" ? "on" : "off";
  setText(doc, "panel-flash", v.mode === "execution" ? "実行" : v.mode === "analyse" ? "解析" : "");
  const herald = doc.getElementById("herald");
  if (herald) {
    const c = v.celebration;
    let h: { kind: string; l: string; r: string; mid: string; t: string; rank: string; long: boolean } | null = null;
    if (v.phase === "annonce" && c?.kind === "skill") { // spec compétences §2: kanji of what happened, colour of the rank
      const rang = c.rang ?? "courante";
      const x = heraldOf(rang, c.motif ?? "acquisition");
      h = { kind: "skill", l: x.l, r: x.r, mid: c.emergente ? t("ui.render.emergentMid", { mid: x.mid }) : x.mid,
        t: c.aVenir ? t("ui.render.futureEffect", { name: c.nom }) : c.nom, rank: rang, long: RAPHAEL_RANKS.has(rang) };
    } else if (v.phase === "annonce" && c?.kind === "croissance") {
      h = { kind: "croissance", l: "成", r: "長", mid: t("ui.render.growth"), t: "", rank: "", long: false };
    } else if (!small && v.phase === "confirmation" && v.confirm?.kind === "suggestion") {
      h = { kind: "suggestion", l: "提", r: "案", mid: t("ui.render.suggestionMid"), t: v.confirm.detail, rank: "", long: false };
    }
    const kind = h?.kind ?? "";
    const changed = herald.dataset.kind !== kind;
    herald.dataset.kind = kind;
    // the annonce bonus (Éveil éclair): the herald lasts as long as the orchestrator's hold; --d records it
    const factor = v.heraldFactor ?? 1;
    const skillMs = h ? heraldMs(h.long ? "ultime" : undefined, factor) : 0;
    if (h?.kind === "skill" && factor !== 1) (herald as HTMLElement).style.setProperty("--d", `${skillMs / 1000}s`);
    else (herald as HTMLElement).style.removeProperty("--d");
    herald.dataset.rank = h?.rank ?? "";
    herald.dataset.long = h?.long ? "on" : "off";
    for (const [sel, text] of [[".kl", h?.l], [".kr", h?.r], [".mid", h?.mid], [".t", h?.t]] as const) {
      const e = herald.querySelector(sel);
      if (e) e.textContent = text ?? ""; // always as text, never HTML
    }
    if (changed) { // one scene per announcement (ui/heraldMotion.ts), cancelled when it ends
      if (h?.kind === "skill") void playHerald(herald as HTMLElement, "skill", { totalMs: skillMs, soft: h.long || h.rank === "resistance" || h.rank === "origine" });
      else if (h) void playHerald(herald as HTMLElement, h.kind === "croissance" ? "growth" : "suggestion", {});
      else stopHerald(herald);
    }
  }
  showRetry(doc, small || v.confirm ? null : v.retry ?? null, v.animations === "reduit");
  const evoStep = v.celebration?.kind === "evolution" ? v.celebration.step : v.confirm?.kind === "evolution" ? "world" : null;
  showEvolution(doc, evoStep, v.animations === "reduit");
  showMenu(doc, v.phase === "menu" ? v.menu ?? null : null);
  setText(doc, "speaker", g?.evolved ? "智慧之王 · RAPHAEL" : "大賢者 · GREAT SAGE");
  renderGrowth(doc, v); // the Croissance panel: tabs, constellation, sheet (ui/growthPanel.ts)
}

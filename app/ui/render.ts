import { formatDate, t } from "../core/i18n.js";
import { duree } from "../core/languages.js";
import { fmt } from "../core/numbers.js";
import { RAPHAEL_RANKS, heraldMs, heraldOf } from "../core/ranks.js";
import type { View } from "../core/types.js";
import { miniMarkup } from "./mini.js";
import { showRetry } from "./panels.js";
import { showEvolution } from "./evolution.js";
import { showMenu } from "./menu.js";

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
  root.dataset.phase = v.phase;
  root.dataset.mode = v.mode ?? "";
  root.dataset.voice = v.voiceOnline ? "on" : "off";
  root.dataset.mic = v.micOnline ? "on" : "off";
  root.dataset.confirm = v.confirm ? "on" : "off";
  root.dataset.outcome = v.outcome?.type ?? "none";
  root.dataset.continued = v.continued ? "on" : "off";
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
  // « Tout accepter » belongs to a task's actions, not to a site, a suggestion or « continuer ? »
  const all = doc.getElementById("all");
  if (all) all.hidden = !(c?.kind === "action" && !c.id.includes(":"));
  setText(doc, "confirm-text", !c ? "" : c.kind === "continue" ? t("ui.render.continueTask")
    : c.kind === "suggestion" ? t("ui.render.suggestion", { detail: c.detail }) : t("ui.render.reasonDetail", { reason: c.reason, detail: c.detail }));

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
  const first = v.phase === "annonce" ? v.subtitle?.jp.slice(0, 2) : "";
  const report = first === "告。" ? "rapport" : first === "解。" ? "reponse" : "";
  root.dataset.report = report;
  setText(doc, "report-jp", report === "reponse" ? "解答" : report ? "報告" : "");
  setText(doc, "report-fr", report === "reponse" ? t("ui.render.answer") : report ? t("ui.render.report") : "");
  // the Notice card (spec 4b §3): 告 → Notice, 解 → Answer
  const card = doc.getElementById("report");
  if (card && report) {
    const [kanji, word] = report === "reponse" ? ["解", "Answer"] : ["告", "Notice"];
    for (const [sel, text] of [[".kanji", kanji], [".top", `${word}.`], [".bottom", word]] as const) {
      const e = card.querySelector(sel);
      if (e) e.textContent = text;
    }
  }

  setText(doc, "sub-jp", v.subtitle?.jp ?? "");
  setText(doc, "sub-fr", v.subtitle?.fr ?? "");
  setText(doc, "warning", v.warning ?? "");

  const g = v.growth;
  root.dataset.theme = g?.evolved ? "raphael" : "sage";
  root.dataset.stage = String(g?.stage ?? 0);
  const mini = doc.getElementById("mini");
  const theme = g?.evolved ? "raphael" : "sage";
  const still = v.animations === "reduit" ? "on" : "off";
  if (mini && (mini.dataset.theme !== theme || mini.dataset.still !== still)) {
    mini.innerHTML = miniMarkup(theme); // static markup built by the app, never user text
    mini.dataset.theme = theme;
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
    } else if (v.phase === "confirmation" && v.confirm?.kind === "suggestion") {
      h = { kind: "suggestion", l: "提", r: "案", mid: t("ui.render.suggestionMid"), t: v.confirm.detail, rank: "", long: false };
    }
    const kind = h?.kind ?? "";
    if (herald.dataset.kind !== kind) {
      herald.dataset.kind = "";
      void (herald as HTMLElement).offsetWidth; // replay for a new announcement
      herald.dataset.kind = kind;
    }
    // the annonce bonus (Éveil éclair): the animation lasts as long as the orchestrator's hold; without it the stylesheet's --d applies
    const factor = v.heraldFactor ?? 1;
    if (h && factor !== 1) (herald as HTMLElement).style.setProperty("--d", `${heraldMs(h.long ? "ultime" : undefined, factor) / 1000}s`);
    else (herald as HTMLElement).style.removeProperty("--d");
    herald.dataset.rank = h?.rank ?? "";
    herald.dataset.long = h?.long ? "on" : "off";
    for (const [sel, text] of [[".kl", h?.l], [".kr", h?.r], [".mid", h?.mid], [".t", h?.t]] as const) {
      const e = herald.querySelector(sel);
      if (e) e.textContent = text ?? ""; // always as text, never HTML
    }
  }
  showRetry(doc, v.retry ?? null, v.animations === "reduit");
  const evoStep = v.celebration?.kind === "evolution" ? v.celebration.step : v.confirm?.kind === "evolution" ? "world" : null;
  showEvolution(doc, evoStep, v.animations === "reduit");
  showMenu(doc, v.phase === "menu" ? v.menu ?? null : null);
  setText(doc, "speaker", g?.evolved ? "智慧之王 · RAPHAEL" : "大賢者 · GREAT SAGE");
  const [jp, fr] = v.celebration?.kind === "skill" ? v.celebration.nom.split(" · ") : ["", ""];
  setText(doc, "emblem-jp", jp);
  setText(doc, "emblem-fr", fr ?? "");
  if (g) {
    setText(doc, "gauge-text", t("ui.render.gauge", { points: fmt(g.points), goal: fmt(g.objectif), percent: Math.floor(g.ratio * 100) })
      + (g.available ? t("ui.render.evolutionAvailable") : ""));
    const fill = doc.getElementById("gauge-fill");
    if (fill) fill.style.width = `${+(g.ratio * 100).toFixed(2)}%`;
    const items = (id: string, rows: Array<[string, string]>) => doc.getElementById(id)?.replaceChildren(...rows.map(([text, cls]) => {
      const li = doc.createElement("li");
      li.textContent = text;
      if (cls) li.className = cls;
      return li;
    }));
    const shortDate = (iso: string) => formatDate(new Date(iso), { day: "numeric", month: "short", year: "numeric" });
    doc.getElementById("skills")?.replaceChildren(...g.rangs.map((grp) => { // spec compétences §6: by rank, as text only
      const section = doc.createElement("section");
      section.dataset.rank = grp.rang;
      const h = doc.createElement("h4");
      h.textContent = `${grp.titre} (${grp.skills.length})`;
      const ul = doc.createElement("ul");
      ul.replaceChildren(...grp.skills.map((s) => {
        const li = doc.createElement("li");
        li.className = s.emergente ? "acquise emergente" : "acquise";
        const name = doc.createElement("span");
        name.className = "nom";
        name.textContent = `${s.kanji} · ${s.nom}`;
        const effet = doc.createElement("span");
        effet.className = "effet";
        effet.textContent = ` — ${s.effet}`;
        li.append(name, effet);
        if (s.emergente) {
          const mark = doc.createElement("span");
          mark.className = "marque";
          mark.textContent = t("ui.render.emergent");
          li.append(mark);
        }
        if (s.date && !Number.isNaN(Date.parse(s.date))) {
          const time = doc.createElement("time");
          time.dateTime = s.date;
          time.textContent = shortDate(s.date);
          li.append(time);
        }
        return li;
      }));
      section.append(h, ul);
      return section;
    }));
    const codeSection = doc.getElementById("code-time");
    if (codeSection) codeSection.hidden = !g.code;
    doc.getElementById("code-time-list")?.replaceChildren(...(g.code?.langages ?? []).map((l) => {
      const li = doc.createElement("li");
      li.dataset.lang = l.cle;
      li.textContent = t("ui.render.codeLine", { label: l.label, week: duree(l.semaine), total: duree(l.total) })
        + (l.niveau !== null ? t("ui.render.codeLevel", { level: String(l.niveau) }) : "");
      return li;
    }));
    items("prefs", g.preferences.map((p) => [p, ""]));
    items("journal", g.journal.map((j) => [`+${j.points} ${j.source}`, ""]));
  }
}

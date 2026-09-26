import type { View } from "../core/types.js";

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

  const exec = v.mode === "execution";
  setText(doc, "notice-jp", exec ? "実行" : "解析");
  setText(doc, "notice-en", exec ? "Execution started" : "Analysis started");
  setText(doc, "panel-title", exec ? "実行中 · EXÉCUTION" : "解析中 · ANALYSE EN COURS");
  setText(doc, "badge", exec ? "MODIFICATION AUTORISÉE" : "LECTURE SEULE");
  setText(doc, "command", v.command ? `« ${v.command} »` : "");

  const list = doc.getElementById("tools");
  if (list) {
    list.replaceChildren(...v.tools.map((t) => {
      const li = doc.createElement("li");
      li.textContent = t.detail;
      if (t.denied) li.classList.add("denied");
      return li;
    }));
  }

  const c = v.confirm;
  setText(doc, "confirm-text", !c ? "" : c.kind === "continue" ? "Continuer la tâche ?" : `${c.reason} — ${c.detail}`);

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

  setText(doc, "sub-jp", v.subtitle?.jp ?? "");
  setText(doc, "sub-fr", v.subtitle?.fr ?? "");
  setText(doc, "warning", v.warning ?? "");
}

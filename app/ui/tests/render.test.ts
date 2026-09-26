// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { View } from "../../core/types.js";
import { render } from "../render.js";

const HTML = readFileSync(join(import.meta.dirname, "../index.html"), "utf8");
const base: View = { phase: "veille", mode: null, command: "", tools: [], confirm: null, outcome: null, subtitle: null, warning: null, voiceOnline: true, micOnline: true, celebration: null, growth: null };
const $ = (id: string) => document.getElementById(id)!;
const SUMMARY = { status: "success" as const, jp: "解。", fr: "Fait.", chips: ["2 fichiers", "0 modification"] };

describe("render", () => {
  beforeEach(() => {
    document.body.innerHTML = HTML.replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
  });

  it("reflects phase, mode and voice status on the root", () => {
    render(document, { ...base, phase: "travail", mode: "execution", voiceOnline: false });
    expect($("sage").dataset).toMatchObject({ phase: "travail", mode: "execution", voice: "off", confirm: "off" });
    expect($("panel-title").textContent).toBe("実行中 · EXÉCUTION");
    expect($("badge").textContent).toBe("MODIFICATION AUTORISÉE");
    expect($("notice-jp").textContent).toBe("実行");
    render(document, { ...base, micOnline: false });
    expect($("sage").dataset.mic).toBe("off");
  });

  it("lists tools as text, denied ones marked", () => {
    render(document, { ...base, phase: "travail", mode: "analyse", command: "analyse",
      tools: [{ detail: "Read a.ts", denied: false }, { detail: '<img src=x onerror="alert(1)">', denied: true }] });
    const items = [...$("tools").querySelectorAll("li")];
    expect(items.map((li) => li.textContent)).toEqual(["Read a.ts", '<img src=x onerror="alert(1)">']);
    expect(items[1].classList.contains("denied")).toBe(true);
    expect($("tools").querySelector("img")).toBeNull();
    expect($("badge").textContent).toBe("LECTURE SEULE");
    expect($("command").textContent).toBe("« analyse »");
  });

  it("shows the confirmation question", () => {
    render(document, { ...base, phase: "confirmation", mode: "execution",
      confirm: { id: "c1", kind: "action", detail: "Bash git push", reason: "opération git irréversible" } });
    expect($("sage").dataset.confirm).toBe("on");
    expect($("confirm-text").textContent).toBe("opération git irréversible — Bash git push");
    render(document, { ...base, phase: "confirmation", confirm: { id: "c2", kind: "continue", detail: "", reason: "" } });
    expect($("confirm-text").textContent).toBe("Continuer la tâche ?");
  });

  it("announces success per mode, failure and stop", () => {
    render(document, { ...base, phase: "annonce", mode: "analyse", outcome: { type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 } });
    expect($("result-title").textContent).toBe("解析完了。");
    expect($("result-sub").textContent).toBe("Analysis complete.");
    expect([...$("chips").children].map((c) => c.textContent)).toEqual(["2 fichiers", "0 modification"]);
    expect($("result").dataset.status).toBe("success");
    render(document, { ...base, phase: "annonce", mode: "execution", outcome: { type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 } });
    expect($("result-title").textContent).toBe("成功しました。");
    render(document, { ...base, phase: "annonce", outcome: { type: "failed", reason: "x" } });
    expect($("result-title").textContent).toBe("失敗");
    expect($("result-sub").textContent).toBe("Failure");
    expect($("result").dataset.status).toBe("failure");
    render(document, { ...base, phase: "annonce", outcome: { type: "stopped" } });
    expect($("result-title").textContent).toBe("停止");
  });

  it("a task Claude reports as failed is announced as a failure, not a success", () => {
    const failed = { ...SUMMARY, status: "failure" as const, chips: ["Discord ouvert", "Message non envoyé"] };
    render(document, { ...base, phase: "annonce", mode: "execution", outcome: { type: "done", mode: "execution", summary: failed, estimatedCostUsd: 0 } });
    expect($("result-title").textContent).toBe("失敗");
    expect($("result-sub").textContent).toBe("Failure");
    expect($("result").dataset.status).toBe("failure");
    expect([...$("chips").children].map((c) => c.textContent)).toEqual(["Discord ouvert", "Message non envoyé"]);
  });

  it("turns the whole announcement red on failure, not on success or stop", () => {
    const failed = { ...SUMMARY, status: "failure" as const };
    render(document, { ...base, phase: "annonce", mode: "execution", outcome: { type: "done", mode: "execution", summary: failed, estimatedCostUsd: 0 } });
    expect($("sage").dataset.result).toBe("failure");
    render(document, { ...base, phase: "annonce", outcome: { type: "failed", reason: "x" } });
    expect($("sage").dataset.result).toBe("failure");
    render(document, { ...base, phase: "annonce", mode: "analyse", outcome: { type: "done", mode: "analyse", summary: SUMMARY, estimatedCostUsd: 0 } });
    expect($("sage").dataset.result).toBe("success");
    render(document, { ...base, phase: "annonce", outcome: { type: "stopped" } });
    expect($("sage").dataset.result).toBe("stopped");
    render(document, base);
    expect($("sage").dataset.result).toBe("");
  });

  it("marks a quick command's acknowledgement (no outcome) so the stage stays hidden", () => {
    render(document, { ...base, phase: "annonce", subtitle: { jp: "了。", fr: "Compris." } });
    expect($("sage").dataset.outcome).toBe("none");
    render(document, { ...base, phase: "annonce", outcome: { type: "stopped" } });
    expect($("sage").dataset.outcome).toBe("stopped");
  });

  it("shows subtitles and warnings, and clears them", () => {
    render(document, { ...base, phase: "reflexion", subtitle: { jp: "了。", fr: "Compris." }, warning: "Attention" });
    expect($("sub-jp").textContent).toBe("了。");
    expect($("sub-fr").textContent).toBe("Compris.");
    expect($("warning").textContent).toBe("Attention");
    render(document, base);
    expect($("sub-jp").textContent).toBe("");
    expect($("warning").textContent).toBe("");
  });
});

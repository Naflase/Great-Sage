/** The « Repeating attempt » and « Failed » panels (spec réessai §4), reused by the evolution (projet 4b). Static markup, never user text. */
export function panelsMarkup(): string {
  return `
    <div class="attempt"><div class="shake"><div class="rays c"></div><div class="speed c"></div><div class="ring r2 c"></div><div class="ring r1 c"></div>
      <div class="core c"></div><div class="wave c"></div>
      <div class="kj kl">再度</div><div class="kj kr">実行</div><div class="mid">Repeating<br>attempt</div></div>
      <div class="cap">Repeating attempt. <span class="retry-count"></span></div></div>
    <div class="failed"><div class="shake"><div class="speed c"></div><div class="big top">FAILURE</div><div class="big bot">FAILURE</div>
      <div class="waveR c"></div><div class="kj kl">失</div><div class="kj kr">敗</div><div class="mid">Failed</div></div>
      <div class="cap">Failed.</div></div>
    <div class="shut t"></div><div class="shut b"></div>`;
}

export function showRetry(doc: Document, r: { stage: "failed" | "retrying"; attempt: number; max: number } | null, still: boolean): void {
  const root = doc.getElementById("retry");
  if (!root) return;
  if (!root.firstElementChild) root.innerHTML = panelsMarkup();
  const stage = r?.stage ?? "";
  root.dataset.still = still ? "on" : "off";
  const count = root.querySelector(".retry-count");
  if (count) count.textContent = r ? `${r.attempt}/${r.max}` : "";
  if (root.dataset.stage === stage) return;
  root.dataset.stage = "";
  void (root as HTMLElement).offsetWidth; // restart the CSS animations of the new stage
  root.dataset.stage = stage;
}

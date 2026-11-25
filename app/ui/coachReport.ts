import { reportViewOf } from "../core/coach/report.js";
import { showReport } from "./coachReportView.js";

declare global {
  interface Window { coachReport: { onReport(cb: (v: unknown) => void): void } }
}

window.coachReport.onReport((v) => showReport(document.body, reportViewOf(v)));

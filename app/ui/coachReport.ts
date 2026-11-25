import { reportHandler } from "./coachReportView.js";

declare global {
  interface Window { coachReport: { onReport(cb: (v: unknown) => void): void } }
}

window.coachReport.onReport(reportHandler(document.body));

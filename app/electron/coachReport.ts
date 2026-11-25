import { reportBounds, type Rect } from "../core/coach/placement.js";
import { reportViewOf, type ReportView } from "../core/coach/report.js";
import { clickThroughWindow, type BrowserWindowCtor } from "./clickThroughWindow.js";

export interface CoachReportPort { show(): void; hide(): void; report(v: ReportView | null): void; destroy(): void }

/**
 * The post-game report window: a click-through window above the League client, created at the first report or the
 * first show, placed on the primary display each time it is shown, sent only what `reportViewOf` accepts (null otherwise).
 */
export function createCoachReport(d: { BrowserWindow: BrowserWindowCtor; display(): Rect; preload: string; page: string }): CoachReportPort {
  const w = clickThroughWindow(d);
  return {
    show() { w.setBounds(reportBounds(d.display())); w.show(); },
    hide() { w.hide(); },
    report(v) {
      // A refused view is sent as null: the page clears, never keeps the last report painted.
      w.send("coach-report", v === null ? null : reportViewOf(v));
    },
    destroy() { w.destroy(); },
  };
}

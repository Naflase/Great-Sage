import { app, BrowserWindow } from "electron";

/** True for test runs only (SAGE_FAKE + SAGE_E2E_QUIET). Windows built with Electron's default `show: true` must pass `show: !isQuiet()`. */
export const isQuiet = (env: NodeJS.ProcessEnv = process.env): boolean => env.SAGE_FAKE === "1" && env.SAGE_E2E_QUIET === "1";

/**
 * Test runs only (SAGE_FAKE + SAGE_E2E_QUIET): windows are created hidden and never shown or focused, so a test run
 * never takes over the developer's screen. The pages still load and run, which is all the e2e checks look at.
 */
export function installQuietMode(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!isQuiet(env)) return false;
  (app as unknown as Record<string, unknown>).focus = (): void => {}; // app.focus({ steal: true }) would pull the app to the front
  app.on("browser-window-created", (_event, win) => { win.hide(); }); // safety net for any window created visible
  const proto = BrowserWindow.prototype as unknown as Record<string, unknown>;
  for (const name of ["show", "showInactive", "focus", "moveTop"]) proto[name] = (): void => {};
  return true;
}

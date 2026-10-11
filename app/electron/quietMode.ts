import { BrowserWindow } from "electron";

/**
 * Test runs only (SAGE_FAKE + SAGE_E2E_QUIET): windows are created hidden and never shown or focused, so a test run
 * never takes over the developer's screen. The pages still load and run, which is all the e2e checks look at.
 */
export function installQuietMode(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.SAGE_FAKE !== "1" || env.SAGE_E2E_QUIET !== "1") return false;
  const proto = BrowserWindow.prototype as unknown as Record<string, unknown>;
  for (const name of ["show", "showInactive", "focus", "moveTop"]) proto[name] = (): void => {};
  return true;
}

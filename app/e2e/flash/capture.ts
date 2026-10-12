import { chromium, type Browser, type Page } from "playwright";
import { analyseFrames, lumaGrid, type Frame, type Measure } from "./analysis.js";
import { decodePng } from "./png.js";

const BRAVE = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";

export interface MeterOptions {
  /** Virtual duration to record, in ms. */
  durationMs: number;
  /** Animation playback rate (CDP Animation.setPlaybackRate): below 1 the screenshots keep up with fast animations. Timestamps are virtual (real x rate). */
  rate?: number;
  /** Area captured, in CSS px (default: the whole viewport). */
  clip?: { x: number; y: number; width: number; height: number };
}

/** Headless browser for the meter: FLASH_BROWSER overrides the path, otherwise Brave when present, otherwise Playwright's Chromium. */
export async function launchMeterBrowser(): Promise<Browser> {
  const path = process.env.FLASH_BROWSER ?? BRAVE;
  try { return await chromium.launch({ executablePath: path, headless: true }); }
  catch (error) { if (process.env.FLASH_BROWSER) throw error; return chromium.launch({ headless: true }); }
}

/**
 * Records `durationMs` of the page as 4 x 4 luminance grids stamped with virtual time and returns the flash measure
 * (strong changes / s on any 25 % zone, peak zone luminance). Call it right after the animation was triggered.
 */
export async function recordFrames(page: Page, opts: MeterOptions): Promise<Frame[]> {
  const rate = opts.rate ?? 1;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: rate });
  const frames: Frame[] = [];
  const start = Date.now();
  for (;;) {
    const t = (Date.now() - start) * rate;
    if (t >= opts.durationMs) break;
    const { width, height, rgba } = decodePng(await page.screenshot({ type: "png", clip: opts.clip, animations: "allow" }));
    frames.push({ t, cells: lumaGrid(rgba, width, height) });
  }
  await cdp.detach();
  return frames;
}

export async function measureFlashes(page: Page, opts: MeterOptions): Promise<Measure> {
  return analyseFrames(await recordFrames(page, opts));
}

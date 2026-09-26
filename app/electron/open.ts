export interface OpenDeps {
  openUrl(url: string): Promise<void>;
  openApp(name: string): Promise<void>;
}

/** Web version used when the app does not open. */
const FALLBACKS: Record<string, string> = { discord: "https://discord.com/app" };

/** Opens only an https site or an app by name — never a shell command, a file or another scheme. */
export async function openTarget(target: string, d: OpenDeps): Promise<boolean> {
  const tryUrl = async (url: string) => {
    try {
      await d.openUrl(url);
      return true;
    } catch {
      return false;
    }
  };
  if (/^https:\/\/\S+$/.test(target)) return tryUrl(target);
  const app = /^app:([\w .-]+)$/.exec(target);
  if (!app) return false;
  try {
    await d.openApp(app[1]);
    return true;
  } catch {
    const fallback = FALLBACKS[app[1].toLowerCase()];
    return fallback ? tryUrl(fallback) : false;
  }
}

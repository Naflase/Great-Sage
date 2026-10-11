import type { Language } from "../core/i18n.js";

/** The only surface the onboarding renderer talks to (implemented by the main process, T7). */
export interface OnboardingBridge {
  /**
   * `reduced`: app.animations is « reduit » (or the system asks for it), decided in main.
   * `lang`: the language shown now; `systemLang`: the system's; `askLanguage`: a first launch, the language step comes first.
   */
  state(): Promise<{ voice: { voicevox: boolean; rvc: boolean }; folder: string; reduced?: boolean;
    lang?: Language; systemLang?: Language; askLanguage?: boolean }>;
  /** The first-launch choice ("fr" | "en", checked again in main, which saves app.language). */
  setLanguage(lang: Language): Promise<{ ok: boolean; lang: Language | null }>;
  rescan(): Promise<{ voicevox: boolean; rvc: boolean }>;
  openFolder(): Promise<void>;
  /** `reading`: optional katakana pronunciation, validated again in main. */
  setName(name: string, say: boolean, reading?: string): Promise<{ ok: boolean; name: string | null }>;
  finish(info: { introSkipped: boolean }): Promise<{ skills: string[] }>;
  /** The end animation is over: main closes the window. */
  done(): Promise<boolean>;
}

declare global {
  interface Window {
    onboarding: OnboardingBridge;
  }
}

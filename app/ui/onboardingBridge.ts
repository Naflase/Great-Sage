import type { Language } from "../core/i18n.js";
import type { ProviderReport } from "../core/providers.js";

/** The only surface the onboarding renderer talks to (implemented by the main process, T7). */
export interface OnboardingBridge {
  /**
   * `reduced`: app.animations is « reduit » (or the system asks for it), decided in main.
   * `lang`: the language shown now; `systemLang`: the system's; `askLanguage`: a first launch, the language step comes first.
   */
  state(): Promise<{ voice: { voicevox: boolean; rvc: boolean }; folder: string; reduced?: boolean;
    lang?: Language; systemLang?: Language; askLanguage?: boolean; only?: "provider" }>;
  /** The first-launch choice ("fr" | "en", checked again in main, which saves app.language). */
  setLanguage(lang: Language): Promise<{ ok: boolean; lang: Language | null }>;
  /** Detected in main (never in the renderer); only the statuses and the recommendation come back, never an e-mail or a command output. */
  providers(): Promise<{ report: ProviderReport; recommended: "claude" | "codex" }>;
  /** Saves brain.provider in main, which accepts "claude" and "codex" only; false when refused or not saved. */
  setProvider(provider: "claude" | "codex"): Promise<boolean>;
  rescan(): Promise<{ voicevox: boolean; rvc: boolean }>;
  /** Automatic readiness updates, including model files added or changed while this window is open. */
  onVoiceStatus(callback: (status: { voicevox: boolean; rvc: boolean }) => void): () => void;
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
